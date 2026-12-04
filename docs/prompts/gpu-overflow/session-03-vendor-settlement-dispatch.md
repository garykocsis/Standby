# Standby GPU Overflow — Session 03
## Vendor settlement, restart recovery, and credit-gated dispatch

Implement R5 and R6 for the local Anvil demo. Start from the Session 02 treasury executor’s confirmed full funding result. Execute one separate on-chain vendor payment, recover the original payment attempt after a settlement CLI restart, and record one simulated batch dispatch after matching vendor credit.

### Baseline and scope

Expected branch: `hackathon/vendor-settlement-dispatch`
Expected full HEAD: `e5111e072b26cb0f0b86a35b0df688d020b42d0e`
Expected worktree: clean, one commit ahead of `origin/main` with the Session 02 retrospective.

Report the actual branch, full HEAD, and worktree status before editing. If they differ from the expected baseline, report the discrepancy and pause. Gary owns branch, commit, and PR decisions.

Read `CLAUDE.md`, then read:

- `docs/gpu-overflow/standby-gpu-overflow-project-spec-updated.md`, especially R5 and R6
- `docs/gpu-overflow/standby-gpu-overflow-use-case.md`
- `docs/prompts/gpu-overflow/session-02-operations-treasury.md`
- `docs/prompts/gpu-overflow/session-02-log.md`
- `demo/gpu-overflow/README.md`
- `demo/gpu-overflow/src/run.ts`, `treasury.ts`, `chain.ts`, `fixture.ts`, and `cli.ts`

Keep changes in the TypeScript demo and its documentation. Reuse the existing operations decision, funding authorization, fixture, and verified exercise. Preserve the measured 9,000 MockUSDC Spot shortfall and exact 10,000 MockUSDC Standby funding within the 10,250 MockUSTB cap. Keep settlement on local Anvil with mock assets and the existing contracts. Credit and dispatch are simulated.

### Vendor payment

1. Enter settlement only from verified full funding. Carry the funding receipt reference and the approved vendor intent across the boundary. Immediately before payment, check the same bound job, intent ID, vendor, live chain and deployment, MockUSDC token, recipient, and exact amount. Surface a failed check as a payment-stage hold with a reason.
2. Prepare a separate-20 transfer of exactly 10,000 MockUSDC. Sign it locally with the same Anvil test account that received the funding. Verify the signing address against the approved treasury. Keep the existing funding signing path. Keep private key material out of the job record and CLI output.
3. Before broadcast, durably save the approved intent, confirmed funding reference, chain and deployment evidence, signer, nonce, signed bytes, and expected hash in the job record. Use an atomic update so an interrupted write cannot leave a partial record that looks valid.
4. Confirm payment only from a successful receipt for that hash containing a `Transfer` log emitted by the approved MockUSDC contract, from treasury to the approved recipient, for the exact value.

### Restart recovery

Use one active settlement executor per job. Build a recovery harness that keeps one Anvil process alive while distinct settlement CLI processes run sequentially. Fund the job once. For each independent case, start with fresh chain and job state. Run the replacement process against the same RPC endpoint and durable record after the first process has exited. Keep automatic Anvil cleanup for the ordinary comparison.

Resume from settlement and reconcile the saved payment hash before any send. Use a matching successful receipt to advance. Wait if the transaction is pending. If it is absent, the live chain and funded checkpoint match, and the original nonce is available, rebroadcast the exact saved signed bytes. Hold with a reason on ambiguous or conflicting state, including a consumed nonce without a matching receipt. Recovery must perform zero additional funding exercises and create zero replacement payments with a new nonce.

Exercise both interruption points:

- After persisting the signed attempt and before broadcast.
- After submitting the transaction and before persisting receipt confirmation.

For each, report the persisted hash, resumed receipt hash, count of matching on-chain transfer logs from the funded checkpoint, vendor balance delta, and evidence that resume did not exercise again.

### Credit and dispatch

After payment confirmation, show a controlled delay with zero dispatches while credit is pending. Accept simulated credit only when it matches the approved intent and confirmed payment. A mismatched acknowledgment leaves the count at zero and produces a visible reason.

Persist accepted credit and one dispatch record keyed by job ID. The durable record is the simulated dispatch. Replaying matching credit and restarting after dispatch must return the existing dispatch ID with the count still at one. The terminal walkthrough must visibly show:

`Standby fulfilled → vendor transfer confirmed → waiting for credit → matching simulated credit received → batch dispatched`

### Acceptance gate

| Case | Passing evidence |
| --- | --- |
| Ordinary comparison | Spot receives 9,000 MockUSDC with zero vendor transfers and zero dispatches. Standby receives exactly 10,000 MockUSDC within cap, clears entitlement and obligation, and proceeds througt and credit-gated dispatch. |
| Intent mismatch after funding | Introduce a wrong recipient after confirmed funding. The payment-stage check holds with a reason, zero vendor transfers, and zero dispatches. |
| Restart before broadcast | The saved hash survives process exit. Zero matching transfers exist before resume. After resume, the receipt hash matches the saved hash, exactly one matching transfer exists, and the vendor balance increased by 10,000 MockUSDC. |
| Restart after broadcast | The original transaction was submitted before process exit and receipt confirmation was unsaved. Resume reconciles that hash. Exactly one matching transfer exists and the vendor balance increased by 10,000 MockUSDC. |
| Credit and dispatch | Pending and mismatched credit each leave zero dispatches. Matching credit produces one durable dispatch. Acknowledgment replay and restart leave the same dispatch ID and one record. |

### Handoff

Update the demo README with exact commands for the ordinary comparison and the recovery cases. Document the single-executor scope and which process owns Anvil. Save this prompt as `docs/prompts/gpu-overflow/session-03-vendor-settlement-dispatch.md` and maintain `docs/prompts/gpu-overflow/session-03-log.md`.

Run the acceptance cases on local Anvil and report changed files, exact reproduction commands, observed results, and any gaps. Distinguish chain receipts and logs from simulated credit and dispatch. Leave expiry coverage and submission edits for later slices. Stop before committing so Gary and ChatGPT can independently review the diff and evidence.

---

### Follow-up prompt 1 — Gate recovered receipts on chain and funding identity

Check the live chain and original funding receipt before accepting any recovered payment receipt. Keep the unchanged treasury and vendor balance checks in the branch that may rebroadcast, because a successful payment legitimately changes those balances. Add a focused check that a matching payment receipt with a conflicting funded checkpoint holds without accepting credit or dispatching. Then rerun npm run compare and node src/cli.ts settle-case all.
