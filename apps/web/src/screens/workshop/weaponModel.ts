// Pure helpers of the Workshop beta weapon screen: form → item changes (weapon type, secondary stat, GO stand-in, a GO
// weapon's Lv 90 stats), passive values by refinement ("fill R2–R5 from R1"), option lists, and the config one wielder
// gets (the reserved generic weapon line, the passive as osim_buff lines, the registerCustomContent JSON).
import type { WeaponKey, WeaponTypeKey } from '@genshin-optimizer/gi/consts'
import type { CustomWeapon, MemberKey, Team, WeaponPassiveEffect, WeaponPassiveStat, WorkshopItem } from '@osim/core'
import {
  type CharacterKey,
  characterName,
  characterWeaponType,
  isTravelerKey,
  weaponStats,
  weaponType,
} from '@osim/inventory'
import { betaWeaponSetupLines } from '@osim/config-gen'
import {
  expandWeaponPassive,
  fmtNum,
  isPercentKey,
  memberWeaponType,
  membersUsingWeapon,
  osimBuffLine,
  type Refinement,
  refinementValues,
  setWearer,
  statLabel,
  weaponToEngine,
  workshopCustomContent,
} from '@osim/workshop'

const round = (n: number, digits: number) => {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

/** Weapon type of a GO weapon key, undefined for unknown keys. */
export function safeWeaponType(key: string): WeaponTypeKey | undefined {
  try {
    return weaponType(key as WeaponKey)
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// weapon card
// ---------------------------------------------------------------------------

/** Another weapon type; a GO weapon it stands in for that has another type is cleared. */
export function withWeaponType(w: CustomWeapon, type: WeaponTypeKey): CustomWeapon {
  if (w.weaponType === type) return w
  const { goWeaponKey, ...rest } = w
  return goWeaponKey !== undefined && safeWeaponType(goWeaponKey) === type
    ? { ...rest, weaponType: type, goWeaponKey }
    : { ...rest, weaponType: type }
}

/** Sets or clears (null) the GO weapon it stands in for. */
export function withGoWeapon(w: CustomWeapon, key: string | null): CustomWeapon {
  const { goWeaponKey: _g, ...rest } = w
  return key === null ? rest : { ...rest, goWeaponKey: key }
}

/**
 * The game's ratio between weapon secondary stats of the same rarity and level (they share one growth curve), as the
 * Lv 1 values of a 608-ATK 5★: ATK% 10.8 = HP% 10.8, DEF% 13.5, ER 12, EM 43.2, CRIT Rate 7.2, CRIT DMG 14.4, Physical DMG 13.5.
 */
const SUBSTAT_WEIGHT: Readonly<Record<string, number>> = {
  atk_: 10.8,
  hp_: 10.8,
  def_: 13.5,
  enerRech_: 12,
  eleMas: 43.2,
  critRate_: 7.2,
  critDMG_: 14.4,
  physical_dmg_: 13.5,
}

/** A typical Lv 90 ATK% secondary stat by rarity (608-ATK 5★ 49.6%, 510-ATK 4★ 41.3%, 401-ATK 3★ 35.2%). */
const TYPICAL_ATK_PCT: Readonly<Record<CustomWeapon['rarity'], number>> = { 5: 49.6, 4: 41.3, 3: 35.2 }

/** A secondary stat's value carried over to another key in the game's ratio (CRIT Rate 33.1% → CRIT DMG 66.2%). */
export function convertSubstatValue(from: { key: string; value: number }, toKey: string): number {
  const a = SUBSTAT_WEIGHT[from.key]
  const b = SUBSTAT_WEIGHT[toKey]
  if (a === undefined || b === undefined) return from.value
  return round((from.value * b) / a, 1)
}

/** A typical Lv 90 value of a secondary stat for a weapon of `rarity`. */
export function typicalSubstatValue(key: string, rarity: CustomWeapon['rarity']): number {
  return convertSubstatValue({ key: 'atk_', value: TYPICAL_ATK_PCT[rarity] }, key)
}

/**
 * Another secondary stat (null = none). The value is carried over in the game's ratio, or starts at a typical value
 * for the rarity when there was none.
 */
export function withSubstatKey(w: CustomWeapon, key: string | null): CustomWeapon {
  if (key === null) return w.substat === null ? w : { ...w, substat: null }
  if (w.substat?.key === key) return w
  const value = w.substat ? convertSubstatValue(w.substat, key) : typicalSubstatValue(key, w.rarity)
  return { ...w, substat: { key, value } }
}

export function withSubstatValue(w: CustomWeapon, value: number): CustomWeapon {
  return w.substat ? { ...w, substat: { key: w.substat.key, value } } : w
}

export interface Lv90Stats {
  baseAtk: number
  substat: { key: string; value: number } | null
}

/** A GO weapon's Lv 90 (A6) base ATK and secondary stat, GO units rounded to 2 decimals; undefined for unknown keys. */
export function goWeaponLv90(key: string): Lv90Stats | undefined {
  try {
    const s = weaponStats({ key: key as WeaponKey, level: 90, ascension: 6, refinement: 1 })
    // GO computes 0 base ATK for keys it does not know
    if (!(s.main.value > 0)) return undefined
    return { baseAtk: round(s.main.value, 2), substat: s.sub ? { key: s.sub.key, value: round(s.sub.value, 2) } : null }
  } catch {
    return undefined
  }
}

export function withLv90Stats(w: CustomWeapon, s: Lv90Stats): CustomWeapon {
  return { ...w, baseAtk: s.baseAtk, substat: s.substat ? { ...s.substat } : null }
}

export function hasLv90Stats(w: Pick<CustomWeapon, 'baseAtk' | 'substat'>, s: Lv90Stats): boolean {
  return (
    w.baseAtk === s.baseAtk &&
    (w.substat === null
      ? s.substat === null
      : s.substat !== null && w.substat.key === s.substat.key && w.substat.value === s.substat.value)
  )
}

/** "Lv 90 base ATK 608, CRIT Rate 33.1%" */
export function lv90StatsText(w: Pick<CustomWeapon, 'baseAtk' | 'substat'>): string {
  const sub = w.substat
    ? `, ${statLabel(w.substat.key)} ${fmtNum(w.substat.value)}${isPercentKey(w.substat.key) ? '%' : ''}`
    : ''
  return `Lv 90 base ATK ${fmtNum(w.baseAtk)}${sub}`
}

/**
 * Keys for "Stands in for GO weapon": the GO weapons the engine lacks (sorted by name), plus the current one when it
 * is not among them (e.g. the engine has it by now).
 */
export function standInKeys(
  missing: readonly string[],
  current: string | undefined,
  nameOf: (key: string) => string,
): string[] {
  const keys = [...missing].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en'))
  if (current && !keys.includes(current)) keys.push(current)
  return keys
}

// ---------------------------------------------------------------------------
// passive
// ---------------------------------------------------------------------------

/** A new passive effect group: ATK +10% at R1 (+25% per refinement) for the wielder, permanent. */
export const NEW_PASSIVE_GROUP: WeaponPassiveEffect = {
  text: '',
  scope: 'character',
  appliesTo: 'wearer',
  effects: [{ stat: 'atk_', values: refinementValues(10) }],
  timing: { kind: 'permanent' },
}

/** A new passive effect row (enemy debuffs start with DEF −10%). */
export function newPassiveStat(enemy: boolean): WeaponPassiveStat {
  return enemy ? { stat: 'def_shred_', values: refinementValues(10) } : { stat: 'atk_', values: refinementValues(10) }
}

/** The effect with the value at refinement index `index` (0 = R1) replaced. */
export function withRefinementValue(e: WeaponPassiveStat, index: number, value: number): WeaponPassiveStat {
  const values: WeaponPassiveStat['values'] = [...e.values]
  if (index >= 0 && index < 5) values[index] = value
  return { ...e, values }
}

/** R2–R5 from R1 (R1 × (1 + 25% per refinement)). */
export function fillFromR1(e: WeaponPassiveStat): WeaponPassiveStat {
  return { ...e, values: refinementValues(e.values[0]) }
}

/** Whether R2–R5 already follow R1 at +25% per refinement. */
export function isFilledFromR1(e: Pick<WeaponPassiveStat, 'values'>): boolean {
  const f = refinementValues(e.values[0])
  return e.values.every((v, i) => v === f[i])
}

// ---------------------------------------------------------------------------
// wielders, usage
// ---------------------------------------------------------------------------

/** A character of each weapon type for the config preview when the inventory has none. */
export const SAMPLE_WIELDER: Readonly<Record<WeaponTypeKey, CharacterKey>> = {
  sword: 'Keqing',
  claymore: 'Diluc',
  polearm: 'Xiao',
  bow: 'Ganyu',
  catalyst: 'Nahida',
}

/** Owned characters (no Travelers) that use weapons of `type`, by name; the sample character when there is none. */
export function wielderKeys(owned: readonly string[], type: WeaponTypeKey): CharacterKey[] {
  const keys = owned.filter((k): k is CharacterKey => {
    if (isTravelerKey(k as CharacterKey)) return false
    try {
      return characterWeaponType(k as CharacterKey) === type
    } catch {
      return false
    }
  })
  keys.sort((a, b) => characterName(a).localeCompare(characterName(b), 'en'))
  return keys.length ? keys : [SAMPLE_WIELDER[type]]
}

/** A member whose weapon override uses this weapon but who wields another weapon type (cannot use it). */
export interface WielderConflict {
  team: Team
  member: MemberKey
  type: WeaponTypeKey
}

export function typeConflicts(
  weapon: Pick<CustomWeapon, 'id' | 'weaponType'>,
  teams: readonly Team[],
  items: readonly WorkshopItem[],
): WielderConflict[] {
  const out: WielderConflict[] = []
  for (const team of teams)
    for (const member of membersUsingWeapon(team, weapon.id)) {
      const type = memberWeaponType(member, items)
      if (type && type !== weapon.weaponType) out.push({ team, member, type })
    }
  return out
}

// ---------------------------------------------------------------------------
// config for one wielder
// ---------------------------------------------------------------------------

export interface Wielder {
  member: MemberKey
  /** the member's key in the config, e.g. "keqing" */
  gcsimKey: string
  /** display name, e.g. "Keqing" */
  label: string
}

export interface WielderPreview {
  /** the weapon line (setup region, replacing the equipped weapon's line), then the passive (experiment region) */
  lines: string[]
  /** registerCustomContent JSON: the wielder's `weapons` entry and the passive buffs */
  json: string | null
}

/**
 * The config one wielder gets at refinement `r` (engine/OSIM.md §5.6, §6.6): a comment, the reserved generic weapon line,
 * the passive groups as osim_buff lines (game-text-only groups as comments), and the registered content. An "off"
 * weapon is shown as if it were on.
 */
export function wielderPreview(weapon: CustomWeapon, r: Refinement, wielder: Wielder): WielderPreview {
  const buffs = expandWeaponPassive(weapon, r, setWearer(wielder.member, wielder.label))
  // the same lines config-gen writes for a member with this weapon
  const lines: string[] = [...betaWeaponSetupLines(weapon, r, wielder)]
  weapon.passive.forEach((g, i) => {
    if (g.effects.length === 0)
      lines.push(`# passive${weapon.passive.length > 1 ? ` #${i + 1}` : ''}: game text only (not simulated)`)
  })
  lines.push(...buffs.map((b) => osimBuffLine(b)))
  const json = workshopCustomContent(
    buffs.map((b) => ({ ...b, status: 'active' as const })),
    { customSlots: {}, weapons: [weaponToEngine(weapon, wielder.gcsimKey)] },
  )
  return { lines, json }
}
