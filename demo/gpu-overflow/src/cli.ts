// GPU Overflow CLI: operations decision -> treasury policy -> funding result -> settlement -> credit-gated dispatch.
//
//   node src/cli.ts spot|standby|compare|calibrate [--port 8545] [--credit-delay-ms 3000]
//   node src/cli.ts decide [overflow|lighter|exact-deadline|unavailable]
//   node src/cli.ts quiet-night [--port 8545]
//   node src/cli.ts settle-case [before-broadcast|after-broadcast|intent-mismatch|nonce-conflict|all] [--port 8545]
//   node src/cli.ts settle --rpc <url> --state <dir> [--crash-at before-broadcast|after-broadcast]
//                          [--vendor-intent wrong-recipient] [--mismatched-credit-first] [--replay-credit]
//                          [--credit-delay-ms 3000]
//
// `decide` runs the operations decision alone, offline, with no chain and no funding path. `spot`, `standby`,
// `compare` and `calibrate` each start their own fresh Anvil node (genesis before the first fixture event), deploy and
// bootstrap the GPU fixture with the existing Standby forge scripts, replay the fixture clock with explicit
// timestamps, and stop Anvil when they finish. `spot`, `standby` and `compare` then settle in-process.
//
// `settle-case` is the recovery harness: it owns one Anvil per case and runs separate `settle` processes against it.
// `settle` is one settlement executor process for one job record on an Anvil it does not own. Exit status: 0
// dispatched, 3 held for review, 4 payment pending.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { REPO_ROOT, sameJson, type Ctx } from "./chain.ts";
import { CASES, chainEvidenceSinceFunding, freshStateDir, runCase, stateDirFor, vendorTransfersFromGenesis, type SettlementCase } from "./cases.ts";
import { EVENING_CHECKPOINT, JOB, TOP_UP, WORKLOAD_CASES, type WorkloadCase } from "./fixture.ts";
import { dispatchCount } from "./jobstore.ts";
import { decideCheckpoint, describeDecision, iso } from "./operations.ts";
import { runQuietNight } from "./quiet.ts";
import { runMode, type FundingOutcome, type Mode } from "./run.ts";
import { settle, writeFundedCheckpoint, type CrashPoint } from "./settlement.ts";
import type { IntentVariant } from "./vendor.ts";

const args = process.argv.slice(2);
const command = args[0];
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const port = Number(option("--port") ?? 8545);
const creditDelayMs = Number(option("--credit-delay-ms") ?? 3000);

const say = (line: string) => console.log(line);

function build() {
  say("== forge build");
  execFileSync("forge", ["build"], { cwd: REPO_ROOT, stdio: ["ignore", "ignore", "inherit"] });
}

/**
 * Runs one workload case through the decision function and checks it against the case's independently stated
 * expectations. Offline: a non-request decision never reaches treasury or a funding path.
 */
function decideCase(name: WorkloadCase) {
  const c = WORKLOAD_CASES[name];
  const d = decideCheckpoint(EVENING_CHECKPOINT, c.workload, c.option);

  say(`\n== operations decision: ${name} (offline; no chain, no treasury, no funding path)`);
  for (const line of describeDecision(d)) say(`   ${line}`);

  const expect = c.expect as Record<string, unknown>;
  assert.equal(d.kind, expect.kind, `${name}: decision kind`);
  assert.equal(d.estimate.totalWork, expect.totalWork, `${name}: total work`);
  assert.equal(iso(d.estimate.internalOnlyCompletion), expect.internalOnlyCompletion, `${name}: internal completion`);
  if (d.kind === "request-top-up") {
    assert.equal(d.overflow.excess, expect.excess, `${name}: excess`);
    assert.equal(iso(d.overflow.internalBatchCompletion), expect.internalBatchCompletion, `${name}: internal batch`);
    assert.equal(iso(d.overflow.overflowCompletion), expect.overflowCompletion, `${name}: overflow batch`);
    assert.equal(d.request.topUp, EVENING_CHECKPOINT.approvedTopUp, `${name}: exact top-up`);
  } else {
    assert.ok(!("request" in d), `${name}: no request emitted`);
  }
  if (d.kind === "hold") assert.match(d.reason, /unavailable/, `${name}: hold names the unavailable option`);

  say(`   CHECK PASS: matches the stated expectation (${expect.kind})`);
  return d;
}

