# Standby GPU Overflow — Claude Code Session 01

## Headless Funding Comparison

**Baseline checkpoint:** Accepted  
**Authorized scope:** R1, R2, and the headless funding paths in R4

---

# Starting State

Use the completed canonical A1–A4 run as baseline evidence. Before editing, read the frozen GPU Overflow use-case spec (at docs/gpu-overflow/standby-gpu-overflow-use-case.md)  
and revision 0.2 project spec.(at docs/gpu-overflow/standby-gpu-overflow-project-spec-updated.md)

Record the baseline result, simulation-only A3 evidence, and nested gitlink discrepancies in the GPU Overflow session log.
Use a fixed checkpoint decision for this slice. The workload-driven agent, vendor workflow, and focused over-cap test are later work.

---

# 1. Build the Fixture and Entry Point

- Add a separate GPU fixture and one headless TypeScript CLI under `demo/gpu-overflow/` with reproducible `spot` and `standby` modes.
- Reuse the environment deployment srcript/DeployDemoEnvironment.s.sol`and the setup pattern in`script/BootstrapStandby.s.sol`. Use the existing production Solidity contracts, the real local PoolManager, MockUSTB, and MockUSDC. Preserve the canonical A1–A4 fixture.
- Use the same Standby service configuration and trusted swap perimeter in both runs. Verify equivalent pre-admission pool keys or configuration, service settings, slot0 price and tick, active liquidity and LP range, input balances and approvals, fixture clock, and initial supporting capacity. Verify zero initial aggregate obligation in both runs.
- Use separate establishment, market trader, and treasury accounts. Treasury is the beneficiary and authorized exerciser in the Standby run and an eligible ordinary trader for the spot acquisition. Fund and approve the correct input token for each route. The operations agent has no signing key.

---

# 2. Set the Fixture Clock

Use fresh Anvil chains if snapshot restore cannot demonstrate equivalent state and timestamps. Initialize each fresh chain with a timestamp before **December 3, 2026 at 20:10 UTC**, so the fixture can replay on later days.
| Event | Fixture time in UTC |
|---|---|
| Admit the 10,000 MockUSDC commitment in the Standby run | Dec 3, 20:10 |
| Attempt market trade 1 in both runs | Dec 3, 21:00 |
| Attempt market trade 2 in both runs | Dec 3, 22:00 |
| Exercise window | Dec 4, 00:00 inclusive to 01:00 exclusive |
| Attempt treasury funding in both runs | Dec 4, 00:10 |
The spot run has no commitment. Use the same attempted market swaps and the configured service quality boundary in both runs. Check mined block timestamps when advancing Anvil time. For a simulation-only rejection, report the block timestamp used by the simulation.

---

# 3. Calibrate the Market Trades

- Target approximately 16,000 MockUSDC of initial supporting capacity. Calibrate the Standby run first.
- Trade 1 must succeed in both runs and leave a small positive margin above the 10,000 MockUSDC obligation in the Standby run.
- Trade 2 must succeed in the spot run and fail the backing check in the Standby run. Use `prospectiveSupportingCapacityAfterSwap` for the proposed trade. Decode the inner `StandbyHook__InsufficientProspectiveBacking(prospectiveCapacity, obligation)` in the v4 `WrappedError`.
- Verify the hook address, callback, and both error arguments. The prospective capacity must equal the preview, and the obligation must equal the live obligation. Verify that pool state, obligation, and relevant token balances remain unchanged after rejection. Label any simulation-only revert accurately.

---

# 4. Prove the Funding Outcomes

**Spot.** At the checkpoint, request exactly 10,000 MockUSDC through the ordinary swap perimeter using the configured quality boundary. Verify that supporting capacity is below 10,000 before the attempt. Give treasury sufficient input balance and allowance to isolate depth. Record the observed revert or partial fill, treasury token balance deltas, and any evidence that execution reached the quality boundary. If needed, run a high-budget diagnostic at the same boundary. Assert that the treasury receives less than `10_000_000_000` raw MockUSDC units and that insufficient qualifying depth prevents full delivery. Measure actual delivery from the treasury balance delta.
**Standby.** Measure the actual MockUSTB exercise cost in a reproducible trial from the pre-exercise state. Restore or replay that state. Freeze an approved input cap above the measured cost and a later test cap below it. At the checkpoint, exercise for exactly 10,000 MockUSDC through `ExerciseRouter`. Assert an exact 10,000 MockUSDC treasury balance increase, actual MockUSTB spend within the approved cap, zero remaining entitlement, and zero commitment obligation.

---

# 5. Report and Stop

- Run both paths from clean setups. Report measured values in raw and display units. Preserve the observed spot amount even if it differs from the illustrative 9,000 MockUSDC.
- Freeze the verified fixture values by Thursday at 6:00 p.m. ET and report any remaining gaps.
- If a shared helper changes, rerun the canonical A1–A4 demo on fresh Anvil.
- Return the changed files, exact reproduction commands, starting-state comparison, trade results, rejection evidence, spot output, protected output, actual input spend, both cap values, and final entitlement and obligation. Include transaction hashes for broadcast actions and identify simulation-only evidence.
  Stop after reporting the results for independent review. Leave commits and the PR to me.
