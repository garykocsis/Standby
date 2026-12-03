# GPU Overflow Session 01 — Headless Funding Comparison — Implementation Log

Claude implementation chronology for GPU Overflow Session 01, initiated from
`docs/prompts/gpu-overflow/session-01-headless-funding-comparison.md`. Audit artifact only; not a normative
specification. The GPU Overflow documents are context for the extension. The prompt defines the authorized
work. Protocol semantics remain owned by the frozen Standby documents.

Governing GPU Overflow context (copies placed in the repository by the user for this session, after macOS
blocked reads of the original `~/Downloads` paths with `EPERM`):

- `docs/gpu-overflow/standby-gpu-overflow-use-case.md` (frozen use-case spec)
- `docs/gpu-overflow/standby-gpu-overflow-project-spec-updated.md` (revision 0.2)

---

## 1. Baseline checkpoint (accepted before this slice)

The baseline prompt (Session 01, "Canonical Baseline Verification") was chat-only when issued. It was archived
after execution, as sent and not as a reconstruction, in
[`session-01-baseline-verification.md`](session-01-baseline-verification.md). Its result is reproduced
here as the prompt requires.

```text
branch                                      hackathon/agentic-markets
HEAD                                        703386e008f996fd29c317877cf2fecf41468c0d
tag pre-agentic-markets-2026-12-02 target   703386e008f996fd29c317877cf2fecf41468c0d   (match)
initial worktree                            clean
Foundry                                     1.3.5-stable (9979a41); Anvil 1.3.5-stable
Node                                        v22.22.0
lib/v4-hooks-public                         0f731d5de0f4fd60b506b55754d5e6ff086eab7d (pinned; was uninitialized,
                                            initialized with git submodule update --init --recursive)
```

Canonical demo on a fresh Anvil node (chain 31337, block 0):

```bash
anvil --port 8545
RPC_URL=http://127.0.0.1:8545 ./script/demo/run-demo-environment.sh
source ./demo.env
forge script script/DemoActions.s.sol --rpc-url "$RPC_URL" --broadcast --unlocked --sender "$STANDBY_DEPLOYER"
```

Observed, raw units at six decimals:

| Stage     | Observed                                                                                                                                  |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Bootstrap | S = 80,000,000,000; O = 0                                                                                                                 |
| A1        | commitment id 1; O = 50,000,000,000; Remaining Entitlement = 50,000,000,000                                                               |
| A2        | trader received 15,000,000,000; S' = S after = 65,000,000,000; O = 50,000,000,000                                                         |
| A3        | requested 20,000,000,000; S' = 45,000,000,000 vs O = 50,000,000,000; refused                                                              |
| A4        | Beneficiary received exactly 50,000,000,000; exerciser paid 50,627,787,984 MockUSTB; Remaining Entitlement = 0; O = 0; S = 15,000,000,000 |

**Baseline judgment: PASS.**

**A3 evidence is simulation-only.** The refusal ran as a `vm.prank` try/catch inside the script and was not
broadcast. The `DemoActions.s.sol` broadcast file holds exactly three transactions (`establishCommitment`,
`swap`, `exercise`), all status `0x1`. The script compares the full revert bytes with the expected
`WrappedError(hook, beforeSwap, StandbyHook__InsufficientProspectiveBacking(S', O), HookCallFailed)`. The log
prints S' = 45,000,000,000 and O = 50,000,000,000 but not the decoded selector, so the selector is established
by the script's exact-bytes comparison rather than by decoded output.

**Nested gitlink discrepancy — corrected.** The baseline report said several nested submodule entries under
`lib/v4-hooks-public/lib/protocol-fees/lib/...` were checked out at a commit different from their recorded
gitlink. That statement came from a `git submodule status --recursive` listing taken while the recursive init
was still running, so it was an interim reading and is withdrawn. Re-checked on 2026-12-03 after the init
finished: all 191 recursive entries report no `+`, `-` or `U` prefix, so every nested entry matches its
recorded gitlink. `docs/project-status.md` §5 separately warns that a nested lockfile can be stale. That
warning is not contradicted or confirmed here, and no dependency was changed.

---

## 2. Spec reading