function decideAll(names: WorkloadCase[]) {
  for (const name of names) decideCase(name);
}

/*//////////////////////////////////////////////////////////////
                 IN-PROCESS SETTLEMENT (ORDINARY RUNS)
//////////////////////////////////////////////////////////////*/

/**
 * What follows funding in an ordinary run, on the run's own Anvil. Spot (short) never enters settlement: zero vendor
 * transfers and zero dispatches. Standby (funded) writes the funded checkpoint and settles through the credit gate,
 * then replays the matching credit and reloads from disk, both of which must return the same dispatch.
 */
function settlementAfterFunding(stateDir: string) {
  return async (ctx: Ctx, outcome: FundingOutcome) => {
    if (outcome.result === "short") {
      const v = await vendorTransfersFromGenesis(ctx);
      const dispatches = dispatchCount(stateDir, JOB.jobId);
      say(`\n[spot] == settlement NOT ENTERED: funding SHORT (${outcome.received} of ${outcome.requested} raw MockUSDC)`);
      say(`[spot]   vendor MockUSDC Transfer logs since genesis ${v.transfers} (CHAIN); vendor balance ${v.vendorBalance} (CHAIN); dispatches ${dispatches} (SIMULATED ledger)`);
      assert.equal(v.transfers, 0, "spot: zero vendor transfers");
      assert.equal(v.vendorBalance, 0n, "spot: vendor balance zero");
      assert.equal(dispatches, 0, "spot: zero dispatches");
      return { entered: false, vendorTransfers: v.transfers, vendorBalance: v.vendorBalance, dispatches };
    }

    say(`\n[standby] == settlement (in-process executor; this CLI process owns Anvil ${ctx.rpcUrl} and stops it at the end)`);
    await writeFundedCheckpoint(ctx, stateDir, outcome.handoff, say);
    const run = (extra: { mismatchedCreditFirst?: boolean; replayCredit?: boolean }) =>
      settle({ rpcUrl: ctx.rpcUrl, stateDir, jobId: JOB.jobId, creditDelayMs, log: say, ...extra });

    const first = await run({ mismatchedCreditFirst: true });
    assert.equal(first.status, "dispatched", "standby settles to dispatch");
    if (first.status !== "dispatched") return;
    assert.ok(first.createdDispatch, "the first matching credit creates the dispatch");
    assert.ok((first.events.creditPendingDispatchCounts as number[]).every((c) => c === 0), "zero dispatches while credit is pending");
    assert.equal((first.events.mismatchedCredit as { dispatchCountAfter: number }).dispatchCountAfter, 0, "zero dispatches after a mismatched acknowledgment");

    const chain = await chainEvidenceSinceFunding(ctx, first.record);
    assert.equal(chain.matchingTransferLogs, 1, "exactly one matching vendor transfer");
    assert.equal(chain.vendorDelta, TOP_UP, "vendor balance increased by 10,000 MockUSDC");
    assert.equal(chain.exerciseRouterTxs, 0, "no further exercise after funding");
    assert.equal(chain.treasuryTxs.length, 1, "one treasury transaction after funding");

    say(`\n[standby] == replay the matching simulated credit (same process)`);
    const replay = await run({ replayCredit: true });
    say(`\n[standby] == reload the job from disk after dispatch (same process; separate-process restarts are in settle-case)`);
    const reload = await run({});
    assert.ok(replay.status === "dispatched" && reload.status === "dispatched");
    assert.equal(replay.dispatch.dispatchId, first.dispatch.dispatchId, "replay keeps the dispatch ID");
    assert.equal(reload.dispatch.dispatchId, first.dispatch.dispatchId, "reload keeps the dispatch ID");
    assert.equal(dispatchCount(stateDir, JOB.jobId), 1, "one dispatch record");

    return {
      entered: true,
      paymentTx: first.record.paymentConfirmation!.hash,
      paymentBlockTimestamp: first.record.paymentConfirmation!.blockTimestamp,
      chain,
      creditPendingDispatchCounts: first.events.creditPendingDispatchCounts,
      mismatchedCredit: first.events.mismatchedCredit,
      acceptedCredit: first.record.credit,
      dispatch: first.dispatch,
      dispatchesAfterReplayAndReload: dispatchCount(stateDir, JOB.jobId),
    };
  };
}

