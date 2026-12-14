// Simulation stage: every candidate is run through the engine with the same
// seed per round (common random numbers), in successive-halving rounds; mean ±
// sd are pooled over the rounds a candidate ran in. A reference build (the
// current one) runs in every round and is never eliminated.
import type { CustomContentJson, SimEngine } from '@osim/core'
import { addBatch, emptyPooled, type HalvingRound, type Pooled, pooledSd, rankEntries, survivorsCount, topKeys } from './halving'
import { isAbortError } from './solve'

export interface SimConfig {
  text: string
  customContent: CustomContentJson
}

/** DPS figures read from one result. */
export interface SimMetrics {
  /** the figure being maximized */
  goal: { mean: number; sd: number }
  team?: { mean: number; sd: number }
  character?: { mean: number; sd: number }
  /** gcsim key → mean DPS of every character in the result */
  members?: Record<string, number>
  /** mean seconds the optimized character's actions waited for energy (gcsim failed_actions) */
  energyWaitS?: number
}

export interface SimEntry {
  key: string
  pooled: Pooled
  team: Pooled
  character: Pooled
  /** last round this entry ran in (0-based); -1 before its first result */
  round: number
  members?: Record<string, number>
  energyWaitS?: number
  error?: string
}

export interface SimStageProgress {
  round: number
  rounds: number
  /** runs finished / runs planned in this round */
  done: number
  total: number
  /** iterations finished over all rounds so far */
  iterations: number
}

export interface SimStageArgs {
  engine: SimEngine
  candidates: readonly { key: string; config: () => SimConfig }[]
  /** simulated in every round, never eliminated, not ranked (the current build) */
  reference?: { key: string; config: () => SimConfig }
  rounds: readonly HalvingRound[]
  /** numeric seed base; round r uses seedBase + r (same seed for every candidate) */
  seedBase: number
  metrics: (result: unknown) => SimMetrics
  /** runs in flight (the engine queues them across its workers) */
  concurrency?: number
  signal?: AbortSignal
  onProgress?: (p: SimStageProgress) => void
  /** after every finished run: entries ranked so far (live interim ranking) */
  onUpdate?: (ranking: SimEntry[], reference: SimEntry | undefined) => void
}

export interface SimStageResult {
  ranking: SimEntry[]
  reference: SimEntry | undefined
  /** iterations run in total */
  iterations: number
}

export function roundSeed(seedBase: number, round: number): string {
  return String(Math.trunc(seedBase) + round * 1_000_003)
}

/** A random 31-bit seed base. */
export function newSeedBase(): number {
  return 1 + Math.floor(Math.random() * 0x7ffffff0)
}

function abortError(): Error {
  const e = new Error('Cancelled')
  e.name = 'AbortError'
  return e
}

/** Runs `fn` over `items` with at most `limit` in flight; the first error stops new work and is rethrown. */
async function pool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let next = 0
  let failed = false
  let failure: unknown
  const workers = [...Array(Math.max(1, Math.min(limit, items.length)))].map(async () => {
    while (next < items.length && !failed) {
      if (signal?.aborted) {
        failed = true
        failure ??= abortError()
        return
      }
      const item = items[next++]!
      try {
        await fn(item)
      } catch (e) {
        failed = true
        failure ??= e
      }
    }
  })
  await Promise.all(workers)
  if (failed) throw failure
}

