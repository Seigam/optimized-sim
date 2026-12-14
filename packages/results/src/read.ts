// Safe readers over the untyped engine JSON (proto3 omits zero values, older schemas lack fields).
import type { StatSummary } from '@osim/core'
import type { DescriptiveStats, OverviewStats, SimulationResult, SimulationStatistics, SourceStats } from './types'

export function num(x: unknown, fallback = 0): number {
  return typeof x === 'number' && Number.isFinite(x) ? x : fallback
}

export function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

/** Narrows engine output to the result shape (no validation beyond "is an object"). */
export function asResult(result: unknown): SimulationResult {
  return isRecord(result) ? (result as SimulationResult) : {}
}

export function statsOf(result: unknown): SimulationStatistics {
  return asResult(result).statistics ?? {}
}

export function stat(d: DescriptiveStats | undefined): StatSummary {
  return { mean: num(d?.mean), sd: num(d?.sd), min: num(d?.min), max: num(d?.max) }
}

export function overview(d: OverviewStats | undefined): StatSummary {
  const s = stat(d)
  return { ...s, q1: num(d?.q1, s.mean), q2: num(d?.q2, s.mean), q3: num(d?.q3, s.mean) }
}

/** Mean of every source of a SourceStats entry. */
export function sourceMeans(s: SourceStats | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(s?.sources ?? {})) out[k] = num(v.mean)
  return out
}

export function sum(xs: Iterable<number>): number {
  let t = 0
  for (const x of xs) t += x
  return t
}

/** Iteration count: statistics.iterations, else the settings. */
export function iterationsOf(result: unknown): number {
  const r = asResult(result)
  return num(r.statistics?.iterations, num(r.simulator_settings?.iterations))
}

/** Mean iteration length in seconds. */
export function durationOf(result: unknown): number {
  const r = asResult(result)
  return num(r.statistics?.duration?.mean, num(r.simulator_settings?.duration))
}
