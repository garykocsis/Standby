// Settlement acceptance cases (R5, R6) and the shared chain evidence they report.
//
// Process ownership: the harness process (`node src/cli.ts settle-case ...`) starts one fresh Anvil per case, owns it
// for the whole case, funds the job once in-process through the Session 02 Standby run, and writes the funded
// checkpoint. It then runs distinct `node src/cli.ts settle` child processes one after another against the same RPC
// endpoint and the same durable job record. A child never starts or stops Anvil. The harness stops Anvil when the
// case ends, pass or fail.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getAbiItem, type Address, type Hex } from "viem";
import { foundry } from "viem/chains";

import { REPO_ROOT, balanceOf, hookRead, json, makeContext, startAnvil, type Commitment, type Ctx } from "./chain.ts";
import { ACCOUNTS, JOB, TOP_UP, VENDOR } from "./fixture.ts";
import { atomicWriteJson, dispatchCount, existingDispatch, jobPath, loadJob, type JobRecord } from "./jobstore.ts";
import { runMode } from "./run.ts";
import { ERC20, writeFundedCheckpoint } from "./settlement.ts";

export const CASES = ["before-broadcast", "after-broadcast", "intent-mismatch", "nonce-conflict", "checkpoint-conflict"] as const;
export type SettlementCase = (typeof CASES)[number];

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "cli.ts");
const TRANSFER_EVENT = getAbiItem({ abi: ERC20, name: "Transfer" });

export const stateDirFor = (...parts: string[]) => path.join(REPO_ROOT, "demo/gpu-overflow/runs/state", ...parts);

/** Starts a job with no prior state: removes and recreates its state directory. */
export function freshStateDir(dir: string) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

/*//////////////////////////////////////////////////////////////
                         CHAIN EVIDENCE
//////////////////////////////////////////////////////////////*/

/**
 * Chain facts after the funded checkpoint (blocks after the funding exercise's block): MockUSDC `Transfer` logs from
 * the treasury, the matching ones (to the approved recipient for the exact amount), every transaction the treasury
 * sent, every transaction sent to the ExerciseRouter, and the vendor balance delta since funding.
 */
export async function chainEvidenceSinceFunding(ctx: Ctx, record: JobRecord) {
  const f = record.funding;
  const a = record.approvedIntent;
  const fromBlock = BigInt(f.blockNumber) + 1n;
  const latest = await ctx.pub.getBlockNumber({ cacheTime: 0 }); // uncached: viem otherwise reuses a recent value

  const treasuryTransfers = await ctx.pub.getLogs({
    address: a.token,
    event: TRANSFER_EVENT,
    args: { from: f.signer },
    fromBlock,
    toBlock: latest,
  });
  const matching = treasuryTransfers.filter((l) => l.args.to?.toLowerCase() === a.recipient.toLowerCase() && l.args.value === BigInt(a.amount));

  const treasuryTxs: { hash: Hex; nonce: number; to: Address | null; block: bigint }[] = [];
  let exerciseRouterTxs = 0;
  for (let n = fromBlock; n <= latest; n++) {
    const block = await ctx.pub.getBlock({ blockNumber: n, includeTransactions: true });
    for (const tx of block.transactions) {
      if (tx.to && tx.to.toLowerCase() === f.route.toLowerCase()) exerciseRouterTxs++;
      if (tx.from.toLowerCase() === f.signer.toLowerCase()) treasuryTxs.push({ hash: tx.hash, nonce: tx.nonce, to: tx.to, block: n });
    }
  }

  const vendorNow = await balanceOf(ctx, a.token, a.recipient);
  const commitment = await hookRead<Commitment>(ctx, "commitment", [BigInt(f.commitmentId)]);

  return {
    evidenceKind: "CHAIN (logs, blocks and balances after the funded checkpoint)",
    fundedCheckpointBlock: BigInt(f.blockNumber),
    latestBlock: latest,
    matchingTransferLogs: matching.length,
    matchingTransferTxs: matching.map((l) => l.transactionHash),
    treasuryTransferLogs: treasuryTransfers.length,
    treasuryTxs,
    exerciseRouterTxs,
    vendorBalance: vendorNow,
    vendorDelta: vendorNow - BigInt(f.vendorUsdcAtFunding),
    wrongRecipientBalance: await balanceOf(ctx, a.token, VENDOR.wrongRecipient),
    treasuryNonce: await ctx.pub.getTransactionCount({ address: f.signer }),
    remainingEntitlement: commitment.remainingEntitlement,
    aggregateObligation: await hookRead<bigint>(ctx, "aggregateObligation"),
  };
}

