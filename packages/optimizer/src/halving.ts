// Successive halving bookkeeping (pure): the round schedule, pooled mean ± sd
// per candidate across rounds, survivors per round, confidence intervals and
// "statistically indistinguishable" checks. No engine code here.

export interface HalvingRound {
  /** iterations each surviving candidate runs in this round */
  iterations: number
  /** how many candidates go on to the next round (absent on the last round) */
  keep?: { fraction?: number; count?: number }
}

/**
 * Rounds for `itersPerCandidate` = I: I/3 → top 25% (at least the final
 * count) → I → top `finalCount` → 10·I/3. With the default I = 300 this is the
 * spec's 100 → 300 → 1000. Without halving: one round of I for everyone.
 * Pools that already fit in the final round skip straight to it.
 */
export function halvingSchedule(candidates: number, itersPerCandidate: number, opts: { halving?: boolean; finalCount?: number } = {}): HalvingRound[] {
  const I = Math.max(1, Math.round(itersPerCandidate))
  if (opts.halving === false) return [{ iterations: I }]
  const finalCount = opts.finalCount ?? 10
  const final: HalvingRound = { iterations: Math.max(1, Math.round((I * 10) / 3)) }
  if (candidates <= finalCount) return [final]
  return [
    { iterations: Math.max(1, Math.round(I / 3)), keep: { fraction: 0.25, count: finalCount } },
    { iterations: I, keep: { count: finalCount } },
    final,
  ]
}

/** Survivors of a round: `fraction` of the field, but never fewer than `count` (when `fraction` is set) — or exactly `count`. */
export function survivorsCount(field: number, keep: HalvingRound['keep']): number {
  if (!keep) return field
  const byFraction = keep.fraction !== undefined ? Math.ceil(field * keep.fraction) : undefined
  let n: number
  if (byFraction !== undefined) n = Math.max(byFraction, keep.count ?? 0)
  else n = keep.count ?? field
  return Math.max(1, Math.min(field, n))
}

/** Total iterations the schedule will run (for estimates). */
export function scheduleIterations(candidates: number, rounds: readonly HalvingRound[]): number {
  let field = candidates
  let total = 0
  for (const r of rounds) {
    total += field * r.iterations
    field = survivorsCount(field, r.keep)
  }
  return total
}

/** Running mean / variance over iterations, merged across rounds (Chan et al.). */
export interface Pooled {
  n: number
  mean: number
  /** sum of squared deviations */
  m2: number
}

export const emptyPooled = (): Pooled => ({ n: 0, mean: 0, m2: 0 })

/** Adds a batch summarized as n, mean, sample sd. */
export function addBatch(p: Pooled, n: number, mean: number, sd: number): Pooled {
  if (n <= 0 || !Number.isFinite(mean)) return p
  const m2b = (Number.isFinite(sd) ? sd : 0) ** 2 * Math.max(0, n - 1)
  if (p.n === 0) return { n, mean, m2: m2b }
  const N = p.n + n
  const delta = mean - p.mean
  return { n: N, mean: p.mean + (delta * n) / N, m2: p.m2 + m2b + (delta * delta * p.n * n) / N }
}

/** Sample standard deviation. */
export function pooledSd(p: Pooled): number {
  return p.n > 1 ? Math.sqrt(p.m2 / (p.n - 1)) : 0
}

/** 95% confidence interval of the mean. */
export function confidenceInterval(mean: number, sd: number, n: number, z = 1.96): { lo: number; hi: number; half: number } {
  const half = n > 0 ? (z * sd) / Math.sqrt(n) : Number.POSITIVE_INFINITY
  return { lo: mean - half, hi: mean + half, half }
}

/** Two estimates whose 95% intervals overlap are "statistically indistinguishable". */
export function indistinguishable(a: { mean: number; sd: number; iterations: number }, b: { mean: number; sd: number; iterations: number }): boolean {
  const ca = confidenceInterval(a.mean, a.sd, a.iterations)
  const cb = confidenceInterval(b.mean, b.sd, b.iterations)
  return ca.lo <= cb.hi && cb.lo <= ca.hi
}

export interface RankedEntry {
  key: string
  pooled: Pooled
  /** last round this entry ran in */
  round: number
}

/**
 * Ranking after any round: entries that reached a later round first (they
 * beat the others there), then by pooled mean.
 */
export function rankEntries<T extends RankedEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => b.round - a.round || b.pooled.mean - a.pooled.mean)
}

/** Keys of the best `count` among `keys` by pooled mean. */
export function topKeys(entries: ReadonlyMap<string, RankedEntry>, keys: readonly string[], count: number): string[] {
  return [...keys].sort((a, b) => (entries.get(b)?.pooled.mean ?? -Infinity) - (entries.get(a)?.pooled.mean ?? -Infinity)).slice(0, count)
}
