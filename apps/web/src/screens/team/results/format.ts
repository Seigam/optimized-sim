// Number formats used on the Results screen (Intl, English).

const INT = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const ONE = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const UPTO_ONE = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
const TWO = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const PCT = new Intl.NumberFormat('en', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const PCT0 = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 })
const SIGNED_PCT = new Intl.NumberFormat('en', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})
const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const DATE = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** 41,280 */
export const fmtInt = (n: number) => INT.format(n)
/** 9.4 */
export const fmt1 = (n: number) => ONE.format(n)
/** 9 / 9.4 */
export const fmtUpTo1 = (n: number) => UPTO_ONE.format(n)
/** 12.30 */
export const fmt2 = (n: number) => TWO.format(n)
/** 46.0% */
export const fmtPct = (f: number) => PCT.format(f)
/** 46% */
export const fmtPct0 = (f: number) => PCT0.format(f)
/** +11.6% / −11.8% (true minus sign) */
export const fmtSignedPct = (f: number) => SIGNED_PCT.format(f).replace('-', '−')
/** 76.2K → "76.2k" (axis labels) */
export const fmtCompact = (n: number) => COMPACT.format(n).replace('K', 'k')
/** 9.4 s */
export const fmtSec = (s: number) => `${ONE.format(s)} s`
export const fmtDate = (t: number) => DATE.format(t)

/** A round step (1, 2, 2.5, 5 × 10^n) so that `max / step` is about `ticks`. */
export function niceStep(max: number, ticks: number): number {
  if (!(max > 0)) return 1
  const raw = max / Math.max(1, ticks)
  const pow = 10 ** Math.floor(Math.log10(raw))
  const f = raw / pow
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10
  return nice * pow
}

/** Smallest multiple of a nice step ≥ max, with that step. */
export function niceMax(max: number, ticks: number): { max: number; step: number } {
  const step = niceStep(max, ticks)
  return { max: Math.max(step, Math.ceil(max / step) * step), step }
}
