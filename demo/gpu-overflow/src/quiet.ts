// Quiet night (R7): the afternoon commitment is admitted, the 00:10 UTC operations decision stays internal, and the
// unused commitment expires at exactly `validUntil`. No market trades, no treasury request, no funding path, no
// settlement. Everything below is read back from the hook, the tokens and the blocks of one fresh Anvil chain.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { decodeErrorResult, encodeFunctionData, getAbiItem, type Address, type Hex } from "viem";

import {
  ABIS,
  REPO_ROOT,
  json,
  mineAt,
  simulate,
  simulationTimestamp,
  startAnvil,
  type Commitment,
  type Ctx,
  type Service,
} from "./chain.ts";
import { freshStateDir, stateDirFor } from "./cases.ts";
import { ACCOUNTS, CLOCK, EVENING_CHECKPOINT, FROZEN, JOB, TOP_UP, VENDOR, WORKLOAD_CASES } from "./fixture.ts";
import { dispatchCount, jobPath } from "./jobstore.ts";
import { decideCheckpoint, describeDecision, iso } from "./operations.ts";
import { admitCommitment, fmt, prepareFixture } from "./run.ts";
import { ERC20 } from "./settlement.ts";

const TRANSFER_EVENT = getAbiItem({ abi: ERC20, name: "Transfer" });

/** `2026-12-04T01:00:00Z (8:00 PM ET)`. Display only. */
const et = (seconds: bigint) =>
  `${iso(seconds)} (${new Date(Number(seconds) * 1000).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET)`;

/** Hook and token reads pinned to one block. */
function readsAt(ctx: Ctx, blockNumber: bigint) {
  const hook = <T,>(functionName: string, args: unknown[] = []) =>
    ctx.pub.readContract({ address: ctx.addresses.hook, abi: ABIS.hook, functionName, args, blockNumber }) as Promise<T>;
  const balance = (token: Address, account: Address) =>
    ctx.pub.readContract({ address: token, abi: ABIS.token, functionName: "balanceOf", args: [account], blockNumber }) as Promise<bigint>;

  return {
    async obligations(commitmentId: bigint) {
      return {
        commitmentObligation: await hook<bigint>("commitmentObligation", [commitmentId]),
        aggregateObligation: await hook<bigint>("aggregateObligation"),
        commitment: await hook<Commitment>("commitment", [commitmentId]),
      };
    },
    async balances() {
      const { ustb, usdc } = ctx.addresses;
      return {
        treasuryUstb: await balance(ustb, ACCOUNTS.treasury),
        treasuryUsdc: await balance(usdc, ACCOUNTS.treasury),
        vendorUsdc: await balance(usdc, VENDOR.depositAddress),
      };
    },
  };
}

/**
 * Every transaction and MockUSDC transfer in blocks (`afterBlock`, `toBlock`], classified. Workflow activity is
 * counted from these, not assumed.
 */
async function activitySince(ctx: Ctx, afterBlock: bigint, toBlock: bigint) {
  const { exerciseRouter, swapPerimeter, usdc } = ctx.addresses;
  const lower = (a: Address | null | undefined) => (a ?? "").toLowerCase();

  const txs: { hash: Hex; from: Address; to: Address | null; block: bigint }[] = [];
  for (let n = afterBlock + 1n; n <= toBlock; n++) {
    const block = await ctx.pub.getBlock({ blockNumber: n, includeTransactions: true });
    for (const tx of block.transactions) txs.push({ hash: tx.hash, from: tx.from, to: tx.to, block: n });
  }

  const transfers = await ctx.pub.getLogs({ address: usdc, event: TRANSFER_EVENT, fromBlock: afterBlock + 1n, toBlock });

  return {
    blocks: { from: afterBlock + 1n, to: toBlock },
    transactions: txs,
    fundingAcquisitions: txs.filter((t) => lower(t.from) === lower(ACCOUNTS.treasury) && lower(t.to) === lower(swapPerimeter)).length,
    exerciseTransactions: txs.filter((t) => lower(t.to) === lower(exerciseRouter)).length,
    treasuryTransactions: txs.filter((t) => lower(t.from) === lower(ACCOUNTS.treasury)).length,
    deliveredToTreasury: transfers.filter((l) => lower(l.args.to) === lower(ACCOUNTS.treasury)).reduce((s, l) => s + (l.args.value ?? 0n), 0n),
    vendorPayments: transfers.filter((l) => lower(l.args.to) === lower(VENDOR.depositAddress)).length,
    mockUsdcTransferLogs: transfers.length,
  };
}

