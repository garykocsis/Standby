# GPU Overflow — headless funding comparison

Two reproducible CLI runs on local Anvil with the real Uniswap v4 `PoolManager`:

- `spot`: no commitment. A treasury request for 10,000 MockUSDC meets only the depth left after two ordinary
  market trades, and partially fills.
- `standby`: a 10,000 MockUSDC commitment. The hook refuses the second market trade, and the treasury exercises
  for exactly 10,000 MockUSDC within an approved MockUSTB input cap.

This is Session 01 of the GPU Overflow extension (R1, R2 and the headless funding paths of R4). The workload
decision, treasury policy, vendor payment, credit gate and over-cap check are later slices.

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

- `src/fixture.ts`: fixture clock and the calibrated, frozen values.
- `src/chain.ts`: Anvil lifecycle, forge invocation, authoritative reads, clock control, revert decoding.
- `src/run.ts`: the two runs and their assertions.
- `src/cli.ts`: entry point.
- `../../script/gpu/`: the GPU fixture bootstrap, built on the existing `script/DeployDemoEnvironment.s.sol` and
  the `script/BootstrapStandby.s.sol` pattern.
