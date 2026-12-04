# GPU Overflow Session 03 — ChatGPT retrospective

## Objective and starting point

Session 03 implemented R5 and R6. After verified full Standby funding, treasury pays one approved vendor intent, a restarted settlement process reconciles the original payment, and matching simulated vendor credit permits one simulated batch dispatch.

The starting branch was `hackathon/vendor-settlement-dispatch`. Gary committed the outstanding Session 02 retrospective separately and confirmed a clean worktree at `e5111e072b26cb0f0b86a35b0df688d020b42d0e`, one commit ahead of `origin/main`.

## Decisions

- Gary approved a recovery harness that owns one Anvil process per case. The first settlement process exits before its replacement starts against the same RPC endpoint and job record. Independent cases start with fresh chain and job state.
- Gary approved local signing of the separate MockUSDC vendor transfer by the same Anvil treasury account that received the funding. The executor persists the signed bytes, expected hash, nonce and bound intent before broadcast.
- Gary approved one active settlement executor per job. The simulated dispatch is a durable record keyed by job ID. Replay and restart return the existing dispatch ID.

## Specification and implementation

ChatGPT inspected the merged CLI and R5/R6, derived the acceptance gate with Gary, and prepared the [Claude Code prompt](../../gpu-overflow/session-03-vendor-settlement-dispatch.md). Claude added the funded handoff, payment-time intent checks, atomic job state, receipt validation, recovery harness, simulated vendor credit and dispatch ledger. The implementation used the existing contracts and local mock assets. The [implementation log](../../gpu-overflow/session-03-log.md) records the changes, commands and observed results.

## Independent review and correction

The initial diff validated the funded checkpoint before rebroadcast, but the receipt-found path could advance on a matching payment hash alone. Deterministic Anvil runs can produce the same payment hash. ChatGPT requested that recovery validate the live chain and original funding receipt before accepting a recovered receipt. The unchanged-balance checks belong on paths that may send, because a successful payment changes those balances.

Claude moved the chain and funding checks ahead of receipt and pending-transaction handling. The new `checkpoint-conflict` case preserves a successful on-chain payment and changes the saved funding block hash. Resume holds during reconciliation with zero accepted credit, zero dispatches, and zero additional transfers or funding exercises. ChatGPT inspected the revised diff and closed the finding.

## Final gate evidence

| Case                         | Observed result reported by Claude                                                                                                                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordinary comparison          | Spot received 9,000 MockUSDC with zero vendor transfers and dispatches. Standby delivered exactly 10,000 MockUSDC within cap and cleared entitlement and obligation. One separate vendor transfer preceded simulated credit and dispatch. |
| Restart before broadcast     | Resume used the original signed bytes. Saved and receipt hashes matched, one matching transfer increased the vendor balance by 10,000 MockUSDC, and no funding exercise repeated.                                                         |
| Restart after broadcast      | Resume found the original mined receipt before confirmation had been persisted. The same transfer, balance and exercise checks passed.                                                                                                    |
| Post-funding intent mismatch | The wrong recipient caused a payment-stage hold before signing, with zero transfers and dispatches.                                                                                                                                       |
| Credit and replay            | Pending and mismatched credit each left zero dispatches. Matching credit created one dispatch, and replay and restart preserved its ID.                                                                                                   |
| Conflict cases               | A consumed nonce held without payment or dispatch. A conflicting saved funding checkpoint held despite the original successful payment receipt.                                                                                           |

Claude reported successful `npx tsc --noEmit`, `npm run compare`, and `node src/cli.ts settle-case all` in the final run. ChatGPT independently reviewed the code and assertions and accepted the result based on the revised patch and Claude’s reported runtime evidence. ChatGPT did not independently rerun Anvil. Automining meant the post-broadcast interruption used a mined receipt. The pending-but-unmined branch was outside the exercised cases, and the checkpoint conflict was a job-record edit.

## Handoff

Include this retrospective in the Session 03 PR at `docs/prompts/retrospective/gpu-overflow-retrospectives/session-03-chatgpt-record.md`. Gary owns the commit and PR. Prioritize recording the terminal comparison and completing the submission materials. The exact-`validUntil` quiet-night expiry case remains the Session 04 stretch item.
