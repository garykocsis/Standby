# GPU Overflow Session 02 — Operations Decision and Treasury Policy — Implementation Log

Claude implementation chronology for GPU Overflow Session 02, initiated from
[`session-02-operations-treasury.md`](session-02-operations-treasury.md) (stored as sent, typos included). Audit
artifact only; not a normative specification. The GPU Overflow documents are context for the extension. The
prompt defines the authorized work. Protocol semantics remain owned by the frozen Standby documents.

---

## 1. Starting state

```text
branch   hackathon/operations-treasury                  (expected: match)
HEAD     958e2a836098a0495da3c3bf688716fd388dfdac        (expected: match)
status   ?? docs/prompts/retrospective/gpu-overflow-retrospectives/   (known untracked path; left untouched)
Node     v22.22.0
```

No tracked-worktree discrepancy, so nothing needed reporting before edits.

## 2. Material follow-up prompts

None. The session ran from the initiating prompt alone.

Prompt Audit: 0 material follow-up prompts recorded.

---

## 3. Design decisions left to the implementation

- **Decision module is pure and keyless** (`src/operations.ts`). It holds one function, `decideCheckpoint`, used
  by `decide`, by `compare`'s case table and by both funding runs. A request carries the job ID, plan ID, raw
  top-up, vendor ID and decision time, and no signer.
- **Exact-deadline input.** 590,909 images at 10% gives ceil(59,090.9) = 59,091 second passes, so exactly
  650,000 image-equivalents. At 1,000 per minute that takes 39,000 s, finishing at 11:00:00 UTC, which stays
  internal.
- **Credit shortfall** = (12,000 − 2,000) simulated dollars × 10^6 / (1 credit-dollar per MockUSDC) = 10,000,000,000
  raw. It is compared to the plan's approved top-up for exact equality.
- **Case expectations are an independent oracle.** `WORKLOAD_CASES[*].expect` restates the prompt's figures as
  literals. The CLI asserts the decision output against them and never computes them from the decision code.
- **Treasury authority** (`src/treasury.ts`). `FundingApproval` is a branded type, and only `evaluateFunding`
  returns one. Both funding paths take their signer, route, amount, decision time and, for Standby, the commitment
  and max input from the approval. Every check runs and is printed, and any failure holds the request. The pool
  key is rebuilt independently from the deployment addresses and the canonical fee and tick spacing (500 and 10,
  mirroring `StandbyFixtureConfig`), then compared with the hook's live service. The spot route is checked against
  the hook's `i_trustedUniversalRouter` and the Standby route against the service's `exerciseRouter`.
  `eth_accounts` confirms that the node signs for the treasury.
- **Vendor intent** (`VendorIntent`, `fixtureVendorIntent` in `src/fixture.ts`). It has seven fields: intent ID,
  job, vendor, chain 31337, MockUSDC address, recipient (Anvil account index 7) and amount. Session 03's
  simulator can import it. The wrong-recipient case uses Anvil account index 8.
- **Wrong-recipient guard** runs in both funding runs at the checkpoint, after the operations request and before
  approval. It asserts that `intent recipient` is the only failed check. It also asserts that the latest block
  number and hash, the treasury nonce, the full economy read and the vendor and wrong-recipient MockUSDC balances
  are identical before and after.
- **Over-cap timing.** Before this session, the latest mined block before the checkpoint was at 22:00 UTC. An
  `eth_call` against it would fail the exercise-window check before the cap check. Inside a snapshot, the check
  therefore mines one empty block at exactly 00:10 UTC, confirms the timestamp with the probe, simulates, then
  restores. Restoration of block number, timestamp, hash and economy is asserted. Trial and over-cap share one
  helper, `inRestoredSnapshot`, which is the existing trial restoration logic, factored out.
- **Calibrate mode** (`node src/cli.ts calibrate`) still uses the calibration-proposed caps in place of the frozen
  ones, as in Session 01. This is measurement only. `spot`, `standby` and `compare` use the treasury-supplied
  frozen cap.

---

## 4. Required Task Completion Report

### Files Inspected

`CLAUDE.md`, `.claude/rules/*`, `docs/gpu-overflow/standby-gpu-overflow-use-case.md`,
`docs/gpu-overflow/standby-gpu-overflow-project-spec-updated.md` (rev 0.2), `demo/gpu-overflow/README.md`,
`demo/gpu-overflow/package.json`, `demo/gpu-overflow/src/{fixture,run,chain,cli}.ts`,
`docs/prompts/gpu-overflow/session-01-log.md`, `src/ExerciseRouter.sol` (error and `exercise` signature),
`src/StandbyHook.sol` (public views, `i_trustedUniversalRouter`), `script/BootstrapStandby.s.sol` and
`script/helpers/StandbyFixtureConfig.sol` (pool key fee and tick spacing).

### Files Changed

