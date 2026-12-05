/**
 * Validation of the GPU Overflow replay input: the `runs/spot.json` and `runs/standby.json` evidence files that
 * one completed `npm run compare` writes in `demo/gpu-overflow`.
 *
 * Pure JavaScript with no React and no RPC, so the replay page and `scripts/check-replay-evidence.mjs` run the
 * same checks. Nothing here derives protocol state: every figure the replay shows is a field the CLI recorded
 * from local Anvil, and these checks only decide whether the loaded files carry the evidence each beat needs
 * and agree with one another.
 */

/// The CLI records every currency amount as a raw six-decimal integer string.
const DECIMALS = 6n

/// The starting-state groups `npm run compare` itself requires to be equal (src/cli.ts). Block numbers are
/// excluded there, because forge batching varies them; the fixture clock is compared instead.
const SHARED_START_GROUPS = [
  'chainId',
  'addresses',
  'service',
  'poolId',
  'pool',
  'lpRange',
  'supportingCapacity',
  'obligation',
  'nextCommitmentId',
  'balances',
  'allowances',
  'eligibility',
]

/// Beat labels used to group problems, so an error says which part of the replay the evidence was for.
export const STEP_LABELS = {
  files: 'Input files',
  parity: 'Shared starting state and request parity',
  intro: 'Overnight funding problem',
  opening: '1 · Opening state',
  swap1: '2 · Ordinary swap 1',
  swap2: '3 · Ordinary swap 2',
  decision: '4 · Operations decision and treasury',
  funding: '5 · Funding',
  settlement: '6 · Settlement',
}

export class ReplayInputError extends Error {
  constructor(problems) {
    super(`The replay input was rejected (${problems.length} problem${problems.length === 1 ? '' : 's'}).`)
    this.name = 'ReplayInputError'
    this.problems = problems
  }
}

/**
 * Parses and validates the two selected files.
 *
 * @param files `{ name, text, lastModified }[]`, as read from the file picker.
 * @returns `{ spot, standby, files, warnings }` with the parsed evidence, or throws `ReplayInputError`.
 */
export function loadReplay(files) {
  const problems = []
  const problem = (step, message) => problems.push({ step, message })

  if (files.length !== 2) {
    problem(
      'files',
      `Select exactly two files, spot.json and standby.json, from one completed \`npm run compare\` ` +
        `(demo/gpu-overflow/runs/). ${files.length} file${files.length === 1 ? ' was' : 's were'} selected.`,
    )
    throw new ReplayInputError(problems)
  }

  const parsed = []
  for (const file of files) {
    try {
      parsed.push({ ...file, json: JSON.parse(file.text) })
    } catch (error) {
      problem('files', `${file.name} is not valid JSON (${error.message}).`)
    }
  }
  if (problems.length) throw new ReplayInputError(problems)

  for (const file of parsed) {
    const mode = file.json?.mode
    if (mode !== 'spot' && mode !== 'standby') {
      problem('files', `${file.name}: ${describeWrongFile(file.json)}`)
    } else if (file.json.settlement?.fundedCheckpoint !== undefined && file.json.settlement?.entered === undefined) {
      problem(
        'files',
        `${file.name}: this is a settle-case funding file (settlement holds only a funded checkpoint). ` +
          'The replay needs spot.json and standby.json from `npm run compare`.',
      )
    }
  }
  if (problems.length) throw new ReplayInputError(problems)

  const spotFile = parsed.find((file) => file.json.mode === 'spot')
  const standbyFile = parsed.find((file) => file.json.mode === 'standby')
  if (!spotFile || !standbyFile) {
    const mode = parsed[0].json.mode
    problem(
      'files',
      `Both files have mode "${mode}". Select one spot.json (mode "spot") and one standby.json (mode "standby").`,
    )
    throw new ReplayInputError(problems)
  }

  const spot = new Checker(spotFile.name, spotFile.json, problem)
  const standby = new Checker(standbyFile.name, standbyFile.json, problem)

  checkBothRuns(spot, standby)
  checkSpot(spot)
  checkStandby(standby)

  // Consistency checks compare fields across files; they run only once every field they read is present, so a
  // missing field is reported once, as missing, and not again as a mismatch.
  if (!problems.length) checkParity(spot, standby, problem)
  if (!problems.length) checkSpotConsistency(spot)
  if (!problems.length) checkStandbyConsistency(standby, spot)

  if (problems.length) throw new ReplayInputError(problems)

  return {
    spot: spotFile.json,
    standby: standbyFile.json,
    files: { spot: spotFile, standby: standbyFile },
    warnings: fileTimeWarnings(spotFile, standbyFile),
  }
}

