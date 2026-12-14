// Artifact helpers on top of GO: filtering/sorting (GO's own filter and sort
// configs), substat roll counts and roll value (GO's cachedArtifact /
// getArtifactEfficiency), and validation for the editor.
import { filterFunction, sortFunction } from '@genshin-optimizer/common/util'
import { allSubstatKeys, type SubstatKey } from '@genshin-optimizer/gi/consts'
import { cachedArtifact, type ICachedArtifact, validateArtifact } from '@genshin-optimizer/gi/db'
import { type ArtifactSortKey, type FilterOption, type IArtifact, initialFilterOption } from '@genshin-optimizer/gi/schema'
import { artifactFilterConfigs, artifactSortConfigs, artifactSortMap, getArtifactEfficiency } from '@genshin-optimizer/gi/util'

/**
 * Artifact list filter. Any subset of GO's artifact filter options (sets,
 * rarity, levelLow/levelHigh, slotKeys, mainStatKeys, substats, locations,
 * showEquipped/showInventory, locked, rvLow/rvHigh, lines) plus sorting.
 * Omitted options do not filter.
 */
export interface ArtifactFilter extends Partial<Omit<FilterOption, 'excluded'>> {
  sortBy?: ArtifactSortKey
  /** default false (= highest first, like GO) */
  ascending?: boolean
  /** substats that count for roll value (efficiency sort/filter); default all */
  rvSubstats?: SubstatKey[]
}

/** Applies `filter` to `artifacts` (new array; input untouched). */
export function filterArtifacts(artifacts: readonly ICachedArtifact[], filter: ArtifactFilter = {}): ICachedArtifact[] {
  const { sortBy, ascending = false, rvSubstats, ...rest } = filter
  const effFilterSet = new Set<SubstatKey>(rvSubstats?.length ? rvSubstats : allSubstatKeys)
  const options: Partial<FilterOption> = {}
  // Only pass options that were given, so the defaults never hide anything.
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) (options as Record<string, unknown>)[k] = v
  // GO's `locations` filter only applies when showEquipped is false.
  if (options.locations?.length && options.showEquipped === undefined) options.showEquipped = false
  // GO's `locked` filter needs both entries to keep everything.
  const fn = filterFunction(options, artifactFilterConfigs({ effFilterSet }))
  let out = artifacts.filter(fn)
  if (sortBy) {
    const keys = artifactSortMap[sortBy] ?? [sortBy]
    const configs = artifactSortConfigs(effFilterSet)
    // Efficiency sorts recompute roll data per comparison; precompute once.
    if (sortBy === 'efficiency' || sortBy === 'mefficiency') {
      const eff = new Map(out.map((a) => [a, getArtifactEfficiency(a, effFilterSet)]))
      const pick = sortBy === 'efficiency' ? 'currentEfficiency' : 'maxEfficiency'
      out = out.sort((a, b) => (ascending ? 1 : -1) * ((eff.get(a)?.[pick] ?? 0) - (eff.get(b)?.[pick] ?? 0)))
    } else out = out.sort(sortFunction(keys, ascending, configs))
  }
  return out
}

/** GO's default filter (everything shown). */
export function defaultArtifactFilter(): FilterOption {
  return initialFilterOption()
}

export interface SubstatInfo {
  key: SubstatKey
  /** value as stored (GO units: percent stats as percent numbers) */
  value: number
  /** number of rolls (1 = initial value only) */
  rolls: number
  /** each roll's value */
  rollValues: readonly number[]
  /** value ÷ the highest possible 5★ roll of this stat (GO "efficiency"; 1.0 = one max roll) */
  efficiency: number
  /** shown dimmed: the 4th line of an artifact below +4 */
  unactivated: boolean
}

/** Substat lines with roll counts (from GO's roll decomposition). */
export function artifactSubstats(art: ICachedArtifact): SubstatInfo[] {
  const out: SubstatInfo[] = []
  for (const s of art.substats) {
    if (!s.key) continue
    out.push({ key: s.key, value: s.value, rolls: s.rolls.length, rollValues: s.rolls, efficiency: s.efficiency, unactivated: false })
  }
  for (const s of art.unactivatedSubstats ?? []) {
    if (!s.key) continue
    out.push({ key: s.key, value: s.value, rolls: s.rolls.length, rollValues: s.rolls, efficiency: s.efficiency, unactivated: true })
  }
  return out
}

/**
 * Roll value (GO's artifact efficiency): sum over the counted substats of
 * value ÷ max roll, as a percentage (e.g. 650 = 6.5 max rolls). `max` assumes
 * every remaining upgrade lands in a counted substat with a max roll.
 */
export function artifactRollValue(
  art: IArtifact,
  substats: readonly SubstatKey[] = allSubstatKeys
): { current: number; max: number } {
  const { currentEfficiency, maxEfficiency } = getArtifactEfficiency(art, new Set(substats))
  return { current: currentEfficiency * 100, max: maxEfficiency * 100 }
}

export type ArtifactCheck =
  | { ok: true; artifact: IArtifact; warnings: string[] }
  | { ok: false; errors: string[] }

/**
 * Validates editor input with GO's rules. `ok: false` when GO would reject
 * the artifact; `warnings` are GO's roll-consistency messages (e.g. "should
 * have at least 7 rolls") that GO shows but still accepts.
 */
export function checkArtifact(raw: unknown): ArtifactCheck {
  const artifact = validateArtifact(raw)
  if (!artifact) return { ok: false, errors: ['Not a valid artifact (set, slot, rarity, level or main stat)'] }
  const { errors } = cachedArtifact(artifact, '')
  return { ok: true, artifact, warnings: errors }
}
