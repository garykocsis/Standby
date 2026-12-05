# GPU Overflow Session 05 — Rehearsal Evidence — Session Log

Claude rehearsal chronology for GPU Overflow Session 05, initiated from
[`session-05-rehearsal.md`](session-05-rehearsal.md) (stored as sent, typos included). Audit artifact only; not a
normative specification. Protocol semantics remain owned by the frozen Standby documents.

This session runs existing demos only. No source, test, script or canonical document is changed.

---

## 1. Starting state

```text
worktree     /Users/gkocsis/standby-agentic-markets
branch      detached HEAD
HEAD        09e497f5d5404649f9e6954f250ba00c40d99204   (expected: PR #29 merge 09e497f5…; match)
origin/main 09e497f5d5404649f9e6954f250ba00c40d99204   (after `git fetch origin main`; match)
status      clean (no tracked or untracked changes)
Forge       1.3.5-stable (9979a41b5daa5da1572d973d7ac5a3dd2afc0221)
Anvil       1.3.5-stable
Node        v22.22.0 (npm 11.10.0)
```

No discrepancy against the merged baseline, so the rehearsal proceeded.

Generated-output check before running: `demo.env`, `frontend/public/standby-demo.json`, `broadcast/*/31337/`,
`demo/gpu-overflow/runs/` and `demo/gpu-overflow/node_modules/` are all gitignored, so the runs cannot modify
tracked files.

## 2. Material follow-up prompts

None. The session ran from the initiating prompt alone.

## 3. Task completion report

### Files Inspected

`CLAUDE.md`, `.gitignore`, `script/demo/run-demo-environment.sh`, `script/DemoActions.s.sol` (A3 rejection decoder),
`demo/gpu-overflow/README.md`, `demo/gpu-overflow/package.json`, `demo/gpu-overflow/src/run.ts` (trial exercise
labeling), `docs/prompts/gpu-overflow/session-04-log.md` (log format).

### Files Changed

- Created `docs/prompts/gpu-overflow/session-05-rehearsal.md`: the initiating prompt, stored as sent.
- Created `docs/prompts/gpu-overflow/session-05-log.md`: this log.

No tracked file was modified. Generated, gitignored output: `demo.env`, `frontend/public/standby-demo.json`,
`broadcast/*/31337/`, `cache/`, `out/`, `demo/gpu-overflow/node_modules/`, `demo/gpu-overflow/runs/`.

### Requirements Implemented

None. This is a rehearsal and evidence-capture session, with no implementation.

### Tests Added or Changed

None.

### Commands Run and Results

| # | Command (cwd) | Exit | Runtime | Result |
|---|---|---|---|---|
| 0 | `git fetch origin main`; `git rev-parse HEAD origin/main`; `git status` | 0 | — | baseline match |
| 1a | `anvil` (repo root; background, pid 68764) | — | — | fresh chain, block 0 |
| 1b | `./script/demo/run-demo-environment.sh` (repo root) | 0 | 6 s | PASS: pre-A1 state S = 80,000, O = 0 |
| 1c | `source demo.env && forge script script/DemoActions.s.sol --rpc-url $RPC_URL --broadcast --unlocked --sender $STANDBY_DEPLOYER` | 0 | 1 s | PASS: A1–A4 |
| 1d | `kill 68764` | 0 | — | Anvil stopped, port 8545 free |
| 2a | `npm ci` (demo/gpu-overflow) | 0 | 4 s | 16 packages; npm reports 2 high-severity audit findings |
| 2b | `npm run typecheck` | 0 | 3 s | clean |
| 2c | `npm run compare` | 0 | 21 s (whole seconds) | PASS |
| 3 | `/usr/bin/time -p node src/cli.ts quiet-night` | 0 | real 8.75 s (user 4.14, sys 4.23) | QUIET NIGHT PASS |

### Run 1: canonical Standby demo (local Anvil; script-reported reads)

