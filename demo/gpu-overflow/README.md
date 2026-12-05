# GPU Overflow — headless funding comparison, vendor settlement, credit-gated dispatch and quiet-night expiry

Two reproducible CLI runs on local Anvil with the real Uniswap v4 `PoolManager`:

- `spot`: no commitment. A treasury request for 10,000 MockUSDC meets only the depth left after two ordinary
  market trades, and partially fills.
- `standby`: a 10,000 MockUSDC commitment. The hook refuses the second market trade, and the treasury exercises
  for exactly 10,000 MockUSDC within an approved MockUSTB input cap.

Session 01 built the funding comparison (R1, R2 and the headless funding paths of R4). Session 02 connects it to
the operations decision (R3), treasury policy, and the focused over-cap check (R4). Session 03 adds vendor
settlement, restart recovery and the credit-gated dispatch (R5, R6). Each run prints its stages in order: the
**operations decision** at 00:10 UTC, the **treasury policy** checks, the **funding result**, then **settlement**.
Spot never enters settlement. Standby goes through:

`Standby fulfilled → vendor transfer confirmed → waiting for credit → matching simulated credit received → batch dispatched`

Session 04 adds the on-chain quiet-night expiry (R7): `node src/cli.ts quiet-night`. See [Quiet night](#quiet-night-r7).

## Operations decision (R3)

`src/operations.ts` holds one pure decision function. It reads no chain and holds no key. The inputs are aggregate
workload figures from `src/fixture.ts`:

- second passes = ceil(remaining images × reprocessing bps / 10,000), and each pass counts as one image-equivalent;
- processing durations are rounded up to whole seconds;
- internal capacity through the deadline is rounded down to whole image-equivalents;
- times are integer UTC seconds, and completion exactly at the 11:00 UTC deadline counts as on time.

If the internal GPUs finish in time, the decision is stay internal. If they fall short, they keep running and
only the excess goes to the approved vendor option. The agent requests the exact 10,000 MockUSDC top-up only if
three conditions hold: the option is available, the credit shortfall equals the approved top-up, and crediting,
provisioning and overflow processing finish by delivery. Otherwise it holds and gives the reason.

```bash
# from demo/gpu-overflow; no Anvil or forge build needed
node src/cli.ts decide                  # all four cases, offline, each checked against its stated expectation
node src/cli.ts decide overflow         # 715,000 work; internal 12:05 UTC; excess 65,000; overflow done 02:35 UTC
node src/cli.ts decide lighter          # 605,000 work; internal 10:15 UTC; stay internal, no request
node src/cli.ts decide exact-deadline   # exactly 650,000 work; internal 11:00 UTC; stay internal, no request
node src/cli.ts decide unavailable      # overflow workload, vendor unavailable; hold with reason
```

## Treasury policy (R4)

`src/treasury.ts` is the only code that can authorize a funding attempt. A funding path takes a
`FundingApproval`, and only `evaluateFunding` returns one. Treasury checks each of the following:

- the request's job, plan and raw top-up;
- every field of the vendor intent against the approved intent: intent ID, job binding, vendor, chain, MockUSDC
  token, recipient and amount;
- the live chain against the configured deployment: chain ID, an unlocked treasury signer, a configured service on
  the expected pool key, and the protected direction;
- the route for the selected mode: the hook's trusted swap perimeter for spot, the service's ExerciseRouter for
  Standby;
- time bounds.

For Standby it also checks the live commitment: treasury is the exerciser and the beneficiary, entitlement and
obligation equal the top-up, and the window is [00:00, 01:00) UTC Dec 4. Treasury supplies the frozen 10,250
MockUSTB cap. After broadcast it verifies the receipt's sender, route, and mined timestamp, which must fall inside
the window for Standby.

Each run includes two guard checks:

- **Wrong recipient** (`spot` and `standby`). The approved request goes to treasury with the fixture intent's
  recipient changed and nothing else. Treasury holds, and the only failed check is the recipient. The block, the
  treasury nonce, the economic state and the vendor balances are unchanged, so no funding path ran.
- **Over-cap** (`standby`). From the pre-exercise state the run takes a snapshot, mines one empty block at 00:10,
  and simulates the same authorized exercise with the 10,100 MockUSTB test cap. The simulation must revert with
  `ExerciseRouter__ExerciseCostExceedsMaxInput(10169745767, 10100000000)`. Remaining entitlement, obligations,
  balances and the vendor balance are unchanged, and the snapshot is restored and verified. This is
  **simulation-only** evidence, separate from the approved exercise receipt. The test cap is not a policy option.

Both checks run inside `npm run compare`. `npm run standby` runs both alone, and `npm run spot` runs the
wrong-recipient check.

## Vendor settlement and credit-gated dispatch (R5, R6)

**What is chain evidence and what is simulated.** The funding exercise receipt, the vendor payment receipt, its
MockUSDC `Transfer` log, treasury nonces and token balances are real transactions and reads on local Anvil. The
vendor's presented deposit intent, the credit acknowledgment and the dispatch are **simulated**. The dispatch is a
durable record in a local ledger; no GPU is provisioned. The CLI labels each line `CHAIN RECEIPT`, `CHAIN` or
`SIMULATED`.

`src/settlement.ts` is the settlement executor. It works from a durable job record (`src/jobstore.ts`):

1. **Entry from verified full funding.** After the Standby exercise passes treasury's receipt checks, the run writes
   the job's `funded` record. That requires an approved Standby funding, a successful exercise receipt, exactly
   10,000 MockUSDC received, spend within the 10,250 MockUSTB cap, and zero remaining entitlement and obligation.
   The record carries the funding receipt reference, the approved vendor intent, the chain ID and genesis hash, the
   deployment addresses, and the treasury and vendor balances and treasury nonce at that checkpoint. Spot (SHORT)
   never writes one.
2. **Payment-time check.** Immediately before payment, the intent the vendor simulator presents is checked field by
   field against the record's approved intent and treasury policy: bound job, intent ID, vendor, chain, MockUSDC
   token, recipient and exact amount. The live chain is checked against the funded checkpoint: chain ID, genesis,
   MockUSDC code, the funding receipt in the same block, treasury and vendor balances, and the treasury nonce. The
   local signer must also be the approved treasury. Any failure is a payment-stage **hold** with its reasons,
   persisted, and nothing is signed.
3. **Sign, persist, then broadcast.** The executor builds a separate ERC-20 `transfer` of exactly 10,000 MockUSDC
   and signs it locally with the treasury's Anvil test account, the same account that received the funding. The
   account is derived from Anvil's public test mnemonic, index 6. The executor recovers the signer from the signed
   bytes and checks it against the treasury. Before broadcast, it atomically saves the signer, nonce, signed bytes and
   expected hash (stage `payment-signed`): write to a temp file, fsync, rename, fsync the directory. Key material is
   never written or printed. The funding exercise keeps its existing node-signed path. The payment block is placed at
   00:11 UTC on the fixture clock.
4. **Confirmation.** Payment is confirmed only from a successful receipt for the saved hash containing exactly one
   `Transfer` log from the approved MockUSDC contract, from treasury to the approved recipient, for the exact value.
5. **Restart reconciliation.** A replacement process resumes at `payment-signed` and reconciles the saved hash
   before any send. First it checks the live chain and the original funding receipt against the funded checkpoint:
   chain ID, genesis, MockUSDC code, and the funding exercise receipt in the recorded block from treasury to the
   approved route. A conflict holds, and no recovered receipt is accepted. Then:
   - a matching successful receipt advances the job (balances are not compared here, because a successful payment
     legitimately changes them);
   - a pending transaction is waited on (bounded);
   - if the hash is absent, the treasury and vendor MockUSDC balances are unchanged since the funded checkpoint, and
     the saved nonce is unused, the **exact saved signed bytes** are rebroadcast (same nonce, same hash);
   - anything else holds with a reason, for example a consumed nonce without a matching receipt or a receipt that
     does not match.

   Settlement never calls the ExerciseRouter and never signs a second payment.
6. **Credit gate.** After confirmation the job waits through a controlled delay with zero dispatches
   (`--credit-delay-ms`, default 3000). A simulated acknowledgment is accepted only if it matches the approved intent
   and the confirmed payment hash, amount and 1:1 credit. A mismatched acknowledgment is rejected with its reason and
   leaves zero dispatches.
7. **Dispatch once.** The accepted credit is persisted, then one dispatch record keyed by job ID goes into
   `dispatch-ledger.json`. A replayed acknowledgment or a restart after dispatch returns the existing dispatch ID,
   and the count stays at one.

**Single-executor scope.** One settlement executor is active per job. Each process claims the job with an
exclusive-create lock file holding its pid. A second executor is refused while that pid is alive. A lock left by a
process that exited, such as one killed at an interruption point, is stale, and the next executor takes it over.
Concurrent executors on other hosts, and two processes racing for the same stale lock, are out of scope.

**Who owns Anvil.**

- `spot`, `standby`, `compare`: the CLI process starts a fresh Anvil, funds, settles in-process, and stops Anvil on
  exit (automatic cleanup).
- `settle-case`: the harness process starts one fresh Anvil per case, owns it for the whole case, and funds the job
  once in-process. It then runs separate `node src/cli.ts settle` child processes, one after another, against the
  same RPC endpoint and job record. It stops Anvil when the case ends.
- `settle`: one executor process on an Anvil it does not own. It never starts or stops a node. Exit status: 0
  dispatched, 3 held, 4 payment still pending. An interrupted process dies by `SIGKILL`.

### Settlement commands

```bash
# from demo/gpu-overflow
npm run compare                                # spot: not entered (0 vendor transfers, 0 dispatches);
                                               # standby: pay, credit pending, mismatched ack rejected, matching
                                               # credit, one dispatch, then replay and reload keep the same ID
node src/cli.ts settle-case before-broadcast   # crash after persisting the signed attempt, before broadcast;
                                               # resume rebroadcasts the saved bytes
node src/cli.ts settle-case after-broadcast    # crash after submitting, before saving receipt confirmation;
                                               # resume reconciles the saved hash with no send
node src/cli.ts settle-case intent-mismatch    # wrong recipient presented after funding: payment-stage hold
node src/cli.ts settle-case nonce-conflict     # supplementary: a different treasury tx consumes the saved nonce;
                                               # resume holds
node src/cli.ts settle-case checkpoint-conflict  # crash after broadcast, then the record's funded checkpoint is
                                               # edited to conflict with the chain: resume holds without accepting
                                               # the matching payment receipt, credit or dispatch
node src/cli.ts settle-case all                # all five, each on a fresh chain with fresh job state
```

In the two crash cases, the harness runs four processes in order: (1) an interrupted payment, (2) the replacement
process that resumes, which also gets a mismatched acknowledgment first in `before-broadcast`, (3) a restart after
dispatch, and (4) a replay of the matching acknowledgment. After the cases finish, the harness asserts the following
from chain reads:

- the persisted hash equals the resumed receipt hash;
- exactly one matching `Transfer` log exists after the funded checkpoint, and none existed before resume in
  `before-broadcast`;
- the vendor balance rose by exactly 10,000,000,000 raw;
- no transaction went to the ExerciseRouter after funding;
- the treasury sent exactly one transaction after funding, with the saved nonce;
- the dispatch ID and the single ledger record are the same after the restart and the replay.

Each case takes about 10 seconds (all five: about 50 seconds). Pass `--port` to use a port other than 8545.

State is written under `runs/state/<scope>/<mode-or-case>/`, which is recreated fresh on every run. Evidence goes to
`runs/settlement-case-<case>.json` and `runs/settlement-case-<case>-funding.json` (gitignored). The waiting-on-pending
branch of reconciliation is implemented but no case exercises it, because Anvil automines every submitted
transaction.

## Quiet night (R7)

`node src/cli.ts quiet-night` shows the other branch of the night: the lighter workload stays internal and the
unused commitment expires on chain. It runs on its own fresh Anvil, with the same deployment, GPU bootstrap,
admission terms and fixture clock as the funding runs, and makes no market trades. The fixture setup and the
admission are the same code the `standby` run uses (`prepareFixture` and `admitCommitment` in `src/run.ts`).

1. **Admit, 20:10 UTC (3:10 p.m. ET).** The one workflow transaction. The run asserts a successful receipt mined at
   20:10. Treasury is both beneficiary and exercise authority. Original and remaining entitlement, the commitment
   obligation and the aggregate obligation are each 10,000 MockUSDC. The run records treasury MockUSTB and MockUSDC
   and the vendor's MockUSDC as the post-admission baseline.
2. **Decide, 00:10 UTC (7:10 p.m. ET).** An empty block at the checkpoint. The operations decision runs on the
   `lighter` workload: 605,000 image-equivalents finish internally at 10:15 UTC (5:15 a.m. ET), ahead of the 11:00
   UTC (6:00 a.m. ET) deadline. The result is `STAY-INTERNAL` with no request, so treasury, funding and settlement
   are never entered. Both obligation reads are still 10,000.
3. **Expire, 01:00 UTC (8:00 p.m. ET).** An empty block mined at exactly the record's `validUntil`. A **diagnostic
   simulation**, labeled as such and separate from workflow activity, runs an `eth_call` pinned to that block. It
   calls the configured ExerciseRouter from treasury with the commitment ID, the full 10,000 quantity and the
   approved 10,250 MockUSTB cap. The revert decodes with the hook ABI to
   `StandbyHook__CommitmentNotValid(1, validUntil, validUntil)`: validity is half-open, so `validUntil` itself is
   already invalid.
4. **Release, same block.** `commitmentObligation(1)` and `aggregateObligation()` both read 0. Remaining
   entitlement is still 10,000: unfulfilled, retained, no longer exercisable. Treasury and vendor balances equal the
   baseline. Inactivity is counted, not assumed. The run reads every block after fixture setup through the expiry
   block. It finds exactly one transaction, the admission, and from those blocks and the MockUSDC `Transfer` logs it
   counts zero funding acquisitions, zero exercise transactions, zero treasury transactions, zero delivered MockUSDC
   and zero vendor payments. The run's job state has no funded checkpoint and zero dispatches. No finalization
   transaction is needed: expiry is time passing.

Expected output (abridged; hashes vary by run, block numbers by deployment batching):

```text
[quiet] 1. ADMIT   2026-12-03T20:10:00Z (3:10 PM ET) block 23 tx 0x7d4e… (success)
[quiet]    commitment 1: beneficiary = exercise authority = treasury 0x976EA74026E726554dB657fA54763abd0C3a0aa9
[quiet]    window [2026-12-04T00:00:00Z (7:00 PM ET), 2026-12-04T01:00:00Z (8:00 PM ET))
[quiet]    entitlement original 10000000000 (10,000.000000) remaining 10000000000 (10,000.000000); O(commitment) 10000000000 (10,000.000000) O(aggregate) 10000000000 (10,000.000000)
[quiet] 2. DECIDE  2026-12-04T00:10:00Z (7:10 PM ET) block 24 (empty; operations decision, lighter workload, no signing key)
[quiet]    internal completion   2026-12-04T10:15:00Z  (10h05m internal-only)
[quiet]    delivery deadline     2026-12-04T11:00:00Z
[quiet]    decision              STAY-INTERNAL: …
[quiet]    O(commitment) 10000000000 (10,000.000000) O(aggregate) 10000000000 (10,000.000000); no request, so treasury, funding and settlement are not entered
[quiet] 3. EXPIRY  2026-12-04T01:00:00Z (8:00 PM ET) block 25 (empty; timestamp == validUntil 1796346000)
[quiet]    DIAGNOSTIC SIMULATION (eth_call at block 25; not workflow activity): treasury -> ExerciseRouter.exercise(1, 10000000000, 10250000000)
[quiet]    reverted: StandbyHook__CommitmentNotValid(1, 1796346000, 1796346000)
[quiet] 4. RELEASE at block 25: O(commitment) 10000000000 (10,000.000000) -> 0 (0.000000); O(aggregate) 10000000000 (10,000.000000) -> 0 (0.000000)
[quiet]    remaining entitlement 10000000000 (10,000.000000) (unfulfilled, retained; no longer exercisable)
[quiet]    CHAIN blocks 23..25: 1 tx (admission 0x7d4e…); funding acquisitions 0, exercise txs 0, treasury txs 0, delivered 0, vendor payments 0
[quiet]    SIMULATED ledger: funded checkpoint absent, dispatches 0
[quiet] QUIET NIGHT PASS: the unused commitment expired at 2026-12-04T01:00:00Z (8:00 PM ET) with no transaction; backing obligation released
```

Evidence goes to `runs/quiet-night.json` (gitignored). Job state goes to `runs/state/quiet-night/`. Pass `--port`
to use a port other than 8545.

## Prerequisites

| Tool | Version |
|---|---|
| Node | **22.18 or newer on the 22.x line** (`^22.18.0`) |
| Foundry (`forge`, `anvil`) | `1.3.5-stable` |
| Submodules | `git submodule update --init --recursive` |

The CLI runs `.ts` files directly with `node`, which needs Node's built-in type stripping. That is on by default
from Node 22.18. `.npmrc` sets `engine-strict`, so `npm` refuses to install on an older Node. The original Standby
frontend keeps its own Node range.

## Run

```bash
cd demo/gpu-overflow
npm ci
npm run typecheck
npm run compare      # clean spot run, then clean standby run, then the starting-state comparison
```

`npm run spot` and `npm run standby` run one mode. `npm run compare` runs `forge build` first, so no separate
build is needed on a fresh checkout. Each run starts its own Anvil on port 8545, which must be free, and stops it
afterwards. Pass `--port` to use another: `node src/cli.ts compare --port 8600`.

Evidence for each run is written to `demo/gpu-overflow/runs/<mode>.json`, and job state to
`demo/gpu-overflow/runs/state/` (both gitignored).

## Replay UI

`/?demo=gpu-overflow` in the Standby frontend replays one completed `npm run compare`, Spot beside Standby, one
presenter click per beat. It reads only the two run files you load. It opens no chain connection, so it works after
Anvil has stopped. `/` stays the canonical Standby app. Quiet night is not in the replay; it stays in the terminal.

1. Generate the data (from `demo/gpu-overflow`; Anvil is started and stopped for you):

   ```bash
   npm ci
   npm run typecheck
   npm run compare      # writes runs/spot.json and runs/standby.json (gitignored)
   ```

2. Optionally check the pair from the terminal, with the same validation the page runs:

   ```bash
   cd ../../frontend
   npm ci
   npm run check:replay -- ../demo/gpu-overflow/runs/spot.json ../demo/gpu-overflow/runs/standby.json
   ```

3. Open the replay (from `frontend`; the build imports ABIs from `../out`, which `npm run compare` builds):

   ```bash
   npm run dev          # then open http://localhost:5173/?demo=gpu-overflow
   ```

4. Click **Choose the two run files** and select `runs/spot.json` and `runs/standby.json` together. The files stay
   in the browser tab. **Next**, →, Space or PageDown advances; **Back**, ← or PageUp goes back. The beats are:
   opening state, ordinary swap 1, ordinary swap 2, the shared 7:10 p.m. ET operations decision and treasury
   approval, funding, then settlement in two clicks (vendor transfer with credit pending, then matching credit and
   one dispatch). Every figure and hash on screen comes from the loaded files. Evidence and diagnostics sit in
   collapsed details on each card.

**Validation.** A pair is loaded only if all of the following hold:

- it is exactly one `mode: "spot"` file and one `mode: "standby"` file;
- every field each beat shows is present and well formed;
- the pair passes the parity `npm run compare` enforces: the same pre-admission state with block numbers excluded,
  the same fixture clock, the same operations decision and request, the same vendor intent, and the same swaps;
- the evidence is internally consistent. For example, broadcast hashes match their receipts, the standby swap 2 has
  no transaction, the funding receipt is `exercise.tx` and not the rolled-back `exerciseTrial.tx`, the vendor payment
  is a separate transaction, and the credit and the dispatch cite that payment.

Otherwise the page lists each problem by beat and loads nothing. Choosing files again recovers. The quiet-night file,
settle-case outputs and malformed or truncated JSON are each rejected with a specific message.

The two files carry no shared run ID, so the page cannot prove they came from the same `compare`. It shows each
file's modification time, and warns if they are more than 5 minutes apart.

## Layout

- `src/fixture.ts`: fixture clock, the calibrated and frozen values, workload cases, and the vendor intent.
- `src/operations.ts`: the operations decision (R3). Pure and keyless.
- `src/treasury.ts`: treasury policy, pre-funding checks and receipt verification (R4).
- `src/settlement.ts`: settlement executor: funded checkpoint, payment-time check, local signing, persist before
  broadcast, receipt confirmation, restart reconciliation, credit gate and dispatch (R5, R6).
- `src/jobstore.ts`: atomic job record, single-executor lock, dispatch ledger keyed by job ID.
- `src/vendor.ts`: vendor simulator: presented intent and credit acknowledgments (simulated).
- `src/cases.ts`: settlement acceptance harness and the chain evidence it reports.
- `src/chain.ts`: Anvil lifecycle, forge invocation, authoritative reads, clock control, revert decoding.
- `src/run.ts`: the two runs and their assertions, plus the shared fixture setup and admission.
- `src/quiet.ts`: the quiet-night expiry run (R7).
- `src/cli.ts`: entry point.
- `../../script/gpu/`: the GPU fixture bootstrap, built on the existing `script/DeployDemoEnvironment.s.sol` and
  the `script/BootstrapStandby.s.sol` pattern.
