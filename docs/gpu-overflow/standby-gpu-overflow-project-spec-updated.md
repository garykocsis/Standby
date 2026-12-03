# Standby GPU Overflow

## Project requirements and acceptance specification

**Revision 0.2 · Updated December 3, 2026 ET · Based on December 2 pre-event planning**

This specification describes the ETHGlobal Agentic Markets Continuity extension to Standby. Use it with the [frozen use-case spec](https://chatgpt.com/library?file_id=libfile_3680dbbadb548191b2f006a59f60ddfb&account_id=personal). The use-case spec defines the scenario. This document defines the required behavior and evidence across the project.

## 1. Objective and scope

Show how a rule-based operations agent forecasts possible GPU overflow and requests capacity to acquire exactly **10,000 MockUSDC** in the afternoon. At the evening workload checkpoint, the agent decides whether to request the GPU top-up. The authorized treasury executor checks policy before funding the request. Show the difference with two reproducible CLI runs against equivalent local Uniswap v4 pool states. In both runs an eligible trader attempts the same two ordinary swaps. The spot run shows the measured funding shortfall. The protected run shows the hook rejecting the second swap, treasury receiving the full top-up, and GPU dispatch waiting for simulated vendor credit.

Use the existing Standby v4 hook, ExerciseRouter, eligibility registry, mock assets and real local PoolManager. Reuse deployment helpers where practical. Build a separate GPU fixture and TypeScript CLI. Preserve the original A1–A4 fixture and demo. Use local Anvil for the judged workflow. The earlier Base Sepolia deployment provides supplementary evidence.

The extension covers fixture orchestration, a deterministic operations decision, treasury policy, local exercise and vendor payment, payment recovery, simulated credit and dispatch, and CLI evidence. Commitment pricing, LP compensation, real GPU provisioning, public-chain deployment, and live vendor APIs are outside the required scope. The terminal is the demo interface. A UI is out of scope for this build.

The verified pre-event public baseline is [Standby main at 703386e008f996fd29c317877cf2fecf41468c0d](https://github.com/garykocsis/Standby/commit/703386e008f996fd29c317877cf2fecf41468c0d). Confirm the working branch against the baseline Gary selects. Disclose the original project and dated planning documents as pre-existing work.

## 2. Scenario and clock

The fictional company processes product images and must deliver by 6:00 a.m. ET. Its approved overflow plan needs $12,000 of simulated credits. It has $2,000 and assumes $1 of simulated credit per MockUSDC. The approved top-up is exactly 10,000 MockUSDC, or `10_000_000_000` base units at six decimals. The fixture uses MockUSTB for treasury input. The figures below define the simulated clock and may be replayed on any day.

| Event                                               | ET               | UTC          |
| --------------------------------------------------- | ---------------- | ------------ |
| Request capacity and admit the protected commitment | Dec 3, 3:10 p.m. | Dec 3, 20:10 |
| Attempt ordinary market trade 1                     | Dec 3, 4:00 p.m. | Dec 3, 21:00 |
| Attempt ordinary market trade 2                     | Dec 3, 5:00 p.m. | Dec 3, 22:00 |
| Exercise window opens                               | Dec 3, 7:00 p.m. | Dec 4, 00:00 |
| Decide and attempt funding                          | Dec 3, 7:10 p.m. | Dec 4, 00:10 |
| Exclusive exercise cutoff                           | Dec 3, 8:00 p.m. | Dec 4, 01:00 |
| Image delivery deadline                             | Dec 4, 6:00 a.m. | Dec 4, 11:00 |

Capacity protection begins at admission. Exercise requires `exercisableFrom <= block.timestamp < validUntil`. The operations decision separately accounts for time to credit, provision, and finish processing. Use mined timestamps for transactions and an explicit scenario time for off-chain decisions. Anchor fresh Anvil chains before admission even when running after the fixture date.

## 3. Roles and authority

| Actor                           | Authority and responsibilities                                                                                                                                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Operations agent                | Forecast possible overflow, evaluate workload at the checkpoint, and request the approved action. Has no signing key.                                                                                                       |
| Establishment signer            | Admit the 10,000 MockUSDC commitment for the treasury beneficiary. Uses the hook’s configured establishment authority.                                                                                                      |
| Treasury executor and signer    | Check application policy. The same wallet is the commitment’s authorized exerciser, beneficiary, and vendor payer. For spot funding, make it eligible for the ordinary swap route and approve that perimeter independently. |
| Market trader                   | Use a separate eligible identity and the trusted ordinary swap perimeter for both market trades.                                                                                                                            |
| Vendor simulator                | Issue the modeled exact-amount deposit intent and acknowledge credits after the confirmed payment. Provide deterministic availability and timing inputs.                                                                    |
| Standby hook and ExerciseRouter | Enforce admission, backing, authorization, exact protected fulfillment, and the supplied maximum input. The hook’s state is authoritative for commitment facts and capacity.                                                |

TypeScript supplies the approved exercise cap and validates the vendor and payment workflow. The router compares the actual input debt with the cap supplied in the transaction. An authorized treasury signer acting outside the workflow can bypass its application controls. Keep the demo on local Anvil with test accounts and mock assets.

## 4. Functional requirements

### R1. Bootstrap and replay the comparison

Deploy one configured Standby service per run, with the same pool parameters, token order, protected direction, price boundary, LP range and active liquidity. Use the same identities, balances, allowances and eligibility configuration. Assert matching pre-admission values for the pool key or its equivalent configuration, slot0 price and tick, active liquidity, supporting capacity and zero obligation. Use snapshots only after demonstrating correct state and clock restoration. Fresh chains with equivalent initial state are the fallback.

Target approximately 16,000 MockUSDC of initial supporting capacity. Treat this and the illustrative 9,000 spot outcome as calibration targets. Freeze actual verified fixture values before recording. Use integer base units for amounts and compare authoritative reads before formatting.

### R2. Demonstrate the effect of the commitment

In the protected run admit exactly 10,000 MockUSDC for the stated window. Read back beneficiary, exercise authority, entitlement and obligation. In the spot run leave the same service with zero obligation.

Calibrate the protected run first. Trade 1 succeeds in both runs and leaves a small positive backing margin. Trade 2 succeeds in the spot run. The protected attempt must return the v4-wrapped `StandbyHook__InsufficientProspectiveBacking(prospectiveCapacity, obligation)`. Verify the wrapper identifies the hook and callback, the capacity equals the authoritative preview, and the obligation equals the live value. Read back unchanged pool state, obligation and relevant token balances after the refusal. Label a simulated rejection as such if no failing transaction is broadcast. Use identical trader, direction, requested amount and price limit for each corresponding attempt.

### R3. Determine whether to rent GPUs

At 7:10 p.m. ET, evaluate remaining workload, expected reprocessing, measured internal throughput and the delivery deadline. Make the decision deterministic from documented fixture inputs. Report the estimated internal completion and the workload or time shortfall. If internal processing meets the deadline, choose `stay internal` and end without a funding request. Otherwise, check vendor availability, the exact approved shortfall, and whether crediting, provisioning and overflow processing can fit before delivery. Request the top-up only if those conditions hold. Hold and surface a reason when the overflow prerequisites fail.

The formula and numerical workload inputs are implementation choices. Document units, integer rounding, and the result at an exact deadline. A completion at the delivery deadline counts as on time for this demo. Use the same operations inputs in both funding runs.

### R4. Attempt funding and enforce treasury policy

Treasury checks the job identity, approved plan, local chain and configured service, amount, authorized signing role and applicable time bounds. Validate the intended deposit against the approved vendor, token, recipient and amount before funding. Recheck the same bound intent before payment. A mismatch or unavailable vendor results in a hold with a reason.

- **Spot path.** At the shared checkpoint, request exactly 10,000 MockUSDC through the ordinary swap perimeter with the service price boundary and sufficient funding and allowance to isolate depth. Record pre-attempt supporting capacity and the actual treasury balance delta. Report the observed revert or partial fill and explain the depth limit using chain evidence. Use a same-boundary diagnostic if needed to isolate any competing cause. A short or failed acquisition ends without a deposit or dispatch.
- **Protected path.** Measure actual input cost in an equivalent trial and restore or replay the pre-exercise state. Freeze an approved cap above measured cost and a test cap below it. Send the authorized `ExerciseRouter.exercise` transaction within the window. Verify exact treasury receipt, actual MockUSTB spent within cap, zero remaining entitlement and zero commitment obligation. Keep fulfillment evidence distinct from deposit and credit evidence.
- **Over-cap check.** From equivalent pre-exercise state, use the test cap and verify `ExerciseRouter__ExerciseCostExceedsMaxInput(actualInput, maxInput)`. Verify entitlement, obligation and relevant balances are unchanged and no vendor transfer is made. Label simulation or broadcast evidence accurately.

### R5. Pay a single validated vendor intent and recover on restart

Bind the job and deposit intent ID to the approved vendor, chain, MockUSDC token, destination address and exact payment amount. Check those facts at payment time. After full funding, send a separate ERC-20 transfer from the treasury wallet to the simulated vendor’s deposit address. A confirmed payment requires a successful receipt for the intended transaction and a matching `Transfer` log for token, sender, recipient and exact value.

Persist the payment attempt before broadcast. The persisted record must make the original broadcast identifiable across a crash, including the intended transfer, chain, signer, transaction identity and sufficient information to reconcile a broadcast with no saved receipt. Preserve the same payment identity through retry. For example, the implementation can durably record the signed transaction hash and use the same signed transaction if rebroadcast is needed. On restart, reconcile the original attempt first. A confirmed match advances the workflow, a pending attempt waits or rebroadcasts the same transaction as appropriate, and ambiguous or conflicting state holds for review. Guard against two executors claiming the same intent if concurrent invocations are supported. The acceptance case is one successful matching transfer across a restart. Use a fresh job and clean durable state for independent runs.

### R6. Gate dispatch on simulated vendor credit

The simulator acknowledges the same validated intent after confirmed payment and a controlled delay. A receipt by itself leaves the job waiting for credit. Dispatch the overflow job once after matching credit is observed. Record the credit and dispatch state so replaying the acknowledgment or restarting the run does not redispatch the same job. Report an unresolved credit as pending or held. CLI output exposes the order **Standby fulfilled → vendor transfer confirmed → simulated vendor credit → batch dispatched**. Keep the delay visible long enough to demonstrate the gate. Simulate both the credit acknowledgment and GPU provisioning.

### R7. Show quiet-night expiry if time allows

The workload decision’s `stay internal` branch is required. The full on-chain quiet-night CLI run is the first stretch item. Admit the commitment, choose internal processing, advance to exactly `validUntil`, and show that exercise fails at the boundary. Verify zero aggregate and commitment obligation on the single-commitment fixture, unchanged unfulfilled remaining entitlement, no delivered output, no vendor payment and no dispatch.

## 5. Acceptance evidence

| Check               | Pass condition                                                                                                                                                                                                                                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original demo       | Clean local deployment and A1–A4 pass with the canonical fixture, including its expected A3 refusal. Rerun after shared helper changes and before recording.                                                                                                                                                                     |
| Equivalent start    | Observe matching pre-admission values, then show that admission creates the obligation only in the protected run.                                                                                                                                                                                                                |
| Market trade parity | Both runs use the same attempted market inputs and times. Trade 2’s protected rejection has the expected wrapped reason and arguments.                                                                                                                                                                                           |
| Spot funding        | Observe both earlier trades succeeding, insufficient qualifying depth at the checkpoint, and the actual acquisition outcome. Show no vendor payment or dispatch on shortfall.                                                                                                                                                    |
| Standby funding     | Observe a successful exercise receipt, exact 10,000 MockUSDC delivery, MockUSTB spent within cap, and entitlement and obligation reduced to zero.                                                                                                                                                                                |
| Guard failures      | Demonstrate an over-cap hold with unchanged economic state. Check that a mismatched vendor intent is held without payment.                                                                                                                                                                                                       |
| Restart recovery    | Rerun a job across an interrupted payment attempt and observe exactly one matching treasury transfer. Target both the pre-broadcast and post-broadcast crash points. State which points were exercised.                                                                                                                          |
| Credit gate         | Observe no dispatch before the matching simulated credit and one dispatch afterward.                                                                                                                                                                                                                                             |
| Agent decision      | Run the same decision logic with two workload inputs. For the overflow case, print the estimated internal completion, the delivery deadline, and the reason for requesting the GPU top-up. For the lighter case, print `stay internal` and verify that no funding is requested. Full on-chain expiry evidence is a stretch item. |

The CLI should print the scenario, checkpoint, quantities, state transitions and reasons for holds or shortfalls. Include transaction hashes for broadcast transactions and identify simulation-only evidence. Use real receipts, balances and hook reads as evidence. Keep reproduction commands, prerequisite versions and the exact verification results in the handoff. Match claims in the README and recording to the checks completed.

## 6. Implementation gates and deliverables

| Gate                                                 | Scope and exit criteria                                                                                                                                                                                                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Thursday, Dec 3 at noon ET — Baseline checkpoint** | Run the canonical A1–A4 demo on fresh Anvil and report the observed results for review. Stop at the baseline report.                                                                                                                                                            |
| **Thursday, Dec 3 — Funding comparison**             | After review and authorization, implement R1, R2, and the headless funding paths in R4. Use a fixed checkpoint decision as a fixture input. Show the measured spot shortfall and exact protected receipt. Freeze calibrated values by 6 p.m. ET.                                |
| **Friday, Dec 4**                                    | Connect the deterministic decision and treasury checks. Implement the payment and credit gate, verify over-cap and restart behavior, rerun from clean setups, then record. If time is tight, reduce the vendor simulator to the exact-amount intent and delayed acknowledgment. |
| **Saturday, Dec 5**                                  | Attempt the quiet-night on-chain demonstration only after the primary submission is secure.                                                                                                                                                                                     |
| **Sunday, Dec 6 before noon ET**                     | Verify submission status, reachable public repo and video, Continuity disclosure, prize selection and Uniswap feedback.                                                                                                                                                         |

Deliver two reproducible CLI runs, a 2–4 minute video, and a README explaining setup, the existing Standby integration, the newly built feature and the boundary between on-chain enforcement and simulation. Link the hook and router and the TypeScript call sites. Include the pre-event baseline and planning disclosure. Prepare root-level `FEEDBACK.md` and use its public URL for the planned Uniswap feedback submission. Confirm partner-specific terms against the event dashboard before submitting. Keep a short retrospective covering measured fixture calibration, verification results, schedule trade-offs and deferred work.

## 7. Review workflow

Gary controls scope, branches, commits and the external submission. ChatGPT derives the slice boundary and acceptance conditions, drafts the Claude Code prompt and independently reviews the actual diff and evidence. Claude Code implements the authorized slice and reports files changed, reproduction commands, observed results and gaps. Review each slice against these requirement IDs before expanding its scope.
