# Session 06 — GPU Overflow replay UI

Build a one-page, presenter-controlled replay in the existing Standby
React/Vite/Tailwind frontend. The audience is ETHGlobal judges seeing
Standby for the first time.

## Preflight

In `/Users/gkocsis/standby-agentic-markets`, report the current branch,
full HEAD SHA, origin/main SHA, and worktree status. Work on Gary's
`hackathon/gpu-overflow-ui` branch. The expected base is
`09e497f5d5404649f9e6954f250ba00c40d99204`. Flag any discrepancy
before editing. Preserve the untracked Session 05 rehearsal files.

Use the CLI README prerequisites and commands. Run typecheck, compare,
and quiet-night. Inspect the fresh `runs/spot.json`, `runs/standby.json`,
their embedded settlement evidence, and `runs/quiet-night.json`.
Use the actual field names and units when binding the replay.

## Implementation

Keep `/` on the canonical Standby App. Add `/?demo=gpu-overflow`
using the same frontend and panel styles. Use one file picker to load
the Spot and Standby JSON files frothe same completed `npm run compare`.
Validate mode, shared pre-admission state, request parity, and the
evidence required by each step. Give a clear, recoverable error on
missing, malformed, incomplete, or inconsistent input. Keep run output
gitignored. Playback must work after Anvil stops.

Keep “Replay of completed local Anvil runs” visible. Open with the
overnight GPU funding problem. Explain supporting capacity as the
MockUSDC the pool can deliver within the demo's price boundary.

Keep Spot and Standby side by side. Next reveals these beats in order:

1. Opening state. Both start with 16,000 MockUSDC of supporting capacity.
   Standby admits a 10,000 MockUSDC commitment.
2. Ordinary swap 1. Both succeed and capacity falls to 10,100.
3. Ordinary swap 2. Spot succeeds and capacity falls to 9,000.
   Standby's eth_call simulation shows the hook refusing the attempted
   swap because prospective capacity of 9,000 is below the 10,000
   obligation. Show the observed protected capacity still at 10,100.
   t 7:10 p.m. ET, show one shared keyless Operations Agent decision.
   The 715,000 image-equivalent workload projects a 7:05 a.m. finish
   against a 6:00 a.m. deadline. Both runs request 10,000 MockUSDC to
   offload 65,000 image-equivalents. Show the treasury checks for each
   route and the approved Standby cap of 10,250 MockUSTB.
4. Funding. Spot actually receives 9,000 of 10,000 MockUSDC and stops
   with zero vendor payments and dispatches. Standby receives exactly
   10,000, spends 10,169.745767 MockUSTB, and clears entitlement and
   obligation.
5. Settlement. Reveal the separate vendor transfer and zero dispatches
   while credit is pending. The next click reveals matching simulated
   vendor credit and one simulated dispatch.

Use expandable details for captured receipts, state reads, and
diagnostics. Label local Anvil evidence and simulations where they
appear. Take the exercise hash from `exercise.tx` and the payment hash
from settlement in the loaded run. Never present the rolled-back
exercise trial as the final receipt.

Keep quiet-night in the terminal footage. Keep this slice to the
frontend replay and documentation of its reproduction steps. Leave
protocol and agent behavior in the existing implementation.

## Verification and handoff

Verify the frontend build and smoke-test both entry points. Step through
a fresh capture with Anvil stopped and compare displayed figures and
receipt hashes against the loaded evidence. Exercise invalid input and
recovery. Confirm the swap divergence and funding result are readable
at the recording viewport with evidence details collapsed. If shared
demo helpers change, rerun canonical A1–A4 on fresh Anvil.

Document how to generate and load the replay data. Report changed files,
commands, observed results, and any gaps. Leave branch management,
commits, and PRs to Gary.

-save this prompt as `docs/prompts/gpu-overflow/session-06-ui.md`

- Maintain `docs/prompts/gpu-overflow/session-06-log.md`.

---

# Session 06 follow-up — Replay evidence validation

