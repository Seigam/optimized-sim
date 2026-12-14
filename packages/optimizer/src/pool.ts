// Candidate pool: per-slot artifact lists from the inventory with the optimizer's
// filters (main stats, locks, other characters' pieces, level), and the solver's
// set groups (which pieces each group may use).
import { allArtifactSlotKeys, type ArtifactSlotKey, type CharacterKey, charKeyToLocCharKey } from '@genshin-optimizer/gi/consts'
import type { ICachedArtifact } from '@genshin-optimizer/gi/db'
import type { SetCombo } from '@osim/core'
import { type SetGroup, setFilterGroups, slotChoiceAllows } from './sets'

export type ArtifactPool = Record<ArtifactSlotKey, ICachedArtifact[]>

export interface PoolOptions {
  /** the character being optimized (its own pieces are always allowed) */
  charKey: CharacterKey
  /** allowed main stats per slot; an empty list allows any */
  mainStats: { sands: readonly string[]; goblet: readonly string[]; circlet: readonly string[] }
  /** skip locked pieces (the character's own pieces stay) */
  excludeLocked: boolean
  /** allow pieces equipped on other characters */
  useOthersArtifacts: boolean
  /** lowest artifact level (default 0) */
  minLevel?: number
  /** artifact ids never used (e.g. a user's exclusion list) */
  exclude?: ReadonlySet<string>
}

export type PoolExclusion = 'mainStat' | 'level' | 'locked' | 'otherCharacter' | 'excluded'

/** Why an artifact is not in the pool (undefined = it is). */
export function poolExclusion(art: ICachedArtifact, opts: PoolOptions): PoolExclusion | undefined {
  if (opts.exclude?.has(art.id)) return 'excluded'
  const allowed =
    art.slotKey === 'sands' ? opts.mainStats.sands : art.slotKey === 'goblet' ? opts.mainStats.goblet : art.slotKey === 'circlet' ? opts.mainStats.circlet : undefined
  if (allowed?.length && !allowed.includes(art.mainStatKey)) return 'mainStat'
  if (art.level < (opts.minLevel ?? 0)) return 'level'
  const own = art.location === charKeyToLocCharKey(opts.charKey)
  if (own) return undefined
  if (art.location && !opts.useOthersArtifacts) return 'otherCharacter'
  if (opts.excludeLocked && art.lock) return 'locked'
  return undefined
}

/** Per-slot artifact lists after the filters (inventory order). */
export function buildPool(artifacts: readonly ICachedArtifact[], opts: PoolOptions): ArtifactPool {
  const pool = emptyPool()
  for (const art of artifacts) if (!poolExclusion(art, opts)) pool[art.slotKey].push(art)
  return pool
}

export function emptyPool(): ArtifactPool {
  const pool = {} as ArtifactPool
  for (const s of allArtifactSlotKeys) pool[s] = []
  return pool
}

export function poolSize(pool: ArtifactPool): number {
  return allArtifactSlotKeys.reduce((n, s) => n + pool[s].length, 0)
}

/** A set group resolved to artifacts: per slot the pieces it may use. */
export interface PoolGroup {
  group: SetGroup
  bySlot: ArtifactPool
  /** number of builds in the group */
  count: number
}

/**
 * Splits the pool by the set combos into disjoint groups of builds (empty
 * groups dropped). The union of the groups is exactly the set of builds that
 * match any combo.
 */
export function poolGroups(pool: ArtifactPool, combos: readonly SetCombo[]): PoolGroup[] {
  const { named, groups } = setFilterGroups(combos)
  const out: PoolGroup[] = []
  for (const group of groups) {
    const bySlot = emptyPool()
    let count = 1
    for (const slot of allArtifactSlotKeys) {
      const choice = group[slot]
      bySlot[slot] = pool[slot].filter((a) => slotChoiceAllows(choice, a.setKey, named))
      count *= bySlot[slot].length
    }
    if (count > 0) out.push({ group, bySlot, count })
  }
  return out
}

/** Number of builds in the pool that match the combos. */
export function countCombinations(pool: ArtifactPool, combos: readonly SetCombo[]): number {
  return poolGroups(pool, combos).reduce((n, g) => n + g.count, 0)
}
