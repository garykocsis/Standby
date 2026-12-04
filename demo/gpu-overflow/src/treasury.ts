// Treasury executor (R4): application policy between an operations request and either funding path.
//
// Treasury is the only component that authorizes a funding attempt. It checks the request against policy, the
// vendor intent against the approved intent, and the live chain against its configured deployment. A funding
// path takes a `FundingApproval`, which only `evaluateFunding` returns. The chain stays the authority: the hook
// enforces backing, exercise authority and the window, and the router enforces the cap this policy supplies.
//
// The over-cap test cap is deliberately absent. It is a focused verification input, not a policy option.

import type { Address, Hex } from "viem";

import { ABIS, hookRead, poolIdOf, type Addresses, type Broadcast, type Commitment, type Ctx, type PoolKey, type Service } from "./chain.ts";
import { ACCOUNTS, CLOCK, FROZEN, JOB, TOP_UP, VENDOR, VENDOR_INTENT_ID, type VendorIntent } from "./fixture.ts";
import { iso, type TopUpRequest } from "./operations.ts";

export type FundingMode = "spot" | "standby";

/** Mirrors StandbyFixtureConfig.LP_FEE and TICK_SPACING; the GPU fixture keeps the canonical pool topology. */
const POOL_FEE = 500;
const POOL_TICK_SPACING = 10;

export interface TreasuryPolicy {
  chainId: number;
  jobId: string;
  planId: string;
  topUp: bigint;
  signer: Address;
  hook: Address;
  poolKey: PoolKey;
  protectedZeroForOne: boolean;
  routes: { spot: Address; standby: Address };
  approvedIntent: VendorIntent;
  deliveryDeadline: bigint;
  standby: {
    commitmentId: bigint;
    exercisableFrom: bigint;
    validUntil: bigint;
    /** The frozen approved MockUSTB input cap supplied to ExerciseRouter.exercise. */
    maxInput: bigint;
  };
}

/** The treasury policy, bound to the deployment the run configured. */
export function treasuryPolicy(addresses: Addresses): TreasuryPolicy {
  return {
    chainId: 31337,
    jobId: JOB.jobId,
    planId: JOB.planId,
    topUp: TOP_UP,
    signer: ACCOUNTS.treasury,
    hook: addresses.hook,
    poolKey: {
      currency0: addresses.ustb,
      currency1: addresses.usdc,
      fee: POOL_FEE,
      tickSpacing: POOL_TICK_SPACING,
      hooks: addresses.hook,
    },
    protectedZeroForOne: true,
    routes: { spot: addresses.swapPerimeter, standby: addresses.exerciseRouter },
    approvedIntent: {
      intentId: VENDOR_INTENT_ID,
      jobId: JOB.jobId,
      vendorId: VENDOR.vendorId,
      chainId: 31337,
      token: addresses.usdc,
      recipient: VENDOR.depositAddress,
      amount: TOP_UP,
    },
    deliveryDeadline: CLOCK.deliveryDeadline,
    standby: {
      commitmentId: 1n,
      exercisableFrom: CLOCK.windowOpen,
      validUntil: CLOCK.windowClose,
      maxInput: FROZEN.approvedInputCap,
    },
  };
}

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

declare const approvalBrand: unique symbol;

export interface FundingApproval {
  readonly [approvalBrand]: true;
  mode: FundingMode;
  jobId: string;
  intentId: string;
  signer: Address;
  route: Address;
  poolKey: PoolKey;
  amount: bigint;
  decidedAt: bigint;
  /** Standby only. */
  commitmentId?: bigint;
  maxInput?: bigint;
}

