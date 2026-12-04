// One headless funding run: `spot` (no commitment) or `standby` (10,000 MockUSDC commitment), each on its own
// fresh Anvil chain. Every outcome is read back from the hook, the PoolManager and the tokens.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { foundry } from "viem/chains";
import { decodeErrorResult, encodeFunctionData, type Address, type Hex } from "viem";

import {
  ABIS,
  beforeSwapSelector,
  HOOK_CALL_FAILED_SELECTOR,
  REPO_ROOT,
  allowance,
  balanceOf,
  decodeBackingRejection,
  decodeBalanceDelta,
  deployAndBootstrap,
  hookRead,
  json,
  makeContext,
  mineAt,
  poolIdOf,
  readEconomy,
  readPool,
  readTickLiquidity,
  sameJson,
  sendAt,
  sendSwap,
  serviceSqrtPriceLimit,
  simulate,
  simulationTimestamp,
  startAnvil,
  swapCalldata,
  type Broadcast,
  type Commitment,
  type Ctx,
  type Economy,
  type PoolKey,
  type Service,
  type SwapParams,
} from "./chain.ts";
import {
  ACCOUNTS,
  AFTERNOON_FORECAST,
  CLOCK,
  EVENING_CHECKPOINT,
  FROZEN,
  LP_TICK_LOWER,
  LP_TICK_UPPER,
  TOP_UP,
  VENDOR,
  WORKLOAD_CASES,
  fixtureVendorIntent,
  type VendorIntent,
} from "./fixture.ts";
import { decideCheckpoint, describeDecision, iso, type TopUpRequest } from "./operations.ts";
import type { FundedHandoff } from "./settlement.ts";
import {
  describeChecks,
  evaluateFunding,
  treasuryPolicy,
  verifyFundingReceipt,
  type FundingApproval,
  type TreasuryPolicy,
} from "./treasury.ts";

export type Mode = "spot" | "standby";

/** The funding result handed to whatever follows funding: settlement for `funded`, nothing for `short`. */
export type FundingOutcome =
  | { result: "short"; received: bigint; requested: bigint }
  | { result: "funded"; handoff: FundedHandoff };

export interface RunOptions {
  port: number;
  /** When false, frozen calibrated values are measured and reported but not asserted (calibration only). */
  enforceFrozen: boolean;
  log?: (line: string) => void;
  /**
   * An Anvil endpoint owned by the caller. The run deploys onto it and leaves it running. Omitted: the run starts its
   * own fresh Anvil on `port` and stops it afterwards.
   */
  rpcUrl?: string;
  /** Evidence file name under `runs/`. Defaults to `<mode>.json`. */
  evidenceFile?: string;
  /** Runs after the funding result, while the chain is still up. Its return value is kept as `evidence.settlement`. */
  afterFunding?: (ctx: Ctx, outcome: FundingOutcome) => Promise<unknown>;
}

const COMMITMENT_ID = 1n;
const TRIAL_MAX_INPUT = 100_000_000_000n;

/** Raw units with a display rendering, e.g. `10000000000 (10,000.000000)`. */
export function fmt(raw: bigint): string {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const whole = (abs / 1_000_000n).toLocaleString("en-US");
  const fraction = (abs % 1_000_000n).toString().padStart(6, "0");
  return `${raw} (${negative ? "-" : ""}${whole}.${fraction})`;
}

/*//////////////////////////////////////////////////////////////
                      PRE-ADMISSION START STATE
//////////////////////////////////////////////////////////////*/

/** Everything the two runs must share before admission. Compared field-for-field across runs. */
async function readStartState(ctx: Ctx) {
  const { addresses } = ctx;
  const service = await hookRead<Service>(ctx, "protectedExecutionService");
  const poolId = poolIdOf(service.poolKey);
  const block = await ctx.pub.getBlock();

  const holders = {
    liquidityProvider: ACCOUNTS.liquidityProvider,
    marketTrader: ACCOUNTS.marketTrader,
    treasury: ACCOUNTS.treasury,
  };

  const balances: Record<string, { ustb: bigint; usdc: bigint }> = {};
  for (const [name, account] of Object.entries(holders)) {
    balances[name] = {
      ustb: await balanceOf(ctx, addresses.ustb, account),
      usdc: await balanceOf(ctx, addresses.usdc, account),
    };
  }

  const registry = (fn: string, account: Address) =>
    ctx.pub.readContract({
      address: addresses.registry,
      abi: ABIS.registry,
      functionName: fn,
      args: [account],
    }) as Promise<boolean>;

  return {
    chainId: await ctx.pub.getChainId(),
    block: { number: block.number, timestamp: block.timestamp },
    addresses,
    service,
    poolId,
    pool: await readPool(ctx, poolId),
    lpRange: {
      lower: { tick: LP_TICK_LOWER, ...(await readTickLiquidity(ctx, poolId, LP_TICK_LOWER)) },
      upper: { tick: LP_TICK_UPPER, ...(await readTickLiquidity(ctx, poolId, LP_TICK_UPPER)) },
    },
    supportingCapacity: await hookRead<bigint>(ctx, "supportingCapacity"),
    obligation: await hookRead<bigint>(ctx, "aggregateObligation"),
    nextCommitmentId: await hookRead<bigint>(ctx, "nextCommitmentId"),
    balances,
    allowances: {
      marketTraderToSwapPerimeter: await allowance(ctx, addresses.ustb, ACCOUNTS.marketTrader, addresses.swapPerimeter),
      treasuryToSwapPerimeter: await allowance(ctx, addresses.ustb, ACCOUNTS.treasury, addresses.swapPerimeter),
      treasuryToExerciseRouter: await allowance(ctx, addresses.ustb, ACCOUNTS.treasury, addresses.exerciseRouter),
    },
    eligibility: {
      marketTraderCanSwap: await registry("canSwap", ACCOUNTS.marketTrader),
      treasuryCanSwap: await registry("canSwap", ACCOUNTS.treasury),
      treasuryCanReceiveProtectedService: await registry("canReceiveProtectedService", ACCOUNTS.treasury),
      liquidityProviderCanProvideLiquidity: await registry("canProvideLiquidity", ACCOUNTS.liquidityProvider),
    },
  };
}