Both GPU Overflow documents were read in full before any edit. The requirements this slice implements are R1
and R2, and the headless funding paths of R4 (spot and protected). Over-cap (R4), payment/restart (R5), credit
gate (R6), the workload decision (R3) and quiet-night expiry (R7) are later work and are not implemented here.

---

## 3. Material follow-up prompts

1. **Spec access.** macOS blocked reads of `~/Downloads` (`EPERM`). The user copied both specs into
   `docs/gpu-overflow/` and told Claude to proceed. Consequence: specs read from there; no workaround attempted.
2. **Document location.** The user rejected writing the session prompt and log at `docs/prompts/` top level and
   directed that they live in a new directory, `docs/prompts/gpu-overflow/`. The directive said `docs/prompt/`;
   the existing directory is `docs/prompts/`, so this was read as a typo. Consequence: this prompt/log pair lives
   at `docs/prompts/gpu-overflow/session-01-*`.

3. **Independent review corrections.** Three corrections before the PR; see section 10.

Prompt Audit: 3 material follow-up prompts recorded (prompt 3 is detailed in section 10).

---

## 4. Implementation

New files only. No existing tracked file was modified except `.gitignore` (three ignore lines). Shared helpers
`script/BootstrapStandby.s.sol`, `script/DeployDemoEnvironment.s.sol`, `script/DemoActions.s.sol` and
`script/helpers/*` are unchanged, so the canonical A1–A4 fixture is untouched.

- `script/gpu/GpuOverflowFixtureConfig.sol` — GPU fixture constants (liquidity = canonical / 5, expected S,
  input funding).
- `script/gpu/BootstrapGpuOverflow.s.sol` — inherits `BootstrapStandby` to reuse its pool initialization and
  service activation unchanged; adds GPU eligibility, funding, approvals, liquidity and fidelity checks. Driven
  through `bootstrapGpuOverflow()`; the inherited canonical `run()` is not used.
- `demo/gpu-overflow/` — `package.json` (viem 2.56.3, the version the frontend already locks), `tsconfig.json`,
  `src/fixture.ts` (clock and frozen values), `src/chain.ts` (Anvil lifecycle, forge invocation, reads, clock,
  revert decoding), `src/run.ts` (the two runs), `src/cli.ts` (`spot | standby | compare | calibrate`).
- Environment deployment is the existing `script/DeployDemoEnvironment.s.sol`, unmodified.

Design decisions, recorded because the prompt left them to the implementation:

- **Fresh chains, not snapshot restore, for the two runs.** Each run starts its own Anvil with
  `--timestamp 2026-12-03T19:00:00Z`, then one empty block is mined at exactly 20:00:00Z in both runs so the
  pre-admission clocks are equal. Snapshots are used only for the exercise-cost trial, and restoration of block
  number, timestamp, hash and full economic state is asserted.
- **Simulation time.** Trade 2's Standby refusal is an `eth_call`. A timestamp probe (state-overridden bytecode
  returning `TIMESTAMP`) shows the simulation observes the latest mined block, which is mined at exactly 22:00:00Z
  first. The assertion that the probe equals the fixture time is part of the run.
- **Block numbers are not an equivalence field.** forge sends a script's transactions concurrently and Anvil
  batches them: the 8 deployment transactions landed in 2 or 3 blocks across identical runs. Addresses and all
  state were identical; the comparison uses the fixture-clock timestamp instead.
- **Unlocked Anvil accounts, no private keys in the repo.** R5 (payment persistence across a crash) will need
  locally held signing keys; that is later work.
- **Frozen values are asserted, with a `calibrate` mode.** `calibrate` runs both modes with the frozen cost and
  caps measured but not asserted. `spot`, `standby` and `compare` assert them.

## 5. Calibrated, frozen values

Raw six-decimal units. Measured on fresh Anvil 1.3.5 chains; the cost was identical in every standby run.