function ordinaryRun(mode: Mode, enforceFrozen: boolean, scope: string) {
  const stateDir = freshStateDir(stateDirFor(scope, mode));
  return runMode(mode, { port, enforceFrozen, log: say, afterFunding: enforceFrozen ? settlementAfterFunding(stateDir) : undefined });
}

async function compare(enforceFrozen: boolean) {
  say("\n== operations decision cases (same decision function as the funding runs)");
  decideAll(Object.keys(WORKLOAD_CASES) as WorkloadCase[]);

  const scope = enforceFrozen ? "compare" : "calibrate";
  const spot = await ordinaryRun("spot", enforceFrozen, scope);
  const standby = await ordinaryRun("standby", enforceFrozen, scope);

  say("\n== operations request parity");
  const requestEqual = sameJson(spot.request, standby.request);
  say(`  ${requestEqual ? "EQUAL " : "DIFFER"}  top-up request handed to treasury (job, plan, raw amount, vendor, decision time)`);
  if (!requestEqual) throw new Error("the two funding modes received different operations requests");

  say("\n== starting-state comparison (pre-admission, both fresh chains)");
  // Block numbers are not compared: forge sends a script's transactions concurrently and Anvil batches them
  // into a varying number of blocks, so the number carries no state. The fixture clock is compared instead.
  const clockEqual = spot.start.block.timestamp === standby.start.block.timestamp;
  say(`  ${clockEqual ? "EQUAL " : "DIFFER"}  fixture clock (latest block timestamp ${spot.start.block.timestamp})`);
  if (!clockEqual) throw new Error("fixture clock differs between the runs");

  const groups = [
    "chainId",
    "addresses",
    "service",
    "poolId",
    "pool",
    "lpRange",
    "supportingCapacity",
    "obligation",
    "nextCommitmentId",
    "balances",
    "allowances",
    "eligibility",
  ] as const;

  let allEqual = true;
  for (const group of groups) {
    const equal = sameJson(spot.start[group], standby.start[group]);
    allEqual &&= equal;
    say(`  ${equal ? "EQUAL " : "DIFFER"}  ${group}`);
  }
  if (!allEqual) throw new Error("pre-admission states differ between the runs");

  const s1 = (spot.evidence.trade1 as any).after;
  const t1 = (standby.evidence.trade1 as any).after;
  say(`\n== trade 1 parity: same requested output; S after spot ${s1.supportingCapacity}, standby ${t1.supportingCapacity}`);
  if (s1.supportingCapacity !== t1.supportingCapacity) throw new Error("trade 1 outcome differs between runs");

  const sf = spot.evidence.fundingResult as any;
  const tf = standby.evidence.fundingResult as any;
  say(`\n== funding result: spot ${sf.result.toUpperCase()} (${sf.received} of ${sf.requested} raw); standby ${tf.result.toUpperCase()} (${tf.received} of ${tf.requested} raw)`);

  if (enforceFrozen) {
    const ss = spot.evidence.settlement as any;
    const ts = standby.evidence.settlement as any;
    say(`== settlement: spot not entered (vendor transfers ${ss.vendorTransfers}, dispatches ${ss.dispatches}); standby paid ${ts.paymentTx} (matching transfers ${ts.chain.matchingTransferLogs}, vendor delta ${ts.chain.vendorDelta}), dispatch ${ts.dispatch.dispatchId} (dispatches ${ts.dispatchesAfterReplayAndReload})`);
  }
}