| File | Change |
| ---- | ------ |
| `demo/gpu-overflow/src/operations.ts` | **New.** R3 decision function, rounding rules, CLI description. |
| `demo/gpu-overflow/src/treasury.ts` | **New.** Treasury policy, pre-funding checks, receipt verification, approval type. |
| `demo/gpu-overflow/src/fixture.ts` | Removed fixed `CHECKPOINT_DECISION`. Added delivery deadline, job/plan, forecast, workload cases, overflow option, vendor and intent. |
| `demo/gpu-overflow/src/run.ts` | Checkpoint now runs decision → wrong-recipient guard → treasury → funding → receipt verification. Added the over-cap simulation and the shared snapshot-restore helper. Exercise and spot paths take the approval. |
| `demo/gpu-overflow/src/cli.ts` | Added `decide [case]`. `compare` runs the four cases first, then asserts request parity and prints both funding results. |
| `demo/gpu-overflow/README.md` | Documents R3/R4, rounding, guard checks and reproduction commands. |
| `docs/prompts/gpu-overflow/session-02-operations-treasury.md` | **New.** Initiating prompt, as sent. |
| `docs/prompts/gpu-overflow/session-02-log.md` | **New.** This log. |

No Solidity, forge script, shared helper, dependency, lockfile or `.gitignore` change. The untracked
`docs/prompts/retrospective/gpu-overflow-retrospectives/` was not touched.

### Requirements Implemented

- **R3.** A deterministic checkpoint decision at 00:10 UTC Dec 4 against the 11:00 UTC deadline. It stays
  internal, requests a top-up, or holds with a reason. It prints the checkpoint, the workload estimate, internal
  completion, the deadline, the shortfall and the decision with its reason. The afternoon forecast (20:10 UTC) is
  printed as a scenario input.
- **R4 (policy).** Request against policy. Intent field by field against the approved intent. Live chain, signer,
  service and pool, direction and route per mode. Time bounds: decision time, before delivery, and for Standby the
  window [00:00, 01:00). For Standby, the live commitment's exerciser, beneficiary, entitlement, obligation and
  window. Receipt sender, route and mined timestamp are checked post-broadcast, with the in-window check for
  Standby.
- **R4 (cap).** Treasury supplies the frozen 10,250,000,000 MockUSTB cap. The 10,100,000,000 test cap is used only
  by the over-cap check and does not appear in `treasury.ts`.
- **R4 (over-cap).** `ExerciseRouter__ExerciseCostExceedsMaxInput(10169745767, 10100000000)` is decoded, with both
  raw arguments asserted. Simulation only.
- **Wrong-recipient guard.** An operations request followed by a treasury hold. Neither funding path is called.

### Tests Added or Changed

The extension uses CLI assertions as its tests (no Foundry tests, unchanged from Session 01):

- `decide` asserts each case's kind, total work and internal completion. For overflow it also asserts excess,
  internal batch and overflow completion, and the exact top-up. It asserts that no request is emitted for
  stay-internal and hold, and that the hold reason names the unavailable option.
- The wrong-recipient guard asserts a single failed check and unchanged block, nonce, economy and vendor balances.
- The over-cap check asserts the simulation time is 00:10, the error name and both raw arguments, that `actualInput`
  equals the measured trial cost, unchanged entitlement, obligations and balances, an unchanged vendor balance, and
  verified snapshot restoration.
- Every treasury check passes for the approved intent. The receipt checks pass for both funding transactions.
- `compare` asserts the two runs received the same operations request.
- All Session 01 assertions are preserved: spot partial fill at the boundary, Standby refusal decoding, exact
  10,000 delivery, zero entitlement and obligation, and starting-state equality.

### Commands Run

```bash
# from demo/gpu-overflow, Node v22.22.0, Foundry/Anvil 1.3.5-stable
npm ci                                   # exit 0
npm run typecheck                        # exit 0
npm run compare                          # exit 0 (run twice: once mid-session, once after final edits)
node src/cli.ts decide                   # all four cases pass
node src/cli.ts decide overflow          # CHECK PASS
node src/cli.ts decide lighter           # CHECK PASS
node src/cli.ts decide exact-deadline    # CHECK PASS
node src/cli.ts decide unavailable       # CHECK PASS
```

Exact reproduction commands, from `demo/gpu-overflow`:

| Check | Command |
| ----- | ------- |
| Lighter night | `node src/cli.ts decide lighter` |
| Exact deadline (650,000) | `node src/cli.ts decide exact-deadline` |
| Unavailable vendor | `node src/cli.ts decide unavailable` |
| Wrong recipient | `npm run spot` or `npm run standby` (also inside `npm run compare`) |
| Over-cap | `npm run standby` (also inside `npm run compare`) |

### Results (final `npm run compare`)

