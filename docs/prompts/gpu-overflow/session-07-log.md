# GPU Overflow Session 07 — Root README Portfolio Update — Session Log

Claude implementation chronology for GPU Overflow Session 07, initiated from
[`session-07-submission.md`](session-07-submission.md) (stored as sent, typos included). Audit artifact only; not a
normative specification.

## 1. Starting state

- Branch `hackathon/gpu-overflow-submission`, HEAD `6de639ab07b621d4f2912553dde2f951157179fe` (PR #30 merge), worktree clean.

## 2. Material prompts

### Prompt 1 — Revise the section: position, opening, preserved material

Instruction (in substance; verbatim in `session-07-submission.md`, "Follow-up prompt 1"): edit only `README.md`. Move the whole
"Standby GPU Overflow" section from before "Base Sepolia deployment" to directly after the original Standby demo and before
"The problem", with one horizontal rule on each side. Replace the opening with two supplied paragraphs (TypeScript reference
application built on Standby; the AI inference company example; hook, ExerciseRouter and Solidity unchanged), drop the
"Standby above is unchanged" sentence, and follow the opening with the 3:38 demo link. Keep the Spot vs Standby results, evidence
labels, pinned links, reproduction steps, spec and use-case links, and the Continuity disclosure at the end of the section.

Consequence: section moved; diff is additions only (0 removed lines); the existing rule before "The problem" serves as the lower
rule; Base Sepolia section restored to its original place. The supplied text read "a TypeScript refeuilt on top of Standby"; it
was rendered as "a TypeScript reference application I built on top of Standby" and flagged for confirmation. The session log and
prompt file were not touched during that revision, per "edit only README.md"; this entry was added on a later instruction.

### Prompt 2 — Log the revision

Instruction: log the revision prompt in `session-07-log.md` and add the prompt to `session-07-submission.md`.
Consequence: this entry, and the appended follow-up prompt in the submission file.

### Prompt 3 — Write Uniswap developer feedback

Instruction (verbatim in `session-07-submission.md`, "Follow-up prompt 2"): create only the root `FEEDBACK.md`, a one-page first-person
report for the Uniswap v4 team with four sections (What I built, What worked, What took extra work, What would help), verified
against the implementation, linking the README GPU Overflow section, claiming no API bugs or documentation gaps without evidence,
and framing the Foundry-example request as a developer experience improvement. Preserve README.md; stop before staging.

Consequence: `FEEDBACK.md` created (new file; README untouched by this step). Details checked against source: `_beforeSwap`
branches ordinary vs authorized exercise; `ExerciseRouter` reads the PoolManager `BalanceDelta` input side and reverts
`ExerciseCostExceedsMaxInput` before `_settleExerciseInput`; trade timestamps 21:00/22:00 UTC and checkpoint 00:10 UTC; Swap 2
refusal is an `eth_call` simulation. The prompt's trailing "log this revision prompt" line repeats Prompt 2 and was treated as
already satisfied; this prompt is logged under the same rule.

### Prompt 4 — Small edits to FEEDBACK.md

Instruction (verbatim in `session-07-submission.md`, "Follow-up prompt 3"): edit only `FEEDBACK.md`. Use exact custom error names
verified against Solidity; replace "before any value moves" with "before settling input or delivering output"; replace "sets
every block timestamp explicitly" with "sets explicit timestamps for the demo's key events", keeping the three examples; end
with the specific Foundry-example request and remove the final two sentences (the "developer experience improvement" framing and
the "no bugs in the v4 APIs" sentence).

Consequence: errors verified at `src/StandbyHook.sol:644` (`StandbyHook__InsufficientProspectiveBacking(uint256 prospectiveCapacity,
uint256 obligation)`) and `src/ExerciseRouter.sol:135` (`ExerciseRouter__ExerciseCostExceedsMaxInput(uint256 actualInput, uint256
maxInput)`); FEEDBACK.md now uses them. Both edits applied; the document ends on the request. The prompt's trailing logging line
was treated as the standing logging instruction.

### Prompt 5 — Replace one FEEDBACK.md sentence

Instruction (verbatim in `session-07-submission.md`, "Follow-up prompt 4"): in `FEEDBACK.md`, replace the sentence starting "It takes the
input debt" with two sentences: the router reads the input debt from the delta and reverts if it exceeds the approved cap; if the
check passes, it settles the input and delivers the exact requested output to the named beneficiary.

Consequence: the single sentence (which also contained the redundant "before settling input or delivering output, then settles"
phrasing) was replaced by the two supplied sentences. Only `FEEDBACK.md` changed in the repository content.

Material prompts recorded: 5.

## 3. Decisions

- The prompt names `standpu-overflow-project-spec-updated.md`; the file is `standby-gpu-overflow-project-spec-updated.md`. The real path is linked.
- The GitHub repository is `garykocsis/Standby` (from `origin`); pinned links use it with the full SHA above.
- The section is placed after "Running the demo" and before "Base Sepolia deployment".
- Pinned ranges (checked with `git show <sha>:path`): `StandbyHook.sol` L1723–1730 (`_requireProspectiveBacking`), `ExerciseRouter.sol` L335, `run.ts` L359 / L374 / L581–590 / L634, `operations.ts` L96, `cli.ts` L106–108.
- Spot 9,000 / Standby 10,000 MockUSDC confirmed against local `runs/spot.json` and `runs/standby.json`.

## 4. Result

Files: `README.md` (+72 lines after revision, section added; no existing line altered), `docs/prompts/gpu-overflow/session-07-submission.md` and this log (new). `git diff --check` clean. Nothing staged or committed.