export type StartState = Awaited<ReturnType<typeof readStartState>>;

function assertStartState(start: StartState) {
  assert.equal(start.chainId, foundry.id, "local chain id");
  assert.equal(start.block.timestamp, CLOCK.preAdmission, "fixture clock at pre-admission");
  assert.equal(start.service.configured, true, "service configured");
  assert.equal(start.service.protectedZeroForOne, true, "protected direction");
  assert.equal(start.pool.tick, 0, "initial tick");
  assert.equal(start.pool.liquidity, FROZEN.liquidity, "active liquidity");
  assert.equal(start.lpRange.lower.gross, FROZEN.liquidity, "LP range lower endpoint");
  assert.equal(start.lpRange.lower.net, FROZEN.liquidity, "LP range lower net");
  assert.equal(start.lpRange.upper.gross, FROZEN.liquidity, "LP range upper endpoint");
  assert.equal(start.lpRange.upper.net, -FROZEN.liquidity, "LP range upper net");
  assert.equal(start.obligation, 0n, "zero initial aggregate obligation");
  assert.equal(start.nextCommitmentId, 1n, "no commitment yet");
  assert.equal(start.balances.treasury.usdc, 0n, "treasury starts with no MockUSDC");
}

/*//////////////////////////////////////////////////////////////
                   SHARED FIXTURE SETUP AND ADMISSION
//////////////////////////////////////////////////////////////*/

/**
 * Deploys and bootstraps the GPU fixture on `rpcUrl`, mines the pre-admission block and checks the starting state
 * against the frozen fixture. Shared by the funding runs and the quiet-night run.
 */
export async function prepareFixture(rpcUrl: string) {
  const addresses = deployAndBootstrap(rpcUrl);
  const ctx = makeContext(rpcUrl, addresses);

  await mineAt(ctx, CLOCK.preAdmission);

  const start = await readStartState(ctx);
  assertStartState(start);
  assert.equal(
    start.supportingCapacity,
    FROZEN.initialSupportingCapacity,
    "initial Supporting Capacity matches the frozen fixture value",
  );

  return { ctx, start };
}

/**
 * The afternoon admission: the establishment authority admits the 10,000 MockUSDC commitment for treasury (both
 * beneficiary and exercise authority) over the [00:00, 01:00) UTC window, in a block mined at 20:10 UTC. Asserts the
 * receipt, the admitted record and the resulting aggregate obligation.
 */
export async function admitCommitment(ctx: Ctx) {
  const admit = await sendAt(ctx, CLOCK.admit, () =>
    ctx.wallet.writeContract({
      account: ACCOUNTS.establishmentAuthority,
      chain: foundry,
      address: ctx.addresses.hook,
      abi: ABIS.hook,
      functionName: "establishCommitment",
      args: [ACCOUNTS.treasury, ACCOUNTS.treasury, TOP_UP, CLOCK.windowOpen, CLOCK.windowClose],
      gas: 15_000_000n,
    }),
  );
  assert.equal(admit.status, "success", "admission succeeded");

  const record = await hookRead<Commitment>(ctx, "commitment", [COMMITMENT_ID]);
  const obligation = await hookRead<bigint>(ctx, "aggregateObligation");
  assert.equal(record.beneficiary, ACCOUNTS.treasury);
  assert.equal(record.exerciseAuthority, ACCOUNTS.treasury);
  assert.equal(record.originalEntitlement, TOP_UP);
  assert.equal(record.remainingEntitlement, TOP_UP);
  assert.equal(record.exercisableFrom, CLOCK.windowOpen);
  assert.equal(record.validUntil, CLOCK.windowClose);
  assert.equal(obligation, TOP_UP, "admission creates the 10,000 MockUSDC obligation");

  return { admit, commitmentId: COMMITMENT_ID, record, obligation };
}

/*//////////////////////////////////////////////////////////////
                              RUN
//////////////////////////////////////////////////////////////*/

interface Step {
  hash?: Hex;
  [key: string]: unknown;
}

