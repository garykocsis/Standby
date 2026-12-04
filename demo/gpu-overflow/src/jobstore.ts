// Durable settlement state (R5, R6): one job record per job, a per-job executor lock, and a dispatch ledger keyed by
// job ID. Local files under a state directory. Off-chain application state only: the chain stays the authority for
// funding and payment, and every record field that names a chain fact is re-read from the chain before it is used.
//
// Every write is atomic: the JSON goes to a temporary file in the same directory, which is fsynced and then renamed
// over the target, and the directory is fsynced. An interrupted write leaves either the old record or the new one,
// never a partial file. `loadJob` also validates structure per stage, and rejects a record whose saved signed bytes
// do not hash to the saved expected hash.

import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { keccak256, type Address, type Hex } from "viem";

import { json, type Addresses } from "./chain.ts";

/*//////////////////////////////////////////////////////////////
                              TYPES
//////////////////////////////////////////////////////////////*/

export const JOB_SCHEMA = "gpu-overflow-job/1";
const LEDGER_SCHEMA = "gpu-overflow-dispatch-ledger/1";

export type Stage = "funded" | "payment-signed" | "payment-confirmed" | "credit-accepted" | "dispatched" | "held";

/** Raw token amounts and block numbers are decimal strings in the record. */
export interface RecordedIntent {
  intentId: string;
  jobId: string;
  vendorId: string;
  chainId: number;
  token: Address;
  recipient: Address;
  amount: string;
}

export interface FundingReference {
  result: "funded";
  mode: "standby";
  exerciseTx: Hex;
  blockNumber: string;
  blockHash: Hex;
  blockTimestamp: string;
  signer: Address;
  route: Address;
  commitmentId: string;
  amountReceived: string;
  mockUstbSpent: string;
  maxInput: string;
  /** Balances and nonce at the funded checkpoint, read after the exercise receipt. */
  treasuryUsdcAfter: string;
  treasuryNonceAfter: number;
  vendorUsdcAtFunding: string;
}

export interface PaymentAttempt {
  signer: Address;
  nonce: number;
  token: Address;
  recipient: Address;
  amount: string;
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  signedTx: Hex;
  expectedHash: Hex;
}

export interface PaymentConfirmation {
  hash: Hex;
  blockNumber: string;
  blockHash: Hex;
  blockTimestamp: string;
  transferLog: { address: Address; from: Address; to: Address; value: string; logIndex: number };
  via: string;
}

export interface AcceptedCredit {
  ackId: string;
  intentId: string;
  paymentTxHash: Hex;
  creditedUsd: string;
  scenarioTime: string;
}

export interface Hold {
  stage: string;
  reasons: string[];
}

export interface HistoryEntry {
  stage: Stage | "note";
  wallTime: string;
  pid: number;
  note: string;
}

export interface JobRecord {
  schema: typeof JOB_SCHEMA;
  jobId: string;
  stage: Stage;
  approvedIntent: RecordedIntent;
  funding: FundingReference;
  deployment: { chainId: number; genesisHash: Hex; addresses: Addresses };
  /** The operations decision's overflow batch the dispatch is for. */
  overflowImageEquivalents: string;
  payment?: PaymentAttempt;
  paymentConfirmation?: PaymentConfirmation;
  credit?: AcceptedCredit;
  dispatchId?: string;
  hold?: Hold;
  history: HistoryEntry[];
}

export interface DispatchRecord {
  dispatchId: string;
  jobId: string;
  intentId: string;
  paymentTxHash: Hex;
  creditAckId: string;
  overflowImageEquivalents: string;
  scenarioTime: string;
  wallTime: string;
  evidenceKind: string;
}

/*//////////////////////////////////////////////////////////////
                             PATHS
//////////////////////////////////////////////////////////////*/

export const jobPath = (stateDir: string, jobId: string) => path.join(stateDir, `${jobId}.job.json`);
const lockPath = (stateDir: string, jobId: string) => path.join(stateDir, `${jobId}.lock`);
const ledgerPath = (stateDir: string) => path.join(stateDir, "dispatch-ledger.json");

/*//////////////////////////////////////////////////////////////
                          ATOMIC WRITE
//////////////////////////////////////////////////////////////*/