On `hackathon/gpu-overflow-ui` in `/Users/gkocsis/standby-agentic-markets`,
address two findings from the independent review. Use the existing fresh
Session 06 `demo/gpu-overflow/runs/spot.json` and `runs/standby.json` as
the positive control. Preserve those files and existing worktree changes.

## Fixes

1. In `frontend/src/replay/evidence.js`, verify that the obligation
   decoded from the Standby Swap 2 `eth_call` rejection matches the
   recorded live obligation before and after the attempted swap.
   Validate the before field before comparing it. Report any discrepancy
   as a Swap 2 input error through the existing validator.

2. Validate each entry in `settlement.chain.treasuryTxs` before the
   replay renders settlement details. Require an object with usable
   `nonce` and `block` fields, matching the shape in the existing
   capture. Reject malformed entries through the existing file-load
   error path so the presenter can select files agn.

## Verification

- Make two temporary copies of the Standby evidence. In the first,
  change only `trade2.rejection.obligation` to a different value that
  still exceeds prospective capacity. In the second, set
  `settlement.chain.treasuryTxs` to `[null]`.
- Pair each altered file with the original Spot file. Verify that
  `npm run check:replay` rejects each pair with the relevant error.
  Load each pair in the browser and verify the error is visible and
  the file picker remains usable.
- With Anvil stopped, reload the untouched pair and confirm the replay
  recovers. Step through Swap 2, funding, vendor payment with zero
  dispatches, and matching simulated credit with one simulated dispatch.
- Run `npm run build` and `npm run lint` from `frontend`.

Keep code changes scoped to replay validation. Use the existing capture
and verification results for compare, quiet-night, and canonical A1–A4.
Append a follow-up entry to `docs/prompts/gpu-overflow/session-06-log.md`
with the fixes, commands, observed sults, and any remaining gaps.
Return the focused diff and verification summary. Leave commits and PRs
to Gary. Also add this prompt to `docs/prompts/gpu-overflow/session-06-ui.md'

---

# Standby GPU Overflow — two slides for the demo recording

---

# Session 06 — Standby GPU Overflow demo slides

Create two editable 16:9 slides for Gary Kocsis’s ETHGlobal Agentic Markets
recording. The opening slide introduces Standby and the overnight GPU use
case. The closing slide explains how the agents and the Uniswap v4 AMM
work together. The completed CLI output and UI replay go between the slides.

## Visual direction

Use the supplied original Standby opening and closing screenshots as
references. Inspect the local repo for the original editable deck and reuse
its layouts if available. Otherwise, create a new editable PowerPoint deck
with the same dark navy palette, white type, and cyan, blue, and violet
accents.

Use the existing Standby artwork from `assets/brand/`. The root README
references `assets/brand/standby-mark.png`. Add **GPU OVERFLOW** as editable
text directly beneath the **STANDBY** wordmark. Use a large lockup on the
opening slide and a compact one on the closing slide.

## Slide 1 — The overnight GPU funding problem

Use the original opening slide’s centered brand treatment. Give the use
case enough space to be read quickly at recording size.

**STANDBY**
**GPU OVERFLOW**
Gary Kocsis · ETHGlobal Agentic Markets

**Standby protects the ability to buy an exact amount later from a shared
Uniswap v4 pool.**

An AI inference company processes product images for online merchants.
Results are due by **6:00 a.m. ET**. If too many images need a slower
second pass, the team can rent extra GPUs to finish on time.

Use two short timeline cards:

- **3:10 p.m. ET · Protect funding capacity.** Rising reprocessing rates
  signal a possible miss. Treasury establishes a Standby commitment to
  acquire **10,000 MockUSDC** later. Ordinary trades can reduce what the
  pool can deliver by evening.
- **7:10 p.m. ET · Check the workload.** The operations agent forecasts
  whether the team will finish on time and requests the **10,000 MockUSDC
  vendor top-up** if extra GPUs are needed.

Speaker note: Buying in the afternoon every night could leave treasury
holding excess USDC or paying to convert it back. Standby lets treasury
wait for the workload decision. The **16,000 MockUSDC opening pool
capacity** is introduced on UI Step 1. Keep the vendor credit breakdown
and the demo’s price boundary in speaker notes or replay details.

Transition to the demo: “Both runs face the same workload and the same
two attempted trades. Let’s see what each treasury can buy at 7:10.”

## Slide 2 — How the agents use Uniswap v4

Use the original closing slide’s horizontal card layout. Connect four
cards with arrows. Keep each card readable at recording size.

1. **Operations agent**  
   Forecasts a deadline miss and requests funding for the overflow batch.
2. **Treasury policy**  
   Checks the request, vendor intent, and funding route. Caps the amount
   treasury can spend on the Standby exercise.
3. **Uniswap v4 AMM**  
   The Standby hook protects committede swaps
   continue. Treasury exercises for exactly 10,000 MockUSDC within its cap.
4. **Credit-gated dispatch**  
   After the local vendor transfer, matching simulated credit triggers
   one simulated dispatch for the overflow batch.

Put the measured result below the cards:

**Spot: 9,000 of 10,000 MockUSDC · Standby: 10,000 of 10,000 MockUSDC**

Add a concise footer:

- Existing Standby Uniswap v4 mechanism · GPU Overflow agent workflow
  built for ETHGlobal Agentic Markets
- Local Anvil with mock tokens · Vendor credit and dispatch simulated
- github.com/garykocsis/Standby

Speaker note: The vendor transfer is a separate transaction on local Anvil.
Dispatch remains at zero until matching simulated credit arrives. The
workflow then records one simulated dispatch.

## Deliverables and verification

Return the editable deck and two 1920×1080 PNG exports. Open the exports
and verify legibility, alignment, and clipping. Check the copy against the
verified replay, especially the 10,000 MockUSDC request ahe distinction
between the local vendor transfer and simulated credit and dispatch.

Keep the work scoped to the presentation. Report the output paths and any
copy or layout decisions. Gary handles commits and PRs.

Also add this prompt to `docs/prompts/gpu-overflow/session-06-ui.md'