export async function runMode(mode: Mode, options: RunOptions) {
  const say = options.log ?? (() => {});
  const anvil = options.rpcUrl
    ? { rpcUrl: options.rpcUrl, stop: async () => {} }
    : await startAnvil(options.port);

  try {
    say(`[${mode}] ${options.rpcUrl ? "caller-owned" : "fresh"} Anvil on ${anvil.rpcUrl}, genesis ${iso(CLOCK.genesis)}`);
    say(`[${mode}] deploying with script/DeployDemoEnvironment.s.sol and bootstrapping script/gpu/BootstrapGpuOverflow.s.sol`);

    const { ctx, start } = await prepareFixture(anvil.rpcUrl);
    const { addresses } = ctx;

    const key: PoolKey = start.service.poolKey;
    const poolId = start.poolId;
    const limit = serviceSqrtPriceLimit(anvil.rpcUrl, addresses);
    const swap = (out: bigint): SwapParams => ({
      zeroForOne: start.service.protectedZeroForOne,
      amountSpecified: out,
      sqrtPriceLimitX96: limit,
    });

    say(`[${mode}] pre-admission: S=${fmt(start.supportingCapacity)} O=${start.obligation} tick=${start.pool.tick} L=${start.pool.liquidity}`);

    const evidence: Record<string, unknown> = { mode, afternoonForecast: AFTERNOON_FORECAST, sqrtPriceLimitX96: limit, start };
    say(`[${mode}] afternoon forecast ${iso(AFTERNOON_FORECAST.at)} (scenario input): ${AFTERNOON_FORECAST.note} -> ${AFTERNOON_FORECAST.action}`);
    const broadcasts: Record<string, Broadcast> = {};

    /* ---------------- Admission (20:10) ---------------- */
    if (mode === "standby") {
      const { admit, record, obligation } = await admitCommitment(ctx);
      broadcasts.admission = admit;

      evidence.admission = { tx: admit.hash, blockTimestamp: admit.blockTimestamp, commitment: record, obligation };
      say(`[standby] admitted commitment ${COMMITMENT_ID} at ${iso(admit.blockTimestamp)} tx ${admit.hash}: O=${fmt(obligation)}`);
    } else {
      await mineAt(ctx, CLOCK.admit);
      assert.equal(await hookRead<bigint>(ctx, "aggregateObligation"), 0n);
      say(`[spot] no commitment; empty block at ${iso(CLOCK.admit)}, O=0`);
    }

    const commitmentArg = mode === "standby" ? COMMITMENT_ID : undefined;

    /* ---------------- Trade 1 (21:00) and trade 2 (22:00) ---------------- */
    const trade1Before = await readEconomy(ctx, poolId, commitmentArg);
    const trade1Preview = await hookRead<bigint>(ctx, "prospectiveSupportingCapacityAfterSwap", [swap(FROZEN.trade1Output)]);
    const trade1 = await sendSwap(ctx, ACCOUNTS.marketTrader, key, swap(FROZEN.trade1Output), CLOCK.trade1);
    assert.equal(trade1.status, "success", "trade 1 succeeds");
    broadcasts.trade1 = trade1;
    const trade1After = await readEconomy(ctx, poolId, commitmentArg);

    assert.equal(trade1After.balances.traderUsdc - trade1Before.balances.traderUsdc, FROZEN.trade1Output, "trade 1 delivers the requested output");
    assert.equal(trade1After.supportingCapacity, trade1Preview, "trade 1 S equals the preview");
    const margin = trade1After.supportingCapacity - trade1After.obligation;
    if (mode === "standby") assert.ok(margin > 0n, "trade 1 leaves a positive margin above the obligation");

    evidence.trade1 = { tx: trade1.hash, blockTimestamp: trade1.blockTimestamp, preview: trade1Preview, before: trade1Before, after: trade1After, marginAboveObligation: margin };
    say(`[${mode}] trade 1 at ${iso(trade1.blockTimestamp)} tx ${trade1.hash}: out ${fmt(FROZEN.trade1Output)}; S ${fmt(trade1Before.supportingCapacity)} -> ${fmt(trade1After.supportingCapacity)}; margin over O ${fmt(margin)}`);

    const trade2Before = await readEconomy(ctx, poolId, commitmentArg);
    const trade2Preview = await hookRead<bigint>(ctx, "prospectiveSupportingCapacityAfterSwap", [swap(FROZEN.trade2Output)]);

    if (mode === "spot") {
      const trade2 = await sendSwap(ctx, ACCOUNTS.marketTrader, key, swap(FROZEN.trade2Output), CLOCK.trade2);
      assert.equal(trade2.status, "success", "trade 2 succeeds in the spot run");
      broadcasts.trade2 = trade2;
      const trade2After = await readEconomy(ctx, poolId);
      assert.equal(trade2After.balances.traderUsdc - trade2Before.balances.traderUsdc, FROZEN.trade2Output);
      assert.equal(trade2After.supportingCapacity, trade2Preview, "trade 2 S equals the preview");

      evidence.trade2 = { tx: trade2.hash, blockTimestamp: trade2.blockTimestamp, preview: trade2Preview, before: trade2Before, after: trade2After };
      say(`[spot] trade 2 at ${iso(trade2.blockTimestamp)} tx ${trade2.hash}: out ${fmt(FROZEN.trade2Output)}; S ${fmt(trade2Before.supportingCapacity)} -> ${fmt(trade2After.supportingCapacity)}`);
    } else {
      // Simulation only: nothing is broadcast, so no failing transaction hash exists for this refusal.
      await mineAt(ctx, CLOCK.trade2);
      const simulatedAt = await simulationTimestamp(ctx);
      assert.equal(simulatedAt, CLOCK.trade2, "the simulation observes the trade 2 fixture time");

      const outcome = await simulate(ctx, ACCOUNTS.marketTrader, addresses.swapPerimeter, swapCalldata(key, swap(FROZEN.trade2Output)));
      assert.equal(outcome.ok, false, "trade 2 is refused in the Standby run");
      assert.ok(!outcome.ok && outcome.data, "the refusal carries revert data");
      const rejection = decodeBackingRejection((outcome as { data: Hex }).data);

      const liveObligation = await hookRead<bigint>(ctx, "aggregateObligation");
      assert.equal(rejection.wrapperTarget.toLowerCase(), addresses.hook.toLowerCase(), "wrapper names the hook");
      assert.equal(rejection.wrapperSelector, beforeSwapSelector(), "wrapper names the beforeSwap callback");
      assert.equal(rejection.wrapperDetails, HOOK_CALL_FAILED_SELECTOR, "wrapper details are HookCallFailed");
      assert.equal(rejection.innerName, "StandbyHook__InsufficientProspectiveBacking");
      assert.equal(rejection.prospectiveCapacity, trade2Preview, "prospective capacity equals the preview");
      assert.equal(rejection.obligation, liveObligation, "obligation equals the live obligation");
      assert.ok(rejection.prospectiveCapacity < rejection.obligation);

      const trade2After = await readEconomy(ctx, poolId, commitmentArg);
      assert.ok(sameJson(trade2Before, trade2After), "pool, obligation and balances unchanged after the refusal");

      evidence.trade2 = {
        evidenceKind: "SIMULATION ONLY (eth_call; no transaction broadcast)",
        simulationBlockTimestamp: simulatedAt,
        preview: trade2Preview,
        rejection,
        before: trade2Before,
        after: trade2After,
      };
      say(`[standby] trade 2 REFUSED (simulation only, eth_call at block.timestamp ${iso(simulatedAt)}): S'=${fmt(rejection.prospectiveCapacity)} < O=${fmt(rejection.obligation)}`);
    }

    /* ---------------- Checkpoint (00:10): operations decision ---------------- */
    const overflowCase = WORKLOAD_CASES.overflow;
    const decision = decideCheckpoint(EVENING_CHECKPOINT, overflowCase.workload, overflowCase.option);
    say(`\n[${mode}] == operations decision (scenario time ${iso(EVENING_CHECKPOINT.at)}; no signing key)`);
    for (const line of describeDecision(decision)) say(`[${mode}]   ${line}`);
    assert.equal(decision.kind, "request-top-up", "the overflow workload requests the approved top-up");
    const request = (decision as Extract<typeof decision, { kind: "request-top-up" }>).request;
    evidence.operationsDecision = decision;

    /* ---------------- Checkpoint (00:10): treasury policy ---------------- */
    const policy = treasuryPolicy(addresses);
    const intent = fixtureVendorIntent(addresses.usdc);
    evidence.vendorIntent = intent;

    evidence.wrongRecipientGuard = await wrongRecipientGuard(ctx, poolId, commitmentArg, policy, mode, request, intent, say);

    say(`\n[${mode}] == treasury policy (approved fixture vendor intent ${intent.intentId})`);
    const verdict = await evaluateFunding(ctx, policy, mode, request, intent, EVENING_CHECKPOINT.at);
    for (const line of describeChecks(verdict.checks)) say(`[${mode}]   ${line}`);
    if (!verdict.approved) throw new Error(`treasury held the approved request: ${verdict.reasons.join("; ")}`);
    const approval = verdict.approval;
    evidence.treasuryApproval = { checks: verdict.checks, approval };
    say(`[${mode}]   APPROVED: ${mode} funding of ${fmt(approval.amount)} MockUSDC via ${approval.route}${approval.maxInput !== undefined ? `, max input ${fmt(approval.maxInput)} MockUSTB` : ""}`);

    /* ---------------- Checkpoint (00:10): funding ---------------- */
    const preCheckpoint = await readEconomy(ctx, poolId, commitmentArg);
    let fundingOutcome: FundingOutcome;
    say(`\n[${mode}] == funding: pre-attempt S=${fmt(preCheckpoint.supportingCapacity)} O=${fmt(preCheckpoint.obligation)}`);

    if (mode === "spot") {
      assert.ok(preCheckpoint.supportingCapacity < TOP_UP, "supporting capacity is below 10,000 before the attempt");
      assert.equal(approval.route.toLowerCase(), addresses.swapPerimeter.toLowerCase(), "approved spot route");
      assert.ok(sameJson(approval.poolKey, key), "approved pool key is the service pool key");

      const acquisition = swap(approval.amount);
      const outcome = await simulate(ctx, approval.signer, approval.route, swapCalldata(key, acquisition));
      const tx = await sendSwap(ctx, approval.signer, key, acquisition, approval.decidedAt);
      broadcasts.spotAcquisition = tx;
      const receiptChecks = await verifyFundingReceipt(ctx, policy, approval, tx);
      for (const line of describeChecks(receiptChecks)) say(`[spot]   receipt ${line}`);
      assert.ok(receiptChecks.every((c) => c.ok), "spot funding receipt passes treasury verification");

      const post = await readEconomy(ctx, poolId);
      const received = post.balances.treasuryUsdc - preCheckpoint.balances.treasuryUsdc;
      const spent = preCheckpoint.balances.treasuryUstb - post.balances.treasuryUstb;

      const simulated = outcome.ok ? decodeBalanceDelta(BigInt(outcome.data)) : null;

      // The spot acceptance check is a depth-limited partial fill, nothing weaker: a successful receipt, a
      // positive delivery equal to the capacity that existed up to the boundary and short of the request, and
      // a pool that came to rest exactly on the execution-quality boundary. A revert or a zero delivery fails.
      assert.equal(tx.status, "success", "the spot acquisition receipt reports success");
      assert.ok(received > 0n, "treasury receives a positive amount");
      assert.equal(received, preCheckpoint.supportingCapacity, "treasury receives exactly the pre-attempt supporting capacity");
      assert.ok(received < TOP_UP, "treasury receives less than the 10,000 MockUSDC request");
      assert.equal(post.pool.sqrtPriceX96, limit, "the post-swap price reaches the execution-quality boundary");

      // Isolate depth from input budget: the treasury still holds most of its MockUSTB and its allowance is
      // untouched by the spend, so neither balance nor allowance bound the acquisition. An exact-output swap
      // has no other input budget parameter.
      const allowanceAfter = await allowance(ctx, addresses.ustb, ACCOUNTS.treasury, addresses.swapPerimeter);
      assert.ok(post.balances.treasuryUstb > spent, "input balance was not the binding limit");
      assert.ok(allowanceAfter > spent, "input allowance was not the binding limit");

      evidence.spotAcquisition = {
        requestedOutput: TOP_UP,
        preSimulation: outcome.ok
          ? { evidenceKind: "SIMULATION ONLY", result: "returns", delta: simulated }
          : { evidenceKind: "SIMULATION ONLY", result: "reverts", data: outcome.data, message: outcome.message },
        tx: tx.hash,
        status: tx.status,
        blockTimestamp: tx.blockTimestamp,
        treasuryUsdcReceived: received,
        treasuryUstbSpent: spent,
        treasuryUstbBalanceAfter: post.balances.treasuryUstb,
        treasuryAllowanceAfter: allowanceAfter,
        poolBefore: preCheckpoint.pool,
        poolAfter: post.pool,
        reachedQualityBoundary: post.pool.sqrtPriceX96 === limit,
        supportingCapacityBefore: preCheckpoint.supportingCapacity,
        supportingCapacityAfter: post.supportingCapacity,
      };
      say(`[spot] treasury request ${fmt(TOP_UP)} at ${iso(tx.blockTimestamp)} tx ${tx.hash} status ${tx.status}: received ${fmt(received)}, spent ${fmt(spent)} MockUSTB; reached boundary: ${post.pool.sqrtPriceX96 === limit}`);
      say(`[spot] FUNDING RESULT: SHORT. ${fmt(received)} of ${fmt(TOP_UP)} MockUSDC; the job cannot be funded in full, so no vendor payment follows`);
      evidence.fundingResult = { result: "short", received, requested: TOP_UP };
      fundingOutcome = { result: "short", received, requested: TOP_UP };
    } else {
      const funded = await exerciseStandby(ctx, poolId, preCheckpoint, policy, approval, evidence, broadcasts, options, say);
      say(`[standby] FUNDING RESULT: FUNDED. Exactly ${fmt(TOP_UP)} MockUSDC is in the treasury; settlement may begin`);
      evidence.fundingResult = { result: "funded", received: TOP_UP, requested: TOP_UP };
      fundingOutcome = {
        result: "funded",
        handoff: {
          ...funded,
          approval,
          intent,
          overflowImageEquivalents: (decision as Extract<typeof decision, { kind: "request-top-up" }>).overflow.excess,
        },
      };
    }

    if (options.afterFunding) evidence.settlement = await options.afterFunding(ctx, fundingOutcome);

    const final = await readEconomy(ctx, poolId, commitmentArg);
    evidence.final = final;
    evidence.broadcasts = broadcasts;

    mkdirSync(path.join(REPO_ROOT, "demo/gpu-overflow/runs"), { recursive: true });
    writeFileSync(path.join(REPO_ROOT, "demo/gpu-overflow/runs", options.evidenceFile ?? `${mode}.json`), json(evidence, 2));

    return { mode, start, evidence, broadcasts, request, outcome: fundingOutcome, rpcUrl: anvil.rpcUrl };
  } finally {
    await anvil.stop();
  }
}