/*//////////////////////////////////////////////////////////////
                         REQUIRED EVIDENCE
//////////////////////////////////////////////////////////////*/

/// Fields both runs need, beat by beat.
function checkBothRuns(spot, standby) {
  for (const run of [spot, standby]) {
    run.at('intro', 'afternoonForecast.at', 'raw')
    run.at('intro', 'afternoonForecast.note', 'string')

    run.at('opening', 'start.chainId', 'number')
    run.at('opening', 'start.block.timestamp', 'raw')
    run.at('opening', 'start.supportingCapacity', 'raw')
    run.at('opening', 'start.obligation', 'raw')
    run.at('opening', 'start.service.tickQ', 'number')
    for (const group of SHARED_START_GROUPS) run.at('parity', `start.${group}`, 'present')

    run.at('swap1', 'trade1.tx', 'hash')
    run.at('swap1', 'trade1.blockTimestamp', 'raw')
    run.at('swap1', 'trade1.preview', 'raw')
    run.at('swap1', 'trade1.before.supportingCapacity', 'raw')
    run.at('swap1', 'trade1.before.obligation', 'raw')
    run.at('swap1', 'trade1.before.balances.traderUsdc', 'raw')
    run.at('swap1', 'trade1.after.supportingCapacity', 'raw')
    run.at('swap1', 'trade1.after.obligation', 'raw')
    run.at('swap1', 'trade1.after.balances.traderUsdc', 'raw')
    run.receipt('swap1', 'trade1', 'trade1.tx')

    run.at('swap2', 'trade2.preview', 'raw')

    run.at('decision', 'operationsDecision.kind', 'string')
    run.at('decision', 'operationsDecision.reason', 'string')
    run.at('decision', 'operationsDecision.checkpoint.at', 'raw')
    run.at('decision', 'operationsDecision.checkpoint.deliveryDeadline', 'raw')
    run.at('decision', 'operationsDecision.checkpoint.approvedTopUp', 'raw')
    run.at('decision', 'operationsDecision.estimate.remainingImages', 'raw')
    run.at('decision', 'operationsDecision.estimate.expectedSecondPasses', 'raw')
    run.at('decision', 'operationsDecision.estimate.totalWork', 'raw')
    run.at('decision', 'operationsDecision.estimate.internalOnlyCompletion', 'raw')
    run.at('decision', 'operationsDecision.overflow.internalCapacityThroughDeadline', 'raw')
    run.at('decision', 'operationsDecision.overflow.excess', 'raw')
    run.at('decision', 'operationsDecision.overflow.overflowCompletion', 'raw')
    run.at('decision', 'operationsDecision.request.topUp', 'raw')
    run.at('decision', 'operationsDecision.request.decidedAt', 'raw')
    run.at('decision', 'operationsDecision.request.vendorId', 'string')
    run.at('decision', 'vendorIntent.intentId', 'string')
    run.at('decision', 'vendorIntent.recipient', 'address')
    run.at('decision', 'vendorIntent.amount', 'raw')
    run.at('decision', 'treasuryApproval.checks', 'nonEmptyArray')
    run.at('decision', 'treasuryApproval.approval.mode', 'string')
    run.at('decision', 'treasuryApproval.approval.route', 'address')
    run.at('decision', 'treasuryApproval.approval.amount', 'raw')

    run.at('funding', 'fundingResult.result', 'string')
    run.at('funding', 'fundingResult.received', 'raw')
    run.at('funding', 'fundingResult.requested', 'raw')

    run.at('settlement', 'settlement.entered', 'boolean')
  }
}