export type TreasuryResult =
  | { approved: true; approval: FundingApproval; checks: Check[] }
  | { approved: false; reasons: string[]; checks: Check[] };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const check = (checks: Check[], name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

/**
 * Every check runs and is reported. Any failure holds the request with its reasons, and no funding path is called.
 * `now` is the application's scenario time for this decision.
 */
export async function evaluateFunding(
  ctx: Ctx,
  policy: TreasuryPolicy,
  mode: FundingMode,
  request: TopUpRequest,
  intent: VendorIntent,
  now: bigint,
): Promise<TreasuryResult> {
  const checks: Check[] = [];
  const a = policy.approvedIntent;

  /* Request against policy. */
  check(checks, "request job id", request.jobId === policy.jobId, request.jobId);
  check(checks, "request approved plan id", request.planId === policy.planId, request.planId);
  check(checks, "request top-up (raw)", request.topUp === policy.topUp, `${request.topUp} vs policy ${policy.topUp}`);
  check(checks, "request vendor", request.vendorId === a.vendorId, request.vendorId);

  /* Vendor intent against the approved intent, field by field. */
  check(checks, "intent id", intent.intentId === a.intentId, intent.intentId);
  check(checks, "intent job binding", intent.jobId === request.jobId && intent.jobId === a.jobId, intent.jobId);
  check(checks, "intent vendor id", intent.vendorId === a.vendorId, intent.vendorId);
  check(checks, "intent chain id", intent.chainId === a.chainId, String(intent.chainId));
  check(checks, "intent token (MockUSDC)", same(intent.token, a.token), intent.token);
  check(checks, "intent recipient", same(intent.recipient, a.recipient), `${intent.recipient} vs approved ${a.recipient}`);
  check(checks, "intent amount (raw)", intent.amount === a.amount && intent.amount === request.topUp, String(intent.amount));

  /* Live chain against the configured deployment. */
  const chainId = await ctx.pub.getChainId();
  check(checks, "local chain id", chainId === policy.chainId, String(chainId));

  const signers = (await ctx.pub.request({ method: "eth_accounts" } as any)) as Address[];
  check(checks, "treasury signer available", signers.some((s) => same(s, policy.signer)), policy.signer);

  const service = await hookRead<Service>(ctx, "protectedExecutionService");
  const configuredPool = poolIdOf(policy.poolKey);
  check(checks, "service configured", service.configured, `hook ${policy.hook}`);
  check(checks, "service pool", poolIdOf(service.poolKey) === configuredPool, configuredPool);
  check(checks, "protected direction", service.protectedZeroForOne === policy.protectedZeroForOne, `zeroForOne=${service.protectedZeroForOne}`);

  /* Time: the decision is at the scenario checkpoint and before delivery. */
  check(checks, "decision time", now === request.decidedAt, iso(now));
  check(checks, "before delivery deadline", now < policy.deliveryDeadline, `${iso(now)} < ${iso(policy.deliveryDeadline)}`);

  let route: Address;
  if (mode === "spot") {
    route = policy.routes.spot;
    const canSwap = (await ctx.pub.readContract({
      address: service.registry,
      abi: ABIS.registry,
      functionName: "canSwap",
      args: [policy.signer],
    })) as boolean;
    const trustedPerimeter = await hookRead<Address>(ctx, "i_trustedUniversalRouter");
    check(checks, "spot route: hook's trusted swap perimeter", same(route, trustedPerimeter), trustedPerimeter);
    check(checks, "spot route: treasury eligible to swap", canSwap, String(canSwap));
  } else {
    route = policy.routes.standby;
    const p = policy.standby;
    check(checks, "standby route: service ExerciseRouter", same(service.exerciseRouter, route), service.exerciseRouter);

    const c = await hookRead<Commitment>(ctx, "commitment", [p.commitmentId]);
    const obligation = await hookRead<bigint>(ctx, "commitmentObligation", [p.commitmentId]);
    check(checks, "commitment exerciser is treasury", same(c.exerciseAuthority, policy.signer), c.exerciseAuthority);
    check(checks, "commitment beneficiary is treasury", same(c.beneficiary, policy.signer), c.beneficiary);
    check(checks, "commitment remaining entitlement", c.remainingEntitlement === request.topUp, String(c.remainingEntitlement));
    check(checks, "commitment obligation", obligation === request.topUp, String(obligation));
    check(
      checks,
      "commitment window matches policy",
      c.exercisableFrom === p.exercisableFrom && c.validUntil === p.validUntil,
      `[${iso(c.exercisableFrom)}, ${iso(c.validUntil)})`,
    );
    check(
      checks,
      "decision inside exercise window",
      p.exercisableFrom <= now && now < p.validUntil,
      `${iso(p.exercisableFrom)} <= ${iso(now)} < ${iso(p.validUntil)}`,
    );
  }

  const failed = checks.filter((c) => !c.ok);
  if (failed.length > 0) {
    return { approved: false, reasons: failed.map((c) => `${c.name}: ${c.detail}`), checks };
  }

  const approval = {
    mode,
    jobId: request.jobId,
    intentId: intent.intentId,
    signer: policy.signer,
    route,
    poolKey: policy.poolKey,
    amount: request.topUp,
    decidedAt: request.decidedAt,
    ...(mode === "standby" ? { commitmentId: policy.standby.commitmentId, maxInput: policy.standby.maxInput } : {}),
  } as FundingApproval;

  return { approved: true, approval, checks };
}

/**
 * Post-broadcast checks on the funding transaction itself: it came from the treasury signer, went to the approved
 * route, and was mined at the decision time. For Standby, the mined timestamp must also fall in
 * [exercisableFrom, validUntil).
 */
export async function verifyFundingReceipt(
  ctx: Ctx,
  policy: TreasuryPolicy,
  approval: FundingApproval,
  tx: Broadcast,
): Promise<Check[]> {
  const checks: Check[] = [];
  const sent = await ctx.pub.getTransaction({ hash: tx.hash as Hex });

  check(checks, "receipt status", tx.status === "success", tx.status);
  check(checks, "sent by treasury signer", same(sent.from, approval.signer), sent.from);
  check(checks, "sent to approved route", !!sent.to && same(sent.to, approval.route), String(sent.to));
  check(checks, "mined at decision time", tx.blockTimestamp === approval.decidedAt, iso(tx.blockTimestamp));
  if (approval.mode === "standby") {
    const p = policy.standby;
    check(
      checks,
      "mined inside exercise window",
      p.exercisableFrom <= tx.blockTimestamp && tx.blockTimestamp < p.validUntil,
      `${iso(p.exercisableFrom)} <= ${iso(tx.blockTimestamp)} < ${iso(p.validUntil)}`,
    );
  }
  return checks;
}

export function describeChecks(checks: Check[]): string[] {
  return checks.map((c) => `${c.ok ? "ok  " : "FAIL"}  ${c.name.padEnd(38)} ${c.detail}`);
}
