# GPU Overflow Session 03 — Vendor Settlement, Restart Recovery, Credit-Gated Dispatch — Implementation Log

Claude implementation chronology for GPU Overflow Session 03, initiated from
[`session-03-vendor-settlement-dispatch.md`](session-03-vendor-settlement-dispatch.md) (stored as sent, typos
included). Audit artifact only; not a normative specification. The GPU Overflow documents are context for the
extension. The prompt defines the authorized work. Protocol semantics remain owned by the frozen Standby documents.

---

## 1. Starting state

```text
branch   hackathon/vendor-settlement-dispatch            (expected: match)
HEAD     e5111e072b26cb0f0b86a35b0df688d020b42d0e        (expected: match)
status   clean; 1 ahead, 0 behind origin/main            (expected: match)
Node     v22.22.0
Anvil    1.3.5-stable
```

No discrepancy, so implementation proceeded.

## 2. Material follow-up prompts

### Prompt 1 — Gate recovered receipts on chain and funding identity

> Check the live chain and original funding receipt before accepting any recovered payment receipt. Keep the
> unchanged treasury and vendor balance checks in the branch that may rebroadcast, because a successful payment
> legitimately changes those balances. Add a focused check that a matching payment receipt with a conflicting funded
> checkpoint holds without accepting credit or dispatching. Then rerun npm run compare and node src/cli.ts
> settle-case all.

Consequence:

- In `settlement.ts`, the old `checkpointChecks` is split into `chainAndFundingChecks` (chain ID, genesis, MockUSDC
  code, funding receipt in the recorded block from treasury to route) and `unchangedBalanceChecks` (treasury and
  vendor MockUSDC since funding).
- `reconcile` runs the chain and funding checks before it looks up the saved hash. A failure holds before any
  recovered receipt is accepted, on both the receipt-found and pending-then-mined branches.
- Only the branch that can rebroadcast checks for unchanged balances. The first-payment check still runs both sets.
- New focused case `settle-case checkpoint-conflict` (`cases.ts`). It crashes after broadcast, so a matching
  successful payment receipt is on chain. The harness then atomically edits the record's funded checkpoint
  (`funding.blockHash`) to a value the chain does not have. Resume exits 3 with a `reconcile` hold that names the
  funding receipt. The receipt is not accepted, no credit is accepted, and there are 0 dispatches; a restart stays
  held. On chain there is still exactly 1 matching transfer (the original), 1 treasury transaction and 0 exercise
  transactions.
- README updated. Results are in §5.

Prompt Audit: 1 material follow-up prompt recorded.

---

## 3. Design decisions left to the implementation

- **Durable state** (`src/jobstore.ts`). Each job gets a JSON record under `runs/state/<scope>/<mode-or-case>/`.
  Stages: `funded → payment-signed → payment-confirmed → credit-accepted → dispatched`, or `held`. Every write goes
  to a temp file, which is fsynced and renamed, and then the directory is fsynced. `loadJob` validates the structure
  of each stage. It rejects a record whose saved signed bytes do not hash to the saved expected hash.
- **Funded checkpoint.** Funding hands off to settlement only through `writeFundedCheckpoint`. It requires
  approved Standby funding, a successful exercise receipt that passed every treasury receipt check, exactly
  10,000,000,000 received, spend within the cap, and zero entitlement and obligations. It refuses to overwrite an
  existing record. The checkpoint stores the genesis hash, the funding block hash, the treasury MockUSDC balance and
  nonce, and the vendor balance, so a later process can confirm it is on the same chain at the same funded state.
- **Signer.** The treasury's local signer is derived from Anvil's public test mnemonic at index 6
  (`fixture.ts: ANVIL_TEST_MNEMONIC, TREASURY_HD_INDEX`), so no key literal is checked in. The derived address and
  the address recovered from the signed bytes are both checked against the treasury policy's signer. A scan of
  `runs/` and both final logs for the private key found 0 matches.
- **Fees and clock.** The fees are EIP-1559: `maxFee` = 2 × baseFee + 1 gwei, gas 100,000. These are fixed at
  signing so the same bytes can be rebroadcast. The payment block is placed at 00:11 UTC with
  `evm_setNextBlockTimestamp` (fixture clock; labeled). Simulated credit and dispatch use scenario time 00:15 UTC,
  which is the checkpoint plus the overflow option's 5-minute crediting allowance. Nothing is mined for them.
