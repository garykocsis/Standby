# GPU Overflow Session 07 — ChatGPT retrospective

## Outcome

This session prepared Standby GPU Overflow for the ETHGlobal Agentic Markets
submission. Gary recorded a 3:38 demo and confirmed that it played in a signed-out
browser. The root README and Uniswap developer feedback were reviewed for the
closeout PR. ChatGPT wrote this retrospective. Claude Code made the README and
feedback edits in Gary's worktree under scoped prompts. Gary owns the branch,
commits, PR, recording, uploads, feedback form, and submission.

[Standby GPU Overflow demo (3:38)](https://youtu.be/D62M_PxDm8s)

## Baseline and implementation history

PR #30 merged at `6de639ab07b621d4f2912553dde2f951157179fe`. Its PR CI passed.
Gary confirmed a clean `hackathon/gpu-overflow-submission` branch based on
`origin/main` before the closeout edits.

| PR                                                   | Work delivered                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| [#26](https://github.com/garykocsis/Standby/pull/26) | Headless Spot and Standby funding comparison                   |
| [#27](https://github.com/garykocsis/Standby/pull/27) | Operations decision and treasury policy                        |
| [#28](https://github.com/garykocsis/Standby/pull/28) | Vendor settlement, restart recovery, and credit-gated dispatch |
| [#29](https://github.com/garykocsis/Standby/pull/29) | Quiet-night expiry                                             |
| [#30](https://github.com/garykocsis/Standby/pull/30) | Presenter-controlled replay                                    |

[PR #30 CI](https://github.com/garykocsis/Standby/actions/runs/47487541288)

## Decisions and review

- The root README opens with the original Standby protocol overview and demo.
  GPU Overflow follows as a portfolio example for hiring managers and protocol
  engineers. The first draft placed the example before the Base Sepolia
  deployment section. The revised diff puts it immediately below the original
  demo and before “The problem.”
- The AI inference company illustrates why agents may need to secure funding
  capacity before they know whether to spend. The TypeScript reference
  application uses the existing Uniswap v4 hook and ExerciseRouter on local
  Anvil. The README connects the workload forecast and treasury approval to the
  hook's backing check, includes the video and CLI/replay steps, and links to
  pinned implementation lines.
- The Continuity disclosure credits ETHOnline 2026 and the pre-event tag
  `pre-agentic-markets-2026-12-02` at
  `703386e008f996fd29c317877cf2fecf41468c0d`. It identifies the reused hook,
  router, canonical demo, brand, and initial scenario planning, then lists the
  agent workflows, CLI comparison, settlement and recovery, quiet-night demo,
  and replay built for Agentic Markets.
- The funding comparison reports 9,000 of 10,000 MockUSDC for Spot and exactly
  10,000 for Standby within the 10,250 MockUSTB cap. The Swap 2 refusal is an
  `eth_call` simulation. Exercise and vendor payment are local Anvil
  transactions with mock assets. Matching simulated vendor credit triggers
  one simulated dispatch after payment confirmation. These results come from
  Session 06 evidence.
- The root `FEEDBACK.md` describes reproducible test setup and settlement
  evidence and requests a Foundry example pairing a v4 hook with an
  exact-output router. Review corrected the custom error names and clarified
  that the cap is checked before input settlement and output delivery.
  Claude reported the final sentence edit and a clean `git diff --check`.
  The latest attached diff contained only README changes.
- The first recording ran over five minutes. We shortened the setup and
  terminal walkthrough, kept the pause between vendor payment and credit,
  and used the closing slide to connect the agents' decisions to the v4
  hook's protection of future capacity. Gary verified signed-out playback
  of the 3:38 take. Independent playback review and resolution verification
  are pending.
- The submission artwork reuses the approved Standby brand. The 512×512
  icon preserves the mark's proportions. The 640×360 cover adds the GPU
  Overflow title. Both PNG dimensions were verified. The art and slide
  exports are outside the closeout PR.

## Submission handoff

The public repository was verified at the Session 06 baseline. After the
closeout PR merges, verify the final README and public feedback permalink.
Use that permalink in the developer feedback form. The public event page
lists a dedicated Build with Uniswap award for Continuity participants.

| Item                                                           | Status                         |
| -------------------------------------------------------------- | ------------------------------ |
| Session 07 PR and final commit SHA                             | Pending                        |
| Uniswap Developer Feedback Form confirmation                   | Pending                        |
| Dashboard uploader formats, prize selection, and partner terms | Pending dashboard confirmation |
| Dashboard video and artwork uploads, final submitted status    | Pending                        |

Deadline is Sunday, December 6, 2026 at noon ET.

[Event details](https://ethglobal.com/events/agenticmarkets/info/details) ·
[Prize requirements](https://ethglobal.com/events/agenticmarkets/prizes) ·
[Developer feedback form](https://developers.uniswap.org/hackathon-feedback)