function checkSpot(spot) {
  spot.at('swap2', 'trade2.tx', 'hash')
  spot.at('swap2', 'trade2.blockTimestamp', 'raw')
  spot.at('swap2', 'trade2.before.supportingCapacity', 'raw')
  spot.at('swap2', 'trade2.after.supportingCapacity', 'raw')
  spot.at('swap2', 'trade2.before.balances.traderUsdc', 'raw')
  spot.at('swap2', 'trade2.after.balances.traderUsdc', 'raw')
  spot.receipt('swap2', 'trade2', 'trade2.tx')

  spot.at('funding', 'spotAcquisition.tx', 'hash')
  spot.at('funding', 'spotAcquisition.status', 'string')
  spot.at('funding', 'spotAcquisition.blockTimestamp', 'raw')
  spot.at('funding', 'spotAcquisition.requestedOutput', 'raw')
  spot.at('funding', 'spotAcquisition.treasuryUsdcReceived', 'raw')
  spot.at('funding', 'spotAcquisition.treasuryUstbSpent', 'raw')
  spot.at('funding', 'spotAcquisition.supportingCapacityAfter', 'raw')
  spot.receipt('funding', 'spotAcquisition', 'spotAcquisition.tx')

  spot.at('funding', 'final.obligation', 'raw')

  spot.at('settlement', 'settlement.vendorTransfers', 'number')
  spot.at('settlement', 'settlement.dispatches', 'number')
}

function checkStandby(standby) {
  standby.at('opening', 'admission.tx', 'hash')
  standby.at('opening', 'admission.blockTimestamp', 'raw')
  standby.at('opening', 'admission.obligation', 'raw')
  standby.at('opening', 'admission.commitment.originalEntitlement', 'raw')
  standby.at('opening', 'admission.commitment.remainingEntitlement', 'raw')
  standby.at('opening', 'admission.commitment.exercisableFrom', 'raw')
  standby.at('opening', 'admission.commitment.validUntil', 'raw')
  standby.at('opening', 'admission.commitment.beneficiary', 'address')
  standby.at('opening', 'admission.commitment.exerciseAuthority', 'address')
  standby.receipt('opening', 'admission', 'admission.tx')

  standby.at('swap2', 'trade2.evidenceKind', 'string')
  standby.at('swap2', 'trade2.simulationBlockTimestamp', 'raw')
  standby.at('swap2', 'trade2.rejection.innerName', 'string')
  standby.at('swap2', 'trade2.rejection.prospectiveCapacity', 'raw')
  standby.at('swap2', 'trade2.rejection.obligation', 'raw')
  standby.at('swap2', 'trade2.before.supportingCapacity', 'raw')
  standby.at('swap2', 'trade2.before.obligation', 'raw')
  standby.at('swap2', 'trade2.after.supportingCapacity', 'raw')
  standby.at('swap2', 'trade2.after.obligation', 'raw')

  standby.at('decision', 'treasuryApproval.approval.maxInput', 'raw')
  standby.at('decision', 'treasuryApproval.approval.commitmentId', 'raw')

  standby.at('funding', 'exercise.evidenceKind', 'string')
  standby.at('funding', 'exercise.tx', 'hash')
  standby.at('funding', 'exercise.blockTimestamp', 'raw')
  standby.at('funding', 'exercise.receiptChecks', 'nonEmptyArray')
  standby.at('funding', 'exercise.approvedCapUsed', 'raw')
  standby.at('funding', 'exercise.treasuryUsdcReceived', 'raw')
  standby.at('funding', 'exercise.treasuryUstbSpent', 'raw')
  standby.at('funding', 'exercise.remainingEntitlement', 'raw')
  standby.at('funding', 'exercise.commitmentObligation', 'raw')
  standby.at('funding', 'exercise.aggregateObligation', 'raw')
  standby.at('funding', 'exercise.supportingCapacityAfter', 'raw')
  standby.receipt('funding', 'exercise', 'exercise.tx')

  standby.at('settlement', 'settlement.paymentTx', 'hash')
  standby.at('settlement', 'settlement.paymentBlockTimestamp', 'raw')
  standby.at('settlement', 'settlement.chain.matchingTransferLogs', 'number')
  standby.at('settlement', 'settlement.chain.matchingTransferTxs', 'nonEmptyArray')
  standby.at('settlement', 'settlement.chain.vendorDelta', 'raw')
  standby.at('settlement', 'settlement.chain.exerciseRouterTxs', 'number')
  standby.at('settlement', 'settlement.chain.treasuryTxs', 'nonEmptyArray')
  standby.treasuryTxEntries('settlement', 'settlement.chain.treasuryTxs')
  standby.at('settlement', 'settlement.creditPendingDispatchCounts', 'nonEmptyArray')
  standby.at('settlement', 'settlement.acceptedCredit.ackId', 'string')
  standby.at('settlement', 'settlement.acceptedCredit.intentId', 'string')
  standby.at('settlement', 'settlement.acceptedCredit.paymentTxHash', 'hash')
  standby.at('settlement', 'settlement.acceptedCredit.creditedUsd', 'raw')
  standby.at('settlement', 'settlement.acceptedCredit.scenarioTime', 'string')
  standby.at('settlement', 'settlement.dispatch.dispatchId', 'string')
  standby.at('settlement', 'settlement.dispatch.paymentTxHash', 'hash')
  standby.at('settlement', 'settlement.dispatch.creditAckId', 'string')
  standby.at('settlement', 'settlement.dispatch.overflowImageEquivalents', 'raw')
  standby.at('settlement', 'settlement.dispatch.evidenceKind', 'string')
  standby.at('settlement', 'settlement.dispatchesAfterReplayAndReload', 'number')
}

