// Selectors for the Results screen: each returns exactly what one chart / table shows, read from the
// SimulationResult (see docs/analysis/04-simulation.md §5 for the field mapping).

import type { StatSummary } from '@osim/core'
import { type ResultContext, type ResultMember, resultMembers } from './characters'
import { failureTotals } from './failures'
import { ELEMENT_ORDER, reactionLabel, reactionShort } from './labels'
import { asResult, durationOf, iterationsOf, num, overview, sourceMeans, stat, statsOf, sum } from './read'

// ---------------------------------------------------------------------------
// Overview (summary cards)
// ---------------------------------------------------------------------------

export interface ResultOverview {
  iterations: number
  /** mean iteration length, seconds */
  durationS: number
  dps: StatSummary
  totalDamage: StatSummary
  /** reactions / energy per second */
  rps: StatSummary
  eps: StatSummary
  /** (min − mean) / mean, (max − mean) / mean */
  minVsMean: number
  maxVsMean: number
  seeds: { min?: string; max?: string; p25?: string; p50?: string; p75?: string; sample?: string }
  swapDelay: number
  /** gcsim version string, when the engine wrote one */
  simVersion?: string
  /** failed actions: seconds per iteration, all characters */
  failedS: number
  failedMain?: string
}

export function resultOverview(result: unknown): ResultOverview {
  const r = asResult(result)
  const st = statsOf(result)
  const dps = overview(st.dps)
  const f = failureTotals(result)
  const seeds: ResultOverview['seeds'] = {}
  if (st.min_seed) seeds.min = st.min_seed
  if (st.max_seed) seeds.max = st.max_seed
  if (st.p25_seed) seeds.p25 = st.p25_seed
  if (st.p50_seed) seeds.p50 = st.p50_seed
  if (st.p75_seed) seeds.p75 = st.p75_seed
  if (r.sample_seed) seeds.sample = r.sample_seed
  return {
    iterations: iterationsOf(result),
    durationS: durationOf(result),
    dps,
    totalDamage: stat(st.total_damage),
    rps: overview(st.rps),
    eps: overview(st.eps),
    minVsMean: dps.mean > 0 ? (dps.min - dps.mean) / dps.mean : 0,
    maxVsMean: dps.mean > 0 ? (dps.max - dps.mean) / dps.mean : 0,
    seeds,
    swapDelay: num(r.simulator_settings?.delays?.swap),
    ...(r.sim_version ? { simVersion: r.sim_version } : {}),
    failedS: f.totalS,
    ...(f.main ? { failedMain: f.main } : {}),
  }
}

// ---------------------------------------------------------------------------
// DPS distribution
// ---------------------------------------------------------------------------

export interface HistogramBin {
  /** DPS range of the bin: [from, to) (the last bin includes `to`) */
  from: number
  to: number
  count: number
  /** the bin's center lies within mean ± 1 sd */
  withinSd: boolean
}

export interface DpsDistribution {
  bins: HistogramBin[]
  binWidth: number
  min: number
  max: number
  mean: number
  sd: number
  q1: number
  median: number
  q3: number
  iterations: number
  /** the most populated bin */
  peak: HistogramBin | undefined
}

/**
 * statistics.dps.histogram with bin edges. gcsim (agg.ToOverviewStats) spreads the bins evenly over [min, max];
 * a single bin holding every iteration means min = max or sd = 0.
 */
export function dpsDistribution(result: unknown): DpsDistribution {
  const d = statsOf(result).dps
  const s = overview(d)
  const counts = d?.histogram ?? []
  const n = counts.length
  const width = n > 0 ? (s.max - s.min) / n : 0
  const bins = counts.map((count, i) => {
    const from = s.min + i * width
    const to = i === n - 1 ? s.max : s.min + (i + 1) * width
    const center = (from + to) / 2
    return { from, to, count: num(count), withinSd: Math.abs(center - s.mean) <= s.sd }
  })
  let peak: HistogramBin | undefined
  for (const b of bins) if (!peak || b.count > peak.count) peak = b
  return {
    bins,
    binWidth: width,
    min: s.min,
    max: s.max,
    mean: s.mean,
    sd: s.sd,
    q1: s.q1 ?? s.mean,
    median: s.q2 ?? s.mean,
    q3: s.q3 ?? s.mean,
    iterations: iterationsOf(result),
    peak,
  }
}

// ---------------------------------------------------------------------------
// Element shares
// ---------------------------------------------------------------------------

export interface ElementShare {
  element: string
  dps: number
  /** 0–1 of the summed element DPS */
  share: number
}