```text
  -- bootstrap
     Supporting Capacity S: 80000000000
     Capacity Obligation O: 0
  A1 admitted commitment id: 1
  -- A1
     Supporting Capacity S: 80000000000
     Capacity Obligation O: 50000000000
     Original Entitlement: 50000000000
     Remaining Entitlement: 50000000000
     Beneficiary MockUSDC: 0
  A2 requested protected output: 15000000000
  A2 prospective S': 65000000000
  A2 trader received: 15000000000
  -- A2
     Supporting Capacity S: 65000000000
     Capacity Obligation O: 50000000000
  A3 requested protected output: 20000000000
  A3 current authoritative S: 65000000000
  A3 prospective S': 45000000000
  A3 required O: 50000000000
  A3 rejected by the Standby backing requirement
  -- post-A3
     Supporting Capacity S: 65000000000
     Capacity Obligation O: 50000000000
  A4 Beneficiary MockUSDC delivered: 50000000000
  A4 exerciser MockUSTB paid: 50627787984
  -- A4
     Supporting Capacity S: 15000000000
     Capacity Obligation O: 0
     Original Entitlement: 50000000000
     Remaining Entitlement: 0
     Beneficiary MockUSDC: 50000000000
```

The A3 refusal is the expected one. The script requires the exact revert bytes:
`WrappedError(hook, beforeSwap, StandbyHook__InsufficientProspectiveBacking(45000000000, 50000000000), HookCallFailed)`.
A3 runs as a simulated attempt inside the script, so it is not broadcast. Broadcast receipts
(`broadcast/DemoActions.s.sol/31337/run-latest.json`), all with status 0x1:

```text
0xdc47a51e…7381 establishCommitment (A1) block 20
0xb3bc277b…cb12 swap                (A2) block 21
0xb52d9300…008b exercise            (A4) block 22
```

Post-run chain reads with `cast call`: `supportingCapacity()` = 15000000000, `aggregateObligation()` = 0.

### Run 2: `npm run compare`

The full log lines are kept in the session report. The key lines:

- Pre-admission (CHAIN reads; both runs): `pre-admission: S=16000000000 (16,000.000000) O=0 tick=0 L=1341415998051`.
  The starting-state comparison prints EQUAL for the fixture clock, chainId, addresses, service, poolId, pool, lpRange,
  S, O, nextCommitmentId, balances, allowances and eligibility.
- Operations decision at 00:10 UTC (offline): REQUEST-TOP-UP, internal 12:05Z vs deadline 11:00Z. Request parity
  is EQUAL.
- Treasury policy: APPROVED in both runs. Spot passes 20 checks via the swap perimeter. Standby passes 25 checks via
  the ExerciseRouter, with max input 10,250.
- Spot (CHAIN RECEIPTS): trade 1 out 5,900, trade 2 out 1,100. The treasury request is SHORT: 9,000 of 10,000
  received, 9,161.007228 MockUSTB spent. Settlement is not entered: 0 vendor transfers (CHAIN), 0 dispatches
  (SIMULATED).
- Standby: admission tx `0x1ce87435…` (CHAIN RECEIPT). Trade 1 out 5,900. Trade 2 is refused by **eth_call
  simulation**: `S'=9000000000 < O=10000000000`. The exercise tx `0xbdf7143b…` (CHAIN RECEIPT) received exactly
  10,000 and spent 10,169.745767 MockUSTB against the 10,250 cap. Remaining entitlement and O are both 0.
- Vendor payment (CHAIN RECEIPT plus Transfer log): `0xf0f82de8…` in block 24 at 00:11Z. Dispatches stay at 0
  through credit pending 1/3–3/3 and the mismatched-ack rejection. After the matching **SIMULATED** credit,
  dispatches go to 1 (`dispatch-a62ae886-…`). A replay and a reload keep 1.
- Supporting evidence: the wrong-recipient guard HOLDs in both runs (CHAIN reads unchanged). The over-cap
  **eth_call simulation** reverts with `ExerciseRouter__ExerciseCostExceedsMaxInput(10169745767, 10100000000)`, and
  the snapshot is restored identical.
- Trial exercise `0x68a01b1b…`: a calibration tx, broadcast and then rolled back with evm_revert. It is not on the
  final chain.

Evidence: `demo/gpu-overflow/runs/spot.json`, `demo/gpu-overflow/runs/standby.json`, and
`demo/gpu-overflow/runs/state/compare/standby/{gpu-overflow-job-2026-12-03.job.json,dispatch-ledger.json}`.