export async function runQuietNight(options: { port: number; log: (line: string) => void }) {
  const say = options.log;
  const anvil = await startAnvil(options.port);
  const evidence: Record<string, unknown> = { mode: "quiet-night" };

  try {
    say(`[quiet] fresh Anvil on ${anvil.rpcUrl}, genesis ${iso(CLOCK.genesis)}; deploy + GPU bootstrap (no market trades in this run)`);
    const { ctx, start } = await prepareFixture(anvil.rpcUrl);
    const setupBlock = start.block.number;
    const stateDir = freshStateDir(stateDirFor("quiet-night"));
    evidence.fixture = { chainId: start.chainId, addresses: ctx.addresses, setupBlock, setupTimestamp: start.block.timestamp };

    /* ---------------- 1. Admission (20:10 UTC, 3:10 p.m. ET) ---------------- */
    const { admit, commitmentId, record } = await admitCommitment(ctx);
    assert.equal(admit.blockTimestamp, CLOCK.admit, "admission mined at 20:10 UTC");
    const atAdmit = readsAt(ctx, admit.blockNumber);
    const admitted = await atAdmit.obligations(commitmentId);
    const baseline = await atAdmit.balances();

    assert.equal(record.beneficiary, ACCOUNTS.treasury, "treasury is the beneficiary");
    assert.equal(record.exerciseAuthority, ACCOUNTS.treasury, "treasury is the exercise authority");
    assert.equal(admitted.commitment.originalEntitlement, TOP_UP, "original entitlement 10,000");
    assert.equal(admitted.commitment.remainingEntitlement, TOP_UP, "remaining entitlement 10,000");
    assert.equal(admitted.commitmentObligation, TOP_UP, "commitment obligation 10,000");
    assert.equal(admitted.aggregateObligation, TOP_UP, "aggregate obligation 10,000");

    evidence.admission = {
      evidenceKind: "BROADCAST RECEIPT (workflow transaction)",
      tx: admit.hash,
      status: admit.status,
      blockNumber: admit.blockNumber,
      blockTimestamp: admit.blockTimestamp,
      commitmentId,
      record,
      commitmentObligation: admitted.commitmentObligation,
      aggregateObligation: admitted.aggregateObligation,
      postAdmissionBaseline: baseline,
    };
    say(`\n[quiet] 1. ADMIT   ${et(admit.blockTimestamp)} block ${admit.blockNumber} tx ${admit.hash} (${admit.status})`);
    say(`[quiet]    commitment ${commitmentId}: beneficiary = exercise authority = treasury ${record.exerciseAuthority}`);
    say(`[quiet]    window [${et(record.exercisableFrom)}, ${et(record.validUntil)})`);
    say(`[quiet]    entitlement original ${fmt(record.originalEntitlement)} remaining ${fmt(record.remainingEntitlement)}; O(commitment) ${fmt(admitted.commitmentObligation)} O(aggregate) ${fmt(admitted.aggregateObligation)}`);
    say(`[quiet]    baseline: treasury MockUSTB ${fmt(baseline.treasuryUstb)}, MockUSDC ${fmt(baseline.treasuryUsdc)}; vendor MockUSDC ${fmt(baseline.vendorUsdc)}`);

    /* ---------------- 2. Checkpoint decision (00:10 UTC, 7:10 p.m. ET) ---------------- */
    await mineAt(ctx, CLOCK.checkpoint);
    const checkpointBlock = await ctx.pub.getBlock();
    assert.equal(checkpointBlock.timestamp, EVENING_CHECKPOINT.at, "chain at the fixture checkpoint");
    const lighter = WORKLOAD_CASES.lighter;
    const decision = decideCheckpoint(EVENING_CHECKPOINT, lighter.workload, lighter.option);

    say(`\n[quiet] 2. DECIDE  ${et(checkpointBlock.timestamp)} block ${checkpointBlock.number} (empty; operations decision, lighter workload, no signing key)`);
    for (const line of describeDecision(decision)) say(`[quiet]    ${line}`);

    assert.equal(decision.kind, "stay-internal", "the lighter workload stays internal");
    assert.ok(!("request" in decision), "no top-up request emitted");
    assert.equal(iso(decision.estimate.internalOnlyCompletion), lighter.expect.internalOnlyCompletion, "internal completion 10:15 UTC (5:15 a.m. ET)");
    assert.equal(decision.checkpoint.deliveryDeadline, CLOCK.deliveryDeadline, "deadline 11:00 UTC (6:00 a.m. ET)");
    assert.ok(decision.estimate.internalOnlyCompletion <= decision.checkpoint.deliveryDeadline, "internal completion meets the deadline");

    const atCheckpoint = await readsAt(ctx, checkpointBlock.number).obligations(commitmentId);
    assert.equal(atCheckpoint.commitmentObligation, TOP_UP, "commitment obligation still 10,000 at the checkpoint");
    assert.equal(atCheckpoint.aggregateObligation, TOP_UP, "aggregate obligation still 10,000 at the checkpoint");
    say(`[quiet]    O(commitment) ${fmt(atCheckpoint.commitmentObligation)} O(aggregate) ${fmt(atCheckpoint.aggregateObligation)}; no request, so treasury, funding and settlement are not entered`);

    evidence.checkpoint = {
      blockNumber: checkpointBlock.number,
      blockTimestamp: checkpointBlock.timestamp,
      decision,
      commitmentObligation: atCheckpoint.commitmentObligation,
      aggregateObligation: atCheckpoint.aggregateObligation,
      workflowPath: { topUpRequested: false, treasuryInvoked: false, fundingPath: "none", settlementEntered: false },
    };

    /* ---------------- 3. Expiry boundary (01:00 UTC, 8:00 p.m. ET) ---------------- */
    await mineAt(ctx, record.validUntil);
    const expiryBlock = await ctx.pub.getBlock();
    assert.equal(expiryBlock.timestamp, record.validUntil, "expiry block timestamp equals validUntil");
    assert.equal(expiryBlock.transactions.length, 0, "the expiry block is empty: no finalization transaction");
    const simulatedAt = await simulationTimestamp(ctx, expiryBlock.number);
    assert.equal(simulatedAt, record.validUntil, "the pinned eth_call observes block.timestamp == validUntil");

    const service = (await ctx.pub.readContract({
      address: ctx.addresses.hook,
      abi: ABIS.hook,
      functionName: "protectedExecutionService",
      blockNumber: expiryBlock.number,
    })) as Service;
    assert.equal(service.exerciseRouter.toLowerCase(), ctx.addresses.exerciseRouter.toLowerCase(), "configured exercise router");

    const quantity = record.remainingEntitlement;
    const cap = FROZEN.approvedInputCap;
    const calldata = encodeFunctionData({ abi: ABIS.exerciseRouter, functionName: "exercise", args: [commitmentId, quantity, cap] });
    const outcome = await simulate(ctx, record.exerciseAuthority, service.exerciseRouter, calldata, expiryBlock.number);

    if (outcome.ok || !outcome.data) {
      throw new Error(
        `DISCREPANCY at block ${expiryBlock.number} (timestamp ${expiryBlock.timestamp}): expected StandbyHook__CommitmentNotValid, observed ${outcome.ok ? `success, return data ${outcome.data}` : `revert without data: ${outcome.message}`}`,
      );
    }
    let decoded: { errorName: string; args: readonly unknown[] | undefined };
    try {
      decoded = decodeErrorResult({ abi: ABIS.hook, data: outcome.data });
    } catch {
      throw new Error(`DISCREPANCY at block ${expiryBlock.number}: revert data ${outcome.data} does not decode with the hook ABI`);
    }
    const [errId, errValidUntil, errTimestamp] = decoded.args as unknown as [bigint, bigint, bigint];
    assert.equal(decoded.errorName, "StandbyHook__CommitmentNotValid", `revert at block ${expiryBlock.number}: data ${outcome.data}`);
    assert.equal(errId, commitmentId, "error commitmentId");
    assert.equal(errValidUntil, record.validUntil, "error validUntil");
    assert.equal(errTimestamp, record.validUntil, "error timestamp equals validUntil");

    evidence.expiryDiagnostic = {
      evidenceKind: "DIAGNOSTIC SIMULATION ONLY (eth_call pinned to the expiry block; not workflow activity; nothing broadcast)",
      blockNumber: expiryBlock.number,
      blockHash: expiryBlock.hash,
      blockTimestamp: expiryBlock.timestamp,
      blockTransactionCount: expiryBlock.transactions.length,
      simulationBlockTimestamp: simulatedAt,
      call: { from: record.exerciseAuthority, to: service.exerciseRouter, commitmentId, quantity, maxInput: cap },
      revertData: outcome.data,
      error: { name: decoded.errorName, commitmentId: errId, validUntil: errValidUntil, timestamp: errTimestamp },
    };
    say(`\n[quiet] 3. EXPIRY  ${et(expiryBlock.timestamp)} block ${expiryBlock.number} (empty; timestamp == validUntil ${record.validUntil})`);
    say(`[quiet]    DIAGNOSTIC SIMULATION (eth_call at block ${expiryBlock.number}; not workflow activity): treasury -> ExerciseRouter.exercise(${commitmentId}, ${quantity}, ${cap})`);
    say(`[quiet]    reverted: ${decoded.errorName}(${errId}, ${errValidUntil}, ${errTimestamp})`);

    /* ---------------- 4. Release and retained entitlement at the expiry block ---------------- */
    const atExpiry = readsAt(ctx, expiryBlock.number);
    const expired = await atExpiry.obligations(commitmentId);
    const balances = await atExpiry.balances();
    assert.equal(expired.commitmentObligation, 0n, "commitment obligation released at validUntil");
    assert.equal(expired.aggregateObligation, 0n, "aggregate obligation released at validUntil");
    assert.equal(expired.commitment.remainingEntitlement, TOP_UP, "remaining entitlement retained at 10,000");
    assert.equal(expired.commitment.originalEntitlement, TOP_UP, "original entitlement unchanged");
    assert.deepEqual(balances, baseline, "treasury and vendor balances equal the post-admission baseline");

    const activity = await activitySince(ctx, setupBlock, expiryBlock.number);
    const dispatches = dispatchCount(stateDir, JOB.jobId);
    const fundedCheckpoint = existsSync(jobPath(stateDir, JOB.jobId));
    assert.equal(activity.transactions.length, 1, "exactly one transaction after fixture setup");
    assert.equal(activity.transactions[0].hash, admit.hash, "that transaction is the admission");
    assert.equal(activity.fundingAcquisitions, 0, "zero treasury funding acquisitions");
    assert.equal(activity.exerciseTransactions, 0, "zero exercise transactions");
    assert.equal(activity.treasuryTransactions, 0, "treasury sent nothing");
    assert.equal(activity.deliveredToTreasury, 0n, "zero delivered output");
    assert.equal(activity.vendorPayments, 0, "zero vendor payments");
    assert.equal(fundedCheckpoint, false, "no funded checkpoint, so settlement cannot run");
    assert.equal(dispatches, 0, "zero dispatches");

    evidence.release = {
      blockNumber: expiryBlock.number,
      blockTimestamp: expiryBlock.timestamp,
      before: { atBlock: checkpointBlock.number, commitmentObligation: atCheckpoint.commitmentObligation, aggregateObligation: atCheckpoint.aggregateObligation, remainingEntitlement: atCheckpoint.commitment.remainingEntitlement },
      after: { atBlock: expiryBlock.number, commitmentObligation: expired.commitmentObligation, aggregateObligation: expired.aggregateObligation, remainingEntitlement: expired.commitment.remainingEntitlement },
      balancesAtExpiry: balances,
      postAdmissionBaseline: baseline,
    };
    evidence.activity = {
      evidenceKind: "CHAIN (every block after fixture setup through the expiry block) + local dispatch ledger",
      ...activity,
      fundedCheckpointWritten: fundedCheckpoint,
      dispatches,
    };

    say(`\n[quiet] 4. RELEASE at block ${expiryBlock.number}: O(commitment) ${fmt(atCheckpoint.commitmentObligation)} -> ${fmt(expired.commitmentObligation)}; O(aggregate) ${fmt(atCheckpoint.aggregateObligation)} -> ${fmt(expired.aggregateObligation)}`);
    say(`[quiet]    remaining entitlement ${fmt(expired.commitment.remainingEntitlement)} (unfulfilled, retained; no longer exercisable)`);
    say(`[quiet]    balances = baseline: treasury MockUSTB ${fmt(balances.treasuryUstb)}, MockUSDC ${fmt(balances.treasuryUsdc)}; vendor MockUSDC ${fmt(balances.vendorUsdc)}`);
    say(`[quiet]    CHAIN blocks ${activity.blocks.from}..${activity.blocks.to}: ${activity.transactions.length} tx (admission ${admit.hash}); funding acquisitions ${activity.fundingAcquisitions}, exercise txs ${activity.exerciseTransactions}, treasury txs ${activity.treasuryTransactions}, delivered ${activity.deliveredToTreasury}, vendor payments ${activity.vendorPayments}`);
    say(`[quiet]    SIMULATED ledger: funded checkpoint ${fundedCheckpoint ? "present" : "absent"}, dispatches ${dispatches}`);
    say(`[quiet] QUIET NIGHT PASS: the unused commitment expired at ${et(record.validUntil)} with no transaction; backing obligation released`);

    mkdirSync(path.join(REPO_ROOT, "demo/gpu-overflow/runs"), { recursive: true });
    writeFileSync(path.join(REPO_ROOT, "demo/gpu-overflow/runs/quiet-night.json"), json(evidence, 2));
    return evidence;
  } finally {
    await anvil.stop();
  }
}