| Value                                          | Raw               | Display       |
| ---------------------------------------------- | ----------------- | ------------- |
| LP liquidity                                   | 1,341,415,998,051 | —             |
| Initial S (first attempt, no iteration needed) | 16,000,000,000    | 16,000.000000 |
| Trade 1 requested output                       | 5,900,000,000     | 5,900.000000  |
| Trade 2 requested output                       | 1,100,000,000     | 1,100.000000  |
| S after trade 1 (both runs)                    | 10,100,000,000    | 10,100.000000 |
| Margin over O after trade 1 (Standby)          | 100,000,000       | 100.000000    |
| Prospective S' of trade 2 (Standby, refused)   | 9,000,000,000     | 9,000.000000  |
| Measured exercise cost (MockUSTB)              | 10,169,745,767    | 10,169.745767 |
| Approved input cap (frozen)                    | 10,250,000,000    | 10,250.000000 |
| Test input cap (frozen, below cost)            | 10,100,000,000    | 10,100.000000 |

## 6. Results

Run: `cd demo/gpu-overflow && node src/cli.ts compare` (clean `spot` then clean `standby`, enforcing frozen
values). Exit 0. Transaction hashes from that run:

```text
spot     trade 1          0x81403db37a99f826181c943a5391d14c1019971c689fe859d23febd3f06f38e5   21:00:00Z
spot     trade 2          0x86d9ca0f1af56637378ed29794a194eb4a9e0457fd644b8470e040d89f8f1984   22:00:00Z
spot     treasury request 0xf5d6bf73d8d66044107815b5acf02dd34a7994d1a5aab2d7f2d336feeac69ac8   Dec 4 00:10:00Z  status success (partial fill)
standby  admission        0x417f693cd0584b998df0cb138a05ef17ed8b818d8d3c8ef998462cc7430eb6b4   20:10:00Z
standby  trade 1          0x2a0b42ac59216fecea2ff92a1ed1f07e87df15b08ca0d25614fcd844fd2f13dd   21:00:00Z
standby  trial exercise   0xc1d4189a7db54a2c2cf6996f8d5b1a2efd84c645f39817d98d99d76396c0a220   reverted by evm_revert; not on the final chain
standby  exercise         0xa147750ae967e8cd481b7d5d56e725e19406bf653b8468c620306e94c25efb56   Dec 4 00:10:00Z
```

Hashes change between runs because the transactions' own fields do; values and outcomes did not.

- **Starting state:** fixture clock, chain id, all eight addresses, service struct, pool id, slot0 price and
  tick, active liquidity, LP range endpoints (`gross = L`, `net = ±L` at -300 / +300), S = 16,000.000000, O = 0,
  next commitment id, balances, allowances and eligibility were EQUAL between the runs.
- **Trade 1:** succeeded in both runs; S after = 10,100,000,000 in both. Standby margin over O = 100.000000.
- **Trade 2, spot:** succeeded; S 10,100 → 9,000.
- **Trade 2, Standby:** refused. SIMULATION ONLY (`eth_call` at block.timestamp 2026-12-03T22:00:00Z =
  1796335200); no failing transaction was broadcast. Decoded `WrappedError`: target = hook
  `0x32cb5Fd403502dBaa849369c5bC56327C0eF0AC0`, selector `0x575e24b4` (`beforeSwap`), details `0xa9e35b2f`
  (`HookCallFailed`), inner `StandbyHook__InsufficientProspectiveBacking(9000000000, 10000000000)`. Prospective
  capacity equals the `prospectiveSupportingCapacityAfterSwap` preview; the obligation equals the live
  `aggregateObligation`. Pool, obligation and balances were identical before and after.
- **Spot at 00:10:** S before = 9,000.000000 (< 10,000). The treasury requested 10,000.000000 through the
  swap perimeter at the service boundary. The swap did not revert: it partially filled. The treasury received
  9,000,000,000 raw MockUSDC (9,000.000000) and spent 9,161,007,228 MockUSTB. The pool ended at exactly the
  boundary (`sqrtPriceX96 == P_Q`, tick -240), and S after = 0. The input budget was not binding: the treasury
  kept 90,838,992,772 MockUSTB and an effectively unlimited allowance. The pre-attempt `eth_call` returned the
  same delta (simulation only). No separate high-budget diagnostic was run: an exact-output swap has no other
  input-budget parameter, and balance and allowance are shown not to bind.
