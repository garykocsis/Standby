# Session 07 — Update the root README for the Standby portfolio

## Baseline and scope

Work in /Users/gkocsis/standby-agentic-markets on the existing branch
hackathon/gpu-overflow-submission. Report the current branch, full HEAD SHA,
and worktree status before editing. The expected starting point is the PR #30
merge at 6de639ab07b621d4f2912553dde2f951157179fe.

Edit only the root README.md. Preserve existing changes and leave branch
management, staging, commits, pushes, and PR creation to Gary.

## Objective

Keep Standby’s original protocol overview and demo prominent. Present GPU
Overflow immediately below the original demo as a reference application I
built to show why protected execution capacity matters. The primary audience
is hiring managers and protocol engineers. Put the hackathon disclosure later
in the new section, after the use case, implementation, and reproduction.

## Content

Add a concise “Standby GPU Overflow” section immediately after the original
Standby demo. Preserve theg Standby content and canonical demo at `/`.

1. Open with “An AI inference company” and explain that it processes product
   images for online merchants with a 6:00 a.m. ET deadline. Treasury secures
   the ability to buy exactly 10,000 MockUSDC from a shared Uniswap v4 pool,
   then waits for the 7:10 p.m. ET workload forecast before spending. The
   operations agent decides whether extra GPUs are needed. The treasury agent
   checks policy and exercises if approved. The hook protects committed
   capacity while compatible swaps continue.

2. Link the video as “Standby GPU Overflow — Demo (3:38)” using
   https://youtu.be/D62M_PxDm8s.

3. Show the results in a compact Spot versus Standby comparison. Both runs
   face the same workload and attempted swaps. Spot receives 9,000 of the
   requested 10,000 MockUSDC and stops before vendor payment. Standby
   receives exactly 10,000 within its 10,250 MockUSTB input cap. Its
   separate vendor transfer confirms, and dispatch stays at zero until
   matcated credit arrives. Identify the Standby Swap 2 refusal
   as an eth_call simulation, exercise and transfer as local Anvil
   transactions with mock assets, and vendor credit and dispatch as simulated.

4. Link to the exact code lines for the hook’s prospective backing check,
   ExerciseRouter’s input-cap enforcement, and the TypeScript call sites for
   the operations decision, treasury policy, exercise, and settlement.
   Inspect the files before choosing line ranges. Pin code links to the
   verified merged implementation SHA so the anchors remain stable.

5. Give the shortest reproducible path from npm run compare to the frontend
   replay at /?demo=gpu-overflow. Use the setup documented in
   demo/gpu-overflow/README.md. Tell readers to load spot.json and standby.json
   from the same compare invocation and link the CLI README for prerequisites,
   the terminal walkthrough, recovery cases, and quiet-night expiry. Link the
   governing specification and frozen use case:
   - docs/gpu-overflow/standpu-overflow-project-spec-updated.md
   - docs/gpu-overflow/standby-gpu-overflow-use-case.md

6. End with a concise Continuity disclosure. Standby was originally submitted
   to ETHGlobal’s ETHOnline 2026. Link the pre-event tag
   pre-agentic-markets-2026-12-02 and identify its commit
   703386e008f996fd29c317877cf2fecf41468c0d. Credit the existing hook, router,
   canonical demo, brand, and initial scenario planning as prior work. Credit
   the agent workflows, CLI comparison, settlement and recovery, quiet-night
   walkthrough, and replay as Agentic Markets work. Link the session prompts
   and retrospectives for implementation history and AI-assisted attribution.

Keep the section to roughly 40–50 lines of Markdown if practical. Leave the
full scenario clock, vendor credit arithmetic, and recovery commands in the
linked documents.

## Verification and report

Run git diff --check. Verify each relative path and pinned code line range.
Review the diff to confirm it adds the GPU Overflow section while prving
the original Standby overview and demo. Report the final git status and show
the README diff for review. Stop before staging or committing.

-save this prompt as `docs/prompts/gpu-overflow/session-07-submission.md`
- Maintain `docs/prompts/gpu-overflow/session-07-log.md`. Report changed files,  Leave the diff uncommitted for independent review.

---

# Follow-up prompt 1 — Revise the Standby GPU Overflow README section

(Stored as sent, typos included.)

Work in /Users/gkocsis/standby-agentic-markets on the existing branch
hackathon/gpu-overflow-submission. Use the current README diff as your
starting point. Edit only the root README.md. Gary owns staging, commits,
pushes, and PR creation.

## Position and purpose

Move the entire “Standby GPU Overflow” section from before “Base Sepolia
deployment” to immediately after the original Standby demo and before
“The problem.” Keep the original Standby title, protocol introduction,
demo link, and detailed documentation in place. Use one horizontal rule
on each side of the new section.

Standby is the portfolio project. GPU Overflow is the reference application
I built to demonstrate how agents can use the protocol. The primary audience
is hiring managers and protocol engineers. Keep the ETHGlobal Continuity
disclosure at the end of the new section.

## Replace the opening

Use these two paragraphs:

GPU Overflow is a TypeScript refeuilt on top of Standby to
show how agents can use execution capacity protected by a Uniswap v4 hook.
The demo runs on local Anvil and reuses the existing Standby hook and
ExerciseRouter without changes to the Solidity contracts. I chose an AI
inference company as the example because it can secure funding capacity
before it knows whether it will need extra GPUs.

The company processes product images for online merchants and must deliver
by 6:00 a.m. ET. Treasury secures the ability to buy exactly 10,000 MockUSDC
from a shared Uniswap v4 pool. The hook protects that capacity while
compatible swaps continue. At 7:10 p.m. ET, the operations agent decides
whether extra GPUs are needed. If it requests funding, the treasury agent
checks policy and exercises the commitment within its approved spending cap.

Remove the old “Standby above is unchanged” sentence. Follow the opening
immediately with the 3:38 demo link:
https://youtu.be/D62M_PxDm8s

## Preserve the reviewed material

Keep the Spot versus Standby res, simulation and local-chain labels,
pinned implementation links, reproduction steps, links to the governing
specification and frozen use case, and Continuity disclosure. Retain the
distinction between the earlier ETHOnline 2026 protocol and the GPU Overflow
agent workflow, CLI, and replay built for Agentic Markets.

## Verify and report

Run git diff --check. Confirm the new section sits directly below the
original Standby demo, and that the original README content is preserved.
Report git status --short --branch and show the revised README diff.
Stop before staging or committing.

---

# Follow-up prompt 2 — Write Uniswap developer feedback

(Stored as sent, typos included. The trailing "log this revision prompt…" line repeats the earlier logging request, already completed.)

Work in /Users/gkocsis/standby-agentic-markets on the existing branch
hackathon/gpu-overflow-submission. Run git status --short --branch before
editing. Create or update only the root FEEDBACK.md. Preserve the reviewed
README.md changes. Gary owns staging, commits, pushes, PRs, and the
Uniswap Developer Feedback Form.

Write a short, first-person report for the Uniswap v4 developer team.
Use the GPU Overflow implementation and session evidence to verify the
technical details. Aim for one page with these four sections.

## What I built

Explain that GPU Overflow is a TypeScript reference demo that reuses the
existing Standby hook and ExerciseRouter on local Anvil with Uniswap v4
PoolManager. The Agentic Markets work added the agent workflow around
the existing contracts. Link to the GPU Overflow section of the root
README for the integration code and reproduction steps.

## What worked

Explain how the v4 swap callback let Standby check whether a proposed
trade would leave enough capacity to back the live commitment. Compatible
swaps could continue. Explain how ExerciseRouter used the PoolManager
swap delta to check actual input debt against the approved cap before
settling input and delivering the exact output to the beneficiary.

## What took extra work

Describe the work needed to make the Spot and Standby runs comparable
using equivalent starting states and controlled timestamps. Explain why
the evidence distinguishes the Swap 2 hook refusal observed through an
eth_call simulation from the broadcast exercise and vendor transfer
with confirmed receipts. Use concrete observations from this project.
Avoid claiming API bugs or documentation gaps without evidence.

## What would help

Request a small official Foundry example pairing a v4 hook with an
exact-output router. Ask it to show how to interpret swap deltas,
enforce a maximum input before settlement, deliver output to a named
beneficiary, and assert a hook rejection with before-and-after pool
stateDescribe this as a developer experience improvement.

## Verification and report

Verify the relative README link and section anchor. Review the complete
FEEDBACK.md for accuracy and run git diff --check. Report the final
git status --short --branch and show the complete FEEDBACK.md for review.
Stop before staging or committing.


 log this revision prompt in session-07-log.md and add the prompt to session-07-submission.md

---

# Follow-up prompt 3 — Small edits to FEEDBACK.md

(Stored as sent.)

Make these small edits in root FEEDBACK.md only:

1. Verify the two custom error names against the Solidity source. Use the
   exact names, including the StandbyHook__ and ExerciseRouter__ prefixes.
2. Replace “before any value moves” with “before settling input or
   delivering output.” The cap check uses the delta returned by the swap.
3. Replace “sets every block timestamp explicitly” with “sets explicit
   timestamps for the demo’s key events.” Keep the three examples.
4. End with the specific request for the Foundry example. Remove the final
   two sentences beginning “I'd frame this as a developer experience
   improvement.”

Run git diff --check and show the revised FEEDBACK.md. Preserve the
reviewed README. Stop before staging or committing.

 log this revision prompt in session-07-log.md and add the prompt to session-07-submission.md

---

# Follow-up prompt 4 — Replace one FEEDBACK.md sentence

(Stored as sent.)

In root FEEDBACK.md, replace the sentence starting “It takes the input debt” with these two sentences:
“The router reads the input debt from the delta and reverts if it exceeds the approved cap. If the check passes, the router settles the input and delivers the exact requested output to the named beneficiary.”
Run git diff --check and stop before staging or committing.

 log this revision prompt in session-07-log.md and add the prompt to session-07-submission.md