---

# Session 06 follow-up — Add the Continuity disclosure to Slide 1

Update Slide 1 of the existing editable deck at
`~/Desktop/standby-gpu-overflow-slides/standby-gpu-overflow-slides.pptx`.
Use the existing build source in that folder so the change is reproducible.

Add this line directly under “Gary Kocsis · ETHGlobal Agentic Markets”:

Built on Standby, originally submitted to ETHGlobal’s ETHOnline 2026

Style it as a readable secondary line. Preserve the Standby logo,
GPU OVERFLOW subtitle, one-sentence Standby definition, overnight use
case, and the 3:10 p.m. and 7:10 p.m. timeline cards. Adjust spacing
locally to make room and keep the use-case text readable.

Add this opening narration to Slide 1’s speaker notes, preserving the
existing technical notes and transition to the demo:

“I’m Gary Kocsis. Earlier this year, I submitted Standby to ETHGlobal’s
ETHOnline. Standby protects the ability to buy an exact amount later
from a shared Uniswap v4 pool. For Agentic Markets, I built Gp of it. An AI inference team has until six a.m. to finish processing
product images. Treasury secures buying capacity in the afternoon. At
seven-ten, the operations agent decides whether the team needs extra
GPUs and requests a ten-thousand MockUSDC top-up if it does.”

Keep Slide 2 as approved. Regenerate the editable deck and export
Slide 1 as `standby-gpu-overflow-slide-1.png` at 1920×1080. Inspect
the export for clipping and confirm the new line is legible at
recording size. Record the wording change and render check in
`docs/prompts/gpu-overflow/session-06-log.md`. Report the output
paths. Gary handles commits and PRs.

