// Artifact list logic for the Artifacts screen: efficiency, filtering, sorting and
// selection summaries. Pure functions over GO's cached artifacts (no React).
import {
  type ArtifactSetKey,
  type ArtifactSlotKey,
  artifactSetName,
  artifactSlotName,
  characterName,
  type ICachedArtifact,
  type LocationCharacterKey,
  type MainStatKey,
  type SubstatKey,
  statName,
} from '@osim/inventory'
import { allMainStatKeys, artSlotMainKeys } from '@genshin-optimizer/gi/consts'
import { ELEMENT_KEYS, elementColor } from '@osim/ui'
import { matchesSearch } from '../characters/common'

export const SLOT_ORDER: readonly ArtifactSlotKey[] = ['flower', 'plume', 'sands', 'goblet', 'circlet']

export const ALL_SUBSTATS: readonly SubstatKey[] = [
  'critRate_',
  'critDMG_',
  'atk_',
  'enerRech_',
  'eleMas',
  'hp_',
  'def_',
  'atk',
  'hp',
  'def',
]

/**
 * Most rolls a 5★ artifact can get (4 starting lines + 5 upgrades). Efficiency is GO's roll value
 * (sum of value ÷ max roll over the counted substats) divided by this, so 100% = 9 max rolls into
 * counted substats. Like GO it is relative to 5★ rolls, so 4★ artifacts score lower.
 */
export const MAX_ROLLS = 9

export interface EfficiencyPreset {
  id: string
  label: string
  keys: readonly SubstatKey[]
}

/** Which substats count for efficiency. */
export const EFFICIENCY_PRESETS: readonly EfficiencyPreset[] = [
  { id: 'all', label: 'All substats', keys: ALL_SUBSTATS },
  { id: 'crit-atk', label: 'CRIT + ATK%', keys: ['critRate_', 'critDMG_', 'atk_'] },
  { id: 'crit-atk-er', label: 'CRIT + ATK% + ER', keys: ['critRate_', 'critDMG_', 'atk_', 'enerRech_'] },
  { id: 'crit-em', label: 'CRIT + EM', keys: ['critRate_', 'critDMG_', 'eleMas'] },
  { id: 'crit-hp', label: 'CRIT + HP%', keys: ['critRate_', 'critDMG_', 'hp_'] },
  { id: 'crit-def', label: 'CRIT + DEF%', keys: ['critRate_', 'critDMG_', 'def_'] },
  { id: 'em-er', label: 'EM + ER', keys: ['eleMas', 'enerRech_'] },
  { id: 'hp-er', label: 'HP% + ER', keys: ['hp_', 'enerRech_'] },
]

export function efficiencyPreset(id: string): EfficiencyPreset {
  return EFFICIENCY_PRESETS.find((p) => p.id === id) ?? (EFFICIENCY_PRESETS[0] as EfficiencyPreset)
}

/** Roll value in max rolls (GO's current efficiency) over the counted substats. */
export function rollValue(art: Pick<ICachedArtifact, 'substats'>, counted: readonly SubstatKey[] = ALL_SUBSTATS): number {
  let sum = 0
  for (const s of art.substats) if (s.key && counted.includes(s.key)) sum += s.efficiency
  return sum
}

/** Efficiency as a fraction 0–1 (roll value ÷ 9 max rolls). */
export function artifactEfficiency(art: Pick<ICachedArtifact, 'substats'>, counted: readonly SubstatKey[] = ALL_SUBSTATS): number {
  return Math.min(1, Math.max(0, rollValue(art, counted) / MAX_ROLLS))
}

/** Main stats the selected slots can have (all main stats when no slot is selected). */
export function mainStatsForSlots(slots: readonly ArtifactSlotKey[]): MainStatKey[] {
  if (!slots.length) return [...allMainStatKeys]
  const keys = new Set<MainStatKey>()
  for (const s of slots) for (const k of artSlotMainKeys[s]) keys.add(k)
  return allMainStatKeys.filter((k) => keys.has(k))
}

// ---------------------------------------------------------------------------
// Set colors and short names
// ---------------------------------------------------------------------------

/** A stable color per set (element palette by hash) for the small set dots. */
export function setColor(setKey: string): string {
  let h = 0
  for (let i = 0; i < setKey.length; i++) h = (h * 31 + setKey.charCodeAt(i)) >>> 0
  const palette = ELEMENT_KEYS.filter((e) => e !== 'physical')
  return elementColor(palette[h % palette.length])
}