- **Deterministic signed bytes.** Fresh chains get the same deployment, nonce and fees, so they produce the same
  signed payment hash (observed: `after-broadcast` and `nonce-conflict` share `0x495dbb93…5560`). The hash alone
  therefore does not identify the chain. Before any rebroadcast, reconciliation checks the genesis hash, the funding
  receipt and block hash, and the checkpoint balances and nonce.
- **Crash simulation.** The executor flushes stdout and sends `SIGKILL` to itself, so no `finally` runs and the
  executor lock is left behind. The replacement process reports the stale lock and takes it over.
- **Single executor.** An exclusive-create lock file holds the pid. A live holder makes the CLI refuse a second
  executor (checked by hand with a live pid; the CLI exits 1 with "refusing a second executor"). A dead holder's
  lock is taken over.
- **Mismatched acknowledgment.** It cites the funding exercise hash instead of the vendor payment hash, and every
  other field matches. The `compare` run and the `before-broadcast` resume both deliver it before the matching
  acknowledgment.
- **Dispatch ledger.** `dispatch-ledger.json` maps job ID to its dispatch record, so a job can have at most one
  record by construction. The dispatch ID is a random UUID, so a re-dispatch would show up as a changed ID.
- **Supplementary case.** `nonce-conflict` verifies the prompt's "consumed nonce without a matching receipt"
  hold. The harness injects a 0-value treasury self-send after the pre-broadcast crash.
- **Harness evidence.** `chainEvidenceSinceFunding` reads its block bound uncached
  (`getBlockNumber({ cacheTime: 0 })`). viem otherwise reuses a recent block number, which hid the payment block on
  the first run (found and fixed during the session).

---

## 4. Required Task Completion Report

### Files Inspected

`CLAUDE.md`, `.claude/rules/*`, `docs/gpu-overflow/standby-gpu-overflow-project-spec-updated.md` (R5, R6, §5),
`docs/gpu-overflow/standby-gpu-overflow-use-case.md`, `docs/prompts/gpu-overflow/session-02-operations-treasury.md`,
`docs/prompts/gpu-overflow/session-02-log.md`, `demo/gpu-overflow/README.md`, `demo/gpu-overflow/package.json`,
`tsconfig.json`, `demo/gpu-overflow/src/{run,treasury,chain,fixture,cli,operations}.ts`,
`out/MockUSDC.sol/MockUSDC.json` (`transfer` / `Transfer` ABI), `src/mocks/MockUSDC.sol`, and the viem 2.56.3
type exports (`mnemonicToAccount`, `parseTransaction`, `recoverTransactionAddress`, `sendRawTransaction`).

### Files Changed

| File | Change |
| ---- | ------ |
| `demo/gpu-overflow/src/settlement.ts` | **New.** Funded checkpoint, payment-time check, local signing, persist before broadcast, receipt confirmation, restart reconciliation, credit gate, dispatch. |
| `demo/gpu-overflow/src/jobstore.ts` | **New.** Atomic job record with per-stage validation, single-executor lock, dispatch ledger keyed by job ID. |
| `demo/gpu-overflow/src/vendor.ts` | **New.** Vendor simulator: presented intent (approved or wrong recipient), matching and mismatched credit acknowledgments. |
| `demo/gpu-overflow/src/cases.ts` | **New.** Recovery and acceptance harness (owns Anvil, spawns `settle` processes) and chain-evidence reads. |
| `demo/gpu-overflow/src/run.ts` | Optional caller-owned Anvil (`rpcUrl`), evidence file name, `afterFunding` hook. Returns the verified funding handoff. The exercise path returns its receipt facts. Funding logic is unchanged. |
| `demo/gpu-overflow/src/cli.ts` | New `settle` and `settle-case` commands. `spot`, `standby` and `compare` settle in-process. Extra compare summary line. |
| `demo/gpu-overflow/src/fixture.ts` | Payment and credit clock entries; test-mnemonic index for the treasury signer. |
| `demo/gpu-overflow/README.md` | R5/R6 section, chain vs simulated boundary, Anvil ownership, single-executor scope, commands. |
| `docs/prompts/gpu-overflow/session-03-vendor-settlement-dispatch.md` | **New.** Initiating prompt, as sent. |
| `docs/prompts/gpu-overflow/session-03-log.md` | **New.** This log. |