Also add this prompt to  `docs/prompts/gpu-overflow/session-06-ui.md'

---

# Session 06 follow-up — Split the demo opener into two slides

Update the existing editable deck at
`~/Desktop/standby-gpu-overflow-slides/standby-gpu-overflow-slides.pptx`
using its existing build source. The deck should have three slides:
a short title slide, a use-case comparison, and the approved closing
slide. In the recording, the terminal and replay come between Slides 2
and 3.

## Slide 1 — Title and Continuity

Use the existing Standby logo and wordmark, with GPU OVERFLOW beneath
the wordmark. Keep the dark navy background and existing brand accents.

Show only:
- Standby · GPU Overflow
- Gary Kocsis · ETHGlobal Agentic Markets
- Built on Standby, originally submitted to ETHGlobal’s ETHOnline 2026

Use a large centered brand treatment. This slide should take about
5–8 seconds.

Speaker notes:
“I’m Gary Kocsis. For Agentic Markets, I built GPU Overflow on top of
Standby, my ETHOnline 2026 project.”

## Slide 2 — The use case and the two funding paths

Use a compact Standby Glockup so the comparison has
room. Put Spot on the left and Standby on the right to match the replay.

Headline:
Can treasury fund extra GPUs when the team needs them?

Setup:
An AI inference company processes product images for online merchants.
Results are due by 6:00 a.m. ET. At 7:10 p.m. ET, the operations agent
decides whether extra GPUs are needed. If they are, treasury needs
a 10,000 MockUSDC vendor top-up.

Treasury context:
Treasury holds MockUSTB. Most nights the team’s own GPUs are enough,
so treasury waits to buy MockUSDC until it’s needed. Its approved
route is a shared Uniswap v4 pool. Other traders can reduce what the
pool can deliver while treasury waits.

Two side-by-side cards with aligned timestamps:

SPOT · Buy at the checkpoint
- 3:10 p.m. ET — Treasury waits for the workload decision.
- 7:10 p.m. ET — If the agent requests funding, treasury tries to buy
  10,000 MockUSDC from the capacity that remains.

STANDBY · Protect the ability to buy
- 3:10 p.m. ET — Treasury secures  to buy 10,000 MockUSDC
  later. Compatible swaps can continue.
- 7:10 p.m. ET — If the agent requests funding, treasury can exercise
  for the exact amount within its approved spending cap.

Keep the 16,000 opening pool capacity and the funding outcomes for
the replay. If space is tight, shorten the setup while preserving
why treasury waits, why shared pool capacity can change, and what
each path does at both timestamps.

Speaker notes:
“An AI inference company processes product images for online merchants.
It delivers classifications, quality checks, and catalog tags by six
a.m. Eastern. If it’s falling behind, it can rent extra GPUs. The
operations agent makes that call at seven-ten the evening before.

Treasury holds MockUSTB. Most nights, the team’s own GPUs are enough,
so treasury waits to buy the ten thousand MockUSDC the vendor would
need. Its approved route is a shared Uniswap v4 pool that other traders
can use while it waits.

[Point left.] In the Spot run, treasury waits and tries to buy tever capacity is left. [Point right.] In the Standby run, treasury
secures the ability to buy the full ten thousand in the afternoon and
waits for the same agent decision.

Let’s see how those two approaches hold up against the same trades.”

After that line, Gary switches to the completed `npm run compare` output.
Preserve the existing technical speaker notes for judge questions.

## Slide 3 — Closing

Move the approved closing slide to position 3. Preserve its artwork,
copy, and layout. Use this 10-second delivery cue in the speaker notes
and retain the existing technical notes:

“For Agentic Markets, I built the agent workflow on top of Standby.
Spot came up short. Standby’s Uniswap v4 hook preserved enough capacity
to fund the full top-up.”

## Verification and handoff

Regenerate the editable PowerPoint and export all three slides as
1920×1080 PNGs, numbered in presentation order. Inspect the renders
for clipping and legibility. Verify that Slide 2 matches the replay’s
left/right layoutlosing slide still matches the approved
visual.

Keep the deck, build source, and PNGs in the existing Desktop
presentation folder. Append this follow-up to
`docs/prompts/gpu-overflow/session-06-ui.md` and document the changes
and render check in `docs/prompts/gpu-overflow/session-06-log.md`.
Report the output paths and any wording shortened for fit.
Gary handles commits and PRs.

Also add this prompt to  `docs/prompts/gpu-overflow/session-06-ui.md'
