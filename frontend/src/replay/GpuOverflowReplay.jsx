import { useCallback, useEffect, useRef, useState } from 'react'

import { ReplayInputError, STEP_LABELS, loadReplay } from './evidence.js'
import { amount, count, duration, et, shortAddress, shortHash, usdc, ustb, utc } from './format.js'

/**
 * GPU Overflow replay: a presenter-controlled walk through one completed `npm run compare`, Spot beside
 * Standby.
 *
 * It replays recorded evidence. It opens no RPC connection, so it works after Anvil has stopped, and it
 * computes no protocol state: every figure on screen is a field of the loaded spot.json or standby.json.
 */

/// Presenter steps. "Next" moves one step; the settlement beat takes two (transfer, then credit and dispatch).
const STEPS = ['intro', 'opening', 'swap1', 'swap2', 'decision', 'funding', 'settlement', 'credit']
const LAST_STEP = STEPS.length - 1

export default function GpuOverflowReplay() {
  const [replay, setReplay] = useState(null)
  const [error, setError] = useState(null)
  const [step, setStep] = useState(0)

  useEffect(() => {
    document.title = 'Standby — GPU Overflow replay'
  }, [])

  const onFiles = useCallback(async (event) => {
    const input = event.target
    const selected = [...input.files]
    // Cleared so that choosing the same files again, after fixing them, fires another change event.
    input.value = ''
    try {
      const files = await Promise.all(
        selected.map(async (file) => ({ name: file.name, text: await file.text(), lastModified: file.lastModified })),
      )
      setReplay(loadReplay(files))
      setError(null)
      setStep(0)
    } catch (caught) {
      setReplay(null)
      setError(caught instanceof ReplayInputError ? caught : new ReplayInputError([{ step: 'files', message: caught.message }]))
    }
  }, [])

  const next = useCallback(() => setStep((current) => Math.min(current + 1, LAST_STEP)), [])
  const back = useCallback(() => setStep((current) => Math.max(current - 1, 0)), [])

  useEffect(() => {
    if (!replay) return undefined
    const onKey = (event) => {
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      const onControl = target instanceof HTMLButtonElement || target?.tagName === 'SUMMARY'
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || (event.key === ' ' && !onControl)) {
        event.preventDefault()
        next()
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [replay, next, back])

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200">
      {replay ? (
        <Replay replay={replay} step={step} next={next} back={back} restart={() => setStep(0)} onFiles={onFiles} />
      ) : (
        <div className="mx-auto max-w-6xl space-y-6 px-6 py-10">
          <Title />
          <Loader onFiles={onFiles} error={error} />
          <ProblemStatement />
        </div>
      )}
    </div>
  )
}

/*//////////////////////////////////////////////////////////////
                           LOAD AND ERRORS
//////////////////////////////////////////////////////////////*/

function Title({ children }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="text-xl font-semibold text-slate-50">Standby · GPU Overflow</h1>
      <span className="rounded-full border border-amber-600 bg-amber-950/50 px-3 py-0.5 text-xs font-medium text-amber-200">
        Replay of completed local Anvil runs
      </span>
      {children}
    </header>
  )
}

function FilePicker({ onFiles, label }) {
  return (
    <label className="inline-flex cursor-pointer items-center rounded-lg border border-sky-700 bg-sky-950/50 px-4 py-2 text-sm font-medium text-sky-100 hover:bg-sky-900/60">
      {label}
      <input type="file" accept=".json,application/json" multiple className="sr-only" onChange={onFiles} />
    </label>
  )
}

function Loader({ onFiles, error }) {
  return (
    <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/40 p-6">
      <div className="space-y-2 text-sm text-slate-300">
        <p>
          Select <span className="font-mono text-slate-100">spot.json</span> and{' '}
          <span className="font-mono text-slate-100">standby.json</span> together, from one completed{' '}
          <span className="font-mono text-slate-100">npm run compare</span> in{' '}
          <span className="font-mono text-slate-100">demo/gpu-overflow/runs/</span>.
        </p>
        <p className="text-xs text-slate-500">
          The files stay in this browser tab. Nothing is uploaded, and no chain connection is opened.
        </p>
      </div>
      <FilePicker onFiles={onFiles} label={error ? 'Choose files again' : 'Choose the two run files'} />
      {error && (
        <div className="space-y-3 rounded-lg border border-rose-800 bg-rose-950/40 p-4 text-sm text-rose-100" role="alert">
          <p className="font-medium">{error.message} Nothing was loaded; fix the input and choose the files again.</p>
          <ul className="space-y-1">
            {error.problems.map(({ step, message }, index) => (
              <li key={index} className="font-mono text-xs">
                <span className="text-rose-300">[{STEP_LABELS[step]}]</span> {message}
              </li>
            ))}
          </ul>
          <p className="text-xs text-rose-300">
            To regenerate: <span className="font-mono">cd demo/gpu-overflow && npm run compare</span>, then load the
            two files it writes.
          </p>
        </div>
      )}
    </section>
  )
}

/*//////////////////////////////////////////////////////////////
                               REPLAY
//////////////////////////////////////////////////////////////*/

