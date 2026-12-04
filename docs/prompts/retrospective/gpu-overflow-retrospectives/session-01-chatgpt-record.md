# GPU Overflow Session 01 — ChatGPT Reasoning Record

**Slice:** Headless funding comparison  
**Requirements:** R1, R2, and the headless funding paths in R4  
**Result:** PASS after independent review and correction  
**Merged implementation:** [PR #26](https://github.com/garykocsis/Standby/pull/26) · [958e2a8](https://github.com/garykocsis/Standby/commit/958e2a836098a0495da3c3bf688716fd388dfdac)  
**Next slice:** Operations decision and treasury policy on `hackathon/operations-treasury`

## 1. Purpose and starting state

This is the curated record of the decisions and review work that shaped Session 01. It accompanies the [Claude Code implementation log](https://github.com/garykocsis/Standby/blob/958e2a836098a0495da3c3bf688716fd388dfdac/docs/prompts/gpu-overflow/session-01-log.md) and is an audit record. The project spec governs requirements.

GPU Overflow extends the existing Standby hook and ExerciseRouter from the tagged pre-event baseline `pre-agentic-markets-2026-12-02` at `703386e008f996fd29c317877cf2fecf41468c0d`. The dated use-case spec and initial planning preceded kickoff. This session tested the funding mechanism with a fixed decision input. The workload-driven decision is the next slice.

## 2. What Gary, ChatGPT, and Claude Code did

| Participant | Contribution                                                                                                                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gary Kocsis | Chose the scope, kept the demo terminal-based, approved the baseline and the implementation checkpoint, and controlled the branch, PR and merge. He required the final demo and README to show the operations agent’s role.                                                            |
| ChatGPT     | Helped turn the use case into requirements, draft the two Claude prompts, define the evidence for equivalent starting states and actual delivery, and independently review the submitted files and run records. Identified the three corrections below and reviewed the revised patch. |
| Claude Code | Verified the tagged checkout, implemented the separate fixture and CLI, calibrated and ran both paths, maintained the implementation log, and applied the review corrections. Its clean end-to-end rerun supplied the final transaction and state evidence.                            |

The [baseline prompt](https://github.com/garykocsis/Standby/blob/958e2a836098a0495da3c3bf688716fd388dfdac/docs/prompts/gpu-overflow/session-01-baseline-verification.md) was issued in chat and archived after execution. The [funding comparison prompt](https://github.com/garykocsis/Standby/blob/958e2a836098a0495da3c3bf688716fd388dfdac/docs/prompts/gpu-overflow/session-01-headless-funding-comparison.md) authorized implementation only after the baseline review.

## 3. Decisions that shaped the slice

- **Baseline before changes.** The original A1–A4 scenario ran on fresh Anvil at the tagged checkout. A3’s wrapped backing rejection was checked during simulation. A1, A2 and A4 were the three broadcast actions. An interim nested-gitlink discrepancy was withdrawn after the completed recursive checkout showed all 191 entries at their recorded revisions.
- **Isolate the commitment’s effect.** Reuse the real local Uniswap v4 PoolManager and production Standby contracts. Keep a separate GPU fixture and compare equivalent pre-admission state, including pool state, eligibility, balances, approvals and fixture time. Both runs use the same attempted trades and a fixed checkpoint. Only the Standby run admits the commitment.
- **Measure the funding outcome.** Calibrate the Standby run first and leave a positive margin after trade 1. Compare trade 2’s exact wrapped backing error with the hook preview and live obligation. Measure actual treasury delivery and spend from token balances. A successful spot receipt can represent a partial fill.
- **Separate policy from chain evidence.** Leave the operations decision, treasury policy and vendor workflow for their later slices. For this slice, preserve the signer roles and verify that the approved cap bounds the actual protected input. Freeze a lower cap for the later verification.

Claude used fresh Anvil chains for the two paths and a snapshot only for the protected cost trial. It checked that restoring the trial snapshot restored the block identity, clock and economic state.

## 4. Independent review and corrections

| Finding                                                                                                     | Final correction                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The CLI loaded Forge ABI artifacts before reaching its build step. A setup with no `out/` failed at import. | Load and cache ABIs on first use after the build. Make the callback selector lazy as well.                                                                                                                          |
| The spot assertions could accept zero delivery after an unrelated revert.                                   | Require a successful receipt, positive delivery equal to pre-attempt supporting capacity, delivery below the request, and arrival at the quality boundary. Retain checks for available input balance and allowance. |
| The package's declared Node range included versions unsuitable for its direct `.ts` invocation.             | Require `^22.18.0` in the package and lockfile, enforce it during install, and document the CLI prerequisite.                                                                                                       |

ChatGPT independently checked the source, ran the TypeScript typecheck, and verified with a stub Forge executable that startup reaches the build step with no ABI artifacts. Claude ran `npm ci`, `npm run typecheck`, and `npm run compare` in a clean copy on Node 22.22.0 to prove the end-to-end path.

The first clean rerun encountered a stalled deployment with a nonce gap. Claude added a five-minute Forge script timeout and completed a fresh rerun. The timeout bounds the wait. The cause of the stall remains unverified.

## 5. Final evidence

| Check                  | Observed result                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original Standby demo  | Baseline and regression runs reproduced A1–A4.                                                                                                                                                        |
| Starting conditions    | Both GPU runs began with 16,000 MockUSDC of supporting capacity and zero obligation. Trade 1 left 10,100 MockUSDC in both.                                                                            |
| Spot at the checkpoint | Trade 2 succeeded. Treasury requested 10,000 and received 9,000 MockUSDC in a successful partial fill at the configured price boundary.                                                               |
| Standby trade 2        | At the scheduled fixture time, simulation returned the expected wrapped error with 9,000 MockUSDC of prospective capacity against a 10,000 MockUSDC obligation. No failing transaction was broadcast. |
| Protected exercise     | Treasury received exactly 10,000 MockUSDC and spent 10,169.745767 MockUSTB under the 10,250 MockUSTB cap. Remaining entitlement and obligation reached zero.                                          |

The separate test cap is 10,100 MockUSTB. It was calibrated below the measured cost. The over-cap case remains to be executed in Session 02.

## 6. Handoff

Session 02 replaces the fixed checkpoint decision with a deterministic workload decision and adds treasury policy checks. Show that the same logic requests an approved top-up for the overflow case and chooses `stay internal` for a lighter workload. Verify the over-cap failure and unchanged economic state. Vendor payment, restart reconciliation, and credit-gated dispatch follow in Session 03. Full on-chain quiet-night expiry remains a stretch item.

This retrospective was written after PR #26 merged. For future slices, prepare the record after independent review and include it in the slice PR. Add the merge reference afterward if needed.