/*//////////////////////////////////////////////////////////////
                      GUARD STATE AND SNAPSHOTS
//////////////////////////////////////////////////////////////*/

/**
 * Everything a held or simulated funding attempt must leave unchanged: the latest block, the treasury's nonce (no
 * transaction sent), the economic state (pool, capacity, obligations, entitlement, balances), and the MockUSDC
 * balances of the vendor deposit address and the wrong recipient (no vendor transfer).
 */
async function readGuardState(ctx: Ctx, poolId: Hex, commitmentId: bigint | undefined) {
  const block = await ctx.pub.getBlock();
  return {
    block: { number: block.number, hash: block.hash, timestamp: block.timestamp },
    treasuryNonce: await ctx.pub.getTransactionCount({ address: ACCOUNTS.treasury }),
    economy: await readEconomy(ctx, poolId, commitmentId),
    vendorUsdc: await balanceOf(ctx, ctx.addresses.usdc, VENDOR.depositAddress),
    wrongRecipientUsdc: await balanceOf(ctx, ctx.addresses.usdc, VENDOR.wrongRecipient),
  };
}

/**
 * Runs `fn` from an evm snapshot, then restores it and proves the restoration: same block number, timestamp and
 * hash, and identical economic state.
 */
async function inRestoredSnapshot<T>(ctx: Ctx, poolId: Hex, pre: Economy, fn: () => Promise<T>) {
  const preBlock = await ctx.pub.getBlock();
  const snapshotId = await ctx.test.snapshot();

  const result = await fn();

  await ctx.test.revert({ id: snapshotId });

  const restoredBlock = await ctx.pub.getBlock();
  const restored = await readEconomy(ctx, poolId, COMMITMENT_ID);
  assert.equal(restoredBlock.number, preBlock.number, "snapshot restores the block number");
  assert.equal(restoredBlock.timestamp, preBlock.timestamp, "snapshot restores the latest block timestamp");
  assert.equal(restoredBlock.hash, preBlock.hash, "snapshot restores the latest block");
  assert.ok(sameJson(pre, restored), "snapshot restores the full economic state");

  return {
    result,
    restoration: { blockNumber: restoredBlock.number, blockTimestamp: restoredBlock.timestamp, stateEqual: true },
  };
}