export async function runSimulationStage(args: SimStageArgs): Promise<SimStageResult> {
  const { engine, rounds, signal } = args
  const entries = new Map<string, SimEntry>()
  const mk = (key: string): SimEntry => ({ key, pooled: emptyPooled(), team: emptyPooled(), character: emptyPooled(), round: -1 })
  for (const c of args.candidates) entries.set(c.key, mk(c.key))
  const ref = args.reference ? mk(args.reference.key) : undefined
  const configs = new Map<string, () => SimConfig>(args.candidates.map((c) => [c.key, c.config]))
  if (args.reference) configs.set(args.reference.key, args.reference.config)

  let field = args.candidates.map((c) => c.key)
  let iterations = 0
  const ranking = () => rankEntries([...entries.values()].filter((e) => e.round >= 0 && !e.error))

  for (let r = 0; r < rounds.length; r++) {
    if (signal?.aborted) throw abortError()
    const round = rounds[r]!
    const seed = roundSeed(args.seedBase, r)
    const keys = ref ? [ref.key, ...field] : field
    let done = 0
    args.onProgress?.({ round: r, rounds: rounds.length, done, total: keys.length, iterations })
    await pool(
      keys,
      args.concurrency ?? 4,
      async (key) => {
        const entry = key === ref?.key ? ref : entries.get(key)!
        try {
          const cfg = configs.get(key)!()
          const out = await engine.run(cfg.text, {
            customContent: cfg.customContent,
            iterations: round.iterations,
            seed,
            priority: 'optimizer',
            ...(signal ? { signal } : {}),
          })
          const m = args.metrics(out.result)
          const n = out.iterations || round.iterations
          entry.pooled = addBatch(entry.pooled, n, m.goal.mean, m.goal.sd)
          if (m.team) entry.team = addBatch(entry.team, n, m.team.mean, m.team.sd)
          if (m.character) entry.character = addBatch(entry.character, n, m.character.mean, m.character.sd)
          if (m.members) entry.members = m.members
          if (m.energyWaitS !== undefined) entry.energyWaitS = m.energyWaitS
          entry.round = r
          iterations += n
        } catch (e) {
          if (isAbortError(e) || signal?.aborted) throw isAbortError(e) ? e : abortError()
          entry.error = e instanceof Error ? e.message : String(e)
          // a reference that cannot run is fatal; a candidate that cannot run drops out
          if (entry === ref) throw e
        }
        done++
        args.onUpdate?.(ranking(), ref)
        args.onProgress?.({ round: r, rounds: rounds.length, done, total: keys.length, iterations })
      },
      signal
    )
    const alive = field.filter((k) => !entries.get(k)!.error)
    if (!alive.length) throw new Error(firstError(entries) ?? 'Every candidate failed to simulate')
    field = topKeys(entries, alive, survivorsCount(alive.length, round.keep))
  }
  return { ranking: ranking(), reference: ref, iterations }
}

function firstError(entries: Map<string, SimEntry>): string | undefined {
  for (const e of entries.values()) if (e.error) return e.error
  return undefined
}

/** mean ± sd of a pooled figure (undefined before any result). */
export function pooledStat(p: Pooled): { mean: number; sd: number } | undefined {
  return p.n ? { mean: p.mean, sd: pooledSd(p) } : undefined
}

// ---------- reading gcsim results ----------

type Stat = { mean?: number; sd?: number }
interface ResultShape {
  character_details?: { name?: string }[]
  statistics?: {
    dps?: Stat
    character_dps?: Stat[]
    failed_actions?: { insufficient_energy?: Stat }[]
  }
}

const canon = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Team / character DPS from a gcsim SimulationResult. The optimized character
 * is found by its config key (GeneratedConfig.gcsimKeys; exact, canonical or
 * prefix match, e.g. `raiden` vs `raidenshogun`), else by its slot index
 * (characters appear in config = team order). `members` maps every result
 * character to its mean DPS under `keyOf(name, index)` (default: the result name).
 */
export function readSimMetrics(
  result: unknown,
  goal: 'team_dps' | 'character_dps',
  who: { gcsimKey?: string | undefined; index?: number | undefined; keyOf?: ((name: string, index: number) => string) | undefined } = {}
): SimMetrics {
  const r = (result ?? {}) as ResultShape
  const st = r.statistics ?? {}
  const team = { mean: st.dps?.mean ?? 0, sd: st.dps?.sd ?? 0 }
  const names = (r.character_details ?? []).map((c) => c.name ?? '')
  const members: Record<string, number> = {}
  names.forEach((n, i) => {
    members[who.keyOf ? who.keyOf(n, i) : n] = st.character_dps?.[i]?.mean ?? 0
  })
  let idx = -1
  if (who.gcsimKey) {
    const k = canon(who.gcsimKey)
    idx = names.indexOf(who.gcsimKey)
    if (idx < 0) idx = names.findIndex((n) => canon(n) === k)
    if (idx < 0 && k.length >= 4) idx = names.findIndex((n) => canon(n).startsWith(k) || k.startsWith(canon(n)))
  }
  if (idx < 0 && who.index !== undefined && who.index >= 0 && who.index < names.length) idx = who.index
  const cs = idx >= 0 ? st.character_dps?.[idx] : undefined
  const character = cs ? { mean: cs.mean ?? 0, sd: cs.sd ?? 0 } : undefined
  if (goal === 'character_dps' && !character) throw new Error(`The result has no DPS for "${who.gcsimKey ?? '?'}"`)
  const out: SimMetrics = { goal: goal === 'character_dps' ? character! : team, team, members }
  if (character) out.character = character
  const wait = idx >= 0 ? st.failed_actions?.[idx]?.insufficient_energy?.mean : undefined
  if (wait !== undefined) out.energyWaitS = wait
  return out
}
