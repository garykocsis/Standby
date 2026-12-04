# Session 02 — GPU Overflow operations decision and treasury policy

## Objective

Implement R3 and the remaining treasury-policy and over-cap checks in R4 for
Standby GPU Overflow. Replace the fixed checkpoint decision in the existing
TypeScript CLI with a deterministic operations decision. Route every funding
request through treasury policy before attempting Spot or Standby funding.

Session 02 ends at the funding result. Vendor payment, restart recovery,
simulated credit acknowledgment, and dispatch are Session 03 responsibilities.
The full on-chain quiet-night expiry demonstration is a later stretch item.

## Starting state

Expected branch: hackathon/operations-treasury
Expected HEAD: 958e2a836098a0495da3c3bf688716fd388dfdac
Known untracked path: docs/prompts/retrospective/gpu-overflow-retrospectives

Report the branch, full HEAD, and short status before editing. Leave the
untracked retrospective path untouched. If the branch, HEAD, or tracked
worktree differs from the expected starting state, port the discrepancy
before editing. Gary owns branches, commits, and PRs.

Read the repository instructions, then review:
- docs/gpu-overflow/standby-gpu-overflow-use-case.md
- docs/gpu-overflow/standby-gpu-overflow-project-spec-updated.md (rev 0.2)
- demo/gpu-overflow/README.md
- demo/gpu-overflow/src/fixture.ts
- demo/gpu-overflow/src/run.ts and its existing exercise and receipt helpers

Reuse the existing Anvil fixture, calibrated market trades, and chain reads.
Preserve the original Standby contracts and canonical A1–A4 demo.

## R3 — Operations decision

One inference company serves several merchants on shared internal GPUs. Use
aggregate workload inputs and one treasury beneficiary. Keep the afternoon
forecast at 20:10 UTC Dec 3 as a scenario input explaining why treasury secures
capacity. Compute the evening decision at 00:10 UTC Dec 4 against the
11:00 UTC delivery deadline.

Use whole images, integer throughput in images per minute, and integer UTC
seconds. Compute expected second passes by mulying remaining images by
the reprocessing rate in basis points and rounding up to a whole pass. Count
each second pass as one image-equivalent unit. Round estimated processing
durations up to whole seconds and round internal capacity available through
the deadline down to whole image-equivalents. Completion at the deadline
counts as on time.

- Stay internal if internal GPUs can finish by the deadline. Emit no request
  and make no funding call.
- If internal capacity falls short, keep the internal GPUs running and assign
  only the excess work to the approved vendor option. Request a top-up only
  if the option is available, the credit shortfall is exactly 10,000 MockUSDC
  ($12,000 required less $2,000 already credited at the fixture's 1:1 rate),
  and crediting, provisioning, and overflow processing fit by delivery.
- Otherwise hold with a specific reason.

Use the same decision function for these cases:
- Overflow: 650,000 images, 10% expected reprocessing, and 1,000
  image-equivalents/minute internally. Total work is 715,000. Internal-only
  completion is 12:05 UTC. The excess is 65,000 image-equivalents. With
  5 minutes for crediting, 10 for provisioning, and overflow throughput of
  500/minute, the overflow batch finishes at 02:35 UTC. The internal batch
  finishes at 11:00 UTC. Both funding modes receive this same request.
- Lighter night: 550,000 images at the same rate and internal throughput.
  Total work is 605,000. Internal completion is 10:15 UTC. Stay internal.
- Verify that exactly 650,000 image-equivalents stays internal and that an
  unavailable overflow option yields a reasoned hold for the overflow workload.

Print the checkpoint, workload estimate, internal completion, delivery deadline,
shortfall where applicable, and the decision with its reason.

## R4 — Treasury policy and funding

Keep the operations decision free of signing authority. It supplies the job ID,
approved plan ID, and exact top-up in raw units. Before either funding path
runs, treasury checks those values against pocy and verifies the configured
local chain, service or pool, approved route for the selected mode, treasury
signer, and applicable time bounds. For Standby, verify the live commitment
identifies treasury as exerciser and beneficiary. The exercise window is
[00:00, 01:00) UTC Dec 4. Verify the broadcast exercise's mined timestamp as
well as the application's time check.

Pass treasury a deterministic fixture vendor intent with an intent ID, job
binding, vendor ID, chain ID, MockUSDC token, recipient, and exact amount.
Verify those fields against the approved intent or policy before funding.
Keep this input usable by the Session 03 vendor simulator. Demonstrate a
wrong-recipient case with the other fields unchanged. It must show an
operations request followed by a treasury hold, with neither funding path
called.

Treasury must supply the frozen 10,250 MockUSTB cap for the approved Standby
exercise. Preserve the existing comparison and authoritative evidence:
- Spot receives 9,000 MockUSDC in a successful partial fill at the configured
  price boundary.
- Standby rejects the second market trade in simulation, then treasury's
  approved exercise delivers exactly 10,000 MockUSDC within cap and clears
  remaining entitlement and obligation.

## Focused over-cap check

Use equivalent pre-exercise state and the same authorized treasury exercise
at the checkpoint. Reuse the existing trial and verified restoration where
practical. Simulate with the frozen 10,100 MockUSTB test cap and decode:

ExerciseRouter__ExerciseCostExceedsMaxInput(10_169_745_767, 10_100_000_000)

Assert both arguments in raw units. Read and compare remaining entitlement,
obligation, and relevant token balances before and after the simulation.
Verify no vendor transfer occurred. Label this simulation-only evidence and
keep it distinct from the successful approved-cap exercise receipt. The test
cap is for the focused check and must not become a treasury policy option.

## Verification and handoff

Run npm ci, npm run typecheck, and npm run compare from demo/gpu-overflow
using the supported Node version. Provide exact reproduction commands for the
lighter-night, exact-deadline, unavailable-vendor, wrong-recipient, and
over-cap checks, whether they run through compare or a focused command.
Verify the CLI visibly connects operations decision, treasury policy, and
funding result. If shared helpers change, rerun canonical A1–A4 on fresh Anvil.

Record the session in docs/prompts/gpu-overflow/session-02-log.md. Report the
changed files, commands, observed outcomes, and any gaps for independent
review. Identify simulation results and broadcast receipts accurately. also store prompts in docs/prompts/gpu-overflow with sesssion-02   Leave
commits and the PR to Gary.