No Solidity, forge script, `chain.ts`, dependency, lockfile or `.gitignore` change.

### Requirements Implemented

- **R5, payment.** Entry only from verified full funding. Immediately before payment, the bound job, intent ID,
  vendor, chain, deployment, MockUSDC token, recipient and exact amount are checked against the approved intent and
  the live chain, and a failure becomes a persisted payment-stage hold. A separate ERC-20 transfer is signed locally
  by the treasury test account, and the signer is verified. The attempt is persisted atomically before broadcast.
  Payment is confirmed only from a successful receipt with exactly one matching `Transfer` log.
- **R5, recovery.** One executor per job. Every resume reconciles the saved hash before any send. A matching
  receipt advances the job. Pending means a bounded wait. An absent hash on a matching chain and checkpoint with the
  original nonce unused leads to a rebroadcast of the exact saved bytes. A consumed nonce or a conflicting receipt
  holds. Settlement never exercises and never re-signs.
- **R6.** A controlled delay with zero dispatches. Credit is accepted only if it matches the intent and the confirmed
  payment, and a mismatch is rejected with a reason. Accepted credit and one dispatch per job ID are durable. Replay
  and restart return the existing dispatch ID. The five-stage walkthrough is printed.

### Tests Added or Changed

The extension uses CLI assertions as its tests (no Foundry tests), as in Sessions 01 and 02.

- **`compare` (ordinary).** All Session 01 and 02 assertions are kept. Spot: 0 vendor `Transfer` logs since
  genesis, vendor balance 0, 0 dispatches. Standby: dispatch counts during the pending ticks are all 0, the count is
  0 after the mismatched acknowledgment, and the first matching credit creates the dispatch. On chain there is
  exactly 1 matching transfer after funding, a vendor delta of 10,000,000,000, 0 ExerciseRouter transactions and 1
  treasury transaction. Replay and reload keep the dispatch ID with 1 record.
- **`settle-case before-broadcast`.**
  - After exit: the child died by `SIGKILL`, the record is at `payment-signed` with no confirmation, the hash is not
    on chain, there are 0 matching transfers, and the nonce is unused.
  - After resume: the receipt hash equals the persisted hash, there is 1 matching transfer and it is that hash, the
    vendor delta is 10,000,000,000, there are 0 ExerciseRouter transactions, and the single treasury transaction
    after funding carries the saved nonce. Entitlement is 0.
  - Restart and replay: the same dispatch ID with 1 record, and no further transfer.
- **`settle-case after-broadcast`.** The same checks, except that after exit the hash is already on chain with 1
  matching transfer, and the record has no saved confirmation.
- **`settle-case intent-mismatch`.** Exit 3. The hold stage is `payment`, and the only reason is the recipient.
  Nothing is signed. A restart stays held (exit 3). 0 treasury transfers or transactions after funding, unchanged
  nonce, vendor delta 0, wrong-recipient balance 0, 0 dispatches.
- **`settle-case nonce-conflict` (supplementary).** Exit 3 with the hold reason "consumed without a receipt". The
  saved bytes were not broadcast. 0 matching transfers and 0 dispatches.

### Commands Run

```bash
# from demo/gpu-overflow, Node v22.22.0, Foundry/Anvil 1.3.5-stable
npm ci                                  # exit 0 (2 high-severity advisories in transitive ws, as before)
npm run typecheck                       # exit 0
npm run compare                         # exit 0 (about 20 s)
node src/cli.ts settle-case all         # exit 0 (about 40 s; four cases, each on a fresh Anvil)
# during development: node src/cli.ts standby (twice), settle-case all (once), compare (once), and a manual
# live-lock refusal check
```

Exact reproduction, from `demo/gpu-overflow`:

| Case | Command |
| ---- | ------- |
| Ordinary comparison + credit/dispatch | `npm run compare` |
| Intent mismatch after funding | `node src/cli.ts settle-case intent-mismatch` |
| Restart before broadcast | `node src/cli.ts settle-case before-broadcast` |
| Restart after broadcast | `node src/cli.ts settle-case after-broadcast` |
| Consumed-nonce hold (supplementary) | `node src/cli.ts settle-case nonce-conflict` |
| All settlement cases | `node src/cli.ts settle-case all` |

### Results (final runs)

`npm run compare`:

