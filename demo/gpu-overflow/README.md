# GPU Overflow — headless funding comparison

Two reproducible CLI runs on local Anvil with the real Uniswap v4 `PoolManager`:

- `spot`: no commitment. A treasury request for 10,000 MockUSDC meets only the depth left after two ordinary
  market trades, and partially fills.
- `standby`: a 10,000 MockUSDC commitment. The hook refuses the second market trade, and the treasury exercises
  for exactly 10,000 MockUSDC within an approved MockUSTB input cap.

Session 01 built the funding comparison (R1, R2 and the headless funding paths of R4). Session 02 connects it to
the operations decision (R3), treasury policy, and the focused over-cap check (R4). Each run prints three stages
in order: the **operations decision** at 00:10 UTC, then the **treasury policy** checks, then the **funding
result**. Vendor payment, restart recovery, the simulated credit gate and dispatch are Session 03. The on-chain
quiet-night expiry is a later stretch item.

## Operations decision (R3)

`src/operations.ts` holds one pure decision function. It reads no chain and holds no key. The inputs are aggregate
workload figures from `src/fixture.ts`:

- second passes = ceil(remaining images × reprocessing bps / 10,000), and each pass counts as one image-equivalent;
- processing durations are rounded up to whole seconds;
- internal capacity through the deadline is rounded down to whole image-equivalents;
- times are integer UTC seconds, and completion exactly at the 11:00 UTC deadline counts as on time.

If the internal GPUs finish in time, the decision is stay internal. If they fall short, they keep running and
only the excess goes to the approved vendor option. The agent requests the exact 10,000 MockUSDC top-up only if
three conditions hold: the option is available, the credit shortfall equals the approved top-up, and crediting,
provisioning and overflow processing finish by delivery. Otherwise it holds and gives the reason.

```bash
# from demo/gpu-overflow; no Anvil or forge build needed
node src/cli.ts decide                  # all four cases, offline, each checked against its stated expectation
node src/cli.ts decide overflow         # 715,000 work; internal 12:05 UTC; excess 65,000; overflow done 02:35 UTC
node src/cli.ts decide lighter          # 605,000 work; internal 10:15 UTC; stay internal, no request
node src/cli.ts decide exact-deadline   # exactly 650,000 work; internal 11:00 UTC; stay internal, no request
node src/cli.ts decide unavailable      # overflow workload, vendor unavailable; hold with reason
```

## Treasury policy (R4)

`src/treasury.ts` is the only code that can authorize a funding attempt. A funding path takes a
`FundingApproval`, and only `evaluateFunding` returns one. Treasury checks each of the following:

- the request's job, plan and raw top-up;
- every field of the vendor intent against the approved intent: intent ID, job binding, vendor, chain, MockUSDC
  token, recipient and amount;
- the live chain against the configured deployment: chain ID, an unlocked treasury signer, a configured service on
  the expected pool key, and the protected direction;
- the route for the selected mode: the hook's trusted swap perimeter for spot, the service's ExerciseRouter for
  Standby;
- time bounds.

For Standby it also checks the live commitment: treasury is the exerciser and the beneficiary, entitlement and
obligation equal the top-up, and the window is [00:00, 01:00) UTC Dec 4. Treasury supplies the frozen 10,250
MockUSTB cap. After broadcast it verifies the receipt's sender, route, and mined timestamp, which must fall inside
the window for Standby.

Each run includes two guard checks:

- **Wrong recipient** (`spot` and `standby`). The approved request goes to treasury with the fixture intent's
  recipient changed and nothing else. Treasury holds, and the only failed check is the recipient. The block, the
  treasury nonce, the economic state and the vendor balances are unchanged, so no funding path ran.
- **Over-cap** (`standby`). From the pre-exercise state the run takes a snapshot, mines one empty block at 00:10,
  and simulates the same authorized exercise with the 10,100 MockUSTB test cap. The simulation must revert with
  `ExerciseRouter__ExerciseCostExceedsMaxInput(10169745767, 10100000000)`. Remaining entitlement, obligations,
  balances and the vendor balance are unchanged, and the snapshot is restored and verified. This is
  **simulation-only** evidence, separate from the approved exercise receipt. The test cap is not a policy option.

Both checks run inside `npm run compare`. `npm run standby` runs both alone, and `npm run spot` runs the
wrong-recipient check.

## Prerequisites

| Tool | Version |
|---|---|
| Node | **22.18 or newer on the 22.x line** (`^22.18.0`) |
| Foundry (`forge`, `anvil`) | `1.3.5-stable` |
| Submodules | `git submodule update --init --recursive` |

The CLI runs `.ts` files directly with `node`, which needs Node's built-in type stripping. That is on by default
from Node 22.18. `.npmrc` sets `engine-strict`, so `npm` refuses to install on an older Node. The original Standby
frontend keeps its own Node range.

## Run

```bash
cd demo/gpu-overflow
npm ci
npm run typecheck
npm run compare      # clean spot run, then clean standby run, then the starting-state comparison
```

`npm run spot` and `npm run standby` run one mode. `npm run compare` runs `forge build` first, so no separate
build is needed on a fresh checkout. Each run starts its own Anvil on port 8545, which must be free, and stops it
afterwards. Pass `--port` to use another: `node src/cli.ts compare --port 8600`.

Evidence for each run is written to `demo/gpu-overflow/runs/<mode>.json` (gitignored).

## Layout

- `src/fixture.ts`: fixture clock, the calibrated and frozen values, workload cases, and the vendor intent.
- `src/operations.ts`: the operations decision (R3). Pure and keyless.
- `src/treasury.ts`: treasury policy, pre-funding checks and receipt verification (R4).
- `src/chain.ts`: Anvil lifecycle, forge invocation, authoritative reads, clock control, revert decoding.
- `src/run.ts`: the two runs and their assertions.
- `src/cli.ts`: entry point.
- `../../script/gpu/`: the GPU fixture bootstrap, built on the existing `script/DeployDemoEnvironment.s.sol` and
  the `script/BootstrapStandby.s.sol` pattern.