- **Standby trial:** exercise cost 10,169,745,767 MockUSTB (10,169.745767). `evm_revert` restored block number,
  timestamp (1796335200), block hash and the full economic state, all asserted.
- **Standby exercise at 00:10, cap 10,250,000,000:** treasury received exactly 10,000,000,000 MockUSDC; spent
  10,169,745,767 MockUSTB, within the cap and equal to the trial; remaining entitlement 0; commitment
  obligation 0; aggregate obligation 0; S after = 100,000,000.
- **Canonical A1–A4 rerun on fresh Anvil** (no shared helper changed; run as a regression check):
  identical to the baseline (80,000 → 65,000 → refused at S' 45,000 vs O 50,000 → Beneficiary 50,000,
  exerciser paid 50,627,787,984).

## 7. Commands run

```bash
forge build
forge fmt --check script/gpu
cd demo/gpu-overflow && npm install && npx tsc --noEmit
node src/cli.ts calibrate        # measure only
node src/cli.ts compare          # clean spot + clean standby, frozen values enforced
node src/cli.ts standby          # standalone
node src/cli.ts spot             # standalone
RPC_URL=http://127.0.0.1:8545 ./script/demo/run-demo-environment.sh && source ./demo.env && \
  forge script script/DemoActions.s.sol --rpc-url "$RPC_URL" --broadcast --unlocked --sender "$STANDBY_DEPLOYER"
```

## 8. Known limitations and gaps

- No Foundry test covers `BootstrapGpuOverflow`; its fidelity checks and the TypeScript assertions are the
  evidence. A test under `test/` is a possible follow-up.
- The over-cap check is not executed here (later work). The test cap is frozen and asserted to be below the
  measured cost, nothing more.
- Frozen caps carry 0.79% headroom above the measured cost. Real cost depends on pool state at exercise.
- Trade 2's Standby refusal is a simulation. A broadcast reverted transaction was not produced.
- The spot partial fill is a success status, not a revert, because the swap carries the service price limit.
- Spot trade-2 and treasury-request hashes belong to that run only; the starting-state parity check compares
  state, not transaction hashes.
- Run `node` with the repo's type stripping (Node 22.18+ has it by default); `tsc --noEmit` passes.

## 9. Scope, gate and next step

Scope: R1, R2 and the headless funding paths of R4 only. No agent, vendor workflow, payment, credit gate, or
over-cap test. No commit or PR. **Proposed gate assessment: PASS** for this slice's evidence, for independent
review. Recommended next step: the deterministic decision and treasury checks (R3/R4 policy), then the payment
and credit gate.

---

## 10. Independent review corrections

Material follow-up prompt 3 (added to the Prompt Audit in section 3 below): independent review accepted the
comparison results (spot 9,000 MockUSDC; Standby exactly 10,000 MockUSDC within cap) and required three
corrections before the PR, kept within Session 01: (1) clean-checkout CLI startup, (2) a stricter spot acceptance
check, (3) a Node requirement aligned with the CLI. Calibrated fixture values and the canonical A1–A4 fixture
were to be preserved. The over-cap test, workload agent and vendor workflow stay later work.

Prompt Audit (updated): 3 material follow-up prompts recorded (sections 3).

### Changes

1. **Startup.** `chain.ts` read the Forge ABI artifacts at import, before `cli.ts` could run `forge build`, so a
   checkout without `out/` failed with `ENOENT`. ABI loading is now lazy: `ABIS` is a set of getters that read
   and cache an artifact on first use, and the `beforeSwap` selector is a function (`beforeSwapSelector()`)
   instead of a module constant. The CLI runs `forge build` as its first action, so nothing reads `out/` earlier.
   `forge build` now lets stderr through so a build failure is visible.
2. **Spot acceptance check** (`run.ts`). The spot run now asserts all of: the acquisition receipt status is
   `success`; the treasury's MockUSDC delta is positive; that delta equals the pre-attempt Supporting Capacity
   exactly; it is below the 10,000 MockUSDC request; and the post-swap `sqrtPriceX96` equals the service
   boundary price. The existing input balance and allowance checks remain. A revert (receipt `reverted`) or a
   zero delivery fails the comparison. These failure paths are guaranteed by the assertions and were not
   exercised with a deliberately failing swap.
