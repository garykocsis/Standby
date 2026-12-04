// Operations agent (R3): a deterministic checkpoint decision from aggregate workload inputs.
//
// Pure and keyless. It reads no chain and holds no signing authority. When overflow is needed it emits a top-up
// request naming the job, the approved plan and the exact raw amount. Treasury decides whether that request is
// funded.
//
// Units and rounding:
//   - work is whole image-equivalents: each remaining image is one unit and each expected second pass is one unit;
//   - expected second passes = ceil(remainingImages * reprocessingBps / 10,000);
//   - throughput is whole image-equivalents per minute;
//   - every processing duration is rounded UP to whole seconds;
//   - internal capacity through the deadline is rounded DOWN to whole image-equivalents;
//   - times are integer UTC seconds, and completion exactly at the delivery deadline counts as on time.

import { UNIT, type OverflowOption, type Workload } from "./fixture.ts";

const BPS = 10_000n;

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** Seconds to process `work` image-equivalents at `perMinute`, rounded up to a whole second. */
const processingSeconds = (work: bigint, perMinute: bigint) => ceilDiv(work * 60n, perMinute);

export const iso = (seconds: bigint) => new Date(Number(seconds) * 1000).toISOString().replace(".000Z", "Z");

const hm = (seconds: bigint) => {
  const h = seconds / 3600n;
  const m = (seconds % 3600n) / 60n;
  const s = seconds % 60n;
  return `${h}h${String(m).padStart(2, "0")}m${s ? `${String(s).padStart(2, "0")}s` : ""}`;
};

export interface Checkpoint {
  jobId: string;
  planId: string;
  /** Scenario time of the decision (UTC seconds). */
  at: bigint;
  deliveryDeadline: bigint;
  /** The approved plan's exact top-up in raw MockUSDC units. */
  approvedTopUp: bigint;
}

export interface WorkloadEstimate {
  remainingImages: bigint;
  expectedSecondPasses: bigint;
  totalWork: bigint;
  internalOnlySeconds: bigint;
  internalOnlyCompletion: bigint;
}

export interface OverflowPlanEstimate {
  internalCapacityThroughDeadline: bigint;
  excess: bigint;
  internalBatchCompletion: bigint;
  overflowStart: bigint;
  overflowCompletion: bigint;
  creditShortfallRaw: bigint;
}

/** What operations hands to treasury. Carries no signing authority. */
export interface TopUpRequest {
  jobId: string;
  planId: string;
  topUp: bigint;
  decidedAt: bigint;
  vendorId: string;
}

export type Decision =
  | { kind: "stay-internal"; checkpoint: Checkpoint; estimate: WorkloadEstimate; reason: string }
  | {
      kind: "request-top-up";
      checkpoint: Checkpoint;
      estimate: WorkloadEstimate;
      overflow: OverflowPlanEstimate;
      request: TopUpRequest;
      reason: string;
    }
  | { kind: "hold"; checkpoint: Checkpoint; estimate: WorkloadEstimate; overflow: OverflowPlanEstimate; reason: string };

export function estimateWorkload(workload: Workload, at: bigint): WorkloadEstimate {
  const expectedSecondPasses = ceilDiv(workload.remainingImages * workload.reprocessingBps, BPS);
  const totalWork = workload.remainingImages + expectedSecondPasses;
  const internalOnlySeconds = processingSeconds(totalWork, workload.internalThroughputPerMinute);

  return {
    remainingImages: workload.remainingImages,
    expectedSecondPasses,
    totalWork,
    internalOnlySeconds,
    internalOnlyCompletion: at + internalOnlySeconds,
  };
}