function Replay({ replay, step, next, back, restart, onFiles }) {
  const { spot, standby } = replay
  const currentRef = useRef(null)

  useEffect(() => {
    currentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [step])

  const beats = buildBeats(spot, standby, step)
  const visible = beats.filter((beat) => beat.step <= step)
  const currentBeat = visible[visible.length - 1]

  return (
    <>
      <div className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto max-w-7xl space-y-3 px-6 py-3">
          <Title>
            <div className="ml-auto flex items-center gap-2">
              <span className="font-mono text-xs text-slate-500">
                step {step}/{LAST_STEP}
              </span>
              <ControlButton onClick={back} disabled={step === 0}>
                Back
              </ControlButton>
              <ControlButton onClick={next} disabled={step === LAST_STEP} primary>
                Next
              </ControlButton>
              <ControlButton onClick={restart} disabled={step === 0}>
                Restart
              </ControlButton>
            </div>
          </Title>
          {step >= 1 && <Scoreboard spot={spot} standby={standby} step={step} />}
        </div>
      </div>

      <main className="mx-auto max-w-7xl space-y-4 px-6 py-6">
        <div ref={step === 0 ? currentRef : null} className="scroll-mt-36">
          <ProblemStatement spot={spot} standby={standby} compact={step > 0} />
        </div>

        {visible.map((beat) => (
          <div key={beat.key} ref={beat === currentBeat ? currentRef : null} className="scroll-mt-36">
            <BeatRow beat={beat} current={beat === currentBeat} />
          </div>
        ))}

        {step === LAST_STEP && (
          <p className="text-center text-xs text-slate-500">End of replay. The quiet-night expiry run is shown in the terminal.</p>
        )}

        <footer className="space-y-3 border-t border-slate-900 pt-4 text-xs text-slate-500">
          <LoadedFiles replay={replay} onFiles={onFiles} />
          <p>
            Recorded from two fresh local Anvil chains running the real Uniswap v4 PoolManager with mock currencies.
            The operations decision, the vendor&rsquo;s credit acknowledgment and the dispatch are simulated, and
            labeled so. Keys: → / Space / PageDown for next, ← / PageUp for back.
          </p>
        </footer>
      </main>
    </>
  )
}

function ControlButton({ onClick, disabled, primary = false, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg border px-3 py-1 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
        primary ? 'border-sky-600 bg-sky-800 text-white hover:bg-sky-700' : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  )
}

function LoadedFiles({ replay, onFiles }) {
  const { files, warnings } = replay
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          Loaded <span className="font-mono text-slate-400">{files.spot.name}</span> (spot, modified{' '}
          {new Date(files.spot.lastModified).toLocaleString()}) and{' '}
          <span className="font-mono text-slate-400">{files.standby.name}</span> (standby, modified{' '}
          {new Date(files.standby.lastModified).toLocaleString()}).
        </span>
        <FilePicker onFiles={onFiles} label="Load other files" />
      </div>
      {warnings.map((warning) => (
        <p key={warning} className="rounded border border-amber-800 bg-amber-950/40 p-2 text-amber-200">
          {warning}
        </p>
      ))}
    </div>
  )
}

/*//////////////////////////////////////////////////////////////
                         PROBLEM STATEMENT
//////////////////////////////////////////////////////////////*/

function ProblemStatement({ spot, standby, compact = false }) {
  const decision = spot?.operationsDecision
  const forecast = spot?.afternoonForecast

  if (compact) {
    return (
      <p className="rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-2 text-sm text-slate-400">
        Overnight GPU job due {et(decision.checkpoint.deliveryDeadline)}. Overflow work needs a{' '}
        {usdc(decision.checkpoint.approvedTopUp)} vendor top-up, bought at night from a shared pool. Spot buys when
        needed; Standby admitted a commitment in the afternoon.
      </p>
    )
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/40 p-6">
      <h2 className="text-lg font-semibold text-slate-100">The overnight GPU funding problem</h2>
      <div className="grid gap-4 text-sm text-slate-300 md:grid-cols-2">
        <div className="space-y-2">
          <p>
            An operations team runs a large image-processing job on its own GPUs overnight. The results are due{' '}
            {decision ? `at ${et(decision.checkpoint.deliveryDeadline)}` : 'the next morning'}. If too many images need a second
            pass, the internal GPUs fall behind, and the extra work must go to an outside GPU vendor.
          </p>
          <p>
            The vendor must be paid in MockUSDC before work is dispatched. Treasury holds MockUSTB, so at night it
            must buy MockUSDC in a shared Uniswap v4 pool that ordinary traders use too. By the time treasury needs
            it, those traders may have used up what the pool can deliver.
          </p>
          {forecast && standby && (
            <p className="text-slate-400">
              {et(forecast.at)} forecast: {forecast.note}. Standby admits a commitment at {et(standby.admission.blockTimestamp)}{' '}
              to {forecast.action}.
            </p>
          )}
        </div>
        <div className="space-y-2">
          <p className="rounded-lg border border-sky-800 bg-sky-950/40 p-3">
            <span className="font-medium text-sky-100">Supporting capacity</span> is the MockUSDC this pool can deliver
            before its price crosses the demo&rsquo;s price boundary
            {spot ? ` (tick ${spot.start.service.tickQ})` : ''}. A Standby commitment is an obligation against that
            capacity: the hook refuses any ordinary swap that would leave supporting capacity below what is committed.
          </p>
          <p>
            Two fresh local Anvil chains replay the same night side by side.{' '}
            <span className="font-medium text-slate-100">Spot</span> buys when the need arrives.{' '}
            <span className="font-medium text-slate-100">Standby</span> admitted a commitment in the afternoon and
            exercises it at night.
          </p>
        </div>
      </div>
    </section>
  )
}