/*//////////////////////////////////////////////////////////////
                            CONSISTENCY
//////////////////////////////////////////////////////////////*/

/// The parity `npm run compare` itself enforces, rechecked on what was loaded.
function checkParity(spot, standby, problem) {
  const a = spot.json
  const b = standby.json

  if (a.start.block.timestamp !== b.start.block.timestamp) {
    problem(
      'parity',
      `Fixture clocks differ: start.block.timestamp is ${a.start.block.timestamp} in ${spot.name} and ` +
        `${b.start.block.timestamp} in ${standby.name}.`,
    )
  }
  for (const group of SHARED_START_GROUPS) {
    if (!sameJson(a.start[group], b.start[group])) {
      problem('parity', `Pre-admission state differs between the files: start.${group}.`)
    }
  }
  if (!sameJson(a.operationsDecision, b.operationsDecision)) {
    problem('parity', 'The two runs carry different operations decisions (operationsDecision).')
  }
  if (!sameJson(a.operationsDecision.request, b.operationsDecision.request)) {
    problem('parity', 'The top-up requests handed to treasury differ (operationsDecision.request).')
  }
  if (!sameJson(a.vendorIntent, b.vendorIntent)) {
    problem('parity', 'The approved vendor intents differ (vendorIntent).')
  }
  if (a.trade1.preview !== b.trade1.preview || a.trade1.after.supportingCapacity !== b.trade1.after.supportingCapacity) {
    problem('swap1', 'Swap 1 differs between the runs (trade1.preview or trade1.after.supportingCapacity).')
  }
  if (a.trade2.preview !== b.trade2.preview) {
    problem('swap2', 'The runs attempted different second swaps (trade2.preview).')
  }
}

function checkSpotConsistency(spot) {
  const j = spot.json
  spot.expect('decision', j.operationsDecision.kind === 'request-top-up', 'operationsDecision.kind is not "request-top-up".')
  spot.expect('decision', j.treasuryApproval.approval.mode === 'spot', 'treasuryApproval.approval.mode is not "spot".')
  spot.allChecksPass('decision', 'treasuryApproval.checks')
  spot.expect(
    'decision',
    j.treasuryApproval.approval.amount === j.operationsDecision.request.topUp,
    'treasuryApproval.approval.amount differs from the requested top-up.',
  )

  spot.expect(
    'swap2',
    j.trade2.after.supportingCapacity === j.trade2.preview,
    'trade2.after.supportingCapacity differs from trade2.preview.',
  )

  spot.expect('funding', j.fundingResult.result === 'short', `fundingResult.result is "${j.fundingResult.result}", expected "short".`)
  spot.expect('funding', j.spotAcquisition.status === 'success', 'spotAcquisition.status is not "success".')
  spot.expect(
    'funding',
    j.fundingResult.received === j.spotAcquisition.treasuryUsdcReceived,
    'fundingResult.received differs from spotAcquisition.treasuryUsdcReceived.',
  )
  spot.expect(
    'funding',
    j.fundingResult.requested === j.operationsDecision.request.topUp,
    'fundingResult.requested differs from the requested top-up.',
  )
  spot.expect('funding', BigInt(j.fundingResult.received) < BigInt(j.fundingResult.requested), 'A SHORT result received the full request.')

  spot.expect('settlement', j.settlement.entered === false, 'settlement.entered is not false for the spot run.')
  spot.expect('settlement', j.settlement.vendorTransfers === 0, 'settlement.vendorTransfers is not 0 for the spot run.')
  spot.expect('settlement', j.settlement.dispatches === 0, 'settlement.dispatches is not 0 for the spot run.')
}