### Run 3: `node src/cli.ts quiet-night`

Wall clock was 8.75 s. Key lines:

```text
[quiet] 1. ADMIT   2026-12-03T20:10:00Z (3:10 PM ET) block 21 tx 0x39b841bd5a0ceda264b2239a5793c6a38c2a8cc4cc6607a4020ed331ce10bd54 (success)
[quiet]    internal completion   2026-12-04T10:15:00Z  (10h05m internal-only)
[quiet]    delivery deadline     2026-12-04T11:00:00Z
[quiet]    decision              STAY-INTERNAL: internal GPUs finish 605000 image-equivalents at 2026-12-04T10:15:00Z, on or before the 2026-12-04T11:00:00Z deadline; no top-up needed
[quiet]    request -> treasury   none emitted; treasury not invoked; no funding call
[quiet] 3. EXPIRY  2026-12-04T01:00:00Z (8:00 PM ET) block 23 (empty; timestamp == validUntil 1796346000)
[quiet]    DIAGNOSTIC SIMULATION (eth_call at block 23; not workflow activity): treasury -> ExerciseRouter.exercise(1, 10000000000, 10250000000)
[quiet]    reverted: StandbyHook__CommitmentNotValid(1, 1796346000, 1796346000)
[quiet] 4. RELEASE at block 23: O(commitment) 10000000000 (10,000.000000) -> 0 (0.000000); O(aggregate) 10000000000 (10,000.000000) -> 0 (0.000000)
[quiet]    CHAIN blocks 21..23: 1 tx (admission 0x39b841bd…); funding acquisitions 0, exercise txs 0, treasury txs 0, delivered 0, vendor payments 0
[quiet]    SIMULATED ledger: funded checkpoint absent, dispatches 0
[quiet] QUIET NIGHT PASS: the unused commitment expired at 2026-12-04T01:00:00Z (8:00 PM ET) with no transaction; backing obligation released
```

Evidence: `demo/gpu-overflow/runs/quiet-night.json` (rewritten at 11:56:41) and `runs/state/quiet-night/`.

### Discrepancies and recording notes

1. No behavioral discrepancy. Every expected result was observed.
2. Quiet-night block numbers are 21/22/23, while the README example shows 23/24/25. The README says block numbers
   vary with deployment batching. The validUntil timestamp `1796346000` matches.
3. `compare` prints UTC only, so the 7:10 p.m. ET label appears only in the quiet-night output (`7:10 PM ET`). The
   compare decision line reads `2026-12-04T00:10:00Z`.
4. Every forge build prints a `note[unused-import]` lint for `test/shared/BaseExerciseFinalizationTest.t.sol:10`.
   It is cosmetic, but it shows at the top of the compare and quiet-night output on camera.
5. `npm ci` reports 2 high-severity audit findings in the demo's dev dependencies. They were not investigated or changed.
6. On-camera wording: in the wrong-recipient guard, `FAIL  intent recipient` is the *expected* result, followed by
   HOLD. In the standby run, `REJECTED simulated credit` is the expected mismatched-ack rejection.
7. `runs/` held stale gitignored files from earlier sessions (settlement-case-*, `state/single`). This session
   rewrote only `spot.json`, `standby.json`, `state/compare/` and `quiet-night.json`.

### Gate Evidence / Proposed Gate Assessment

No implementation gate is in scope. Rehearsal result: **PASS** on all three runs. This is a proposed assessment
only.

### Scope Check

Stayed in scope. No branch, commit or PR operation was performed. Tracked files are untouched. Final
`git status --porcelain`:

```text
?? docs/prompts/gpu-overflow/session-05-log.md
?? docs/prompts/gpu-overflow/session-05-rehearsal.md
```

HEAD is still 09e497f5d5404649f9e6954f250ba00c40d99204 (detached).

### Recommended Next Step

Gary to review the runtimes for live judging (quiet-night 8.75 s; compare about 21 s, including forge build and the
3 s credit delay) and decide whether to address recording notes 3–4 before the recording.

### Prompt Audit

All material follow-up instructions are recorded in this log. Material prompts recorded: 0.
