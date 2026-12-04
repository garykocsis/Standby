> **Archival note.** This prompt was issued as a chat-only message at the start of GPU Overflow Session 01 and was
> archived here after it had been executed. The text below is the exact text as sent, including its typographical
> errors (for example `--broadca`, `GPU Overflroject`, `faicommand`, `frocript`). It is not a reconstruction, and
> nothing in it has been corrected. The observed results are recorded in `session-01-log.md`, section 1.

---

# Standby GPU Overflow — Claude Code Session 01

## Canonical Baseline Verification

**Phase:** ETHGlobal Agentic Markets Continuity Extension  
**Implementation slice:** Headless Funding Comparison  
**Current checkpoint:** Verify the existing Standby baseline  
**Session type:** Repository orientation and local verification

---

# Objective

Verify that the tagged pre-event Standby checkout reproduces the canonical A1–A4 demo on a fresh local Anvil node. Report the evidence and stop for review before starting the GPU Overflow fixture.

---

# Required Reading

Read root `CLAUDE.md` and follow its repository operating instructions. Review:

- `docs/project-status.md` for the inherited Standby baseline.
- The canonical local demo instructions in `README.md` and `docs/setup.md`.
- `script/demo/run-demo-environment.sh` and `script/DemoActions.s.sol`.
- The frozen GPU Overflow use-case spec  /Users/gkocsis/Downloads/standby-gpu-overflowr/standby-gpu-overflow-use-case.md
- The revision 0.2 GPU Overflroject spec in /Users/gkocsis/Downloads/standby-gpu-overflowr/standby-gpu-overflow-project-spec-updated.md

The two GPU Overflow documents provide context for the extension. This prompt defines the work authorized at this checkpoint.

---

# Authorized Scope

Inspect the checkout and verify the pinned dependencies and toolchain. Run the existing canonical demo on local Anvil. You may initialize missing submodules at their pinned revisions and generate the normal local build and demo artifacts.

Preserve unrelated edits. Leave tracked files unchanged during this checkpoint. Report the checkpoint in chat and defer writing the GPU Overflow session prompt and log until after review. The GPU Overflow fixture, TypeScript CLI, and agent workflow require a separate follow-up instruction.

---

# Verification

## 1. Verify the checkout and toolchain

Report the current branch, full HEAD SHA, initial worktree status, recursive submodule status, Foundry version, and Node version.

The expected branch is `hackathon/agentic-markets`. Verify that HEAD matches the commit referenced by `pre-agentic-markets-2026-12-02`:

```text
703386e008f996fd29c317877cf2fecf41468c0d
```

Use the repo’s pinned recursive submodules. Its documented toolchain is Foundry v1.3.5 and Node `^20.19 || >=22.12`. If the checkout or toolchain differs, report the discrepancy and its effect on verification.

## 2. Run the canonical demo

Start a fresh Anvil node. From the repository root, point the canonical bootstrap script explicitly at that node. The example below uses port 8545. If you start Anvil on a different port, use that port instead.

```bash
RPC_URL=http://127.0.0.1:8545 ./script/demo/run-demo-environment.sh
```

After bootstrap succeeds, source the `demo.env` that this run generated in the current worktree. Verify that its `RPC_URL` points to the fresh local node before broadcasting. Use the same shell for sourcing and running the demo:

```bash
source ./demo.env
forge script script/DemoActions.s.sol \
  --rpc-url "$RPC_URL" \
  --broadca --unlocked --sender "$STANDBY_DEPLOYER"
```

Run a standalone `forge build` if the scripts require build artifacts or if it helps diagnose a compilation failure.

## 3. Assess the observed A1–A4 results

| Stage | Expected evidence |
|---|---|
| Bootstrap | Supporting capacity is 80,000 MockUSDC and aggregate obligation is zero. |
| A1 | The canonical 50,000 MockUSDC commitment is admitted. |
| A2 | The compatible trade succeeds and supporting capacity falls to 65,000 MockUSDC. |
| A3 | The attempted trade is refused for insufficient prospective backing. Report the observed error and whether the refusal was checked by simulation or broadcast. |
| A4 | The beneficiary receives exactly 50,000 MockUSDC. Remaining entitlement and aggregate obligation are both zero. |

---

# Completion

Return the baseline report in chat. Include:

1. Branch, full HEAD SHA, tag target, submodule status, and tool versions.
2. Exact commands run and observed evidence for bootstrap and each of A1–A4.
3. Any discrepancy or faicommand, its error, and its effect on the result.
4. Final worktree status and a baseline judgment of **PASS** or **OPEN**. Use **PASS** only when the checkout and the canonical demo are verified.

Stop after the report and wait for review before beginning the headless funding comparison.
