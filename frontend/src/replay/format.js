/**
 * Display formatting for the GPU Overflow replay. Presentation only: every value formatted here is a field
 * recorded by the CLI run, and formatting changes nothing about where it came from.
 */

/// The CLI records MockUSDC and MockUSTB as raw six-decimal integer strings.
const SCALE = 1_000_000n

/// Raw six-decimal amount → "10,169.745767", or "16,000" when there is no fractional part.
export function amount(raw) {
  const value = BigInt(raw)
  const whole = (value / SCALE).toLocaleString('en-US')
  const fraction = (value % SCALE).toString().padStart(6, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole
}

export const usdc = (raw) => `${amount(raw)} MockUSDC`
export const ustb = (raw) => `${amount(raw)} MockUSTB`

/// Integer count string → "715,000".
export function count(raw) {
  return BigInt(raw).toLocaleString('en-US')
}

const ET = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })

/// Unix seconds → "7:10 p.m. ET" (the fixture night runs Dec 3–4, Eastern Standard Time).
export function et(seconds) {
  return `${ET.format(new Date(Number(seconds) * 1000)).replace('AM', 'a.m.').replace('PM', 'p.m.')} ET`
}

/// Unix seconds → "2026-12-04T00:10:00Z".
export function utc(seconds) {
  return new Date(Number(seconds) * 1000).toISOString().replace('.000Z', 'Z')
}

/// Seconds between two Unix timestamps → "1h05m".
export function duration(fromSeconds, toSeconds) {
  const minutes = Math.round((Number(toSeconds) - Number(fromSeconds)) / 60)
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`
}

/// 0xae44e461e9b0…939fec. The full value is always available in the evidence details.
export function shortHash(hash) {
  return `${hash.slice(0, 12)}…${hash.slice(-6)}`
}

export function shortAddress(address) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