export function atomicWriteJson(file: string, value: unknown) {
  const dir = path.dirname(file);
  mkdirSync(dir, { recursive: true });

  const tmp = `${file}.tmp-${process.pid}`;
  const fd = openSync(tmp, "w");
  try {
    writeFileSync(fd, `${json(value, 2)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }

  renameSync(tmp, file);

  const dirFd = openSync(dir, "r");
  try {
    fsyncSync(dirFd);
  } finally {
    closeSync(dirFd);
  }
}

/*//////////////////////////////////////////////////////////////
                          JOB RECORD
//////////////////////////////////////////////////////////////*/

const STAGES: readonly Stage[] = ["funded", "payment-signed", "payment-confirmed", "credit-accepted", "dispatched", "held"];

function valid(ok: unknown, file: string, what: string): asserts ok {
  if (!ok) throw new Error(`job record ${file} is invalid: ${what}`);
}

/** Loads and structurally validates a job record. Throws on a missing, partial or inconsistent record. */
export function loadJob(stateDir: string, jobId: string): JobRecord {
  const file = jobPath(stateDir, jobId);
  valid(existsSync(file), file, "missing");

  let record: JobRecord;
  try {
    record = JSON.parse(readFileSync(file, "utf8")) as JobRecord;
  } catch (error) {
    throw new Error(`job record ${file} is invalid: not parseable JSON (${(error as Error).message})`);
  }

  valid(record.schema === JOB_SCHEMA, file, `schema ${record.schema}`);
  valid(record.jobId === jobId, file, `job id ${record.jobId}`);
  valid(STAGES.includes(record.stage), file, `stage ${record.stage}`);
  valid(record.approvedIntent?.intentId && record.approvedIntent.amount, file, "approved intent");
  valid(record.funding?.result === "funded" && record.funding.exerciseTx, file, "funding reference");
  valid(record.deployment?.addresses?.usdc && record.deployment.genesisHash, file, "deployment evidence");
  valid(Array.isArray(record.history), file, "history");

  const after = (s: Stage) => STAGES.indexOf(record.stage) >= STAGES.indexOf(s) && record.stage !== "held";
  if (after("payment-signed")) {
    const p = record.payment;
    valid(p?.signedTx && p.expectedHash && Number.isInteger(p.nonce), file, "payment attempt");
    valid(keccak256(p.signedTx) === p.expectedHash, file, "saved signed bytes do not hash to the saved expected hash");
  }
  if (after("payment-confirmed")) valid(record.paymentConfirmation?.hash === record.payment?.expectedHash, file, "payment confirmation");
  if (after("credit-accepted")) valid(record.credit?.ackId, file, "accepted credit");
  if (after("dispatched")) valid(record.dispatchId, file, "dispatch id");
  if (record.stage === "held") valid(record.hold?.reasons?.length, file, "hold reasons");

  return record;
}

export function jobExists(stateDir: string, jobId: string) {
  return existsSync(jobPath(stateDir, jobId));
}

/** Appends a history entry, moves the record to `stage`, and writes it atomically. */
export function saveJob(stateDir: string, record: JobRecord, stage: Stage, note: string) {
  record.stage = stage;
  record.history.push({ stage, wallTime: new Date().toISOString(), pid: process.pid, note });
  atomicWriteJson(jobPath(stateDir, record.jobId), record);
}

/*//////////////////////////////////////////////////////////////
                     SINGLE-EXECUTOR LOCK
//////////////////////////////////////////////////////////////*/

function pidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Claims the job for this process. Exclusive create, so a second live executor is refused. A lock left by a process
 * that has exited (for example one killed mid-payment) is stale and is taken over. Single-host, single-executor
 * scope: concurrent executors on other hosts, or a racing takeover of the same stale lock, are not supported.
 */
export function acquireExecutorLock(stateDir: string, jobId: string, say: (line: string) => void): () => void {
  const file = lockPath(stateDir, jobId);
  const claim = () => writeFileSync(file, `${process.pid}\n`, { flag: "wx" });

  try {
    claim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const holder = Number(readFileSync(file, "utf8").trim());
    if (Number.isInteger(holder) && holder > 0 && pidAlive(holder)) {
      throw new Error(`job ${jobId} is claimed by live settlement executor pid ${holder}; refusing a second executor`);
    }
    say(`executor lock: stale lock from pid ${holder} (process exited); taking over as pid ${process.pid}`);
    unlinkSync(file);
    claim();
  }

  return () => {
    if (existsSync(file) && Number(readFileSync(file, "utf8").trim()) === process.pid) unlinkSync(file);
  };
}

/*//////////////////////////////////////////////////////////////
                        DISPATCH LEDGER
//////////////////////////////////////////////////////////////*/

interface Ledger {
  schema: typeof LEDGER_SCHEMA;
  dispatches: Record<string, DispatchRecord>;
}

export function readLedger(stateDir: string): Ledger {
  const file = ledgerPath(stateDir);
  if (!existsSync(file)) return { schema: LEDGER_SCHEMA, dispatches: {} };
  const ledger = JSON.parse(readFileSync(file, "utf8")) as Ledger;
  if (ledger.schema !== LEDGER_SCHEMA || typeof ledger.dispatches !== "object") {
    throw new Error(`dispatch ledger ${file} is invalid`);
  }
  return ledger;
}

/** Dispatch records for `jobId`. Keyed by job ID, so this is 0 or 1. */
export function dispatchCount(stateDir: string, jobId: string) {
  return Object.values(readLedger(stateDir).dispatches).filter((d) => d.jobId === jobId).length;
}

export function existingDispatch(stateDir: string, jobId: string): DispatchRecord | undefined {
  return readLedger(stateDir).dispatches[jobId];
}

/** Writes the job's dispatch record unless one exists; returns whichever record is durable. */
export function recordDispatchOnce(stateDir: string, record: DispatchRecord): { dispatch: DispatchRecord; created: boolean } {
  const ledger = readLedger(stateDir);
  const existing = ledger.dispatches[record.jobId];
  if (existing) return { dispatch: existing, created: false };

  ledger.dispatches[record.jobId] = record;
  atomicWriteJson(ledgerPath(stateDir), ledger);
  return { dispatch: record, created: true };
}