- Spot: FUNDING RESULT SHORT, 9,000,000,000 of 10,000,000,000. Settlement not entered. 0 vendor `Transfer` logs
  since genesis (CHAIN), vendor balance 0 (CHAIN), 0 dispatches.
- Standby funding is unchanged: the over-cap simulation reverts with
  `ExerciseRouter__ExerciseCostExceedsMaxInput(10169745767, 10100000000)`. The exercise (BROADCAST RECEIPT)
  `0x13e6d997…6636` is mined at 00:10:00Z, receives 10,000,000,000 and spends 10,169,745,767 within the
  10,250,000,000 cap, with remaining entitlement 0 and O = 0.
- Vendor payment (CHAIN RECEIPT + Transfer log) `0xc7d3991abf769e936a6e70dfa8a48c795cb332eceee372f2b8fb3acc1fec41c8`,
  block 28 at 00:11:00Z, `Transfer(treasury → 0x14dC…9955, 10000000000)`. The receipt was confirmed after the first
  broadcast.
- Credit (SIMULATED): 3 pending ticks with 0 dispatches. Acknowledgment `ack-…-13e6d997` was REJECTED because it
  cites the exercise transaction, not the payment, leaving 0 dispatches. `ack-…-c7d3991a` was accepted.
- Dispatch (SIMULATED) `dispatch-f4069e66-e487-4731-b4b9-14ea0a74436b`, 1 record. Replay and reload returned the
  same ID.
- Starting-state groups, request parity and trade-1 parity are all EQUAL.

`node src/cli.ts settle-case all`:

| Case | Persisted hash | Resumed receipt hash | Matching transfers after funding | Vendor delta | Exercise after funding | Dispatch |
| ---- | -------------- | -------------------- | -------------------------------- | ------------ | ---------------------- | -------- |
| before-broadcast | `0x6bb95039…5ebd` (0 on chain at exit) | same, via rebroadcast of saved bytes | 1 | 10,000,000,000 | 0 router txs; 1 treasury tx, nonce 3 | `dispatch-568f3fba…` same after restart + replay; 1 record |
| after-broadcast | `0x495dbb93…5560` (on chain at exit, block 26) | same, via matching receipt (no send) | 1 | 10,000,000,000 | 0 router txs; 1 treasury tx, nonce 3 | `dispatch-f0a5ef85…` same after restart + replay; 1 record |
| intent-mismatch | none (nothing signed) | n/a | 0 (0 treasury transfers) | 0 | 0 | 0; restart stays held |
| nonce-conflict | `0x495dbb93…5560` (0 on chain at exit) | n/a: HOLD, nonce 3 consumed by injected `0x8c22a32a…` | 0 | 0 | 0 | 0 |

The crash children exited by `SIGKILL`. Each replacement process reported the stale lock and took it over. Full
hashes and per-process exit statuses are in `runs/settlement-case-<case>.json`.

### Gate Evidence

- **Implemented and verified by the runs above:** every row of the acceptance table (ordinary comparison, intent
  mismatch after funding, restart before broadcast, restart after broadcast, credit and dispatch), plus the
  consumed-nonce hold.
- **Chain evidence:** the exercise and payment receipts, `Transfer` logs, nonces, balances and block scans.
- **Simulated:** the presented intent, the credit acknowledgments and the dispatch record.
- **Implemented but not exercised by any case:**
  - the pending-transaction wait, because Anvil automines every submitted transaction;
  - the hold on a reverted or non-matching receipt for the saved hash;
  - the per-stage record validation against a deliberately corrupted file;
  - the takeover race between two processes on a stale lock (out of scope).

### Known Limitations / Blockers

- The `after-broadcast` crash happens after the transaction is both submitted and mined, because Anvil automines.
  The "submitted but still unmined" variant is not shown.
- The single-executor guard is a local pid lock file, which covers one host and one executor at a time.
- The in-process "reload" in `compare` is not a process restart. Real process restarts are covered by `settle-case`.
- `calibrate` keeps the Session 02 behavior and does not settle.
- Canonical A1–A4 was **not rerun**. No Solidity, forge script or shared helper (`chain.ts`) changed. `run.ts`
  changed only at its option and return boundary.
- `npm ci` still reports 2 high-severity advisories in transitive `ws` (viem), and only HTTP transport is used.

### Scope Check