function checkStandbyConsistency(standby, spot) {
  const j = standby.json
  const approval = j.treasuryApproval.approval

  standby.expect(
    'opening',
    j.admission.obligation === j.admission.commitment.originalEntitlement,
    'admission.obligation differs from the commitment entitlement.',
  )
  standby.expect(
    'opening',
    j.trade1.before.obligation === j.admission.obligation,
    'trade1.before.obligation differs from admission.obligation.',
  )

  standby.expect('swap2', /SIMULATION/.test(j.trade2.evidenceKind), 'trade2.evidenceKind does not mark the swap 2 attempt as a simulation.')
  standby.expect('swap2', j.trade2.tx === undefined && j.broadcasts.trade2 === undefined, 'standby swap 2 carries a broadcast transaction; it must be refused.')
  standby.expect(
    'swap2',
    j.trade2.rejection.innerName === 'StandbyHook__InsufficientProspectiveBacking',
    `trade2.rejection.innerName is "${j.trade2.rejection.innerName}", expected StandbyHook__InsufficientProspectiveBacking.`,
  )
  standby.expect(
    'swap2',
    BigInt(j.trade2.rejection.prospectiveCapacity) < BigInt(j.trade2.rejection.obligation),
    'trade2.rejection.prospectiveCapacity is not below the obligation.',
  )
  standby.expect(
    'swap2',
    j.trade2.rejection.obligation === j.trade2.before.obligation,
    `trade2.rejection.obligation (${j.trade2.rejection.obligation}) differs from the live obligation read before the ` +
      `attempted swap (trade2.before.obligation ${j.trade2.before.obligation}).`,
  )
  standby.expect(
    'swap2',
    j.trade2.rejection.obligation === j.trade2.after.obligation,
    `trade2.rejection.obligation (${j.trade2.rejection.obligation}) differs from the live obligation read after the ` +
      `attempted swap (trade2.after.obligation ${j.trade2.after.obligation}).`,
  )
  standby.expect(
    'swap2',
    j.trade2.after.supportingCapacity === j.trade2.before.supportingCapacity,
    'Supporting capacity changed across the refused swap 2.',
  )
  standby.expect(
    'swap2',
    j.trade2.rejection.prospectiveCapacity === spot.json.trade2.after.supportingCapacity,
    'The refused prospective capacity differs from what the same swap left in the spot run.',
  )

  standby.expect('decision', j.operationsDecision.kind === 'request-top-up', 'operationsDecision.kind is not "request-top-up".')
  standby.expect('decision', approval.mode === 'standby', 'treasuryApproval.approval.mode is not "standby".')
  standby.allChecksPass('decision', 'treasuryApproval.checks')
  standby.expect('decision', approval.amount === j.operationsDecision.request.topUp, 'treasuryApproval.approval.amount differs from the requested top-up.')

  const exercise = j.exercise
  standby.expect('funding', j.fundingResult.result === 'funded', `fundingResult.result is "${j.fundingResult.result}", expected "funded".`)
  standby.expect('funding', j.fundingResult.received === j.fundingResult.requested, 'fundingResult.received differs from fundingResult.requested.')
  standby.expect('funding', j.fundingResult.requested === j.operationsDecision.request.topUp, 'fundingResult.requested differs from the requested top-up.')
  standby.expect('funding', exercise.treasuryUsdcReceived === j.fundingResult.received, 'exercise.treasuryUsdcReceived differs from fundingResult.received.')
  standby.expect('funding', /BROADCAST RECEIPT/.test(exercise.evidenceKind), 'exercise.evidenceKind is not a broadcast receipt.')
  standby.allChecksPass('funding', 'exercise.receiptChecks')
  standby.expect('funding', exercise.approvedCapUsed === approval.maxInput, 'exercise.approvedCapUsed differs from the approved maxInput.')
  standby.expect('funding', BigInt(exercise.treasuryUstbSpent) <= BigInt(approval.maxInput), 'exercise.treasuryUstbSpent exceeds the approved cap.')
  standby.expect('funding', exercise.remainingEntitlement === '0', 'exercise.remainingEntitlement is not 0.')
  standby.expect('funding', exercise.commitmentObligation === '0', 'exercise.commitmentObligation is not 0.')
  standby.expect('funding', exercise.aggregateObligation === '0', 'exercise.aggregateObligation is not 0.')
  if (j.exerciseTrial?.tx !== undefined) {
    standby.expect(
      'funding',
      exercise.tx.toLowerCase() !== j.exerciseTrial.tx.toLowerCase(),
      'exercise.tx equals the rolled-back exerciseTrial.tx; the trial is not the final receipt.',
    )
  }

  const settlement = j.settlement
  const paymentTx = settlement.paymentTx.toLowerCase()
  standby.expect('settlement', settlement.entered === true, 'settlement.entered is not true for the standby run.')
  standby.expect('settlement', paymentTx !== exercise.tx.toLowerCase(), 'settlement.paymentTx equals the exercise transaction; the vendor transfer must be separate.')
  if (j.exerciseTrial?.tx !== undefined) {
    standby.expect('settlement', paymentTx !== j.exerciseTrial.tx.toLowerCase(), 'settlement.paymentTx equals the rolled-back exercise trial.')
  }
  standby.expect('settlement', settlement.chain.matchingTransferLogs === 1, 'settlement.chain.matchingTransferLogs is not 1.')
  standby.expect(
    'settlement',
    settlement.chain.matchingTransferTxs.length === 1 && settlement.chain.matchingTransferTxs[0].toLowerCase() === paymentTx,
    'settlement.chain.matchingTransferTxs is not exactly the payment transaction.',
  )
  standby.expect('settlement', settlement.chain.vendorDelta === j.vendorIntent.amount, 'settlement.chain.vendorDelta differs from the approved intent amount.')
  standby.expect('settlement', settlement.chain.exerciseRouterTxs === 0, 'settlement.chain.exerciseRouterTxs is not 0.')
  standby.expect(
    'settlement',
    settlement.creditPendingDispatchCounts.every((count) => count === 0),
    'A dispatch was counted while credit was pending (settlement.creditPendingDispatchCounts).',
  )

  const credit = settlement.acceptedCredit
  const dispatch = settlement.dispatch
  standby.expect('settlement', credit.paymentTxHash.toLowerCase() === paymentTx, 'acceptedCredit.paymentTxHash does not cite the vendor payment.')
  standby.expect('settlement', credit.intentId === j.vendorIntent.intentId, 'acceptedCredit.intentId differs from the approved intent.')
  standby.expect(
    'settlement',
    BigInt(credit.creditedUsd) * 10n ** DECIMALS === BigInt(j.vendorIntent.amount),
    'acceptedCredit.creditedUsd is not 1:1 with the paid MockUSDC.',
  )
  standby.expect('settlement', dispatch.paymentTxHash.toLowerCase() === paymentTx, 'dispatch.paymentTxHash does not cite the vendor payment.')
  standby.expect('settlement', dispatch.creditAckId === credit.ackId, 'dispatch.creditAckId differs from acceptedCredit.ackId.')
  standby.expect(
    'settlement',
    dispatch.overflowImageEquivalents === j.operationsDecision.overflow.excess,
    'dispatch.overflowImageEquivalents differs from the decision’s overflow excess.',
  )
  standby.expect('settlement', /SIMULATED/.test(dispatch.evidenceKind), 'dispatch.evidenceKind does not mark the dispatch as simulated.')
  standby.expect('settlement', settlement.dispatchesAfterReplayAndReload === 1, 'settlement.dispatchesAfterReplayAndReload is not 1.')
}