/*//////////////////////////////////////////////////////////////
                             SCOREBOARD
//////////////////////////////////////////////////////////////*/

/// The supporting capacity and obligation each side shows after the current step, from recorded reads.
function sideState(run, step) {
  const isStandby = run.mode === 'standby'
  if (step <= 1) {
    return isStandby
      ? { capacity: run.trade1.before.supportingCapacity, obligation: run.admission.obligation }
      : { capacity: run.start.supportingCapacity, obligation: run.start.obligation }
  }
  if (step === 2) return { capacity: run.trade1.after.supportingCapacity, obligation: run.trade1.after.obligation }
  if (step <= 4) return { capacity: run.trade2.after.supportingCapacity, obligation: run.trade2.after.obligation }
  return isStandby
    ? { capacity: run.exercise.supportingCapacityAfter, obligation: run.exercise.aggregateObligation }
    : { capacity: run.spotAcquisition.supportingCapacityAfter, obligation: run.final.obligation }
}

function Scoreboard({ spot, standby, step }) {
  const max = BigInt(spot.start.supportingCapacity)
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Meter label="Spot" run={spot} state={sideState(spot, step)} max={max} step={step} />
      <Meter label="Standby" run={standby} state={sideState(standby, step)} max={max} step={step} />
    </div>
  )
}

function Meter({ label, run, state, max, step }) {
  const capacity = BigInt(state.capacity)
  const obligation = BigInt(state.obligation)
  const pct = (value) => `${Number((value * 10000n) / max) / 100}%`

  let status = null
  if (step >= 5) {
    const funded = run.fundingResult.result === 'funded'
    status = (
      <span className={funded ? 'text-emerald-300' : 'text-rose-300'}>
        {funded ? 'FUNDED' : 'SHORT'} {amount(run.fundingResult.received)} / {amount(run.fundingResult.requested)}
      </span>
    )
  }

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-2">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
        <span className="font-semibold text-slate-100">{label}</span>
        <span className="text-slate-400">
          supporting capacity <span className="font-mono text-lg text-slate-50">{amount(state.capacity)}</span>
        </span>
        <span className="text-slate-400">
          obligation <span className="font-mono text-lg text-amber-200">{amount(state.obligation)}</span>
        </span>
        <span className="ml-auto font-mono text-xs">{status}</span>
      </div>
      <div className="relative mt-2 h-2.5 rounded bg-slate-800" aria-hidden="true">
        <div className="h-full rounded bg-sky-500 transition-all duration-500" style={{ width: pct(capacity) }} />
        {obligation > 0n && (
          <div className="absolute -top-1 w-0.5 bg-amber-300" style={{ left: pct(obligation), height: '18px' }} />
        )}
      </div>
    </div>
  )
}

/*//////////////////////////////////////////////////////////////
                               BEATS
//////////////////////////////////////////////////////////////*/

function BeatRow({ beat, current }) {
  return (
    <section
      className={`rounded-xl border p-4 transition-colors ${
        current ? 'border-sky-700 bg-slate-900/70' : 'border-slate-900 bg-slate-950 opacity-70'
      }`}
    >
      <header className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className={`font-semibold ${current ? 'text-lg text-slate-50' : 'text-sm text-slate-300'}`}>{beat.title}</h2>
        <span className="font-mono text-xs text-slate-500">{beat.time}</span>
      </header>
      {beat.shared && <SharedCard card={beat.shared} current={current} />}
      <div className={`grid gap-3 md:grid-cols-2 ${beat.shared ? 'mt-3' : ''}`}>
        <SideCard label="Spot" card={beat.spot} current={current} />
        <SideCard label="Standby" card={beat.standby} current={current} />
      </div>
    </section>
  )
}

const TONES = {
  neutral: 'border-slate-800 bg-slate-900/60',
  good: 'border-emerald-800 bg-emerald-950/30',
  bad: 'border-rose-800 bg-rose-950/30',
  guard: 'border-amber-700 bg-amber-950/30',
}