- Operations request (both runs, EQUAL): job `gpu-overflow-job-2026-12-03`, plan `gpu-overflow-plan-v1`, top-up
  10,000,000,000 raw, vendor `sim-gpu-vendor`, decided 2026-12-04T00:10:00Z. Total work 715,000. Internal-only
  completion 12:05 UTC. Excess 65,000. Internal batch to 11:00. Overflow 00:25–02:35 UTC.
- Wrong-recipient guard, spot and Standby: HOLD. The only failure is `intent recipient` (0x2361…1E8f vs approved
  0x14dC…9955); 19 other checks passed in spot and 24 in Standby. Block, treasury nonce (2) and all balances were
  unchanged. No transaction was sent.
- Treasury approval: spot passed 20/20 checks; Standby passed 25/25 checks, with max input 10,250,000,000.
- **Spot (BROADCAST RECEIPT)** `0xa56f2233a755a6c741cb2a033456cd8ee7b8a501cbcdc2fe8bb27d7044953c6d`. Status
  success, mined at 00:10:00Z, sent by treasury to the trusted perimeter. Received 9,000,000,000 MockUSDC, spent
  9,161,007,228 MockUSTB, reached the price boundary. Funding result SHORT.
- **Standby trade 2.** Refused (SIMULATION ONLY, `eth_call` at 22:00:00Z), S' 9,000,000,000 < O 10,000,000,000.
- **Standby trial** (broadcast, then reverted by `evm_revert`; not on the final chain)
  `0xd0a1e727a9b8ba46fa0603a2940c8b871616051851752a98a4712d43b8ae692b`. Cost 10,169,745,767. Restoration
  verified.
- **Over-cap (SIMULATION ONLY**, `eth_call` at block.timestamp 2026-12-04T00:10:00Z after an empty block inside
  a snapshot; nothing broadcast). Reverted `ExerciseRouter__ExerciseCostExceedsMaxInput(10169745767,
  10100000000)`. Remaining entitlement, commitment obligation and aggregate obligation were 10,000,000,000 both
  before and after. Treasury MockUSDC was 0 before and after; treasury MockUSTB 100,000,000,000 before and after;
  vendor MockUSDC 0 before and after. Snapshot restored and verified.
- **Standby exercise (BROADCAST RECEIPT)** `0x0e2a4f1479e7f9769f27975a3ed1647984b8f49080e5b909ce03fe4a24e91dcf`.
  Mined at 00:10:00Z, inside [00:00, 01:00), sent by treasury to the ExerciseRouter. Received exactly
  10,000,000,000 MockUSDC, spent 10,169,745,767 MockUSTB within the 10,250,000,000 cap. Remaining entitlement 0,
  commitment obligation 0, aggregate obligation 0. Funding result FUNDED.
- Starting-state comparison: all groups EQUAL. Trade 1 parity: S after = 10,100,000,000 in both.
- Admission `0x7d4ea4121236693667b1579b00ae7395aa078343eef3ee07cae36674f366e22d`; Standby trade 1
  `0x23938e98…2595`; spot trades 1 and 2 `0xcb0baa55…1199` and `0xaed06f20…ac2f`. Hashes vary between runs; values do
  not.

### Gate Evidence

- Implemented and verified by the runs above: R3 decision cases, treasury policy and receipt checks, the
  wrong-recipient hold, the over-cap simulation, and preservation of the Session 01 comparison.
- Still unverified or out of scope:
  - The re-check of the bound intent immediately before payment, which needs the payment step (Session 03).
  - Holds for other single-field intent mismatches, which the code checks but this session did not exercise one by
    one.
  - A broadcast (not simulated) over-cap revert.
  - The on-chain quiet-night run.

### Known Limitations / Blockers

- `stay internal` and decision holds are shown offline (`decide`). No chain run of those branches exists; the
  on-chain quiet-night run is the R7 stretch item.
- The wrong-recipient and over-cap checks run inside the full fixture runs. There is no standalone focused
  command, so each takes a full deploy.
- `node src/cli.ts calibrate` still bypasses the treasury cap with the calibration-proposed cap. That is
  measurement mode only.
- `npm ci` reports 2 high-severity advisories in `ws` (transitive dependency of viem 2.56.3), as in Session 01.
  Only HTTP transport is used.
- Canonical A1–A4 was **not rerun**. No Solidity, forge script or shared helper changed; only TypeScript and docs
  did. The prompt makes the rerun conditional on shared-helper changes.

### Scope Check

Within Session 02: R3, R4 treasury policy, and the over-cap check. No vendor payment, restart recovery, credit
gate, dispatch or quiet-night expiry. No commit, branch or PR.

### Proposed Gate Assessment

**PASS (proposed, for independent review).** Every case and check the prompt names ran and was asserted. Both
`npm run compare` runs exited 0, and the frozen calibrated values were unchanged.

### Recommended Next Step

Session 03: vendor payment of the validated intent, with a re-check immediately before payment, restart recovery,
the simulated credit acknowledgment and the dispatch gate. It should import `VendorIntent` and
`fixtureVendorIntent` from `src/fixture.ts`.