/**
 * Short set name for summaries: short names stay ("Noblesse Oblige"), long ones keep their
 * first word ("Emblem of Severed Fate" → "Emblem"), or two when the first is very short
 * ("A Day Carved From Rising Winds" → "Day Carved").
 */
export function setShortName(setKey: ArtifactSetKey): string {
  const name = artifactSetName(setKey).replace(/^(The|A|An)\s+/i, '')
  if (name.length <= 15) return name
  const words = name.split(/\s+/)
  const first = (words[0] ?? setKey).replace(/['’]s$/, '')
  return first.length <= 4 && words[1] ? `${first} ${words[1]}` : first
}

// ---------------------------------------------------------------------------
// Filter + sort
// ---------------------------------------------------------------------------

export type EquippedFilter = 'all' | 'equipped' | 'unequipped'
export type LockFilter = 'all' | 'locked' | 'unlocked'

export interface ArtifactListFilter {
  search: string
  /** empty = any set */
  sets: ArtifactSetKey[]
  /** empty = any slot */
  slots: ArtifactSlotKey[]
  /** '' = any main stat */
  mainStat: MainStatKey | ''
  /** empty = any rarity */
  rarities: number[]
  levelMin: number
  levelMax: number
  equipped: EquippedFilter
  /** '' = anyone; otherwise only artifacts on this character */
  location: LocationCharacterKey | ''
  lock: LockFilter
  /** artifacts with any of these substats (empty = no filter) */
  substats: SubstatKey[]
  /** 0–1 */
  minEfficiency: number
  /** EFFICIENCY_PRESETS id */
  counted: string
}

export const defaultArtifactListFilter: ArtifactListFilter = {
  search: '',
  sets: [],
  slots: [],
  mainStat: '',
  rarities: [],
  levelMin: 0,
  levelMax: 20,
  equipped: 'all',
  location: '',
  lock: 'all',
  substats: [],
  minEfficiency: 0,
  counted: 'all',
}

/** Number of filter options that differ from the defaults (search not counted). */
export function activeFilterCount(f: ArtifactListFilter): number {
  let n = 0
  if (f.sets.length) n++
  if (f.slots.length) n++
  if (f.mainStat) n++
  if (f.rarities.length) n++
  if (f.levelMin !== 0 || f.levelMax !== 20) n++
  if (f.equipped !== 'all') n++
  if (f.location) n++
  if (f.lock !== 'all') n++
  if (f.substats.length) n++
  if (f.minEfficiency > 0) n++
  return n
}

export type ArtifactSort = 'efficiency' | 'level' | 'rarity' | 'set' | 'slot' | 'newest'

export const ARTIFACT_SORTS: readonly { value: ArtifactSort; label: string }[] = [
  { value: 'efficiency', label: 'substat efficiency' },
  { value: 'level', label: 'level' },
  { value: 'rarity', label: 'rarity' },
  { value: 'set', label: 'set' },
  { value: 'slot', label: 'slot' },
  { value: 'newest', label: 'recently added' },
]

const searchCache = new WeakMap<ICachedArtifact, string>()
/** Lower-case text the search box matches: set, slot, main stat, substats, wearer. */
export function artifactSearchText(art: ICachedArtifact): string {
  let s = searchCache.get(art)
  if (s === undefined) {
    const parts = [
      artifactSetName(art.setKey),
      artifactSlotName(art.slotKey),
      artifactSlotName(art.slotKey, true),
      statName(art.mainStatKey),
      ...art.substats.filter((x) => x.key).map((x) => statName(x.key)),
      art.location ? characterName(art.location) : 'unequipped',
    ]
    s = parts.join(' ').toLowerCase()
    searchCache.set(art, s)
  }
  return s
}

/** GO ids are `artifact_<n>`; higher n = added later. */
export function idNumber(id: string): number {
  const m = /_(\d+)$/.exec(id)
  return m ? Number(m[1]) : 0
}

export function filterArtifactList(
  arts: readonly ICachedArtifact[],
  f: ArtifactListFilter,
): ICachedArtifact[] {
  const counted = efficiencyPreset(f.counted).keys
  const sets = f.sets.length ? new Set<string>(f.sets) : null
  const slots = f.slots.length ? new Set<string>(f.slots) : null
  const rarities = f.rarities.length ? new Set(f.rarities) : null
  const subs = f.substats.length ? new Set<string>(f.substats) : null
  const query = f.search.trim()
  return arts.filter((a) => {
    if (sets && !sets.has(a.setKey)) return false
    if (slots && !slots.has(a.slotKey)) return false
    if (f.mainStat && a.mainStatKey !== f.mainStat) return false
    if (rarities && !rarities.has(a.rarity)) return false
    if (a.level < f.levelMin || a.level > f.levelMax) return false
    if (f.equipped === 'equipped' && !a.location) return false
    if (f.equipped === 'unequipped' && a.location) return false
    if (f.location && a.location !== f.location) return false
    if (f.lock === 'locked' && !a.lock) return false
    if (f.lock === 'unlocked' && a.lock) return false
    if (subs && !a.substats.some((s) => s.key && subs.has(s.key)) && !a.unactivatedSubstats?.some((s) => s.key && subs.has(s.key)))
      return false
    if (f.minEfficiency > 0 && artifactEfficiency(a, counted) + 1e-9 < f.minEfficiency) return false
    if (query && !matchesSearch(artifactSearchText(a), query)) return false
    return true
  })
}

/** Sorts in place and returns the array. */
export function sortArtifactList(arts: ICachedArtifact[], sort: ArtifactSort, countedId = 'all'): ICachedArtifact[] {
  const counted = efficiencyPreset(countedId).keys
  const eff = new Map<ICachedArtifact, number>()
  const e = (a: ICachedArtifact) => {
    let v = eff.get(a)
    if (v === undefined) {
      v = rollValue(a, counted)
      eff.set(a, v)
    }
    return v
  }
  const slotIdx = (a: ICachedArtifact) => SLOT_ORDER.indexOf(a.slotKey)
  const byId = (a: ICachedArtifact, b: ICachedArtifact) => idNumber(b.id) - idNumber(a.id)
  const cmp: Record<ArtifactSort, (a: ICachedArtifact, b: ICachedArtifact) => number> = {
    efficiency: (a, b) => e(b) - e(a) || b.level - a.level || byId(a, b),
    level: (a, b) => b.level - a.level || b.rarity - a.rarity || e(b) - e(a) || byId(a, b),
    rarity: (a, b) => b.rarity - a.rarity || b.level - a.level || e(b) - e(a) || byId(a, b),
    set: (a, b) =>
      artifactSetName(a.setKey).localeCompare(artifactSetName(b.setKey), 'en') || slotIdx(a) - slotIdx(b) || e(b) - e(a) || byId(a, b),
    slot: (a, b) => slotIdx(a) - slotIdx(b) || e(b) - e(a) || byId(a, b),
    newest: byId,
  }
  return arts.sort(cmp[sort])
}

/** Artifacts per set (for the set list counts), most first. */
export function setCounts(arts: readonly ICachedArtifact[]): { setKey: ArtifactSetKey; count: number }[] {
  const m = new Map<ArtifactSetKey, number>()
  for (const a of arts) m.set(a.setKey, (m.get(a.setKey) ?? 0) + 1)
  return [...m.entries()]
    .map(([setKey, count]) => ({ setKey, count }))
    .sort((a, b) => b.count - a.count || artifactSetName(a.setKey).localeCompare(artifactSetName(b.setKey), 'en'))
}

/** "2 unequipped · 1 on Xiangling" / "3 on 2 characters" */
export function selectionSummary(arts: readonly Pick<ICachedArtifact, 'location' | 'lock'>[]): string {
  const unequipped = arts.filter((a) => !a.location).length
  const owners = new Map<string, number>()
  for (const a of arts) if (a.location) owners.set(a.location, (owners.get(a.location) ?? 0) + 1)
  const parts: string[] = []
  if (unequipped) parts.push(`${unequipped} unequipped`)
  if (owners.size === 1) {
    const [[loc, n]] = [...owners.entries()] as [[LocationCharacterKey, number]]
    parts.push(`${n} on ${characterName(loc)}`)
  } else if (owners.size > 1) {
    const n = arts.length - unequipped
    parts.push(`${n} on ${owners.size} characters`)
  }
  const locked = arts.filter((a) => a.lock).length
  if (locked) parts.push(`${locked} locked`)
  return parts.join(' · ')
}
