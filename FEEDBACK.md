# Uniswap v4 developer feedback

## What I built

GPU Overflow is a TypeScript reference demo I built on top of Standby, my Uniswap v4 hook for protected future execution
capacity. It runs on local Anvil against the real v4 `PoolManager` and reuses the existing Standby hook and
`ExerciseRouter` without changes to the Solidity contracts. The Agentic Markets work added the agent workflow around
those contracts: an operations decision, a treasury policy check, the exercise, a vendor payment and a credit-gated
dispatch, plus a CLI comparison and a replay UI. Integration code links and reproduction steps are in the
[GPU Overflow section of the README](README.md#standby-gpu-overflow).

## What worked

**The swap callbacks made the backing check enforceable where it matters.** In `beforeSwap` the hook can tell an
ordinary swap from the one protected exercise it has authorized. For an ordinary swap it derives the pool state the
trade would leave behind and compares the resulting supporting capacity with the live commitment's obligation. A swap
that leaves exact or greater backing proceeds, so compatible trading continues. A swap that would leave the commitment
unbacked reverts. In the demo the second market trade is refused this way, with
`StandbyHook__InsufficientProspectiveBacking(prospectiveCapacity, obligation)`, while the first trade is served.

**The swap delta was a reliable source for settlement.** `ExerciseRouter` runs an exact-output swap inside the unlock
callback and reads the `BalanceDelta` the `PoolManager` returns. The router reads the input debt from the delta and
reverts if it exceeds the approved cap. If the check passes, the router settles the input and delivers the exact
requested output to the named beneficiary. In the demo the treasury caps spending at 10,250 MockUSTB for 10,000
MockUSDC. A lower test cap makes the same exercise revert with `ExerciseRouter__ExerciseCostExceedsMaxInput(actualInput,
maxInput)` before any settlement.

## What took extra work

**Making Spot and Standby comparable.** The two runs have to face the same pool, the same trades and the same clock, so
each starts on a fresh Anvil with the same deployment and bootstrap. The CLI sets explicit timestamps for the demo's key
events (trade 1 at 21:00 UTC, trade 2 at 22:00 UTC, the checkpoint at 00:10 UTC), and `compare` checks that the
pre-admission state and the fixture clock match. Without controlled timestamps the exercise window and the ordering of
events would not be reproducible. This was test-harness work, not something I attribute to a v4 limitation.

**Labeling what each piece of evidence is.** The hook's refusal of Swap 2 is observed through an `eth_call` simulation
at the trade-2 timestamp. A reverted `eth_call` produces no transaction and no receipt, so there is no hash to cite. I
label that line as simulation only. The exercise and the vendor transfer are broadcast transactions with confirmed
receipts, and the vendor credit and dispatch are simulated. The over-cap check is also simulation-only, run from a
snapshot that is restored and verified afterward. Keeping those categories separate in the output and in the replay UI
took deliberate effort.

## What would help

A small official Foundry example that pairs a v4 hook with an exact-output router would have saved me time. It would
show how to read the sign and side of a swap `BalanceDelta`, how to enforce a maximum input before settling, how to
deliver the output to a named beneficiary rather than the caller, and how to assert a hook rejection with
before-and-after pool state.
