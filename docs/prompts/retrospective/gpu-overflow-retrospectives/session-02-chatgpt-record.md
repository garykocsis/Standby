# Standby GPU Overflow — Session 02 retrospective

**December 3, 2026 ET · R3 and R4 · Independent review passed**

Session 02 replaced the fixed checkpoint decision with a workload-driven operations agent. The same request now passes through treasury policy in both funding runs. Spot acquired 9,000 MockUSDC against a 10,000 target. Standby acquired the full 10,000 MockUSDC under the approved cap.

## Scope and responsibilities

- Gary confirmed that Session 02 ends at funding and that vendor payment, credit acknowledgment, and dispatch belong in Session 03. He verified `hackathon/operations-treasury` at `958e2a836098a0495da3c3bf688716fd388dfdac` and shared the implementation log and diff. The existing untracked retrospective path was left untouched.
- ChatGPT derived the operations decision rules, the treasury policy boundary, and the acceptance gate, then drafted the Claude Code prompt. The afternoon forecast remained a scenario input. At the evening checkpoint, internal GPUs continue processing and the vendor option takes only the excess. Workload inputs aggregate merchants under one inference company and one treasury beneficiary.
- Claude Code implemented the keyless operations decision, treasury approval and receipt checks, fixture vendor intent, CLI handoff, and over-cap simulation. The original contracts, shared helpers, and canonical fixture were outside the diff. The implementation ran from the initial prompt. Independent review required no code corrections.

## Acceptance evidence

| Check                            | Result                                                                                                                                                                                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overflow night                   | 650,000 images and 65,000 expected second passes yield 715,000 image-equivalents. Internal-only completion is 12:05 UTC against the 11:00 UTC deadline. The 65,000-unit overflow batch finishes at 02:35 UTC, and internal processing finishes at the deadline.                     |
| Lighter night and exact deadline | The lighter workload finishes internally at 10:15 UTC. The 650,000-unit boundary case finishes at exactly 11:00 UTC. Both stay internal without a funding request. An unavailable vendor produces a reasoned hold for the overflow workload.                                        |
| Treasury policy                  | Both runs consume the same operations request. The wrong-recipient probe returns a hold, with unchanged block, treasury nonce, economic state, and recipient balances. The main funding path exits on a rejected verdict.                                                           |
| Spot and Standby                 | Spot reaches the price boundary and delivers 9,000 MockUSDC. Standby refuses the second market trade in simulation, then delivers 10,000 MockUSDC in a successful exercise. It spends 10,169.745767 MockUSTB under the 10,250 cap, with entitlement and obligation reduced to zero. |
| Over-cap                         | At the checkpoint, the simulated exercise returns `ExerciseRouter__ExerciseCostExceedsMaxInput(10169745767, 10100000000)` in raw units. The before and after reads match. Snapshot restoration is verified before the approved exercise.                                            |

Claude reported successful `npm ci`, `npm run typecheck`, two `npm run compare` runs, and all four `decide` cases on Node 22.22.0 with Foundry and Anvil 1.3.5. ChatGPT reviewed the attached diff, independently executed the four workload cases from the patched source on Node 24.22.3, and traced both funding paths, the rejected verdict, and test-cap confinement. The Anvil results and receipt evidence came from Claude's runs. Canonical A1–A4 was not rerun because the shared helpers did not change.

## What worked and what to carry forward

The same evening request in both runs keeps the funding comparison interpretable. The agent explains why the company needs extra compute, treasury checks whether the request is authorized, and the pool determines what treasury receives. The lighter case shows why prearranged capacity can go unused on a normal night.

Mining an empty checkpoint block inside a snapshot let the over-cap simulation reach the cap check within the exercise window. Restoring the snapshot preserved the state for the approved exercise. Keep the simulation and broadcast labels visible in the recording.

## Session 03 handoff

Begin vendor settlement only after confirmed full funding. Revalidate the bound deposit intent immediately before payment. Persist the payment attempt before broadcasting, reconcile that same attempt after restart, and verify the matching ERC-20 transfer receipt and log. Dispatch once matching simulated vendor credit arrives. The full on-chain quiet-night expiry demonstration remains a stretch item.

## Repository references

The implementation prompt and log are in `docs/prompts/gpu-overflow/`. This retrospective belongs in `docs/prompts/retrospective/gpu-overflow-retrospectives/`.

- [Session 02 implementation prompt](../../gpu-overflow/session-02-operations-treasury.md)
- [Session 02 implementation log](../../gpu-overflow/session-02-log.md)
