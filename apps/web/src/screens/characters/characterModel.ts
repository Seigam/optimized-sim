// Character list logic (EN-Characters): entries for owned and Workshop characters,
// filtering, sorting, best team per character, key stats and set summaries. Pure.
import type { CustomCharacter, MemberKey, Run, Team } from '@osim/core'
import {
  type ArtifactSetKey,
  type CharacterKey,
  type CharacterStats,
  characterElement,
  characterName,
  characterRarity,
  characterWeaponType,
  type ElementKey,
  type ICachedArtifact,
  type ICachedCharacter,
  type WeaponTypeKey,
} from '@osim/inventory'
import { setShortName } from '../artifacts/artifactModel'
import { matchesSearch } from './common'

export const ELEMENT_ORDER: readonly ElementKey[] = ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro']
export const WEAPON_ORDER: readonly WeaponTypeKey[] = ['sword', 'claymore', 'polearm', 'catalyst', 'bow']

export type CharacterEntry =
  | {
      kind: 'owned'
      member: MemberKey
      key: CharacterKey
      name: string
      element: ElementKey
      weaponType: WeaponTypeKey
      rarity: number
      char: ICachedCharacter
    }
  | {
      kind: 'custom'
      member: MemberKey
      id: string
      name: string
      element: ElementKey
      weaponType: WeaponTypeKey
      rarity: number
      item: CustomCharacter
    }

export function ownedEntry(char: ICachedCharacter): CharacterEntry {
  return {
    kind: 'owned',
    member: char.key,
    key: char.key,
    name: characterName(char.key),
    element: characterElement(char.key),
    weaponType: characterWeaponType(char.key),
    rarity: characterRarity(char.key),
    char,
  }
}

export function customEntry(item: CustomCharacter): CharacterEntry {
  return {
    kind: 'custom',
    member: `custom:${item.id}`,
    id: item.id,
    name: item.name || 'Unnamed character',
    element: item.base.element,
    weaponType: item.base.weapon,
    rarity: item.base.rarity,
    item,
  }
}

// ---------------------------------------------------------------------------
// Teams and runs
// ---------------------------------------------------------------------------

export interface TeamWithRun {
  team: Team
  /** newest manual/compare run, if any */
  latest: Pick<Run, 'summary' | 'createdAt'> | undefined
}

export interface BestTeam {
  teamId: string
  teamName: string
  /** team DPS of the latest run; null = not simulated yet */
  dps: number | null
}

/**
 * Per member, the team with the highest latest team DPS. Members only in teams without a run
 * get their first team with `dps: null`.
 */