function SideCard({ label, card, current }) {
  return (
    <div className={`rounded-lg border p-3 ${TONES[card.tone ?? 'neutral']}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</span>
        {card.kinds.map((kind) => (
          <Kind key={kind} kind={kind} />
        ))}
      </div>
      <p className={`mt-1 font-medium text-slate-100 ${current ? 'text-base' : 'text-sm'}`}>{card.headline}</p>
      {current && card.body && <div className="mt-2 space-y-1 text-sm text-slate-300">{card.body}</div>}
      {current && card.evidence && <Evidence>{card.evidence}</Evidence>}
    </div>
  )
}

function SharedCard({ card, current }) {
  return (
    <div className="rounded-lg border border-violet-800 bg-violet-950/30 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Shared by both runs</span>
        {card.kinds.map((kind) => (
          <Kind key={kind} kind={kind} />
        ))}
      </div>
      <p className={`mt-1 font-medium text-slate-100 ${current ? 'text-base' : 'text-sm'}`}>{card.headline}</p>
      {current && <div className="mt-2 text-sm text-slate-300">{card.body}</div>}
      {current && card.evidence && <Evidence>{card.evidence}</Evidence>}
    </div>
  )
}

const KIND_LABELS = {
  receipt: ['Local Anvil · receipt', 'border-sky-700 text-sky-200'],
  read: ['Local Anvil · state read', 'border-sky-800 text-sky-300'],
  ethcall: ['Local Anvil · eth_call simulation', 'border-amber-700 text-amber-200'],
  simulated: ['Simulated · off-chain', 'border-fuchsia-700 text-fuchsia-200'],
  agent: ['Keyless Operations Agent · off-chain', 'border-violet-700 text-violet-200'],
  treasury: ['Treasury policy · off-chain', 'border-violet-700 text-violet-200'],
}

function Kind({ kind }) {
  const [label, className] = KIND_LABELS[kind]
  return <span className={`rounded border px-1.5 py-px text-[10px] font-medium uppercase tracking-wide ${className}`}>{label}</span>
}

function Evidence({ children }) {
  return (
    <details className="mt-3 rounded border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-400">
      <summary className="cursor-pointer select-none text-slate-400">Evidence and diagnostics</summary>
      <div className="mt-2 space-y-3">{children}</div>
    </details>
  )
}

/// A labeled group of recorded fields. Values are shown exactly as recorded (raw units), with a readable
/// form alongside where it helps.
function Fields({ title, kind, rows }) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-300">{title}</span>
        {kind && <Kind kind={kind} />}
      </div>
      <dl className="grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 font-mono text-[11px]">
        {rows.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-slate-500">{name}</dt>
            <dd className="break-all text-slate-200">{value === undefined || value === null ? '—' : String(value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Checks({ title, checks }) {
  return (
    <div className="space-y-1">
      <div className="font-medium text-slate-300">{title}</div>
      <ul className="space-y-0.5 font-mono text-[11px]">
        {checks.map((check) => (
          <li key={check.name}>
            <span className={check.ok ? 'text-emerald-400' : 'text-rose-400'}>{check.ok ? '✓' : '✗'}</span>{' '}
            <span className="text-slate-300">{check.name}</span> <span className="break-all text-slate-500">{check.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/// Raw value with its readable MockUSDC/MockUSTB form, e.g. "10169745767 (10,169.745767 MockUSTB)".
const rawUsdc = (raw) => `${raw} (${usdc(raw)})`
const rawUstb = (raw) => `${raw} (${ustb(raw)})`
const when = (seconds) => `${seconds} (${utc(seconds)}, ${et(seconds)})`

function receiptRows(run, name) {
  const record = run.broadcasts[name]
  return [
    ['tx hash', record.hash],
    ['status', record.status],
    ['block', record.blockNumber],
    ['block timestamp', when(record.blockTimestamp)],
    ['gas used', record.gasUsed],
  ]
}

function stateRows(read) {
  return [
    ['supportingCapacity', rawUsdc(read.supportingCapacity)],
    ['aggregate obligation', rawUsdc(read.obligation)],
    ['pool tick', read.pool?.tick],
    ['pool sqrtPriceX96', read.pool?.sqrtPriceX96],
    ['pool liquidity', read.pool?.liquidity],
  ]
}

const diff = (after, before) => (BigInt(after) - BigInt(before)).toString()

/**
 * The beats, built from the loaded evidence. `step` is the presenter step at which the beat first appears;
 * the settlement beat also reads the current step to reveal credit and dispatch on its second click.
 */
function buildBeats(spot, standby, step) {
  const decision = spot.operationsDecision
  const topUp = decision.request.topUp
  const spotApproval = spot.treasuryApproval
  const standbyApproval = standby.treasuryApproval
  const commitment = standby.admission.commitment
  const exercise = standby.exercise
  const settlement = standby.settlement
  const creditRevealed = step >= STEPS.indexOf('credit')

  const spotTraded1 = diff(spot.trade1.after.balances.traderUsdc, spot.trade1.before.balances.traderUsdc)
  const spotTraded2 = diff(spot.trade2.after.balances.traderUsdc, spot.trade2.before.balances.traderUsdc)

  // Treasury checks common to both routes (same name and detail), and those particular to each route.
  const spotCheckKeys = new Set(spotApproval.checks.map((check) => `${check.name}\u0000${check.detail}`))
  const sharedChecks = standbyApproval.checks.filter((check) => spotCheckKeys.has(`${check.name}\u0000${check.detail}`))
  const sharedNames = new Set(sharedChecks.map((check) => check.name))
  const spotRouteChecks = spotApproval.checks.filter((check) => !sharedNames.has(check.name))
  const standbyRouteChecks = standbyApproval.checks.filter((check) => !sharedNames.has(check.name))

  return [
    {
      key: 'opening',
      step: STEPS.indexOf('opening'),
      title: '1 · Opening state',
      time: `${et(standby.admission.blockTimestamp)} · fresh chains, identical pre-admission state`,
      spot: {
        kinds: ['read'],
        headline: `${usdc(spot.start.supportingCapacity)} of supporting capacity · no commitment`,
        body: <p>Nothing is protected. Whatever ordinary traders leave behind is what treasury can buy tonight.</p>,
        evidence: (
          <Fields
            title="Pre-admission state read"
            kind="read"
            rows={[['block timestamp', when(spot.start.block.timestamp)], ['pool id', spot.start.poolId], ...stateRows(spot.start)]}
          />
        ),
      },
      standby: {
        kinds: ['receipt', 'read'],
        tone: 'guard',
        headline: `${usdc(standby.start.supportingCapacity)} of supporting capacity · ${usdc(standby.admission.obligation)} commitment admitted`,
        body: (
          <>
            <p>
              Treasury is the beneficiary and the only party that can exercise it, from {et(commitment.exercisableFrom)} until{' '}
              {et(commitment.validUntil)}. No liquidity is moved or reserved: the pool stays open to ordinary trading.
            </p>
            <p className="text-slate-400">
              Obligation {amount(standby.admission.obligation)} ≤ supporting capacity {amount(standby.trade1.before.supportingCapacity)}.
            </p>
          </>
        ),
        evidence: (
          <>
            <Fields
              title="Admission receipt"
              kind="receipt"
              rows={[
                ...receiptRows(standby, 'admission'),
                ['beneficiary', commitment.beneficiary],
                ['exercise authority', commitment.exerciseAuthority],
                ['exercisableFrom', when(commitment.exercisableFrom)],
                ['validUntil', when(commitment.validUntil)],
                ['originalEntitlement', rawUsdc(commitment.originalEntitlement)],
                ['obligation', rawUsdc(standby.admission.obligation)],
              ]}
            />
            <Fields title="Pre-admission state read" kind="read" rows={[['block timestamp', when(standby.start.block.timestamp)], ...stateRows(standby.start)]} />
          </>
        ),
      },
    },
    {
      key: 'swap1',
      step: STEPS.indexOf('swap1'),
      title: '2 · Ordinary swap 1',
      time: et(spot.trade1.blockTimestamp),
      spot: swap1Card(spot, spotTraded1),
      standby: swap1Card(standby, diff(standby.trade1.after.balances.traderUsdc, standby.trade1.before.balances.traderUsdc)),
    },
    {
      key: 'swap2',
      step: STEPS.indexOf('swap2'),
      title: '3 · Ordinary swap 2',
      time: et(spot.trade2.blockTimestamp),
      spot: {
        kinds: ['receipt'],
        tone: 'bad',
        headline: `Swap succeeds · capacity ${amount(spot.trade2.before.supportingCapacity)} → ${amount(spot.trade2.after.supportingCapacity)}`,
        body: (
          <p>
            A trader buys {usdc(spotTraded2)}. Supporting capacity is now {usdc(spot.trade2.after.supportingCapacity)}, below
            the {usdc(topUp)} treasury will need tonight.
          </p>
        ),
        evidence: (
          <>
            <Fields title="Swap 2 receipt" kind="receipt" rows={receiptRows(spot, 'trade2')} />
            <Fields title="State read after swap 2" kind="read" rows={stateRows(spot.trade2.after)} />
          </>
        ),
      },
      standby: {
        kinds: ['ethcall', 'read'],
        tone: 'good',
        headline: `Hook refuses the swap · protected capacity stays ${usdc(standby.trade2.after.supportingCapacity)}`,
        body: (
          <>
            <p>
              The same swap would leave prospective capacity of{' '}
              <span className="font-mono text-slate-100">{amount(standby.trade2.rejection.prospectiveCapacity)}</span>, below the{' '}
              <span className="font-mono text-slate-100">{amount(standby.trade2.rejection.obligation)}</span> obligation, so the
              hook reverts it with <span className="font-mono text-amber-200">{standby.trade2.rejection.innerName}</span>.
            </p>
            <p className="text-slate-400">
              Shown with an eth_call simulation of the attempted swap; nothing was broadcast. Observed capacity afterwards:{' '}
              {usdc(standby.trade2.after.supportingCapacity)}.
            </p>
          </>
        ),
        evidence: (
          <>
            <Fields
              title="Attempted swap 2 (eth_call simulation)"
              kind="ethcall"
              rows={[
                ['evidence kind', standby.trade2.evidenceKind],
                ['simulated at', when(standby.trade2.simulationBlockTimestamp)],
                ['wrapper target (hook)', standby.trade2.rejection.wrapperTarget],
                ['wrapper selector', standby.trade2.rejection.wrapperSelector],
                ['inner error', standby.trade2.rejection.innerName],
                ['prospectiveCapacity', rawUsdc(standby.trade2.rejection.prospectiveCapacity)],
                ['obligation', rawUsdc(standby.trade2.rejection.obligation)],
              ]}
            />
            <Fields title="State read before the attempt" kind="read" rows={stateRows(standby.trade2.before)} />
            <Fields title="State read after the attempt" kind="read" rows={stateRows(standby.trade2.after)} />
          </>
        ),
      },
    },
    {
      key: 'decision',
      step: STEPS.indexOf('decision'),
      title: '4 · Operations decision and treasury approval',
      time: et(decision.checkpoint.at),
      shared: {
        kinds: ['agent'],
        headline: `${et(decision.checkpoint.at)}: overflow needed · request ${usdc(topUp)} to offload ${count(decision.overflow.excess)} image-equivalents`,
        body: (
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <p>
              Workload: <span className="font-mono text-slate-100">{count(decision.estimate.totalWork)}</span> image-equivalents (
              {count(decision.estimate.remainingImages)} images + {count(decision.estimate.expectedSecondPasses)} second passes).
            </p>
            <p>
              Internal GPUs alone finish at <span className="font-mono text-rose-200">{et(decision.estimate.internalOnlyCompletion)}</span>{' '}
              against a <span className="font-mono text-slate-100">{et(decision.checkpoint.deliveryDeadline)}</span> deadline (
              {duration(decision.checkpoint.deliveryDeadline, decision.estimate.internalOnlyCompletion)} late).
            </p>
            <p>
              Keep {count(decision.overflow.internalCapacityThroughDeadline)} internal; send{' '}
              <span className="font-mono text-slate-100">{count(decision.overflow.excess)}</span> to {decision.request.vendorId}, done by{' '}
              {et(decision.overflow.overflowCompletion)}.
            </p>
            <p>
              The same request goes to treasury in both runs: <span className="font-mono text-slate-100">{usdc(topUp)}</span>.
            </p>
          </div>
        ),
        evidence: (
          <Fields
            title="Operations decision (recorded identically in both files)"
            kind="agent"
            rows={[
              ['kind', decision.kind],
              ['decided at', when(decision.request.decidedAt)],
              ['job / plan', `${decision.request.jobId} / ${decision.request.planId}`],
              ['totalWork', decision.estimate.totalWork],
              ['internalOnlyCompletion', when(decision.estimate.internalOnlyCompletion)],
              ['deliveryDeadline', when(decision.checkpoint.deliveryDeadline)],
              ['excess', decision.overflow.excess],
              ['overflowCompletion', when(decision.overflow.overflowCompletion)],
              ['request.topUp', rawUsdc(topUp)],
              ['reason', decision.reason],
            ]}
          />
        ),
      },
      spot: {
        kinds: ['treasury'],
        headline: `Approved: market swap for ${usdc(spotApproval.approval.amount)}`,
        body: (
          <>
            <p>
              {sharedChecks.length} common checks pass (request, vendor intent, chain, service, time), plus the spot route:
            </p>
            <CheckList checks={spotRouteChecks} />
            <p className="text-slate-400">No commitment backs this route: it gets whatever capacity is left.</p>
          </>
        ),
        evidence: <TreasuryEvidence run={spot} />,
      },
      standby: {
        kinds: ['treasury'],
        headline: `Approved: exercise ${usdc(standbyApproval.approval.amount)}, input cap ${ustb(standbyApproval.approval.maxInput)}`,
        body: (
          <>
            <p>{sharedChecks.length} common checks pass, plus the Standby route and the live commitment:</p>
            <CheckList checks={standbyRouteChecks} />
          </>
        ),
        evidence: <TreasuryEvidence run={standby} />,
      },
    },
    {
      key: 'funding',
      step: STEPS.indexOf('funding'),
      title: '5 · Funding',
      time: et(spot.spotAcquisition.blockTimestamp),
      spot: {
        kinds: ['receipt'],
        tone: 'bad',
        headline: `SHORT: received ${amount(spot.fundingResult.received)} of ${usdc(spot.fundingResult.requested)}`,
        body: (
          <>
            <p>
              The swap stops at the price boundary after spending {ustb(spot.spotAcquisition.treasuryUstbSpent)}. Supporting
              capacity is now {usdc(spot.spotAcquisition.supportingCapacityAfter)}.
            </p>
            <p className="font-medium text-rose-200">
              Treasury cannot pay the {usdc(topUp)} vendor top-up, so the run stops: vendor payments{' '}
              {spot.settlement.vendorTransfers}, dispatches {spot.settlement.dispatches}.
            </p>
          </>
        ),
        evidence: (
          <>
            <Fields
              title="Spot acquisition receipt"
              kind="receipt"
              rows={[
                ...receiptRows(spot, 'spotAcquisition'),
                ['requestedOutput', rawUsdc(spot.spotAcquisition.requestedOutput)],
                ['treasuryUsdcReceived', rawUsdc(spot.spotAcquisition.treasuryUsdcReceived)],
                ['treasuryUstbSpent', rawUstb(spot.spotAcquisition.treasuryUstbSpent)],
                ['reachedQualityBoundary', spot.spotAcquisition.reachedQualityBoundary],
                ['supportingCapacity before → after', `${spot.spotAcquisition.supportingCapacityBefore} → ${spot.spotAcquisition.supportingCapacityAfter}`],
              ]}
            />
            {spot.spotAcquisition.preSimulation && (
              <Fields
                title="Pre-trade simulation"
                kind="ethcall"
                rows={[
                  ['evidence kind', spot.spotAcquisition.preSimulation.evidenceKind],
                  ['result', spot.spotAcquisition.preSimulation.result],
                  ['delta amount0 / amount1', `${spot.spotAcquisition.preSimulation.delta?.amount0} / ${spot.spotAcquisition.preSimulation.delta?.amount1}`],
                ]}
              />
            )}
            <Fields
              title="Settlement (not entered)"
              rows={[
                ['entered', spot.settlement.entered],
                ['vendorTransfers', spot.settlement.vendorTransfers],
                ['vendorBalance', spot.settlement.vendorBalance],
                ['dispatches', spot.settlement.dispatches],
              ]}
            />
          </>
        ),
      },
      standby: {
        kinds: ['receipt'],
        tone: 'good',
        headline: `FUNDED: received exactly ${amount(exercise.treasuryUsdcReceived)} of ${usdc(standby.fundingResult.requested)}`,
        body: (
          <>
            <p>
              Treasury exercises the commitment and spends {ustb(exercise.treasuryUstbSpent)}, within the{' '}
              {amount(exercise.approvedCapUsed)} cap.
            </p>
            <p>
              Remaining entitlement <span className="font-mono text-slate-100">{amount(exercise.remainingEntitlement)}</span> ·
              obligation <span className="font-mono text-slate-100">{amount(exercise.aggregateObligation)}</span>: the commitment
              is used up and its backing released.
            </p>
            <p className="font-mono text-xs text-slate-400">exercise tx {shortHash(exercise.tx)}</p>
          </>
        ),
        evidence: (
          <>
            <Fields
              title="Exercise receipt (final chain)"
              kind="receipt"
              rows={[
                ['evidence kind', exercise.evidenceKind],
                ...receiptRows(standby, 'exercise'),
                ['approvedCapUsed', rawUstb(exercise.approvedCapUsed)],
                ['treasuryUsdcReceived', rawUsdc(exercise.treasuryUsdcReceived)],
                ['treasuryUstbSpent', rawUstb(exercise.treasuryUstbSpent)],
                ['remainingEntitlement', exercise.remainingEntitlement],
                ['commitmentObligation', exercise.commitmentObligation],
                ['aggregateObligation', exercise.aggregateObligation],
                ['supportingCapacityAfter', rawUsdc(exercise.supportingCapacityAfter)],
              ]}
            />
            <Checks title="Treasury receipt checks" checks={exercise.receiptChecks} />
            {standby.overCapCheck && (
              <Fields
                title="Diagnostic: over-cap guard (eth_call simulation; snapshot restored; not workflow activity)"
                kind="ethcall"
                rows={[
                  ['test cap', rawUstb(standby.overCapCheck.testCap)],
                  ['reverted with', standby.overCapCheck.error?.name],
                  ['actualInput / maxInput', `${standby.overCapCheck.error?.actualInput} / ${standby.overCapCheck.error?.maxInput}`],
                ]}
              />
            )}
            {standby.exerciseTrial && (
              <Fields
                title="Diagnostic: calibration trial: rolled back, not on the final chain, not the funding receipt"
                rows={[
                  ['evidence kind', standby.exerciseTrial.evidenceKind],
                  ['trial tx (discarded)', standby.exerciseTrial.tx],
                  ['measured cost', rawUstb(standby.exerciseTrial.measuredMockUstbCost)],
                  ['state restored', standby.exerciseTrial.restoration?.stateEqual],
                ]}
              />
            )}
          </>
        ),
      },
    },
    {
      key: 'settlement',
      step: STEPS.indexOf('settlement'),
      title: creditRevealed ? '6 · Settlement: credit and dispatch' : '6 · Settlement: vendor transfer',
      time: creditRevealed
        ? `${et(settlement.paymentBlockTimestamp)} transfer · ${et(Date.parse(settlement.acceptedCredit.scenarioTime) / 1000)} credit (simulated)`
        : et(settlement.paymentBlockTimestamp),
      spot: {
        kinds: ['read', 'simulated'],
        tone: 'bad',
        headline: `Not entered · vendor payments ${spot.settlement.vendorTransfers} · dispatches ${spot.settlement.dispatches}`,
        body: <p>With only {usdc(spot.fundingResult.received)}, the overflow batch is never paid for and never starts.</p>,
        evidence: (
          <Fields
            title="Settlement record (vendor transfers and balance: chain logs since genesis; dispatches: simulated ledger)"
            rows={[
              ['entered', spot.settlement.entered],
              ['vendorTransfers', spot.settlement.vendorTransfers],
              ['vendorBalance', spot.settlement.vendorBalance],
              ['dispatches', spot.settlement.dispatches],
            ]}
          />
        ),
      },
      standby: settlementCard(standby, creditRevealed),
    },
  ]
}

function swap1Card(run, traded) {
  const isStandby = run.mode === 'standby'
  return {
    kinds: ['receipt'],
    headline: `Swap succeeds · capacity ${amount(run.trade1.before.supportingCapacity)} → ${amount(run.trade1.after.supportingCapacity)}`,
    body: (
      <p>
        An ordinary trader buys {usdc(traded)}.
        {isStandby
          ? ` Capacity stays above the ${amount(run.trade1.after.obligation)} obligation, so the hook allows it: the commitment does not lock the pool.`
          : ' No commitment, so nothing is set aside.'}
      </p>
    ),
    evidence: (
      <>
        <Fields title="Swap 1 receipt" kind="receipt" rows={receiptRows(run, 'trade1')} />
        <Fields title="State read after swap 1" kind="read" rows={stateRows(run.trade1.after)} />
      </>
    ),
  }
}

function settlementCard(standby, creditRevealed) {
  const settlement = standby.settlement
  const chain = settlement.chain
  const credit = settlement.acceptedCredit
  const dispatch = settlement.dispatch
  const intent = standby.vendorIntent
  const pendingCounts = settlement.creditPendingDispatchCounts

  const transfer = (
    <p>
      Separate transaction <span className="font-mono text-slate-100">{shortHash(settlement.paymentTx)}</span>: {usdc(chain.vendorDelta)}{' '}
      to vendor {shortAddress(intent.recipient)}. Dispatches while credit is pending:{' '}
      <span className="font-mono text-slate-100">{pendingCounts[pendingCounts.length - 1]}</span>.
    </p>
  )

  const transferEvidence = (
    <Fields
      title="Vendor payment (separate MockUSDC transfer)"
      kind="receipt"
      rows={[
        ['payment tx', settlement.paymentTx],
        ['block timestamp', when(settlement.paymentBlockTimestamp)],
        ['treasury tx nonce / block', chain.treasuryTxs.map((tx) => `${tx.nonce} / ${tx.block}`).join(', ')],
        ['matching Transfer logs', chain.matchingTransferLogs],
        ['vendor balance delta', rawUsdc(chain.vendorDelta)],
        ['ExerciseRouter txs after funding', chain.exerciseRouterTxs],
        ['funding exercise tx (for comparison)', standby.exercise.tx],
        ['dispatch counts while credit pending', pendingCounts.join(', ')],
      ]}
    />
  )

  if (!creditRevealed) {
    return {
      kinds: ['receipt', 'simulated'],
      tone: 'guard',
      headline: `Vendor paid ${usdc(chain.vendorDelta)} · waiting for credit · dispatches 0`,
      body: transfer,
      evidence: transferEvidence,
    }
  }

  return {
    kinds: ['receipt', 'simulated'],
    tone: 'good',
    headline: `Matching credit received · ${settlement.dispatchesAfterReplayAndReload} dispatch`,
    body: (
      <>
        {transfer}
        <p>
          Simulated vendor credit: <span className="font-mono text-slate-100">${count(credit.creditedUsd)}</span> for payment{' '}
          <span className="font-mono text-slate-100">{shortHash(credit.paymentTxHash)}</span>, matching the {usdc(intent.amount)}{' '}
          transfer 1:1.
        </p>
        <p className="font-medium text-emerald-200">
          Simulated dispatch: {settlement.dispatchesAfterReplayAndReload} batch of {count(dispatch.overflowImageEquivalents)}{' '}
          image-equivalents ({dispatch.dispatchId}).
        </p>
      </>
    ),
    evidence: (
      <>
        {transferEvidence}
        {settlement.mismatchedCredit && (
          <Fields
            title="Diagnostic: mismatched acknowledgment rejected first (simulated)"
            kind="simulated"
            rows={[
              ['ack cites', settlement.mismatchedCredit.ack?.paymentTxHash],
              ['reason', (settlement.mismatchedCredit.reasons ?? []).join('; ')],
              ['dispatches after', settlement.mismatchedCredit.dispatchCountAfter],
            ]}
          />
        )}
        <Fields
          title="Accepted vendor credit (simulated)"
          kind="simulated"
          rows={[
            ['ackId', credit.ackId],
            ['intentId', credit.intentId],
            ['paymentTxHash', credit.paymentTxHash],
            ['creditedUsd', credit.creditedUsd],
            ['scenarioTime', credit.scenarioTime],
          ]}
        />
        <Fields
          title="Dispatch record (simulated; no GPU provisioned)"
          kind="simulated"
          rows={[
            ['dispatchId', dispatch.dispatchId],
            ['paymentTxHash', dispatch.paymentTxHash],
            ['creditAckId', dispatch.creditAckId],
            ['overflowImageEquivalents', dispatch.overflowImageEquivalents],
            ['scenarioTime', dispatch.scenarioTime],
            ['evidence kind', dispatch.evidenceKind],
            ['dispatches after replay and reload', settlement.dispatchesAfterReplayAndReload],
          ]}
        />
      </>
    ),
  }
}

function CheckList({ checks }) {
  return (
    <ul className="grid gap-x-4 gap-y-0.5 text-xs lg:grid-cols-2">
      {checks.map((check) => (
        <li key={check.name}>
          <span className={check.ok ? 'text-emerald-400' : 'text-rose-400'}>{check.ok ? '✓' : '✗'}</span>{' '}
          <span className="text-slate-200">{check.name}</span>
        </li>
      ))}
    </ul>
  )
}

function TreasuryEvidence({ run }) {
  const guard = run.wrongRecipientGuard
  return (
    <>
      <Checks title="All treasury checks (as recorded)" checks={run.treasuryApproval.checks} />
      <Fields
        title="Approval"
        kind="treasury"
        rows={Object.entries(run.treasuryApproval.approval)
          .filter(([, value]) => typeof value !== 'object')
          .map(([name, value]) => [name, value])}
      />
      {guard && (
        <Fields
          title="Diagnostic: wrong-recipient guard (treasury hold; no transaction sent)"
          kind="treasury"
          rows={[
            ['failed checks', guard.failedChecks?.map((check) => `${check.name}: ${check.detail}`).join('; ')],
            ['treasury nonce before → after', `${guard.before?.treasuryNonce} → ${guard.after?.treasuryNonce}`],
            ['block before → after', `${guard.before?.block?.number} → ${guard.after?.block?.number}`],
          ]}
        />
      )}
    </>
  )
}