/*//////////////////////////////////////////////////////////////
                              HELPERS
//////////////////////////////////////////////////////////////*/

class Checker {
  constructor(name, json, problem) {
    this.name = name
    this.json = json
    this.problem = problem
  }

  /// Requires `path` to hold a value of `kind`.
  at(step, path, kind) {
    const value = get(this.json, path)
    if (value === undefined || value === null) {
      this.problem(step, `${this.name}: missing ${path}.`)
      return
    }
    const ok = {
      present: () => true,
      raw: () => typeof value === 'string' && /^\d+$/.test(value),
      hash: () => typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value),
      address: () => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value),
      string: () => typeof value === 'string' && value.length > 0,
      number: () => typeof value === 'number' && Number.isFinite(value),
      boolean: () => typeof value === 'boolean',
      nonEmptyArray: () => Array.isArray(value) && value.length > 0,
    }[kind]()
    if (!ok) this.problem(step, `${this.name}: ${path} is malformed (expected ${KIND_TEXT[kind]}).`)
  }

  /// Requires a successful broadcast record whose hash is the transaction the beat shows.
  receipt(step, broadcast, txPath) {
    const record = this.json.broadcasts?.[broadcast]
    if (!record) {
      this.problem(step, `${this.name}: missing broadcasts.${broadcast} (the captured receipt).`)
      return
    }
    const tx = get(this.json, txPath)
    if (typeof tx === 'string' && String(record.hash).toLowerCase() !== tx.toLowerCase()) {
      this.problem(step, `${this.name}: broadcasts.${broadcast}.hash differs from ${txPath}.`)
    }
    if (record.status !== 'success') {
      this.problem(step, `${this.name}: broadcasts.${broadcast}.status is "${record.status}", expected "success".`)
    }
    if (typeof record.blockNumber !== 'string' || !/^\d+$/.test(record.blockNumber)) {
      this.problem(step, `${this.name}: broadcasts.${broadcast}.blockNumber is missing or malformed.`)
    }
  }

  /// Requires every treasury transaction entry to be an object with a non-negative integer `nonce` and a raw
  /// integer-string `block`, the shape the CLI records and the settlement details render.
  treasuryTxEntries(step, path) {
    const entries = get(this.json, path)
    if (!Array.isArray(entries)) return
    entries.forEach((entry, index) => {
      const ok =
        entry !== null &&
        typeof entry === 'object' &&
        Number.isInteger(entry.nonce) &&
        entry.nonce >= 0 &&
        typeof entry.block === 'string' &&
        /^\d+$/.test(entry.block)
      if (!ok) {
        this.problem(
          step,
          `${this.name}: ${path}[${index}] is malformed (expected an object with an integer nonce and a raw integer-string block).`,
        )
      }
    })
  }

  allChecksPass(step, path) {
    const failed = get(this.json, path).filter((check) => check?.ok !== true)
    if (failed.length) {
      this.problem(step, `${this.name}: ${path} has failing checks: ${failed.map((check) => check?.name).join(', ')}.`)
    }
  }

  expect(step, condition, message) {
    if (!condition) this.problem(step, `${this.name}: ${message}`)
  }
}