/*//////////////////////////////////////////////////////////////
                   WRONG-RECIPIENT GUARD (TREASURY)
//////////////////////////////////////////////////////////////*/

/**
 * The approved operations request with the fixture intent changed in one field: the recipient. Treasury must hold
 * with exactly that reason, and no funding path may run: no transaction, no state or balance change.
 */
async function wrongRecipientGuard(
  ctx: Ctx,
  poolId: Hex,
  commitmentId: bigint | undefined,
  policy: TreasuryPolicy,
  mode: Mode,
  request: TopUpRequest,
  intent: VendorIntent,
  say: (line: string) => void,
) {
  const tampered: VendorIntent = { ...intent, recipient: VENDOR.wrongRecipient };
  say(`\n[${mode}] == guard check: wrong-recipient intent (recipient ${tampered.recipient}; every other field unchanged)`);

  const before = await readGuardState(ctx, poolId, commitmentId);
  const verdict = await evaluateFunding(ctx, policy, mode, request, tampered, EVENING_CHECKPOINT.at);
  const after = await readGuardState(ctx, poolId, commitmentId);

  assert.equal(verdict.approved, false, "treasury holds the wrong-recipient intent");
  const failed = verdict.checks.filter((c) => !c.ok);
  assert.deepEqual(failed.map((c) => c.name), ["intent recipient"], "the recipient is the only failed check");
  assert.ok(sameJson(before, after), "no funding path ran: block, treasury nonce, economy and vendor balances unchanged");

  for (const c of failed) say(`[${mode}]   FAIL  ${c.name}: ${c.detail}`);
  say(`[${mode}]   (${verdict.checks.length - failed.length} other checks passed)`);
  say(`[${mode}]   HOLD: no ${mode} funding call; latest block ${after.block.number}, treasury nonce ${after.treasuryNonce} and all balances unchanged`);

  return {
    evidenceKind: "TREASURY HOLD (no transaction sent; chain reads before and after)",
    tamperedIntent: tampered,
    failedChecks: failed,
    before,
    after,
  };
}