3. **Node.** `engines.node` is `^22.18.0` in `demo/gpu-overflow/package.json` and in the lockfile's root package
   entry (regenerated with `npm install --package-lock-only`). `.npmrc` sets `engine-strict=true`.
   `demo/gpu-overflow/README.md` holds the setup instructions and states the requirement. The original
   frontend's Node range is untouched.

One addition outside the three corrections: forge script calls now carry a 300 s timeout. In the first clean
verification attempt the standby deploy stalled (Anvil showed 7 queued transactions and none pending, with the
deployer nonce stuck at 1: one transaction never arrived and the rest waited behind the gap). That attempt was
killed and discarded, and the clean run was repeated in full from a fresh copy. With the timeout, a stall
fails loudly and the existing `finally` stops Anvil. The stall occurred once and was not reproduced, and its root
cause (forge/Anvil concurrent-send race) is not established.

### Verification

Clean setup: the repository was copied to a scratch directory without `out/`, `cache/`, `broadcast/`,
`node_modules`, `.git`, `demo.env` or `runs/`. The active worktree's artifacts were not touched. Node v22.22.0.

```bash
cd demo/gpu-overflow
npm ci               # exit 0
npm run typecheck    # exit 0
npm run compare      # exit 0; out/ absent before, present after; no ENOENT
```

- **Spot receipt:** status `success`, tx `0xac16c0d1b15fa3bf221c57ce35827300d659d81142141a792fcfc0dd4e6c081a`.
- **Spot treasury delta:** +9,000,000,000 MockUSDC (9,000.000000), equal to the pre-attempt Supporting Capacity
  (9,000,000,000). Spent 9,161,007,228 MockUSTB; 90,838,992,772 MockUSTB remained.
- **Quality boundary reached:** yes. Post-swap `sqrtPriceX96` 78283153209119306461466102223 equals the service
  boundary price; tick -240; S after = 0.
- **Standby trade 2 rejection (simulation only, `eth_call` at block.timestamp 1796335200 = 2026-12-03T22:00:00Z):**
  `WrappedError` target = hook `0x32cb5Fd403502dBaa849369c5bC56327C0eF0AC0`, selector `0x575e24b4`
  (`beforeSwap`), details `0xa9e35b2f` (`HookCallFailed`), inner
  `StandbyHook__InsufficientProspectiveBacking(9000000000, 10000000000)`. No transaction was broadcast.
- **Protected delivery:** exercise tx `0xf160fbd854401503d025673804be89790a1a5fc2e9b5cbcf3957f73b2fc242a1`
  delivered exactly 10,000,000,000 MockUSDC; spent 10,169,745,767 MockUSTB (cap 10,250,000,000).
- **Final:** remaining entitlement 0; commitment obligation 0; aggregate obligation 0.
- Starting-state comparison: all groups EQUAL, plus fixture clock. Calibrated values unchanged.

Other transaction hashes from this run: standby admission
`0x51a31e0dacfa981849e9411dfeabb71ce66e57693679d193575e9d02c3e2eed9`, standby trade 1
`0x0238839dfc8b8da784af66ac4acf8fca223681eaadadc15d7131536e5ea833e2`, trial exercise (reverted, not on the final
chain) `0x7221dd9d6e63e71f4daecdc57616277cc79bd8c95368280e708d78cd6c563ab1`, spot trade 1
`0x527bf2d81cf5e5d42f817054e3fc373bd63e0fe9596ad67460e1766a5de701d1`, spot trade 2
`0x65f45c61f807a661b429a2bd1919191c477b351f83170e68bc26b3ae8460225a`.

Other: `npm ci` reports 2 high-severity advisories from `ws`, a transitive dependency of viem 2.56.3. This CLI uses
only HTTP transport against local Anvil and opens no WebSocket. The pin is unchanged and matches the frontend's
locked viem. The Solidity sources and the canonical fixture were not changed in this correction pass, so the
A1–A4 rerun from section 6 still applies.

### Scope and gate

Within Session 01. No commit or PR. Proposed gate assessment: PASS for the three corrections, for independent
review.