const KIND_TEXT = {
  present: 'a value',
  raw: 'a raw integer string',
  hash: 'a 32-byte 0x hash',
  address: 'a 0x address',
  string: 'a non-empty string',
  number: 'a number',
  boolean: 'true or false',
  nonEmptyArray: 'a non-empty list',
}

function describeWrongFile(json) {
  if (json === null || typeof json !== 'object') return 'not a GPU Overflow run file.'
  if (json.mode === 'quiet-night') {
    return 'this is the quiet-night run (mode "quiet-night"). The replay needs spot.json and standby.json from `npm run compare`.'
  }
  if (json.case !== undefined) {
    return `this is a settle-case summary (case "${json.case}"). The replay needs spot.json and standby.json from \`npm run compare\`.`
  }
  if (json.mode === undefined) return 'no "mode" field; not a GPU Overflow run file.'
  return `mode is "${json.mode}"; expected "spot" or "standby".`
}

/// The files carry no shared run identifier, so "same compare" cannot be proven from content. Their
/// modification times are surfaced instead, with a warning when they are far apart.
function fileTimeWarnings(spotFile, standbyFile) {
  const warnings = []
  if (typeof spotFile.lastModified === 'number' && typeof standbyFile.lastModified === 'number') {
    const gapMinutes = Math.abs(standbyFile.lastModified - spotFile.lastModified) / 60000
    if (gapMinutes > 5) {
      warnings.push(
        `The two files were written ${Math.round(gapMinutes)} minutes apart; one \`npm run compare\` writes both ` +
          'within about a minute. They passed every parity check, but may come from different runs.',
      )
    }
  }
  return warnings
}

function get(object, path) {
  return path.split('.').reduce((value, key) => (value === undefined || value === null ? undefined : value[key]), object)
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}
