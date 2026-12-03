// Headless GPU Overflow funding comparison.
//
//   node src/cli.ts spot|standby|compare|calibrate [--port 8545]
//
// Each run starts its own fresh Anvil node (genesis before the first fixture event), deploys and bootstraps the
// GPU fixture with the existing Standby forge scripts, and replays the fixture clock with explicit timestamps.

import { execFileSync } from "node:child_process";

import { sameJson } from "./chain.ts";
import { REPO_ROOT } from "./chain.ts";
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

async function compare(enforceFrozen: boolean) {
  const spot = await runMode("spot", { port, enforceFrozen, log: say });
  const standby = await runMode("standby", { port, enforceFrozen, log: say });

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
}

async function main() {
  build();

  if (command === "spot" || command === "standby") {
    await runMode(command as Mode, { port, enforceFrozen: true, log: say });
  } else if (command === "compare") {
    await compare(true);
  } else if (command === "calibrate") {
    await compare(false);
  } else {
    console.error("usage: node src/cli.ts spot|standby|compare|calibrate [--port 8545]");
    process.exit(2);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