/*//////////////////////////////////////////////////////////////
                    SETTLEMENT EXECUTOR PROCESS
//////////////////////////////////////////////////////////////*/

async function settleCommand() {
  const rpcUrl = option("--rpc");
  const stateDir = option("--state");
  if (!rpcUrl || !stateDir) {
    console.error("settle needs --rpc <url> and --state <dir>");
    process.exit(2);
  }
  const crashAt = option("--crash-at") as CrashPoint | undefined;
  if (crashAt !== undefined && crashAt !== "before-broadcast" && crashAt !== "after-broadcast") {
    console.error(`unknown --crash-at '${crashAt}'`);
    process.exit(2);
  }
  const intentVariant = (option("--vendor-intent") ?? "approved") as IntentVariant;
  if (intentVariant !== "approved" && intentVariant !== "wrong-recipient") {
    console.error(`unknown --vendor-intent '${intentVariant}'`);
    process.exit(2);
  }

  const outcome = await settle({
    rpcUrl,
    stateDir,
    jobId: JOB.jobId,
    intentVariant,
    crashAt,
    mismatchedCreditFirst: flag("--mismatched-credit-first"),
    replayCredit: flag("--replay-credit"),
    creditDelayMs,
    log: say,
  });
  process.exitCode = outcome.status === "dispatched" ? 0 : outcome.status === "held" ? 3 : 4;
}

async function settleCases(which: string | undefined) {
  const names = which === undefined || which === "all" ? [...CASES] : [which as SettlementCase];
  if (!names.every((n) => (CASES as readonly string[]).includes(n))) {
    console.error(`unknown case '${which}'; expected one of ${CASES.join(", ")}, all`);
    process.exit(2);
  }
  for (const name of names) await runCase(name, port, say);
  say(`\n== settlement cases passed: ${names.join(", ")}`);
}

async function main() {
  if (command === "decide") {
    const name = args[1] as WorkloadCase | undefined;
    if (name !== undefined && !(name in WORKLOAD_CASES)) {
      console.error(`unknown case '${name}'; expected one of ${Object.keys(WORKLOAD_CASES).join(", ")}`);
      process.exit(2);
    }
    decideAll(name ? [name] : (Object.keys(WORKLOAD_CASES) as WorkloadCase[]));
    return;
  }

  if (command === "settle") {
    await settleCommand();
    return;
  }

  build();

  if (command === "spot" || command === "standby") {
    await ordinaryRun(command as Mode, true, "single");
  } else if (command === "settle-case") {
    await settleCases(args[1]?.startsWith("--") ? undefined : args[1]);
  } else if (command === "compare") {
    await compare(true);
  } else if (command === "calibrate") {
    await compare(false);
  } else if (command === "quiet-night") {
    await runQuietNight({ port, log: say });
  } else {
    console.error(
      "usage: node src/cli.ts spot|standby|compare|calibrate [--port 8545] [--credit-delay-ms 3000]\n" +
        "       node src/cli.ts decide [overflow|lighter|exact-deadline|unavailable]\n" +
        "       node src/cli.ts quiet-night [--port 8545]\n" +
        `       node src/cli.ts settle-case [${CASES.join("|")}|all] [--port 8545]\n` +
        "       node src/cli.ts settle --rpc <url> --state <dir> [--crash-at before-broadcast|after-broadcast] [--vendor-intent wrong-recipient] [--mismatched-credit-first] [--replay-credit] [--credit-delay-ms 3000]",
    );
    process.exit(2);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