export function bestTeams(teams: readonly TeamWithRun[]): Map<MemberKey, BestTeam> {
  const out = new Map<MemberKey, BestTeam>()
  for (const { team, latest } of teams) {
    const dps = latest ? latest.summary.teamDps.mean : null
    for (const m of team.members) {
      const cur = out.get(m)
      if (!cur || (dps !== null && (cur.dps === null || dps > cur.dps))) out.set(m, { teamId: team.id, teamName: team.name, dps })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Filter + sort
// ---------------------------------------------------------------------------

export interface CharacterListFilter {
  search: string
  element: ElementKey | 'all'
  weapon: WeaponTypeKey | 'all'
  /** selected rarities; empty = all */
  rarities: number[]
  onlyInTeam: boolean
}

export const defaultCharacterFilter: CharacterListFilter = {
  search: '',
  element: 'all',
  weapon: 'all',
  rarities: [5, 4],
  onlyInTeam: false,
}

export type CharacterSort = 'dps' | 'level' | 'name' | 'rarity' | 'element' | 'constellation'

export const CHARACTER_SORTS: readonly { value: CharacterSort; label: string }[] = [
  { value: 'dps', label: 'best team DPS' },
  { value: 'level', label: 'level' },
  { value: 'name', label: 'name' },
  { value: 'rarity', label: 'rarity' },
  { value: 'element', label: 'element' },
  { value: 'constellation', label: 'constellation' },
]

export function filterCharacters(
  entries: readonly CharacterEntry[],
  f: CharacterListFilter,
  best: ReadonlyMap<MemberKey, BestTeam>,
): CharacterEntry[] {
  const rar = f.rarities.length ? new Set(f.rarities) : null
  return entries.filter((e) => {
    if (f.element !== 'all' && e.element !== f.element) return false
    if (f.weapon !== 'all' && e.weaponType !== f.weapon) return false
    if (rar && !rar.has(e.rarity)) return false
    if (f.onlyInTeam && !best.has(e.member)) return false
    if (f.search.trim() && !matchesSearch(`${e.name} ${e.element} ${e.weaponType}`.toLowerCase(), f.search)) return false
    return true
  })
}

function level(e: CharacterEntry): number {
  return e.kind === 'owned' ? e.char.level : 90
}
function cons(e: CharacterEntry): number {
  return e.kind === 'owned' ? e.char.constellation : 0
}

/** Sorts in place and returns the array. Ties: level, rarity, name. */
export function sortCharacters(entries: CharacterEntry[], sort: CharacterSort, best: ReadonlyMap<MemberKey, BestTeam>): CharacterEntry[] {
  const byName = (a: CharacterEntry, b: CharacterEntry) => a.name.localeCompare(b.name, 'en')
  const tie = (a: CharacterEntry, b: CharacterEntry) => level(b) - level(a) || b.rarity - a.rarity || byName(a, b)
  const dps = (e: CharacterEntry) => {
    const t = best.get(e.member)
    if (!t) return -2
    return t.dps ?? -1
  }
  const cmp: Record<CharacterSort, (a: CharacterEntry, b: CharacterEntry) => number> = {
    dps: (a, b) => dps(b) - dps(a) || tie(a, b),
    level: tie,
    name: byName,
    rarity: (a, b) => b.rarity - a.rarity || tie(a, b),
    element: (a, b) => ELEMENT_ORDER.indexOf(a.element) - ELEMENT_ORDER.indexOf(b.element) || tie(a, b),
    constellation: (a, b) => cons(b) - cons(a) || tie(a, b),
  }
  return entries.sort(cmp[sort])
}

// ---------------------------------------------------------------------------
// Card content
// ---------------------------------------------------------------------------

export interface KeyStat {
  key: string
  label: string
}

const LABEL: Record<string, string> = {
  hp: 'HP',
  atk: 'ATK',
  def: 'DEF',
  eleMas: 'EM',
  enerRech_: 'ER',
  critRate_: 'CR',
  critDMG_: 'CD',
  heal_: 'Heal',
}

/**
 * The three stats a character card shows, picked from the build: crit builds show CR / CD and
 * ER or EM, EM builds EM first, healers HP / ER / Heal, otherwise the highest scaling stat.
 */
export function keyStats(s: CharacterStats): KeyStat[] {
  const v = (k: string) => s[k] ?? 0
  const pick = (...keys: string[]): KeyStat[] => keys.map((key) => ({ key, label: LABEL[key] ?? key }))
  const crit = v('critRate_') >= 40 && v('critDMG_') >= 100
  if (v('eleMas') >= 500) return crit ? pick('eleMas', 'critRate_', 'critDMG_') : pick('eleMas', 'enerRech_', 'critRate_')
  if (crit) return pick('critRate_', 'critDMG_', v('eleMas') >= 250 ? 'eleMas' : 'enerRech_')
  if (v('heal_') >= 15) return pick('hp', 'enerRech_', 'heal_')
  if (v('def') >= 1800) return pick('def', 'critRate_', 'enerRech_')
  if (v('hp') >= 30000) return pick('hp', 'enerRech_', 'critRate_')
  return pick('atk', 'enerRech_', 'critRate_')
}

/** "Emblem ×4", "Gladiator 2 + Emblem 2", "Rainbow", "No artifacts". */
export function setSummary(arts: readonly (Pick<ICachedArtifact, 'setKey'> | undefined)[]): string {
  const counts = new Map<ArtifactSetKey, number>()
  let n = 0
  for (const a of arts) {
    if (!a) continue
    n++
    counts.set(a.setKey, (counts.get(a.setKey) ?? 0) + 1)
  }
  if (n === 0) return 'No artifacts'
  const sets = [...counts.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1])
  if (sets.length === 0) return 'Rainbow'
  const [first, second] = sets
  if (first && first[1] >= 4) return `${setShortName(first[0])} ×${first[1]}`
  if (first && second) return `${setShortName(first[0])} 2 + ${setShortName(second[0])} 2`
  return first ? `${setShortName(first[0])} ×${first[1]}` : 'Rainbow'
}