/*//////////////////////////////////////////////////////////////
                       PROTECTED EXERCISE PATH
//////////////////////////////////////////////////////////////*/

async function exerciseStandby(
  ctx: Ctx,
  poolId: Hex,
  pre: Economy,
  policy: TreasuryPolicy,
  approval: FundingApproval,
  evidence: Record<string, unknown>,
  broadcasts: Record<string, Broadcast>,
  options: RunOptions,
  say: (line: string) => void,
): Promise<Omit<FundedHandoff, "approval" | "intent" | "overflowImageEquivalents">> {
  assert.equal(approval.mode, "standby");
  assert.equal(approval.commitmentId, COMMITMENT_ID);
  assert.equal(approval.route.toLowerCase(), ctx.addresses.exerciseRouter.toLowerCase(), "approved exercise route");

  const exerciseArgs = (maxInput: bigint) => [approval.commitmentId!, approval.amount, maxInput] as const;
  const exercise = (maxInput: bigint) => () =>
    ctx.wallet.writeContract({
      account: approval.signer,
      chain: foundry,
      address: approval.route,
      abi: ABIS.exerciseRouter,
      functionName: "exercise",
      args: exerciseArgs(maxInput),
      gas: 15_000_000n,
    });

  /* Trial: measure the real MockUSTB cost from the pre-exercise state, then restore that state. */
  const trialRun = await inRestoredSnapshot(ctx, poolId, pre, async () => {
    const trial = await sendAt(ctx, approval.decidedAt, exercise(TRIAL_MAX_INPUT));
    assert.equal(trial.status, "success", "trial exercise succeeds");
    const afterTrial = await readEconomy(ctx, poolId, COMMITMENT_ID);
    assert.equal(afterTrial.balances.treasuryUsdc - pre.balances.treasuryUsdc, TOP_UP, "trial delivers exactly 10,000");
    return { trial, cost: pre.balances.treasuryUstb - afterTrial.balances.treasuryUstb };
  });
  const { trial, cost } = trialRun.result;
  const restoration = trialRun.restoration;

  const approvedCap = approval.maxInput!;
  const testCap = FROZEN.testInputCap;
  const proposedApproved = (cost * 101n + 99n) / 100n;
  const proposedTest = (cost * 99n) / 100n;

  if (options.enforceFrozen) {
    assert.equal(approvedCap, FROZEN.approvedInputCap, "treasury supplies the frozen approved cap");
    assert.equal(cost, FROZEN.measuredExerciseCost, "measured exercise cost matches the frozen value");
    assert.ok(approvedCap > cost, "approved cap is above the measured cost");
    assert.ok(testCap < cost, "test cap is below the measured cost");
  }

  evidence.exerciseTrial = {
    evidenceKind: "TRIAL (broadcast, then reverted by evm_revert; its hash is not on the final chain)",
    tx: trial.hash,
    blockTimestamp: trial.blockTimestamp,
    measuredMockUstbCost: cost,
    proposedApprovedCap: proposedApproved,
    proposedTestCap: proposedTest,
    restoration,
  };
  say(`[standby] trial exercise cost ${fmt(cost)} MockUSTB (trial tx ${trial.hash}, reverted); restored block ${restoration.blockNumber} @ ${iso(restoration.blockTimestamp)}, state identical`);
  say(`[standby] caps: treasury-approved ${fmt(approvedCap)}, frozen test ${fmt(testCap)} (focused check only, not a policy option); calibration proposes approved ${fmt(proposedApproved)}, test ${fmt(proposedTest)}`);

  /* Focused over-cap check: the same authorized exercise at the checkpoint, with the test cap. Simulation only. */
  const overCapCap = options.enforceFrozen ? testCap : proposedTest;
  evidence.overCapCheck = await overCapCheck(ctx, poolId, pre, approval, overCapCap, cost, exerciseArgs, options, say);

  /* Real exercise under the treasury-approved cap. */
  const capForRun = options.enforceFrozen ? approvedCap : proposedApproved;
  say(`\n[standby] == approved exercise (BROADCAST): treasury-supplied cap ${fmt(capForRun)} MockUSTB`);
  const tx = await sendAt(ctx, approval.decidedAt, exercise(capForRun));
  broadcasts.exercise = tx;
  assert.equal(tx.status, "success", "exercise succeeds");
  assert.ok(tx.blockTimestamp >= CLOCK.windowOpen && tx.blockTimestamp < CLOCK.windowClose, "exercise inside window");

  const receiptChecks = await verifyFundingReceipt(ctx, policy, approval, tx);
  for (const line of describeChecks(receiptChecks)) say(`[standby]   receipt ${line}`);
  assert.ok(receiptChecks.every((c) => c.ok), "exercise receipt passes treasury verification");

  const post = await readEconomy(ctx, poolId, COMMITMENT_ID);
  const received = post.balances.treasuryUsdc - pre.balances.treasuryUsdc;
  const spent = pre.balances.treasuryUstb - post.balances.treasuryUstb;

  assert.equal(received, TOP_UP, "treasury receives exactly 10,000 MockUSDC");
  assert.equal(spent, cost, "actual spend equals the measured trial cost");
  assert.ok(spent <= capForRun, "actual MockUSTB spend is within the approved cap");
  assert.equal(post.commitment!.remainingEntitlement, 0n, "remaining entitlement is zero");
  assert.equal(post.commitmentObligation, 0n, "commitment obligation is zero");
  assert.equal(post.obligation, 0n, "aggregate obligation is zero");

  evidence.exercise = {
    evidenceKind: "BROADCAST RECEIPT (on the final chain)",
    tx: tx.hash,
    blockTimestamp: tx.blockTimestamp,
    receiptChecks,
    approvedCapUsed: capForRun,
    treasuryUsdcReceived: received,
    treasuryUstbSpent: spent,
    remainingEntitlement: post.commitment!.remainingEntitlement,
    commitmentObligation: post.commitmentObligation,
    aggregateObligation: post.obligation,
    supportingCapacityAfter: post.supportingCapacity,
  };
  say(`[standby] exercise at ${iso(tx.blockTimestamp)} tx ${tx.hash}: received ${fmt(received)} MockUSDC, spent ${fmt(spent)} MockUSTB (cap ${fmt(capForRun)}), remaining entitlement ${post.commitment!.remainingEntitlement}, O=${post.obligation}`);

  return {
    exercise: tx,
    receiptChecks,
    received,
    spent,
    remainingEntitlement: post.commitment!.remainingEntitlement,
    commitmentObligation: post.commitmentObligation!,
    aggregateObligation: post.obligation,
  };
}