/** Spot: every MockUSDC transfer the vendor deposit address ever received on this chain. */
export async function vendorTransfersFromGenesis(ctx: Ctx) {
  const logs = await ctx.pub.getLogs({
    address: ctx.addresses.usdc,
    event: TRANSFER_EVENT,
    args: { to: VENDOR.depositAddress },
    fromBlock: 0n,
    toBlock: "latest",
  });
  return { transfers: logs.length, vendorBalance: await balanceOf(ctx, ctx.addresses.usdc, VENDOR.depositAddress) };
}

/*//////////////////////////////////////////////////////////////
                           HARNESS
//////////////////////////////////////////////////////////////*/

interface ChildResult {
  label: string;
  pid: number;
  status: number | null;
  signal: NodeJS.Signals | null;
}

export async function runCase(name: SettlementCase, port: number, say: (line: string) => void) {
  const stateDir = freshStateDir(stateDirFor("settlement-case", name));
  const anvil = await startAnvil(port);
  say(`\n######## settlement case: ${name}`);
  say(`[harness pid ${process.pid}] owns Anvil ${anvil.rpcUrl} for this case; fresh chain; fresh job state ${stateDir}`);

  try {
    let record!: JobRecord;
    await runMode("standby", {
      port,
      rpcUrl: anvil.rpcUrl,
      enforceFrozen: true,
      log: say,
      evidenceFile: `settlement-case-${name}-funding.json`,
      afterFunding: async (ctx, outcome) => {
        assert.equal(outcome.result, "funded", "the case starts from verified full funding");
        if (outcome.result !== "funded") return;
        record = await writeFundedCheckpoint(ctx, stateDir, outcome.handoff, say);
        return { fundedCheckpoint: jobPath(stateDir, record.jobId) };
      },
    });

    const ctx = makeContext(anvil.rpcUrl, record.deployment.addresses);
    const children: ChildResult[] = [];
    const child = (label: string, flags: string[]): ChildResult => {
      say(`\n---- [harness] settlement process ${children.length + 1}: ${label}`);
      const r = spawnSync(
        process.execPath,
        [CLI, "settle", "--rpc", anvil.rpcUrl, "--state", stateDir, "--credit-delay-ms", "2000", ...flags],
        { stdio: "inherit" },
      );
      const result = { label, pid: r.pid ?? -1, status: r.status, signal: r.signal };
      say(`---- [harness] process ${children.length + 1} (pid ${result.pid}) exited: ${r.signal ? `signal ${r.signal}` : `status ${r.status}`}`);
      children.push(result);
      return result;
    };
    const reload = () => loadJob(stateDir, JOB.jobId);

    const evidence: Record<string, unknown> = { case: name, anvilOwner: `harness pid ${process.pid}`, rpcUrl: anvil.rpcUrl, stateDir };

    if (name === "before-broadcast" || name === "after-broadcast" || name === "nonce-conflict" || name === "checkpoint-conflict") {
      const crashAt = name === "after-broadcast" || name === "checkpoint-conflict" ? "after-broadcast" : "before-broadcast";
      const p1 = child(`pay, interrupted ${crashAt}`, ["--crash-at", crashAt]);
      assert.equal(p1.signal, "SIGKILL", "the first settlement process was killed at the interruption point");

      const saved = reload();
      const hash = saved.payment!.expectedHash;
      assert.equal(saved.stage, "payment-signed", "the signed attempt survived process exit");
      assert.equal(saved.paymentConfirmation, undefined, "no receipt confirmation was persisted");
      const chainTx = await ctx.pub.getTransaction({ hash }).catch(() => null);
      const atExit = await chainEvidenceSinceFunding(ctx, saved);
      say(`[harness] after exit: record stage '${saved.stage}', persisted hash ${hash}, nonce ${saved.payment!.nonce}; chain has the hash: ${chainTx ? `yes (block ${chainTx.blockNumber})` : "no"}; matching transfers ${atExit.matchingTransferLogs}; vendor delta ${atExit.vendorDelta}`);

      if (crashAt === "before-broadcast") {
        assert.equal(chainTx, null, "nothing was broadcast before exit");
        assert.equal(atExit.matchingTransferLogs, 0, "zero matching transfers before resume");
        assert.equal(atExit.treasuryNonce, saved.payment!.nonce, "the saved nonce is still unused");
      } else {
        assert.ok(chainTx && chainTx.blockNumber !== null, "the original transaction was submitted (and mined) before exit");
        assert.equal(atExit.matchingTransferLogs, 1, "the submitted transfer is on chain");
      }
      evidence.afterExit = { persistedHash: hash, nonce: saved.payment!.nonce, recordStage: saved.stage, chainHasHash: !!chainTx, chain: atExit };

      if (name === "checkpoint-conflict") {
        // Harness-edited conflict: the record's funded checkpoint names a funding block hash the live chain does not
        // have. The payment receipt on chain still matches the saved hash exactly.
        const conflicting = { ...saved, funding: { ...saved.funding, blockHash: `0x${"ab".repeat(32)}` as Hex } };
        atomicWriteJson(jobPath(stateDir, saved.jobId), conflicting);
        say(`[harness] EDITED funded checkpoint: recorded funding block hash ${saved.funding.blockHash} -> ${conflicting.funding.blockHash} (live chain unchanged; matching payment receipt ${hash} is on chain)`);
        const receiptBefore = await ctx.pub.getTransactionReceipt({ hash });
        assert.equal(receiptBefore.status, "success", "a successful payment receipt for the saved hash exists");

        const p2 = child("resume against a conflicting funded checkpoint", []);
        assert.equal(p2.status, 3, "resume holds");
        const held = reload();
        assert.equal(held.stage, "held");
        assert.equal(held.hold!.stage, "reconcile");
        assert.ok(held.hold!.reasons.some((r) => r.startsWith("funding receipt (chain)")), "hold names the funding receipt conflict");
        assert.equal(held.paymentConfirmation, undefined, "the matching payment receipt was not accepted");
        assert.equal(held.credit, undefined, "no credit accepted");
        assert.equal(held.dispatchId, undefined);
        assert.equal(dispatchCount(stateDir, JOB.jobId), 0, "zero dispatches");

        const p3 = child("restart a held job", []);
        assert.equal(p3.status, 3, "a held job stays held for review");
        const after = await chainEvidenceSinceFunding(ctx, saved);
        assert.equal(after.matchingTransferLogs, 1, "the one payment on chain is the original; nothing was resent");
        assert.equal(after.treasuryTxs.length, 1);
        assert.equal(after.exerciseRouterTxs, 0);
        assert.equal(reload().credit, undefined);
        assert.equal(dispatchCount(stateDir, JOB.jobId), 0);
        evidence.result = { editedBlockHash: conflicting.funding.blockHash, hold: held.hold, chain: after, paymentConfirmed: false, creditAccepted: false, dispatches: 0 };
        say(`[harness] CASE PASS ${name}: HOLD (${held.hold!.reasons.join("; ")}); matching payment receipt NOT accepted; credit not accepted; dispatches 0; on-chain matching transfers ${after.matchingTransferLogs} (the original), treasury txs ${after.treasuryTxs.length}`);
      } else if (name === "nonce-conflict") {
        // Harness-injected conflict: a different treasury transaction consumes the saved nonce.
        const injected = await ctx.wallet.sendTransaction({ account: ACCOUNTS.treasury, chain: foundry, to: ACCOUNTS.treasury, value: 0n });
        await ctx.pub.waitForTransactionReceipt({ hash: injected });
        say(`[harness] INJECTED conflicting treasury transaction ${injected} (0-value self-send) consuming nonce ${saved.payment!.nonce}`);

        const p2 = child("resume against a consumed nonce", []);
        assert.equal(p2.status, 3, "resume holds");
        const held = reload();
        assert.equal(held.stage, "held");
        assert.ok(held.hold!.reasons.some((r) => r.includes("consumed without a receipt")), "hold names the consumed nonce");
        const after = await chainEvidenceSinceFunding(ctx, held);
        assert.equal(after.matchingTransferLogs, 0, "no vendor transfer");
        assert.equal(after.vendorDelta, 0n);
        assert.equal(after.exerciseRouterTxs, 0, "no further exercise");
        assert.equal(await ctx.pub.getTransaction({ hash }).catch(() => null), null, "the saved bytes were not rebroadcast");
        assert.equal(dispatchCount(stateDir, JOB.jobId), 0, "zero dispatches");
        evidence.result = { injected, hold: held.hold, chain: after, dispatches: 0 };
        say(`[harness] CASE PASS ${name}: HOLD (${held.hold!.reasons.join("; ")}); matching transfers 0; vendor delta 0; dispatches 0`);
      } else {
        const p2 = child("resume (replacement process)", crashAt === "before-broadcast" ? ["--mismatched-credit-first"] : []);
        assert.equal(p2.status, 0, "resume completes to dispatch");
        const done = reload();
        const final = await chainEvidenceSinceFunding(ctx, done);
        assert.equal(done.stage, "dispatched");
        assert.equal(done.paymentConfirmation!.hash, hash, "the resumed receipt hash equals the persisted hash");
        assert.equal(final.matchingTransferLogs, 1, "exactly one matching transfer from the funded checkpoint");
        assert.deepEqual(final.matchingTransferTxs, [hash]);
        assert.equal(final.vendorDelta, TOP_UP, "vendor balance increased by exactly 10,000 MockUSDC");
        assert.equal(final.exerciseRouterTxs, 0, "resume performed zero additional funding exercises");
        assert.equal(final.treasuryTxs.length, 1, "the treasury sent exactly one transaction after funding");
        assert.equal(final.treasuryTxs[0].hash, hash);
        assert.equal(final.treasuryTxs[0].nonce, saved.payment!.nonce, "no replacement payment with a new nonce");
        assert.equal(final.remainingEntitlement, 0n);
        const firstDispatch = done.dispatchId!;

        const p3 = child("restart after dispatch", []);
        const p4 = child("replay the matching credit acknowledgment", ["--replay-credit"]);
        assert.equal(p3.status, 0);
        assert.equal(p4.status, 0);
        const last = reload();
        assert.equal(last.dispatchId, firstDispatch, "restart and replay keep the same dispatch ID");
        assert.equal(existingDispatch(stateDir, JOB.jobId)!.dispatchId, firstDispatch);
        assert.equal(dispatchCount(stateDir, JOB.jobId), 1, "one dispatch record");
        const unchanged = await chainEvidenceSinceFunding(ctx, last);
        assert.equal(unchanged.matchingTransferLogs, 1, "restart and replay sent nothing");
        assert.equal(unchanged.treasuryTxs.length, 1);

        evidence.result = {
          persistedHash: hash,
          resumedReceiptHash: done.paymentConfirmation!.hash,
          resumedVia: done.paymentConfirmation!.via,
          chain: final,
          dispatchId: firstDispatch,
          dispatchesAfterRestartAndReplay: dispatchCount(stateDir, JOB.jobId),
        };
        say(`\n[harness] CASE PASS ${name}:`);
        say(`   persisted hash          ${hash}`);
        say(`   resumed receipt hash    ${done.paymentConfirmation!.hash} (${done.paymentConfirmation!.via})`);
        say(`   matching Transfer logs  ${final.matchingTransferLogs} since funded checkpoint block ${final.fundedCheckpointBlock} (CHAIN)`);
        say(`   vendor balance delta    ${final.vendorDelta} raw MockUSDC (CHAIN)`);
        say(`   no second exercise      ExerciseRouter txs after funding: ${final.exerciseRouterTxs}; treasury txs after funding: ${final.treasuryTxs.length} (nonce ${final.treasuryTxs[0].nonce}); remaining entitlement ${final.remainingEntitlement} (CHAIN)`);
        say(`   dispatch                ${firstDispatch}; after restart and replay: same ID, ${dispatchCount(stateDir, JOB.jobId)} record (SIMULATED)`);
      }
    } else {
      /* intent-mismatch: wrong recipient presented after confirmed funding. */
      const p1 = child("pay with a wrong-recipient intent presented after funding", ["--vendor-intent", "wrong-recipient"]);
      assert.equal(p1.status, 3, "the payment-stage check holds");
      const held = reload();
      assert.equal(held.stage, "held");
      assert.equal(held.hold!.stage, "payment");
      assert.equal(held.hold!.reasons.length, 1, "one failed check");
      assert.match(held.hold!.reasons[0], /^recipient:/, "the recipient is the failed check");
      assert.equal(held.payment, undefined, "nothing was signed");

      const p2 = child("restart a held job", []);
      assert.equal(p2.status, 3, "a held job stays held for review");
      const after = await chainEvidenceSinceFunding(ctx, reload());
      assert.equal(after.treasuryTransferLogs, 0, "zero vendor transfers");
      assert.equal(after.treasuryTxs.length, 0, "the treasury sent nothing after funding");
      assert.equal(after.treasuryNonce, held.funding.treasuryNonceAfter);
      assert.equal(after.vendorDelta, 0n);
      assert.equal(after.wrongRecipientBalance, 0n);
      assert.equal(after.exerciseRouterTxs, 0);
      assert.equal(dispatchCount(stateDir, JOB.jobId), 0, "zero dispatches");
      evidence.result = { hold: held.hold, chain: after, dispatches: 0 };
      say(`\n[harness] CASE PASS ${name}: payment-stage HOLD (${held.hold!.reasons[0]}); treasury transfers ${after.treasuryTransferLogs}; vendor delta ${after.vendorDelta}; wrong-recipient balance ${after.wrongRecipientBalance}; dispatches 0`);
    }

    evidence.processes = children;
    writeFileSync(path.join(REPO_ROOT, "demo/gpu-overflow/runs", `settlement-case-${name}.json`), json(evidence, 2));
    return evidence;
  } finally {
    await anvil.stop();
    say(`[harness pid ${process.pid}] stopped Anvil ${anvil.rpcUrl}`);
  }
}
