// Settlement executor (R5, R6): vendor payment from a verified funded checkpoint, restart reconciliation of the saved
// payment attempt, the simulated credit gate, and one durable simulated dispatch per job.
//
// Chain evidence: the funding exercise receipt, the vendor payment receipt and its MockUSDC `Transfer` log, nonces
// and balances. Simulated: the vendor's presented intent, the credit acknowledgment and the dispatch (a durable
// ledger record; no GPU is provisioned). The job record is application state, and every chain fact it names is
// re-read from the chain before the executor relies on it.
//
// Signing: the vendor payment is a raw EIP-1559 ERC-20 transfer signed locally by the treasury's Anvil test account
// (derived from Anvil's public test mnemonic). The funding exercise keeps its existing node-signed path. Key
// material is never written to the record or printed.

import { randomUUID } from "node:crypto";

import { mnemonicToAccount } from "viem/accounts";
import {
  encodeFunctionData,
  keccak256,
  parseAbi,
  parseEventLogs,
  parseTransaction,
  recoverTransactionAddress,
  decodeFunctionData,
  type Address,
  type TransactionReceipt,
} from "viem";

import { balanceOf, makeContext, type Broadcast, type Ctx } from "./chain.ts";
import { ANVIL_TEST_MNEMONIC, CLOCK, TREASURY_HD_INDEX, UNIT, type VendorIntent } from "./fixture.ts";
import { iso } from "./operations.ts";
import { describeChecks, treasuryPolicy, type Check, type FundingApproval } from "./treasury.ts";
import {
  acquireExecutorLock,
  dispatchCount,
  existingDispatch,
  jobExists,
  jobPath,
  loadJob,
  recordDispatchOnce,
  saveJob,
  JOB_SCHEMA,
  type DispatchRecord,
  type JobRecord,
} from "./jobstore.ts";
import { acknowledgeCredit, mismatchedCredit, presentIntent, type CreditAck, type IntentVariant } from "./vendor.ts";

