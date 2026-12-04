# Session 04 — R7 quiet-night expiry on Anvil

Implement and verify R7 for Standby GPU Overflow. Add a `quiet-night` CLI command that establishes the afternoon commitment, runs the existing lighter-workload decision at 7:10 p.m. ET, and proves the unused obligation releases at the exact expiry boundary.

## Baseline and references

Work on `hackathon/quiet-night-expiry` from `88743d0e2b94deac4c61273e7e1a0798f440eb2c`, the Session 03 squash merge. Before editing, report the current branch, full HEAD SHA, worktree status, Node version, and Foundry/Anvil versions. Flag any baseline mismatch before proceeding. Gary owns branch creation, commits, and PRs.

Read R7 in `docs/gpu-overflow/standby-gpu-overflow-project-spec-updated.md` and the scenario in `docs/gpu-overflow/standby-gpu-overflow-use-case.md`. Inspect `demo/gpu-overflow/src/{run,chain,cli,fixture,operations}.ts` and the CLI README. Use the exact-boundary tests in `test/integration/ExerciseAuthorization.t.sol` and the release test in `test/unit/gregateObligation.t.sol` as the contract reference.

## Implementation

Use a fresh local Anvil chain and the existing deployment, bootstrap, admission terms, mock assets, and fixture clock. Share the existing Standby admission code. Keep the quiet-night path small and omit market trades. Keep the ordinary comparison and settlement workflows behaviorally intact. Solidity changes are outside this slice.

1. **Admit at 3:10 p.m. ET (Dec 3, 20:10 UTC).** Assert a successful admission receipt with the correct mined timestamp. Record the commitment ID, `exercisableFrom`, `validUntil`, the beneficiary and exercise authority, and the original and remaining entitlement. Assert that treasury holds both roles and that original entitlement, remaining entitlement, per-commitment obligation, and aggregate obligation are each 10,000 MockUSDC. Capture treasury MockUSTB and MockUSDC balances and the vendor's MockUSDC balance as the post-admission baseline.

2. **Decide at 7:10 p.m. ET (Dec 4, 00:10 UTC).** Advance to the fixture checkpoint and run `decideCheckpoint` with the existing `lighter` workload and option. Assert `stay-internal`, no top-up request, and estimated internal completion at 5:15 a.m. ET against the 6:00 a.m. ET deadline. Assert that both obligation reads are still 10,000 MockUSDC. The workflow ends its funding decision here, with zero treasury funding acquisitions, exercise transactions, vendor payments, and dispatches.

3. **Prove the boundary at 8:00 p.m. ET (Dec 4, 01:00 UTC).** Mine an empty block at the admitted record's `validUntil`. Capture the block number and timestamp and assert exact equality with `validUntil`. Use that block for the reads and the `eth_call`. Call the configured exercise router in simulation from the recorded treasury authority with the admitted commitment ID, full quantity, and existing approved fixture cap. Decode the returned revert data with the hook ABI. Assert `StandbyHook__CommitmentNotValid` and all three arguments, including that the reported timestamp equals `validUntil`. Label this explicitly as a diagnostic simulation in the terminal output and evidence, separate from workflow activity.

4. **Prove release and retained entitlement at that block.** Assert that `commitmentObligation(id)` and `aggregateObligation()` both read zero on this single-commitment fixture. Assert that remaining entitlement is still 10,000 MockUSDC and that treasury and vendor balances match the post-admission baseline. Show zero delivered output, zero funding acquisitions, zero exercise transactions, zero vendor payments, and zero dispatches. Admission is the sole workflow transaction after fixture setup. Derive inactivity from the actual path and chain evidence. An assertion over a hard-coded zero is insufficient. The expiry block is empty and no finalization transaction is needed.

If the exact-block simulation produces a different result, report the observed block, revert data, and discrepancy before changing the gate.

## Acceptance and reporting

- Document the quiet-night command and expected output in `demo/gpu-overflow/README.md`. Keep the terminal output concise enough for the demo while exposing the timestamps, decision, decoded revert, both obligation reads, and remaining entitlement.
- From `demo/gpu-overflow`, run `npm run typecheck`, `node src/cli.ts quiet-night`, and `npm run compare`. Verify that the ordinary comparison still shows the 9,000 MockUSDC Spot partial fill and 10,000 MockUSDC protected delivery within the approved cap, followed by vendor payment, simulated credit, and dispatch.
- Run `node src/cli.ts settle-case all` if the diff changes settlement, recovery, or shared behavior used by recovery. Report whether it ran and which changes informed that decision.
-save this prompt as `docs/prompts/gpu-overflow/session-04-quiet-night-expiry.md`
- Maintain `docs/prompts/gpu-overflow/session-04-log.md`. Report changed files, exact commands and outcomes, the admission receipt and mined timestamp, checkpoint decision, expiry block number and timestamp, decoded revert arguments, before-and-after reads, and any gaps. Leave the diff uncommitted for independent review.

## Follow-up prompt 1 — Validate activitySince on the Standby funding chain

> Run the existing activitySince scanner on the ordinary Standby funding chain after the vendor payment is mined and before Anvil shuts down. Assert one exercise transaction, one vendor payment, and 10,000 MockUSDC delivered to treasury. Cross-check the exercise and payment against their successful receipt hashes. Record the observed results in session-04-log.md and remove any temporary instrumentation.   ( and add this prompt to session-04-quiet-night-expire.md)