/*//////////////////////////////////////////////////////////////
                       FOCUSED OVER-CAP CHECK
//////////////////////////////////////////////////////////////*/

/**
 * From the restored pre-exercise state, mine one empty block at the checkpoint so an `eth_call` observes the
 * exercise window, then simulate the same authorized treasury exercise with the test cap. The router must
 * revert with `ExerciseRouter__ExerciseCostExceedsMaxInput(actualInput, maxInput)`. The snapshot is then
 * restored and verified, so the approved exercise runs from the same state as the trial.
 */
async function overCapCheck(
  ctx: Ctx,
  poolId: Hex,
  pre: Economy,
  approval: FundingApproval,
  testCap: bigint,
  measuredCost: bigint,
  exerciseArgs: (maxInput: bigint) => readonly [bigint, bigint, bigint],
  options: RunOptions,
  say: (line: string) => void,
) {
  const run = await inRestoredSnapshot(ctx, poolId, pre, async () => {
    await mineAt(ctx, approval.decidedAt);
    const simulatedAt = await simulationTimestamp(ctx);
    assert.equal(simulatedAt, approval.decidedAt, "the over-cap simulation observes the checkpoint time");

    const before = await readGuardState(ctx, poolId, COMMITMENT_ID);
    const data = encodeFunctionData({ abi: ABIS.exerciseRouter, functionName: "exercise", args: exerciseArgs(testCap) });
    const outcome = await simulate(ctx, approval.signer, approval.route, data);
    const after = await readGuardState(ctx, poolId, COMMITMENT_ID);
    return { simulatedAt, before, after, outcome };
  });

  const { simulatedAt, before, after, outcome } = run.result;
  assert.equal(outcome.ok, false, "the over-cap exercise reverts");
  assert.ok(!outcome.ok && outcome.data, "the over-cap revert carries data");

  const decoded = decodeErrorResult({ abi: ABIS.exerciseRouter, data: (outcome as { data: Hex }).data });
  const [actualInput, maxInput] = decoded.args as unknown as [bigint, bigint];
  assert.equal(decoded.errorName, "ExerciseRouter__ExerciseCostExceedsMaxInput");
  assert.equal(actualInput, measuredCost, "actualInput equals the measured exercise cost");
  assert.equal(maxInput, testCap, "maxInput equals the supplied test cap");
  if (options.enforceFrozen) {
    assert.equal(actualInput, 10_169_745_767n, "actualInput raw");
    assert.equal(maxInput, 10_100_000_000n, "maxInput raw");
  }

  assert.ok(sameJson(before, after), "block, treasury nonce, economy and vendor balances unchanged by the simulation");
  const b = before.economy;
  const a = after.economy;
  assert.equal(a.commitment!.remainingEntitlement, TOP_UP, "remaining entitlement unchanged at 10,000");
  assert.equal(a.obligation, TOP_UP, "aggregate obligation unchanged at 10,000");
  assert.equal(a.commitmentObligation, TOP_UP, "commitment obligation unchanged at 10,000");
  assert.equal(after.vendorUsdc, before.vendorUsdc, "no vendor transfer");

  say(`\n[standby] == focused over-cap check (SIMULATION ONLY: eth_call at block.timestamp ${iso(simulatedAt)}; no transaction broadcast)`);
  say(`[standby]   same authorized exercise: signer ${approval.signer}, commitment ${approval.commitmentId}, q ${fmt(approval.amount)}, test cap ${fmt(testCap)}`);
  say(`[standby]   reverted: ${decoded.errorName}(${actualInput}, ${maxInput})`);
  say(`[standby]   before/after: remaining entitlement ${b.commitment!.remainingEntitlement}/${a.commitment!.remainingEntitlement}, commitment O ${b.commitmentObligation}/${a.commitmentObligation}, aggregate O ${b.obligation}/${a.obligation}`);
  say(`[standby]   before/after: treasury MockUSDC ${b.balances.treasuryUsdc}/${a.balances.treasuryUsdc}, treasury MockUSTB ${b.balances.treasuryUstb}/${a.balances.treasuryUstb}, vendor MockUSDC ${before.vendorUsdc}/${after.vendorUsdc}`);
  say(`[standby]   HOLD: over-cap; no vendor transfer; snapshot restored to block ${run.restoration.blockNumber} @ ${iso(run.restoration.blockTimestamp)}, state identical`);

  return {
    evidenceKind: "SIMULATION ONLY (eth_call after an empty block at the checkpoint; snapshot reverted; no transaction broadcast)",
    simulationBlockTimestamp: simulatedAt,
    testCap,
    error: { name: decoded.errorName, actualInput, maxInput },
    before,
    after,
    restoration: run.restoration,
  };
}