Within the Session 03 prompt: R5 and R6 in the TypeScript demo and its documentation. No expiry coverage, no
submission edits, no contract or dependency changes. `nonce-conflict` is a supplementary case that verifies a hold
the prompt requires. No commit, branch or PR.

### Proposed Gate Assessment

**PASS (proposed, for independent review).** Every acceptance case ran on local Anvil and its assertions passed in
the final runs (`compare` exit 0, `settle-case all` exit 0). The frozen 9,000 spot shortfall and the 10,000 exact
funding within the 10,250 cap are unchanged.

### Recommended Next Step

R7 quiet-night expiry (stretch), or record the demo using `compare` and `settle-case before-broadcast` as the
walkthrough. If reviewers want the pending path shown, add a focused case that turns off automine around the
`after-broadcast` crash.

---

## 5. Follow-up verification (Prompt 1)

§4 records the state before Prompt 1. This section supersedes it where they differ: there are now five settlement
cases, and the reconciliation order has changed as described in §2.

### Files Changed (Prompt 1)

| File | Change |
| ---- | ------ |
| `demo/gpu-overflow/src/settlement.ts` | Splits the checks; reconcile gates every recovered receipt on chain and funding identity; balance checks only before a possible rebroadcast. |
| `demo/gpu-overflow/src/cases.ts` | Adds the `checkpoint-conflict` case. |
| `demo/gpu-overflow/README.md` | Reconciliation order, new case command, timing. |
| `docs/prompts/gpu-overflow/session-03-log.md` | Prompt 1 and this section. |

### Commands Run

```bash
# from demo/gpu-overflow
npx tsc --noEmit                    # exit 0
npm run compare                     # exit 0
node src/cli.ts settle-case all     # exit 0 (five cases)
```

### Results

- **`compare`.** Unchanged outcomes. Spot is SHORT at 9,000,000,000 with settlement not entered: 0 vendor
  transfers and 0 dispatches. Standby is FUNDED at exactly 10,000,000,000 within the cap. Payment
  `0xc9580bf7…7136` was confirmed at 00:11:00Z with 1 matching transfer and a vendor delta of 10,000,000,000. The
  mismatched acknowledgment was rejected. Dispatch `dispatch-2791eebf…` remained 1 record after replay and reload.
- **`before-broadcast`.** PASS. The resume ran the chain and funding checks (ok), found the hash absent, found the
  balances unchanged (ok), and rebroadcast the saved bytes. Receipt hash = persisted hash `0x4ce80f8e…d254`.
  1 matching transfer, vendor delta 10,000,000,000, 0 ExerciseRouter transactions, 1 treasury transaction with nonce
  3, and the same dispatch ID after restart and replay.
- **`after-broadcast`.** PASS. The resume ran the chain and funding checks (ok), then accepted the matching receipt
  without checking balances, which had legitimately changed. Receipt hash = persisted hash `0xf0f82de8…b8c`.
  1 matching transfer, vendor delta 10,000,000,000, no further exercise, and the same dispatch ID after restart and
  replay.
- **`intent-mismatch`.** PASS. Unchanged: a payment-stage hold on the recipient, 0 transfers and 0 dispatches.
- **`nonce-conflict`.** PASS. Chain and funding checks ok, balances ok, then a hold on nonce 3 consumed without a
  receipt. 0 transfers and 0 dispatches.
- **`checkpoint-conflict` (new).** PASS. The payment receipt `0xa2c46471…` was on chain and successful. The resume
  failed `funding receipt (chain)` (live block hash `0x69b5cf06…4d64` vs recorded `0xabab…ab`) and held at
  `reconcile` with exit 3. `paymentConfirmation`, `credit` and `dispatchId` are all absent, and there are 0
  dispatches. A restart stayed held (exit 3). On chain there is still exactly 1 matching transfer (the original),
  1 treasury transaction and 0 exercise transactions.

### Known Limitations (Prompt 1)

- The conflict in `checkpoint-conflict` is a harness edit to the job record. It is labeled as such and is not a
  real chain reorg. The other identity checks (chain ID, genesis, missing funding receipt) use the same hold path,
  but no case triggers them individually.

### Proposed Gate Assessment

**PASS (proposed, for independent review).** Unchanged from §4, and it now includes the focused
checkpoint-conflict check.

Prompt Audit: 1 material follow-up prompt recorded (Prompt 1).