/** statistics.element_dps: damage by element (reaction damage counts under its element, e.g. Overloaded → Pyro). */
export function elementShares(result: unknown): ElementShare[] {
  const raw = statsOf(result).element_dps ?? {}
  const rows = Object.entries(raw)
    .map(([element, v]) => ({ element, dps: num(v.mean) }))
    .filter((r) => r.dps > 0)
  const total = sum(rows.map((r) => r.dps))
  const order = (e: string) => {
    const i = (ELEMENT_ORDER as readonly string[]).indexOf(e)
    return i < 0 ? 99 : i
  }
  return rows
    .map((r) => ({ ...r, share: total > 0 ? r.dps / total : 0 }))
    .sort((a, b) => b.dps - a.dps || order(a.element) - order(b.element))
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

export interface ReactionCount {
  reaction: string
  label: string
  short: string
  /** per iteration, team total */
  count: number
  /** per character (team order), per iteration */
  byCharacter: { index: number; count: number }[]
  /** index of the character that triggers most of them */
  mainIndex: number
}

/** statistics.source_reactions summed over the team (reactions triggered per iteration), most frequent first. */
export function reactionCounts(result: unknown): ReactionCount[] {
  const per = statsOf(result).source_reactions ?? []
  const map = new Map<string, { index: number; count: number }[]>()
  per.forEach((s, index) => {
    for (const [reaction, count] of Object.entries(sourceMeans(s))) {
      if (count <= 0) continue
      const list = map.get(reaction) ?? []
      list.push({ index, count })
      map.set(reaction, list)
    }
  })
  return [...map.entries()]
    .map(([reaction, byCharacter]) => {
      const count = sum(byCharacter.map((c) => c.count))
      const main = byCharacter.reduce((a, b) => (b.count > a.count ? b : a))
      return {
        reaction,
        label: reactionLabel(reaction),
        short: reactionShort(reaction),
        count,
        byCharacter,
        mainIndex: main.index,
      }
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

// ---------------------------------------------------------------------------
// Per character table
// ---------------------------------------------------------------------------

export interface CharacterRow extends ResultMember {
  dps: StatSummary
  /** 0–1 of team DPS */
  share: number
  /** damage per iteration (DPS × mean duration) */
  damage: number
  /** seconds on field per iteration */
  fieldTimeS: number
  /** 0–1 of the iteration */
  fieldShare: number
  /** actions executed per iteration, by action (swaps listed but not counted in `actions`) */
  actions: number
  actionsBy: Record<string, number>
  /** reactions triggered per iteration */
  reactions: number
  reactionsBy: { reaction: string; short: string; count: number }[]
  /** energy received per iteration (particles, orbs, flat restores; includes energy wasted at full) */
  energy: number
  energyBy: Record<string, number>
  /** seconds per iteration the burst waited for energy */
  energyWaitS: number
  /** mean energy left at the end of an iteration */
  endingEnergy: number
  /** all failed-action time, seconds per iteration */
  failedS: number
}

export interface CharacterTable {
  rows: CharacterRow[]
  total: {
    dps: number
    damage: number
    fieldTimeS: number
    actions: number
    reactions: number
    energy: number
    energyWaitS: number
    failedS: number
  }
  durationS: number
  iterations: number
}

export function characterTable(result: unknown, ctx?: ResultContext): CharacterTable {
  const st = statsOf(result)
  const durationS = durationOf(result)
  const team = overview(st.dps)
  const members = resultMembers(result, ctx)
  const charSum = sum(members.map((m) => num(st.character_dps?.[m.index]?.mean)))
  const shareDenom = charSum > 0 ? charSum : team.mean
  const rows: CharacterRow[] = members.map((m) => {
    const dps = stat(st.character_dps?.[m.index])
    const fieldTimeS = num(st.field_time?.[m.index]?.mean)
    const actionsBy = sourceMeans(st.character_actions?.[m.index])
    const reactionsRaw = sourceMeans(st.source_reactions?.[m.index])
    const reactionsBy = Object.entries(reactionsRaw)
      .filter(([, c]) => c > 0)
      .map(([reaction, count]) => ({ reaction, short: reactionShort(reaction), count }))
      .sort((a, b) => b.count - a.count)
    const energyBy = sourceMeans(st.total_source_energy?.[m.index])
    const f = st.failed_actions?.[m.index]
    const failedS = f ? sum(Object.values(f).map((d) => num(d?.mean))) : 0
    return {
      ...m,
      dps,
      share: shareDenom > 0 ? dps.mean / shareDenom : 0,
      damage: dps.mean * durationS,
      fieldTimeS,
      fieldShare: durationS > 0 ? fieldTimeS / durationS : 0,
      actions: sum(
        Object.entries(actionsBy)
          .filter(([k]) => k !== 'swap')
          .map(([, v]) => v),
      ),
      actionsBy,
      reactions: sum(reactionsBy.map((r) => r.count)),
      reactionsBy,
      energy: sum(Object.values(energyBy)),
      energyBy,
      energyWaitS: num(f?.insufficient_energy?.mean),
      endingEnergy: num(st.end_stats?.[m.index]?.ending_energy?.mean),
      failedS,
    }
  })
  return {
    rows,
    total: {
      dps: team.mean,
      damage: num(st.total_damage?.mean, team.mean * durationS),
      fieldTimeS: sum(rows.map((r) => r.fieldTimeS)),
      actions: sum(rows.map((r) => r.actions)),
      reactions: sum(rows.map((r) => r.reactions)),
      energy: sum(rows.map((r) => r.energy)),
      energyWaitS: sum(rows.map((r) => r.energyWaitS)),
      failedS: sum(rows.map((r) => r.failedS)),
    },
    durationS,
    iterations: iterationsOf(result),
  }
}

// ---------------------------------------------------------------------------
// Damage over time
// ---------------------------------------------------------------------------

export interface DamageBucket {
  index: number
  /** seconds from the start of the iteration */
  fromS: number
  toS: number
  /** mean damage in this bucket (not per second) */
  mean: number
  min: number
  max: number
}

export interface DamageOverTime {
  /** seconds per bucket (0.5 in gcsim) */
  bucketS: number
  buckets: DamageBucket[]
  peak: DamageBucket | undefined
  total: number
}

/** statistics.damage_buckets: mean team damage per bucket (30 frames = 0.5 s by default). */
export function damageOverTime(result: unknown): DamageOverTime {
  const b = statsOf(result).damage_buckets
  const bucketS = num(b?.bucket_size, 30) / 60
  const buckets = (b?.buckets ?? []).map((d, index) => ({
    index,
    fromS: index * bucketS,
    toS: (index + 1) * bucketS,
    mean: num(d.mean),
    min: num(d.min),
    max: num(d.max),
  }))
  // Trailing empty buckets (runs that ended early in damage mode) carry no information.
  while (buckets.length > 0 && buckets[buckets.length - 1]?.mean === 0) buckets.pop()
  let peak: DamageBucket | undefined
  for (const x of buckets) if (!peak || x.mean > peak.mean) peak = x
  return { bucketS, buckets, peak, total: sum(buckets.map((x) => x.mean)) }
}

/** Share (0–1) of the bucketed damage that falls inside the given windows (seconds). */
export function damageShareIn(dot: DamageOverTime, windows: readonly { fromS: number; toS: number }[]): number {
  if (dot.total <= 0) return 0
  let inside = 0
  for (const b of dot.buckets) {
    const mid = (b.fromS + b.toS) / 2
    if (windows.some((w) => mid >= w.fromS && mid < w.toS)) inside += b.mean
  }
  return inside / dot.total
}

// ---------------------------------------------------------------------------
// Targets, end stats
// ---------------------------------------------------------------------------

export interface TargetInfo {
  index: number
  level: number
  /** undefined: infinite HP (duration mode) */
  hp?: number
  resist: Record<string, number>
  position: { x: number; y: number; r: number }
  particles?: { threshold: number; count: number; element: string }
  /** mean DPS on this target */
  dps: number
  /** element → aura uptime % */
  auraUptime: Record<string, number>
}

export function targetInfo(result: unknown): TargetInfo[] {
  const r = asResult(result)
  const st = r.statistics ?? {}
  return (r.target_details ?? []).map((t, index) => {
    const threshold = num(t.particle_drop_threshold)
    const hp = num(t.hp)
    return {
      index,
      level: num(t.level),
      ...(hp > 0 ? { hp } : {}),
      resist: { ...(t.resist ?? {}) },
      position: { x: num(t.position?.x), y: num(t.position?.y), r: num(t.position?.r) },
      ...(threshold > 0
        ? { particles: { threshold, count: num(t.particle_drop_count), element: t.particle_element ?? 'none' } }
        : {}),
      // target keys are 1-based in target_dps
      dps: num(st.target_dps?.[String(index + 1)]?.mean),
      auraUptime: sourceMeans(st.target_aura_uptime?.[index]),
    }
  })
}

export interface EndStat {
  index: number
  endingEnergy: StatSummary
}

export function endStats(result: unknown): EndStat[] {
  return (statsOf(result).end_stats ?? []).map((e, index) => ({ index, endingEnergy: stat(e.ending_energy) }))
}

// ---------------------------------------------------------------------------
// Action counts (all characters)
// ---------------------------------------------------------------------------

export interface ActionCount {
  index: number
  action: string
  /** per iteration */
  count: number
}

export function actionCounts(result: unknown): ActionCount[] {
  const out: ActionCount[] = []
  ;(statsOf(result).character_actions ?? []).forEach((s, index) => {
    for (const [action, count] of Object.entries(sourceMeans(s))) out.push({ index, action, count })
  })
  return out
}
