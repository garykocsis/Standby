// GPU Overflow CLI: operations decision -> treasury policy -> funding result.
//
//   node src/cli.ts spot|standby|compare|calibrate [--port 8545]
//   node src/cli.ts decide [overflow|lighter|exact-deadline|unavailable]
//
// `decide` runs the operations decision alone, offline, with no chain and no funding path. The other commands
// each start their own fresh Anvil node (genesis before the first fixture event), deploy and bootstrap the GPU
// fixture with the existing Standby forge scripts, and replay the fixture clock with explicit timestamps.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { REPO_ROOT, sameJson } from "./chain.ts";
import { EVENING_CHECKPOINT, WORKLOAD_CASES, type WorkloadCase } from "./fixture.ts";
import { decideCheckpoint, describeDecision, iso } from "./operations.ts";
import { runMode, type Mode } from "./run.ts";

const args = process.argv.slice(2);
const command = args[0];
const portIndex = args.indexOf("--port");
const port = portIndex >= 0 ? Number(args[portIndex + 1]) : 8545;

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

async function compare(enforceFrozen: boolean) {
  say("\n== operations decision cases (same decision function as the funding runs)");
  decideAll(Object.keys(WORKLOAD_CASES) as WorkloadCase[]);

  const spot = await runMode("spot", { port, enforceFrozen, log: say });
  const standby = await runMode("standby", { port, enforceFrozen, log: say });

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

  build();

  if (command === "spot" || command === "standby") {
    await runMode(command as Mode, { port, enforceFrozen: true, log: say });
  } else if (command === "compare") {
    await compare(true);
  } else if (command === "calibrate") {
    await compare(false);
  } else {
    console.error("usage: node src/cli.ts spot|standby|compare|calibrate [--port 8545]\n       node src/cli.ts decide [overflow|lighter|exact-deadline|unavailable]");
    process.exit(2);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
