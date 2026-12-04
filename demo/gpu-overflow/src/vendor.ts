// Vendor simulator (R5, R6). Simulated: it presents the exact-amount deposit intent at payment time and
// acknowledges credit after a confirmed payment. Nothing here is on-chain and nothing here is trusted: the
// settlement executor checks the presented intent against the approved intent and the live chain, and checks every
// acknowledgment against the approved intent and the confirmed payment receipt.

import type { Hex } from "viem";

import { CLOCK, UNIT, VENDOR, fixtureVendorIntent, type VendorIntent } from "./fixture.ts";
import type { JobRecord } from "./jobstore.ts";

/** What the vendor presents at payment time. `wrong-recipient` changes only the deposit address. */
export type IntentVariant = "approved" | "wrong-recipient";

export function presentIntent(record: JobRecord, variant: IntentVariant): VendorIntent {
  const intent = fixtureVendorIntent(record.deployment.addresses.usdc);
  return variant === "wrong-recipient" ? { ...intent, recipient: VENDOR.wrongRecipient } : intent;
}

/** A simulated credit acknowledgment. `creditedUsd` is whole simulated dollars. */
export interface CreditAck {
  ackId: string;
  intentId: string;
  jobId: string;
  vendorId: string;
  chainId: number;
  token: `0x${string}`;
  recipient: `0x${string}`;
  amount: bigint;
  paymentTxHash: Hex;
  creditedUsd: bigint;
  scenarioTime: bigint;
}

/** Simulated credit at the fixture's 1:1 rate. */
const creditFor = (amount: bigint) => amount / UNIT;

/**
 * The matching acknowledgment for the confirmed payment. Deterministic, so a replay carries the same `ackId`.
 */
export function acknowledgeCredit(record: JobRecord): CreditAck {
  const paid = record.paymentConfirmation;
  if (!paid) throw new Error("the vendor simulator acknowledges only a confirmed payment");
  const i = record.approvedIntent;
  return {
    ackId: `ack-${i.intentId}-${paid.hash.slice(2, 10)}`,
    intentId: i.intentId,
    jobId: i.jobId,
    vendorId: i.vendorId,
    chainId: i.chainId,
    token: i.token,
    recipient: i.recipient,
    amount: BigInt(paid.transferLog.value),
    paymentTxHash: paid.hash,
    creditedUsd: creditFor(BigInt(paid.transferLog.value)),
    scenarioTime: CLOCK.creditAck,
  };
}

/**
 * A mismatched acknowledgment: it credits the intent but cites a different transaction (the funding exercise),
 * not the confirmed vendor payment. Every other field matches.
 */
export function mismatchedCredit(record: JobRecord): CreditAck {
  const ack = acknowledgeCredit(record);
  return { ...ack, ackId: `ack-${ack.intentId}-${record.funding.exerciseTx.slice(2, 10)}`, paymentTxHash: record.funding.exerciseTx };
}
