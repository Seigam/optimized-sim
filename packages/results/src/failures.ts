// Failed actions: time characters spent waiting because an action could not run yet
// (statistics.failed_actions, seconds per iteration — engine/pkg/agg/failures).
import { type ResultContext, resultMembers } from './characters'
import { iterationsOf, num, statsOf } from './read'
import type { DescriptiveStats, FailureReason } from './types'

export type FailureAction = 'burst' | 'skill' | 'dash' | 'charge' | 'swap'

export interface FailureNote {
  characterIndex: number
  /** gcsim key from the result */
  key: string
  member?: string
  name: string
  reason: FailureReason
  /** the scripted action that waited (stamina waits: charged attacks or dashes) */
  action: FailureAction
  /** seconds per iteration */
  meanS: number
  minS: number
  maxS: number
  iterations: number
  /** a wait happened in every iteration */
  always: boolean
  /**
   * How many iterations had a wait: exact (= iterations) when `always`; otherwise a lower bound computed from the
   * mean, max and standard deviation (the engine only keeps those, not per-iteration counts).
   */
  minIterations: number
  severity: 'warning' | 'info'
  /** e.g. "Xingqiu burst waited for energy in every iteration (1.8 s per iteration)" */
  message: string
}

export const FAILURE_REASONS: readonly FailureReason[] = [
  'insufficient_energy',
  'burst_cd',
  'skill_cd',
  'insufficient_stamina',
  'dash_cd',
  'swap_cd',
]

const ACTION_OF: Record<FailureReason, FailureAction> = {
  insufficient_energy: 'burst',
  burst_cd: 'burst',
  skill_cd: 'skill',
  insufficient_stamina: 'charge',
  dash_cd: 'dash',
  swap_cd: 'swap',
}

/** Short label of a reason ("energy", "burst cooldown" …). */
export function failureReasonLabel(reason: FailureReason): string {
  switch (reason) {
    case 'insufficient_energy':
      return 'energy'
    case 'insufficient_stamina':
      return 'stamina'
    case 'swap_cd':
      return 'swap cooldown'
    case 'skill_cd':
      return 'skill cooldown'
    case 'dash_cd':
      return 'dash cooldown'
    case 'burst_cd':
      return 'burst cooldown'
  }
}

const SECONDS = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const INT = new Intl.NumberFormat('en')

export function formatSeconds(s: number): string {
  if (s > 0 && s < 0.05) return '< 0.1 s'
  return `${SECONDS.format(s)} s`
}

/**
 * Lower bound on the number of iterations with a non-zero wait, from n, mean, sd and max of a non-negative
 * per-iteration value: k ≥ n·mean / max, and (Cauchy–Schwarz) k ≥ (n·mean)² / Σx² with Σx² ≤ n·(sd² + mean²).
 */
export function minNonZeroIterations(n: number, d: DescriptiveStats | undefined): number {
  const mean = num(d?.mean)
  const max = num(d?.max)
  const sd = num(d?.sd)
  if (n <= 0 || mean <= 0) return 0
  if (num(d?.min) > 0) return n
  const byMax = max > 0 ? (n * mean) / max : 1
  const bySd = (n * mean * mean) / (sd * sd + mean * mean)
  const k = Math.ceil(Math.max(byMax, bySd, 1) - 1e-9)
  return Math.min(n, k)
}

function subject(name: string, reason: FailureReason): string {
  switch (reason) {
    case 'insufficient_energy':
      return `${name} burst waited for energy`
    case 'burst_cd':
      return `${name} burst waited for its cooldown`
    case 'skill_cd':
      return `${name} skill waited for its cooldown`
    case 'dash_cd':
      return `${name} dash waited for its cooldown`
    case 'insufficient_stamina':
      return `${name} waited for stamina`
    case 'swap_cd':
      return `Swapping to ${name} waited for the swap cooldown`
  }
}

/** Every non-zero failed-action entry, most time lost first. */
export function failureNotes(result: unknown, ctx?: ResultContext): FailureNote[] {
  const st = statsOf(result)
  const n = iterationsOf(result)
  const members = resultMembers(result, ctx)
  const notes: FailureNote[] = []
  for (const m of members) {
    const f = st.failed_actions?.[m.index]
    if (!f) continue
    for (const reason of FAILURE_REASONS) {
      const d = f[reason]
      const meanS = num(d?.mean)
      const maxS = num(d?.max)
      if (meanS <= 0 && maxS <= 0) continue
      const minS = num(d?.min)
      const always = minS > 0
      const minIterations = minNonZeroIterations(n, d)
      const severity: FailureNote['severity'] =
        reason === 'swap_cd'
          ? meanS >= 1
            ? 'warning'
            : 'info'
          : always || meanS >= 0.1 || maxS >= 1
            ? 'warning'
            : 'info'
      const when = always
        ? `in every iteration (${formatSeconds(meanS)} per iteration)`
        : `in at least ${INT.format(minIterations)} of ${INT.format(n)} iterations (up to ${formatSeconds(maxS)})`
      notes.push({
        characterIndex: m.index,
        key: m.key,
        ...(m.member !== undefined ? { member: m.member } : {}),
        name: m.name,
        reason,
        action: ACTION_OF[reason],
        meanS,
        minS,
        maxS,
        iterations: n,
        always,
        minIterations,
        severity,
        message: `${subject(m.name, reason)} ${when}`,
      })
    }
  }
  return notes.sort((a, b) => b.meanS - a.meanS || a.characterIndex - b.characterIndex)
}

/** Total waiting time per iteration (all characters, all reasons) and the reason that dominates it. */
export function failureTotals(result: unknown): {
  totalS: number
  byReason: Record<FailureReason, number>
  main: FailureReason | undefined
} {
  const byReason = Object.fromEntries(FAILURE_REASONS.map((r) => [r, 0])) as Record<FailureReason, number>
  for (const f of statsOf(result).failed_actions ?? []) {
    for (const r of FAILURE_REASONS) byReason[r] += num(f[r]?.mean)
  }
  let main: FailureReason | undefined
  let totalS = 0
  for (const r of FAILURE_REASONS) {
    totalS += byReason[r]
    if (byReason[r] > 0 && (main === undefined || byReason[r] > byReason[main])) main = r
  }
  return { totalS, byReason, main }
}