export const ERC20 = parseAbi([
  "function transfer(address to, uint256 value) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

const PAYMENT_GAS = 100_000n;
const PRIORITY_FEE = 1_000_000_000n;

export type CrashPoint = "before-broadcast" | "after-broadcast";

export const WALKTHROUGH = [
  "Standby fulfilled",
  "vendor transfer confirmed",
  "waiting for credit",
  "matching simulated credit received",
  "batch dispatched",
] as const;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const check = (checks: Check[], name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
const failures = (checks: Check[]) => checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The treasury's local signer. Test-only key from Anvil's public mnemonic; never persisted or printed. */
function treasurySigner() {
  return mnemonicToAccount(ANVIL_TEST_MNEMONIC, { addressIndex: TREASURY_HD_INDEX });
}

/*//////////////////////////////////////////////////////////////
                       FUNDED CHECKPOINT
//////////////////////////////////////////////////////////////*/

/** What the Standby funding run hands to settlement after its exercise receipt passed treasury verification. */
export interface FundedHandoff {
  approval: FundingApproval;
  intent: VendorIntent;
  exercise: Broadcast;
  receiptChecks: Check[];
  received: bigint;
  spent: bigint;
  remainingEntitlement: bigint;
  commitmentObligation: bigint;
  aggregateObligation: bigint;
  /** The operations decision's overflow batch, in image-equivalents. */
  overflowImageEquivalents: bigint;
}

/**
 * Settlement's entry boundary. Writes the job's `funded` record only from verified full funding: an approved
 * Standby funding, a successful exercise receipt that passed every treasury receipt check, exact delivery, spend
 * within the cap, and zero remaining entitlement and obligation. Refuses to overwrite an existing job record.
 */
export async function writeFundedCheckpoint(ctx: Ctx, stateDir: string, h: FundedHandoff, say: (line: string) => void) {
  const a = h.approval;
  const problems: string[] = [];
  if (a.mode !== "standby") problems.push(`funding mode ${a.mode}`);
  if (h.exercise.status !== "success") problems.push(`exercise receipt ${h.exercise.status}`);
  if (!h.receiptChecks.every((c) => c.ok)) problems.push("treasury receipt checks failed");
  if (h.received !== a.amount) problems.push(`received ${h.received} of ${a.amount}`);
  if (a.maxInput === undefined || h.spent > a.maxInput) problems.push(`spent ${h.spent} above cap ${a.maxInput}`);
  if (h.remainingEntitlement !== 0n || h.commitmentObligation !== 0n || h.aggregateObligation !== 0n) problems.push("entitlement or obligation not cleared");
  if (h.intent.jobId !== a.jobId || h.intent.intentId !== a.intentId || h.intent.amount !== a.amount) problems.push("intent not bound to the approval");
  if (problems.length > 0) throw new Error(`settlement not entered: funding is not verified full funding (${problems.join("; ")})`);
  if (jobExists(stateDir, a.jobId)) throw new Error(`job record ${jobPath(stateDir, a.jobId)} already exists; each run needs fresh job state`);

  const receipt = await ctx.pub.getTransactionReceipt({ hash: h.exercise.hash });
  const genesis = await ctx.pub.getBlock({ blockNumber: 0n });
  const { usdc } = ctx.addresses;

  const record: JobRecord = {
    schema: JOB_SCHEMA,
    jobId: a.jobId,
    stage: "funded",
    approvedIntent: { ...h.intent, amount: h.intent.amount.toString() },
    funding: {
      result: "funded",
      mode: "standby",
      exerciseTx: h.exercise.hash,
      blockNumber: receipt.blockNumber.toString(),
      blockHash: receipt.blockHash,
      blockTimestamp: h.exercise.blockTimestamp.toString(),
      signer: a.signer,
      route: a.route,
      commitmentId: String(a.commitmentId),
      amountReceived: h.received.toString(),
      mockUstbSpent: h.spent.toString(),
      maxInput: String(a.maxInput),
      treasuryUsdcAfter: (await balanceOf(ctx, usdc, a.signer)).toString(),
      treasuryNonceAfter: await ctx.pub.getTransactionCount({ address: a.signer }),
      vendorUsdcAtFunding: (await balanceOf(ctx, usdc, h.intent.recipient)).toString(),
    },
    deployment: { chainId: await ctx.pub.getChainId(), genesisHash: genesis.hash!, addresses: ctx.addresses },
    overflowImageEquivalents: h.overflowImageEquivalents.toString(),
    history: [],
  };
  saveJob(stateDir, record, "funded", `verified full funding: exercise ${h.exercise.hash}`);
  say(`[settlement] funded checkpoint written: ${jobPath(stateDir, a.jobId)} (exercise ${h.exercise.hash}, block ${receipt.blockNumber})`);
  return record;
}

/*//////////////////////////////////////////////////////////////
                          SETTLEMENT
//////////////////////////////////////////////////////////////*/

export interface SettleOptions {
  rpcUrl: string;
  stateDir: string;
  jobId: string;
  /** What the vendor simulator presents at payment time. */
  intentVariant?: IntentVariant;
  /** Test-only interruption: SIGKILL this process at the named point. */
  crashAt?: CrashPoint;
  /** Deliver a mismatched acknowledgment before the matching one. */
  mismatchedCreditFirst?: boolean;
  /** On an already-dispatched job, re-deliver the matching acknowledgment. */
  replayCredit?: boolean;
  creditDelayMs: number;
  pendingTimeoutMs?: number;
  log: (line: string) => void;
}

export type SettleOutcome =
  | { status: "dispatched"; record: JobRecord; dispatch: DispatchRecord; createdDispatch: boolean; dispatchCount: number; events: Record<string, unknown> }
  | { status: "held"; record: JobRecord; reasons: string[]; events: Record<string, unknown> }
  | { status: "pending"; record: JobRecord; reason: string; events: Record<string, unknown> };

/**
 * Runs settlement for one job from its durable record, as the single active executor for that job. Reconciles any
 * saved payment attempt before sending anything.
 */
export async function settle(o: SettleOptions): Promise<SettleOutcome> {
  const say = (line: string) => o.log(`[settle pid ${process.pid}] ${line}`);
  const release = acquireExecutorLock(o.stateDir, o.jobId, say);
  const events: Record<string, unknown> = {};

  try {
    const record = loadJob(o.stateDir, o.jobId);
    const ctx = makeContext(o.rpcUrl, record.deployment.addresses);
    say(`job ${record.jobId} loaded at stage '${record.stage}' (${jobPath(o.stateDir, o.jobId)})`);

    const f = record.funding;
    say(`== [1/5] ${WALKTHROUGH[0]} (CHAIN RECEIPT) exercise ${f.exerciseTx} block ${f.blockNumber} @ ${iso(BigInt(f.blockTimestamp))}: treasury received ${f.amountReceived} raw MockUSDC, spent ${f.mockUstbSpent} MockUSTB (cap ${f.maxInput})`);

    if (record.stage === "held") {
      say(`HELD for review at stage '${record.hold!.stage}'; this executor takes no action:`);
      for (const r of record.hold!.reasons) say(`   ${r}`);
      return { status: "held", record, reasons: record.hold!.reasons, events };
    }

    if (record.stage === "funded") {
      const stop = await payFromFunded(ctx, record, o, say, events);
      if (stop) return stop;
    } else if (record.stage === "payment-signed") {
      const stop = await reconcile(ctx, record, o, say, events);
      if (stop) return stop;
    }

    if (record.stage === "payment-confirmed") {
      const stop = await creditGate(record, o, say, events);
      if (stop) return stop;
    }

    if (record.stage === "credit-accepted") dispatchOnce(record, o, say, events);

    return afterDispatch(record, o, say, events);
  } finally {
    release();
  }
}

function hold(o: SettleOptions, record: JobRecord, stage: string, reasons: string[], say: (line: string) => void, events: Record<string, unknown>): SettleOutcome {
  record.hold = { stage, reasons };
  saveJob(o.stateDir, record, "held", `${stage} hold: ${reasons.join("; ")}`);
  say(`HOLD (${stage}); nothing sent; held for review:`);
  for (const r of reasons) say(`   ${r}`);
  return { status: "held", record, reasons, events };
}

async function crash(point: string, say: (line: string) => void): Promise<never> {
  say(`SIMULATED CRASH (${point}): SIGKILL to self; no cleanup runs and the executor lock is left behind`);
  await new Promise<void>((resolve) => process.stdout.write("", () => resolve()));
  process.kill(process.pid, "SIGKILL");
  await new Promise(() => {});
  throw new Error("unreachable");
}

/*//////////////////////////////////////////////////////////////
                      PAYMENT-TIME CHECKS
//////////////////////////////////////////////////////////////*/

/** The vendor's presented intent against the record's approved intent and the treasury policy, field by field. */
function intentChecks(record: JobRecord, presented: VendorIntent): Check[] {
  const checks: Check[] = [];
  const approved = record.approvedIntent;
  const policy = treasuryPolicy(record.deployment.addresses).approvedIntent;

  check(checks, "bound job", presented.jobId === record.jobId && approved.jobId === record.jobId && policy.jobId === record.jobId, presented.jobId);
  check(checks, "intent id", presented.intentId === approved.intentId && approved.intentId === policy.intentId, presented.intentId);
  check(checks, "vendor", presented.vendorId === approved.vendorId && approved.vendorId === policy.vendorId, presented.vendorId);
  check(checks, "intent chain id", presented.chainId === approved.chainId && approved.chainId === record.deployment.chainId, String(presented.chainId));
  check(
    checks,
    "token (MockUSDC)",
    same(presented.token, approved.token) && same(approved.token, record.deployment.addresses.usdc) && same(policy.token, approved.token),
    presented.token,
  );
  check(checks, "recipient", same(presented.recipient, approved.recipient) && same(approved.recipient, policy.recipient), `${presented.recipient} vs approved ${approved.recipient}`);
  check(
    checks,
    "exact amount (raw)",
    presented.amount === BigInt(approved.amount) && presented.amount === policy.amount && presented.amount.toString() === record.funding.amountReceived,
    presented.amount.toString(),
  );
  return checks;
}

/**
 * The live chain and the original funding receipt against the funded checkpoint: same chain ID and genesis, the
 * MockUSDC deployment, and the funding exercise receipt still successful in the recorded block, from treasury to the
 * approved route. Required before any payment is sent and before any recovered payment receipt is accepted.
 */
async function chainAndFundingChecks(ctx: Ctx, record: JobRecord): Promise<Check[]> {
  const checks: Check[] = [];
  const f = record.funding;
  const { usdc } = record.deployment.addresses;

  const chainId = await ctx.pub.getChainId();
  check(checks, "live chain id", chainId === record.deployment.chainId, String(chainId));
  const genesis = await ctx.pub.getBlock({ blockNumber: 0n });
  check(checks, "live chain genesis", genesis.hash === record.deployment.genesisHash, String(genesis.hash));
  const code = await ctx.pub.getCode({ address: usdc });
  check(checks, "MockUSDC deployment has code", !!code && code !== "0x", usdc);

  const receipt = await ctx.pub.getTransactionReceipt({ hash: f.exerciseTx }).catch(() => null);
  check(
    checks,
    "funding receipt (chain)",
    !!receipt && receipt.status === "success" && receipt.blockHash === f.blockHash && same(receipt.from, f.signer) && !!receipt.to && same(receipt.to, f.route),
    receipt ? `${receipt.status} in block ${receipt.blockNumber} (${receipt.blockHash}) vs recorded ${f.blockHash}` : "missing",
  );
  return checks;
}

/**
 * Treasury and vendor MockUSDC balances unchanged since funding. Only for branches that may send a payment (first
 * payment, rebroadcast): a successful payment legitimately changes both balances, so a recovered receipt is never
 * checked against them.
 */
async function unchangedBalanceChecks(ctx: Ctx, record: JobRecord): Promise<Check[]> {
  const checks: Check[] = [];
  const f = record.funding;
  const { usdc } = record.deployment.addresses;

  const treasuryUsdc = await balanceOf(ctx, usdc, f.signer);
  check(checks, "treasury MockUSDC at funded checkpoint", treasuryUsdc.toString() === f.treasuryUsdcAfter, `${treasuryUsdc} vs ${f.treasuryUsdcAfter}`);
  const vendorUsdc = await balanceOf(ctx, usdc, record.approvedIntent.recipient);
  check(checks, "vendor MockUSDC at funded checkpoint", vendorUsdc.toString() === f.vendorUsdcAtFunding, `${vendorUsdc} vs ${f.vendorUsdcAtFunding}`);
  return checks;
}

/*//////////////////////////////////////////////////////////////
                    PAY FROM THE FUNDED STAGE
//////////////////////////////////////////////////////////////*/

async function payFromFunded(
  ctx: Ctx,
  record: JobRecord,
  o: SettleOptions,
  say: (line: string) => void,
  events: Record<string, unknown>,
): Promise<SettleOutcome | null> {
  const presented = presentIntent(record, o.intentVariant ?? "approved");
  say(`== payment-time check (vendor simulator presents intent ${presented.intentId}${o.intentVariant === "wrong-recipient" ? "; WRONG RECIPIENT injected after funding" : ""})`);

  const signer = treasurySigner();
  const policy = treasuryPolicy(record.deployment.addresses);
  const checks = [
    ...intentChecks(record, presented),
    ...(await chainAndFundingChecks(ctx, record)),
    ...(await unchangedBalanceChecks(ctx, record)),
  ];

  const latest = await ctx.pub.getTransactionCount({ address: policy.signer, blockTag: "latest" });
  const pending = await ctx.pub.getTransactionCount({ address: policy.signer, blockTag: "pending" });
  check(checks, "treasury nonce at funded checkpoint", latest === record.funding.treasuryNonceAfter && pending === latest, `latest ${latest}, pending ${pending}, funded ${record.funding.treasuryNonceAfter}`);
  check(checks, "local signer is the approved treasury", same(signer.address, policy.signer) && same(signer.address, record.funding.signer), signer.address);

  for (const line of describeChecks(checks)) say(`   ${line}`);
  events.paymentChecks = checks;
  const failed = failures(checks);
  if (failed.length > 0) return hold(o, record, "payment", failed, say, events);

  /* Prepare and sign the separate ERC-20 transfer. */
  const block = await ctx.pub.getBlock();
  const maxFeePerGas = block.baseFeePerGas! * 2n + PRIORITY_FEE;
  const token = record.approvedIntent.token;
  const recipient = record.approvedIntent.recipient;
  const amount = BigInt(record.approvedIntent.amount);

  const signedTx = await signer.signTransaction({
    type: "eip1559",
    chainId: record.deployment.chainId,
    nonce: latest,
    to: token,
    value: 0n,
    data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [recipient, amount] }),
    gas: PAYMENT_GAS,
    maxFeePerGas,
    maxPriorityFeePerGas: PRIORITY_FEE,
  });
  const expectedHash = keccak256(signedTx);
  const recovered = await recoverTransactionAddress({ serializedTransaction: signedTx as any });
  if (!same(recovered, policy.signer)) return hold(o, record, "payment", [`signed payment recovers to ${recovered}, not treasury ${policy.signer}`], say, events);

  record.payment = {
    signer: recovered,
    nonce: latest,
    token,
    recipient,
    amount: amount.toString(),
    gas: PAYMENT_GAS.toString(),
    maxFeePerGas: maxFeePerGas.toString(),
    maxPriorityFeePerGas: PRIORITY_FEE.toString(),
    signedTx,
    expectedHash,
  };
  saveJob(o.stateDir, record, "payment-signed", `signed attempt persisted before broadcast: ${expectedHash} nonce ${latest}`);
  say(`signed locally by treasury ${recovered} (recovered from the signed bytes); nonce ${latest}; expected hash ${expectedHash}`);
  say(`persisted attempt (atomic write) before broadcast: stage 'payment-signed'`);

  if (o.crashAt === "before-broadcast") await crash("after persisting the signed attempt, before broadcast", say);

  await broadcastSaved(ctx, record, say, "first broadcast");

  if (o.crashAt === "after-broadcast") await crash("after submitting the transaction, before persisting receipt confirmation", say);

  const receipt = await ctx.pub.waitForTransactionReceipt({ hash: expectedHash });
  return confirm(ctx, record, receipt, "first broadcast: receipt for the saved hash", o, say, events);
}

/** Sends the exact saved signed bytes. The fixture clock places the payment block at its scenario time. */
async function broadcastSaved(ctx: Ctx, record: JobRecord, say: (line: string) => void, label: string) {
  const p = record.payment!;
  const latest = await ctx.pub.getBlock();
  if (latest.timestamp < CLOCK.vendorPayment) await ctx.test.setNextBlockTimestamp({ timestamp: CLOCK.vendorPayment });

  const hash = await ctx.wallet.sendRawTransaction({ serializedTransaction: p.signedTx });
  if (hash !== p.expectedHash) throw new Error(`node returned ${hash} for the saved bytes; expected ${p.expectedHash}`);
  say(`${label}: eth_sendRawTransaction of the saved signed bytes -> ${hash}`);
}

/**
 * Confirms only from a successful receipt for the saved hash with exactly one `Transfer` log emitted by the approved
 * MockUSDC contract, from treasury to the approved recipient, for the exact amount. Holds on anything else.
 */
async function confirm(
  ctx: Ctx,
  record: JobRecord,
  receipt: TransactionReceipt,
  via: string,
  o: SettleOptions,
  say: (line: string) => void,
  events: Record<string, unknown>,
): Promise<SettleOutcome | null> {
  const p = record.payment!;
  const a = record.approvedIntent;
  const checks: Check[] = [];

  check(checks, "receipt for the saved hash", receipt.transactionHash === p.expectedHash, receipt.transactionHash);
  check(checks, "receipt status", receipt.status === "success", receipt.status);
  check(checks, "sent by treasury", same(receipt.from, record.funding.signer), receipt.from);
  check(checks, "sent to approved MockUSDC", !!receipt.to && same(receipt.to, a.token), String(receipt.to));

  const transfers = parseEventLogs({ abi: ERC20, eventName: "Transfer", logs: receipt.logs });
  const matching = transfers.filter(
    (l) => same(l.address, a.token) && same(l.args.from, record.funding.signer) && same(l.args.to, a.recipient) && l.args.value === BigInt(a.amount),
  );
  check(checks, "exactly one matching Transfer log", matching.length === 1 && transfers.length === 1, `${matching.length} matching of ${transfers.length} Transfer logs`);

  for (const line of describeChecks(checks)) say(`   ${line}`);
  const failed = failures(checks);
  if (failed.length > 0) return hold(o, record, "payment confirmation", failed, say, events);

  const log = matching[0];
  const block = await ctx.pub.getBlock({ blockNumber: receipt.blockNumber });
  record.paymentConfirmation = {
    hash: receipt.transactionHash,
    blockNumber: receipt.blockNumber.toString(),
    blockHash: receipt.blockHash,
    blockTimestamp: block.timestamp.toString(),
    transferLog: { address: log.address, from: log.args.from, to: log.args.to, value: log.args.value.toString(), logIndex: log.logIndex },
    via,
  };
  saveJob(o.stateDir, record, "payment-confirmed", `${via}: ${receipt.transactionHash} block ${receipt.blockNumber}`);
  events.paymentConfirmation = record.paymentConfirmation;
  say(`== [2/5] ${WALKTHROUGH[1]} (CHAIN RECEIPT + Transfer log) ${receipt.transactionHash} block ${receipt.blockNumber} @ ${iso(block.timestamp)}: MockUSDC ${log.address} Transfer(${log.args.from} -> ${log.args.to}, ${log.args.value}); via ${via}`);
  return null;
}

/*//////////////////////////////////////////////////////////////
                    RESTART RECONCILIATION
//////////////////////////////////////////////////////////////*/

/** The saved bytes are what the record says: hash, parsed fields and recovered signer. */
async function savedAttemptChecks(record: JobRecord): Promise<Check[]> {
  const p = record.payment!;
  const checks: Check[] = [];
  const parsed = parseTransaction(p.signedTx as any);
  const recovered = await recoverTransactionAddress({ serializedTransaction: p.signedTx as any });
  const call = parsed.data ? decodeFunctionData({ abi: ERC20, data: parsed.data }) : null;

  check(checks, "saved bytes hash", keccak256(p.signedTx) === p.expectedHash, p.expectedHash);
  check(checks, "saved bytes signer", same(recovered, record.funding.signer), recovered);
  check(checks, "saved bytes chain and nonce", parsed.chainId === record.deployment.chainId && parsed.nonce === p.nonce, `chain ${parsed.chainId}, nonce ${parsed.nonce}`);
  check(
    checks,
    "saved bytes transfer",
    !!parsed.to && same(parsed.to, record.approvedIntent.token) && !!call && call.functionName === "transfer" &&
      same(call.args[0] as Address, record.approvedIntent.recipient) && (call.args[1] as bigint) === BigInt(record.approvedIntent.amount),
    `${parsed.to} transfer(${call?.args.join(", ")})`,
  );
  return checks;
}

async function reconcile(
  ctx: Ctx,
  record: JobRecord,
  o: SettleOptions,
  say: (line: string) => void,
  events: Record<string, unknown>,
): Promise<SettleOutcome | null> {
  const p = record.payment!;
  say(`== resume: reconcile saved payment attempt ${p.expectedHash} (nonce ${p.nonce}) before any send`);

  const integrity = await savedAttemptChecks(record);
  for (const line of describeChecks(integrity)) say(`   ${line}`);
  if (failures(integrity).length > 0) return hold(o, record, "reconcile", failures(integrity), say, events);

  // Before any recovered receipt is accepted or any send: the live chain and the original funding receipt must
  // still match the funded checkpoint. Balances are not checked here; a successful payment changes them.
  say("checking the live chain and the original funding receipt against the funded checkpoint");
  const identity = await chainAndFundingChecks(ctx, record);
  for (const line of describeChecks(identity)) say(`   ${line}`);
  events.reconcileIdentity = identity;
  if (failures(identity).length > 0) return hold(o, record, "reconcile", failures(identity), say, events);

  const receipt = await ctx.pub.getTransactionReceipt({ hash: p.expectedHash }).catch(() => null);
  if (receipt) {
    events.reconcile = { found: "receipt", hash: receipt.transactionHash, blockNumber: receipt.blockNumber };
    say(`receipt for the saved hash found on chain (block ${receipt.blockNumber}); no send`);
    return confirm(ctx, record, receipt, "resume: matching receipt for the saved hash", o, say, events);
  }

  const inPool = await ctx.pub.getTransaction({ hash: p.expectedHash }).catch(() => null);
  if (inPool) {
    say(`saved hash is pending in the node; waiting up to ${o.pendingTimeoutMs ?? 30_000} ms; no send`);
    const mined = await ctx.pub.waitForTransactionReceipt({ hash: p.expectedHash, timeout: o.pendingTimeoutMs ?? 30_000 }).catch(() => null);
    if (!mined) {
      events.reconcile = { found: "pending" };
      say("still pending; leaving the attempt in place for a later resume");
      return { status: "pending", record, reason: `payment ${p.expectedHash} pending`, events };
    }
    events.reconcile = { found: "pending, then mined", blockNumber: mined.blockNumber };
    return confirm(ctx, record, mined, "resume: pending saved hash mined", o, say, events);
  }

  say("saved hash is absent from the chain and the node; before any rebroadcast, checking balances unchanged since the funded checkpoint");
  const checks = await unchangedBalanceChecks(ctx, record);
  const latest = await ctx.pub.getTransactionCount({ address: p.signer, blockTag: "latest" });
  const pending = await ctx.pub.getTransactionCount({ address: p.signer, blockTag: "pending" });
  const nonceDetail = `saved ${p.nonce}, chain latest ${latest}, pending ${pending}`;
  if (latest > p.nonce) {
    check(checks, "original nonce available", false, `CONFLICT: nonce ${p.nonce} consumed without a receipt for the saved hash (${nonceDetail})`);
  } else {
    check(checks, "original nonce available", latest === p.nonce && pending === p.nonce, nonceDetail);
  }
  for (const line of describeChecks(checks)) say(`   ${line}`);
  events.reconcile = { found: "absent", checks };
  if (failures(checks).length > 0) return hold(o, record, "reconcile", failures(checks), say, events);

  await broadcastSaved(ctx, record, say, "resume rebroadcast (same signed bytes, same nonce, same hash)");
  const mined = await ctx.pub.waitForTransactionReceipt({ hash: p.expectedHash });
  return confirm(ctx, record, mined, "resume: rebroadcast of the saved signed bytes", o, say, events);
}

/*//////////////////////////////////////////////////////////////
                    CREDIT GATE AND DISPATCH
//////////////////////////////////////////////////////////////*/

/** A simulated acknowledgment against the approved intent and the confirmed payment receipt. */
function creditChecks(record: JobRecord, ack: CreditAck): Check[] {
  const checks: Check[] = [];
  const a = record.approvedIntent;
  const paid = record.paymentConfirmation!;

  check(checks, "ack intent id", ack.intentId === a.intentId, ack.intentId);
  check(checks, "ack job", ack.jobId === record.jobId && ack.jobId === a.jobId, ack.jobId);
  check(checks, "ack vendor", ack.vendorId === a.vendorId, ack.vendorId);
  check(checks, "ack chain id", ack.chainId === a.chainId, String(ack.chainId));
  check(checks, "ack token", same(ack.token, a.token), ack.token);
  check(checks, "ack recipient", same(ack.recipient, a.recipient), ack.recipient);
  check(checks, "ack amount (raw)", ack.amount === BigInt(a.amount) && ack.amount.toString() === paid.transferLog.value, ack.amount.toString());
  check(checks, "ack cites the confirmed payment", ack.paymentTxHash === paid.hash, `${ack.paymentTxHash} vs confirmed ${paid.hash}`);
  check(checks, "ack credited amount (1:1)", ack.creditedUsd === BigInt(a.amount) / UNIT, `${ack.creditedUsd} simulated USD`);
  return checks;
}

async function creditGate(record: JobRecord, o: SettleOptions, say: (line: string) => void, events: Record<string, unknown>): Promise<SettleOutcome | null> {
  say(`== [3/5] ${WALKTHROUGH[2]} (SIMULATED vendor; acknowledgment expected at scenario time ${iso(CLOCK.creditAck)}; controlled delay ${o.creditDelayMs} ms)`);
  const ticks = Math.max(1, Math.ceil(o.creditDelayMs / 1000));
  const pendingCounts: number[] = [];
  for (let t = 1; t <= ticks; t++) {
    await sleep(o.creditDelayMs / ticks);
    const count = dispatchCount(o.stateDir, record.jobId);
    pendingCounts.push(count);
    if (count !== 0) throw new Error(`dispatch exists before credit: ${count}`);
    say(`   credit pending (${t}/${ticks}); payment receipt alone does not dispatch; dispatches for job: ${count}`);
  }
  events.creditPendingDispatchCounts = pendingCounts;

  if (o.mismatchedCreditFirst) {
    const bad = mismatchedCredit(record);
    const failed = failures(creditChecks(record, bad));
    if (failed.length === 0) throw new Error("the mismatched acknowledgment passed the credit checks");
    const count = dispatchCount(o.stateDir, record.jobId);
    if (count !== 0) throw new Error(`dispatch after a mismatched acknowledgment: ${count}`);
    saveJob(o.stateDir, record, record.stage, `rejected mismatched simulated credit ${bad.ackId}: ${failed.join("; ")}`);
    events.mismatchedCredit = { ack: bad, reasons: failed, dispatchCountAfter: count };
    say(`   REJECTED simulated credit ${bad.ackId} (SIMULATED):`);
    for (const r of failed) say(`      ${r}`);
    say(`   still waiting for credit; dispatches for job: ${count}`);
  }

  const ack = acknowledgeCredit(record);
  const checks = creditChecks(record, ack);
  for (const line of describeChecks(checks)) say(`   ${line}`);
  if (failures(checks).length > 0) return hold(o, record, "credit", failures(checks), say, events);

  record.credit = {
    ackId: ack.ackId,
    intentId: ack.intentId,
    paymentTxHash: ack.paymentTxHash,
    creditedUsd: ack.creditedUsd.toString(),
    scenarioTime: iso(ack.scenarioTime),
  };
  saveJob(o.stateDir, record, "credit-accepted", `accepted simulated credit ${ack.ackId}`);
  events.acceptedCredit = record.credit;
  say(`== [4/5] ${WALKTHROUGH[3]} (SIMULATED) ${ack.ackId}: ${ack.creditedUsd} simulated USD credited for payment ${ack.paymentTxHash}; persisted`);
  return null;
}

function dispatchOnce(record: JobRecord, o: SettleOptions, say: (line: string) => void, events: Record<string, unknown>) {
  const { dispatch, created } = recordDispatchOnce(o.stateDir, {
    dispatchId: `dispatch-${randomUUID()}`,
    jobId: record.jobId,
    intentId: record.approvedIntent.intentId,
    paymentTxHash: record.paymentConfirmation!.hash,
    creditAckId: record.credit!.ackId,
    overflowImageEquivalents: record.overflowImageEquivalents,
    scenarioTime: iso(CLOCK.creditAck),
    wallTime: new Date().toISOString(),
    evidenceKind: "SIMULATED DISPATCH (durable ledger record keyed by job ID; no GPU provisioned)",
  });
  record.dispatchId = dispatch.dispatchId;
  saveJob(o.stateDir, record, "dispatched", `${created ? "dispatched" : "found existing dispatch"} ${dispatch.dispatchId}`);
  events.dispatchCreated = created;
  say(`== [5/5] ${WALKTHROUGH[4]} (SIMULATED; durable record) ${dispatch.dispatchId}${created ? "" : " (existing record)"}; dispatches for job: ${dispatchCount(o.stateDir, record.jobId)}`);
}

function afterDispatch(record: JobRecord, o: SettleOptions, say: (line: string) => void, events: Record<string, unknown>): SettleOutcome {
  const dispatch = existingDispatch(o.stateDir, record.jobId);
  if (!dispatch || dispatch.dispatchId !== record.dispatchId) throw new Error("job record and dispatch ledger disagree");
  const createdDispatch = events.dispatchCreated === true;

  if (!createdDispatch) {
    if (o.replayCredit) {
      const ack = acknowledgeCredit(record);
      const failed = failures(creditChecks(record, ack));
      if (failed.length > 0 || ack.ackId !== record.credit!.ackId) throw new Error(`replayed acknowledgment does not match: ${failed.join("; ")}`);
      saveJob(o.stateDir, record, "dispatched", `replayed matching credit ${ack.ackId}; existing dispatch ${dispatch.dispatchId}`);
      events.replay = { ackId: ack.ackId, dispatchId: dispatch.dispatchId };
      say(`replayed matching simulated credit ${ack.ackId}: already dispatched; existing dispatch ${dispatch.dispatchId}; no redispatch`);
    } else {
      say(`restart after dispatch: existing dispatch ${dispatch.dispatchId}; no redispatch`);
    }
  }

  const count = dispatchCount(o.stateDir, record.jobId);
  if (count !== 1) throw new Error(`expected one dispatch record for ${record.jobId}, found ${count}`);
  say(`dispatches for job ${record.jobId}: ${count} (${dispatch.dispatchId})`);
  say(`${createdDispatch ? "walkthrough" : "walkthrough (completed earlier; from the job record)"}: ${WALKTHROUGH.join(" → ")}`);
  return { status: "dispatched", record, dispatch, createdDispatch, dispatchCount: count, events };
}
