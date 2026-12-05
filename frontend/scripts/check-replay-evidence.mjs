// Checks GPU Overflow replay input from the terminal with the same validation the replay page runs.
//
//   npm run check:replay -- ../demo/gpu-overflow/runs/spot.json ../demo/gpu-overflow/runs/standby.json
//
// Exit 0: the files load in the replay. Exit 1: they are rejected, with the problems listed by beat.

import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { ReplayInputError, STEP_LABELS, loadReplay } from '../src/replay/evidence.js'

const paths = process.argv.slice(2)

const files = paths.map((file) => ({
  name: path.basename(file),
  text: readFileSync(file, 'utf8'),
  lastModified: statSync(file).mtimeMs,
}))

try {
  const replay = loadReplay(files)
  console.log(`ACCEPTED  ${replay.files.spot.name} (spot) + ${replay.files.standby.name} (standby)`)
  console.log(`  exercise receipt  ${replay.standby.exercise.tx}`)
  console.log(`  vendor payment    ${replay.standby.settlement.paymentTx}`)
  for (const warning of replay.warnings) console.log(`  WARNING  ${warning}`)
} catch (error) {
  if (!(error instanceof ReplayInputError)) throw error
  console.log(`REJECTED  ${error.message}`)
  for (const { step, message } of error.problems) console.log(`  [${STEP_LABELS[step]}] ${message}`)
  process.exit(1)
}
