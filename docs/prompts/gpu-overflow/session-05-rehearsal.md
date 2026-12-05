# Session 05 — Standby GPU Overflow rehearsal evidence

Run the rehearsal checks in /Users/gkocsis/standby-agentic-markets.
The recording will use selected output from completed clean runs, with
the commands visible. Capture exact terminal lines for the shot list.

## Baseline

Report the worktree path, current branch or detached state, full HEAD SHA,
origin/main SHA, worktree status, and Foundry and Node versions.
PR #29 merged at 09e497f5d5404649f9e6954f250ba00c40d99204.
Gary's last local check showed detached HEAD at that same origin/main SHA.
Compare the current checkout against the merged baseline. If it has moved
or has tracked changes, report the discrepancy before running the demo.
Gary owns all branch, commit, and PR operations.

## Rehearsal runs

1. Rerun the canonical Standby demo on fresh Anvil. Use the existing
   run-demo-environment.sh fixture and DemoActions.s.sol workflow.
   Report the exact bootstrap and action commands, the observed A1–A4
   results, and the expected A3 refusatop the Anvil instance you
   started when finished.

2. From demo/gpu-overflow, follow the README prerequisites and run
   npm ci, npm run typecheck, and npm run compare. Capture exact excerpts
   for the matching pre-admission state, the shared 7:10 p.m. ET
   operations decision, treasury policy, and both attempted trades.
   Show the Spot partial fill and vendor-payment and dispatch counts.
   Show the Standby trade refusal, exercise receipt, exact output,
   input spend and cap, and final entitlement and obligation. Capture
   the separate vendor payment receipt and the dispatch counts before
   and after matching simulated vendor credit. Record the wrong-recipient
   and over-cap checks as supporting evidence.

3. Run node src/cli.ts quiet-night from demo/gpu-overflow. Report wall-clock
   runtime so Gary can assess it for live judging. Capture STAY-INTERNAL,
   the internal completion estimate and deadline, no funding request,
   the exact validUntil block, the eth_call result, both obligation reads,
   and the workflow transaction count.

## Report

Return exact commands, exit statuses, runtimes, and pass/fail results.
Include concise, verbatim terminal excerpts and paths to generated JSON
evidence. Identify local Anvil receipts and reads, diagnostic eth_call
simulations, and simulated vendor credit and dispatch in the report.
Flag any discrepancy between expected and observed behavior. Keep tracked
files untouched and report final Git status.

-save this prompt as `docs/prompts/gpu-overflow/session-05-rehearsal.md`
- Maintain `docs/prompts/gpu-overflow/session-05-log.md`. 