/** The one decision function every case runs through. */
export function decideCheckpoint(checkpoint: Checkpoint, workload: Workload, option: OverflowOption): Decision {
  const estimate = estimateWorkload(workload, checkpoint.at);
  const deadline = checkpoint.deliveryDeadline;

  if (estimate.internalOnlyCompletion <= deadline) {
    return {
      kind: "stay-internal",
      checkpoint,
      estimate,
      reason: `internal GPUs finish ${estimate.totalWork} image-equivalents at ${iso(estimate.internalOnlyCompletion)}, on or before the ${iso(deadline)} deadline; no top-up needed`,
    };
  }

  // Internal GPUs keep running through the deadline; only the excess goes to the vendor.
  const window = deadline > checkpoint.at ? deadline - checkpoint.at : 0n;
  const internalCapacityThroughDeadline = (window * workload.internalThroughputPerMinute) / 60n;
  const excess = estimate.totalWork - internalCapacityThroughDeadline;
  const internalBatchCompletion =
    checkpoint.at + processingSeconds(internalCapacityThroughDeadline, workload.internalThroughputPerMinute);
  const overflowStart = checkpoint.at + option.creditingSeconds + option.provisioningSeconds;
  const overflowCompletion = overflowStart + processingSeconds(excess, option.throughputPerMinute);
  const creditShortfallRaw =
    ((option.requiredCreditUsd - option.existingCreditUsd) * UNIT) / option.creditUsdPerMockUsdc;

  const overflow: OverflowPlanEstimate = {
    internalCapacityThroughDeadline,
    excess,
    internalBatchCompletion,
    overflowStart,
    overflowCompletion,
    creditShortfallRaw,
  };

  const late = `internal-only completion ${iso(estimate.internalOnlyCompletion)} misses the ${iso(deadline)} deadline by ${hm(estimate.internalOnlyCompletion - deadline)}`;

  if (!option.available) {
    return { kind: "hold", checkpoint, estimate, overflow, reason: `${late}, and the approved overflow option '${option.vendorId}' is unavailable` };
  }
  if (creditShortfallRaw !== checkpoint.approvedTopUp) {
    return {
      kind: "hold",
      checkpoint,
      estimate,
      overflow,
      reason: `${late}, but the credit shortfall ${creditShortfallRaw} raw MockUSDC differs from the approved top-up ${checkpoint.approvedTopUp}`,
    };
  }
  if (overflowCompletion > deadline) {
    return {
      kind: "hold",
      checkpoint,
      estimate,
      overflow,
      reason: `${late}, and crediting, provisioning and overflow processing would finish at ${iso(overflowCompletion)}, after delivery`,
    };
  }

  return {
    kind: "request-top-up",
    checkpoint,
    estimate,
    overflow,
    request: {
      jobId: checkpoint.jobId,
      planId: checkpoint.planId,
      topUp: checkpoint.approvedTopUp,
      decidedAt: checkpoint.at,
      vendorId: option.vendorId,
    },
    reason: `${late}; '${option.vendorId}' is available, the credit shortfall equals the approved top-up, and overflow finishes at ${iso(overflowCompletion)}`,
  };
}

/** Human-readable decision lines for the CLI. */
export function describeDecision(d: Decision): string[] {
  const e = d.estimate;
  const lines = [
    `checkpoint            ${iso(d.checkpoint.at)}  (job ${d.checkpoint.jobId}, plan ${d.checkpoint.planId})`,
    `workload estimate     ${e.remainingImages} images + ${e.expectedSecondPasses} expected second passes = ${e.totalWork} image-equivalents`,
    `internal completion   ${iso(e.internalOnlyCompletion)}  (${hm(e.internalOnlySeconds)} internal-only)`,
    `delivery deadline     ${iso(d.checkpoint.deliveryDeadline)}`,
  ];

  if (d.kind !== "stay-internal") {
    const o = d.overflow;
    lines.push(
      `shortfall             ${o.excess} image-equivalents beyond internal capacity ${o.internalCapacityThroughDeadline} through the deadline`,
      `split                 internal batch to ${iso(o.internalBatchCompletion)}; overflow starts ${iso(o.overflowStart)} after crediting and provisioning, finishes ${iso(o.overflowCompletion)}`,
      `credit shortfall      ${o.creditShortfallRaw} raw MockUSDC (approved top-up ${d.checkpoint.approvedTopUp})`,
    );
  }

  lines.push(`decision              ${d.kind.toUpperCase()}: ${d.reason}`);
  if (d.kind === "request-top-up") {
    const r = d.request;
    lines.push(`request -> treasury   job ${r.jobId}, plan ${r.planId}, top-up ${r.topUp} raw, vendor ${r.vendorId}, decided ${iso(r.decidedAt)}`);
  } else {
    lines.push("request -> treasury   none emitted; treasury not invoked; no funding call");
  }
  return lines;
}
