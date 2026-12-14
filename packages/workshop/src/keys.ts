// Stat keys, elements and names shared by validation, config lines and the formula mapping.
// Engine keys mirror engine/pkg/osim/stats.go (osimInfo().statKeys); add-stats keys mirror
// gcsim's attributes.StatTypeString; formula keys mirror @osim/inventory StatBuff.

import type { ElementKey } from '@genshin-optimizer/gi/consts'
import { allRegions, type Element, type Region } from '@osim/core'

export const ELEMENTS: readonly ElementKey[] = ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro']
/** UI / resistance order: the seven elements, then physical. */
export const ELEMENTS_WITH_PHYSICAL: readonly Element[] = [...ELEMENTS, 'physical']
export const MOVES = ['normal', 'charged', 'plunging', 'skill', 'burst'] as const
export type MoveKey = (typeof MOVES)[number]

const ELEMENT_NAMES: Record<Element, string> = {
  pyro: 'Pyro',
  hydro: 'Hydro',
  electro: 'Electro',
  cryo: 'Cryo',
  anemo: 'Anemo',
  geo: 'Geo',
  dendro: 'Dendro',
  physical: 'Physical',
}
const MOVE_NAMES: Record<MoveKey, string> = {
  normal: 'Normal Attack',
  charged: 'Charged Attack',
  plunging: 'Plunging Attack',
  skill: 'Elemental Skill',
  burst: 'Elemental Burst',
}

export function elementLabel(e: string): string {
  return ELEMENT_NAMES[e as Element] ?? e
}

/** Regions of team conditions, in game order (core `allRegions`). */
export const REGIONS: readonly Region[] = allRegions
const REGION_NAMES: Record<Region, string> = {
  mondstadt: 'Mondstadt',
  liyue: 'Liyue',
  inazuma: 'Inazuma',
  sumeru: 'Sumeru',
  fontaine: 'Fontaine',
  natlan: 'Natlan',
  nodkrai: 'Nod-Krai',
  snezhnaya: 'Snezhnaya',
}
/** "Liyue", "Nod-Krai" … (unknown names as given). */
export function regionLabel(r: string): string {
  return REGION_NAMES[r as Region] ?? r
}
/** Names of a trigger move filter (`damage` / `reaction` triggers), e.g. "Elemental Skill". */
export function moveLabel(m: string): string {
  return (MOVE_NAMES as Record<string, string>)[m] ?? m
}
/** The moves of a trigger's move filter as a list (a plain string = one move; undefined = no filter = []). */
export function moveList(m: MoveKey | readonly MoveKey[] | undefined): MoveKey[] {
  if (m === undefined) return []
  return typeof m === 'string' ? [m] : [...m]
}
/**
 * A move filter as stored and sent to the engine: no move → undefined, one → the plain string (as before engine 0.6.0),
 * several → the list in game order (MOVES), each once.
 */
export function moveFilter(moves: readonly MoveKey[]): MoveKey | MoveKey[] | undefined {
  const list = MOVES.filter((m) => moves.includes(m))
  if (list.length === 0) return undefined
  return list.length === 1 ? list[0] : list
}
/** "Elemental Skill", "Normal Attack, Charged Attack or Plunging Attack". */
export function moveFilterLabel(m: MoveKey | readonly MoveKey[] | undefined): string {
  const names = moveList(m).map(moveLabel)
  return names.length <= 1 ? (names[0] ?? 'any move') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
}
export function isElement(e: unknown): e is ElementKey {
  return typeof e === 'string' && (ELEMENTS as readonly string[]).includes(e)
}
export function isElementOrPhysical(e: unknown): e is Element {
  return typeof e === 'string' && (ELEMENTS_WITH_PHYSICAL as readonly string[]).includes(e)
}

// ---------------------------------------------------------------------------
// Engine (osim_buff) stat keys
// ---------------------------------------------------------------------------

/** Plain character stats (gcsim StatMod); `pct` keys are percent numbers in GO units. */
const PLAIN_STATS: Record<string, { pct: boolean; addStats: string }> = {
  hp: { pct: false, addStats: 'hp' },
  hp_: { pct: true, addStats: 'hp%' },
  atk: { pct: false, addStats: 'atk' },
  atk_: { pct: true, addStats: 'atk%' },
  def: { pct: false, addStats: 'def' },
  def_: { pct: true, addStats: 'def%' },
  eleMas: { pct: false, addStats: 'em' },
  enerRech_: { pct: true, addStats: 'er' },
  critRate_: { pct: true, addStats: 'cr' },
  critDMG_: { pct: true, addStats: 'cd' },
  heal_: { pct: true, addStats: 'heal' },
  dmg_: { pct: true, addStats: 'dmg%' },
  all_dmg_: { pct: true, addStats: 'dmg%' },
  atkSPD_: { pct: true, addStats: 'atkspd%' },
}
for (const e of ELEMENTS_WITH_PHYSICAL)
  PLAIN_STATS[`${e}_dmg_`] = { pct: true, addStats: e === 'physical' ? 'phys%' : `${e}%` }

/** Ascension stats a custom character may have (engine: osimgeneric.AscensionStatSupported). */
export const ASCENSION_STAT_KEYS: readonly string[] = [
  'hp_',
  'atk_',
  'def_',
  'critRate_',
  'critDMG_',
  'enerRech_',
  'heal_',
  'eleMas',
  ...ELEMENTS_WITH_PHYSICAL.map((e) => `${e}_dmg_`),
]

const ENEMY_KEYS = new Set<string>(['def_shred_', 'enemyDefRed_', 'res_shred_'])
for (const e of ELEMENTS_WITH_PHYSICAL) {
  ENEMY_KEYS.add(`${e}_res_shred_`)
  ENEMY_KEYS.add(`${e}_enemyRes_`)
}

const ENGINE_KEYS = new Set<string>([...Object.keys(PLAIN_STATS), ...ENEMY_KEYS])
for (const m of MOVES)
  for (const s of ['_dmg_', '_critRate_', '_critDMG_', '_dmgInc', '_mv_', '_specialDmg_']) ENGINE_KEYS.add(`${m}${s}`)
for (const e of ELEMENTS_WITH_PHYSICAL)
  for (const s of ['_critRate_', '_critDMG_', '_dmgInc', '_mv_', '_specialDmg_']) ENGINE_KEYS.add(`${e}${s}`)
// mv_: talent multiplier ×(1 + value%); specialDmg_: separate final multiplier (the game's "elevated"); engine ≥ 0.3.0
for (const k of ['dmgInc', 'all_dmgInc', 'mv_', 'specialDmg_', 'cdRed_', 'skillCDRed_', 'burstCDRed_'])
  ENGINE_KEYS.add(k)

/**
 * Effect keys of engine ≥ 0.6.0 (EFFECT_EXTRAS_MIN_OSIM): `energy` = flat energy restored to each target every time the
 * triggered buff / group fires (triggered timing only, no time window; simulation only); `elemental_dmg_` = All
 * Elemental DMG Bonus (the seven elements, not physical; the formula adds it to each `<element>_dmg_`).
 */
export const EXTRA_EFFECT_KEYS: readonly string[] = ['energy', 'elemental_dmg_']
for (const k of EXTRA_EFFECT_KEYS) ENGINE_KEYS.add(k)

/** Every effect stat key the engine accepts (same set as osimInfo().statKeys). */
export const ENGINE_STAT_KEYS: readonly string[] = [...ENGINE_KEYS].sort()

export function isEngineStatKey(key: string): boolean {
  return ENGINE_KEYS.has(key)
}
/** An effect key that needs engine ≥ 0.6.0 (EXTRA_EFFECT_KEYS). */
export function isExtraEffectKey(key: string): boolean {
  return EXTRA_EFFECT_KEYS.includes(key)
}
/** Enemy effects (DEF / RES changes) — the only ones an enemy-scope buff may have. */
export function isEnemyStatKey(key: string): boolean {
  return ENEMY_KEYS.has(key)
}
/** Percent stat in GO units (ends with `_`). */
export function isPercentKey(key: string): boolean {
  return key.endsWith('_')
}
/** gcsim `add stats` key for a plain stat, or undefined when the stat needs osim_buff. */
export function addStatsKey(key: string): string | undefined {
  return PLAIN_STATS[key]?.addStats
}
/** Converts a GO-unit value to gcsim units (percent keys ÷ 100). */
export function toEngineUnits(key: string, value: number): number {
  return isPercentKey(key) ? value / 100 : value
}

// ---------------------------------------------------------------------------
// Formula (GO / Pando) stat keys — what @osim/inventory StatBuff understands
// ---------------------------------------------------------------------------

const FORMULA_PLAIN = new Set<string>([
  'hp',
  'hp_',
  'atk',
  'atk_',
  'def',
  'def_',
  'eleMas',
  'enerRech_',
  'critRate_',
  'critDMG_',
  'heal_',
  'atkSPD_',
  'dmg_',
  ...ELEMENTS_WITH_PHYSICAL.map((e) => `${e}_dmg_`),
  ...MOVES.map((m) => `${m}_dmg_`),
  'def_shred_',
  'res_shred_',
  ...ELEMENTS_WITH_PHYSICAL.map((e) => `${e}_res_shred_`),
])

/**
 * The formula-engine form of an effect: same key, an alias (`all_dmg_` → `dmg_`,
 * `enemyDefRed_` → `def_shred_`, `<el>_enemyRes_` → `<el>_res_shred_` with the sign flipped),
 * or undefined when the formula engine has no such stat (cooldowns, flat DMG, move CRIT, energy …).
 * Keys that become several formula stats (`elemental_dmg_`): see formulaStats; here the first of them.
 */
export function formulaStat(key: string, value: number): { stat: string; value: number } | undefined {
  return formulaStats(key, value)[0]
}

/**
 * Every formula-engine stat an effect becomes (formulaStat; `elemental_dmg_` → the seven `<element>_dmg_`); [] when the
 * formula engine has no such stat (simulation only).
 */
export function formulaStats(key: string, value: number): { stat: string; value: number }[] {
  if (FORMULA_PLAIN.has(key)) return [{ stat: key, value }]
  if (key === 'all_dmg_') return [{ stat: 'dmg_', value }]
  if (key === 'elemental_dmg_') return ELEMENTS.map((e) => ({ stat: `${e}_dmg_`, value }))
  if (key === 'enemyDefRed_') return [{ stat: 'def_shred_', value }]
  const res = /^([a-z]+)_enemyRes_$/.exec(key)?.[1]
  if (res && isElementOrPhysical(res)) return [{ stat: `${res}_res_shred_`, value: -value }]
  return []
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

const PLAIN_LABELS: Record<string, string> = {
  hp: 'HP',
  hp_: 'HP%',
  atk: 'ATK',
  atk_: 'ATK%',
  def: 'DEF',
  def_: 'DEF%',
  eleMas: 'Elemental Mastery',
  enerRech_: 'Energy Recharge',
  critRate_: 'CRIT Rate',
  critDMG_: 'CRIT DMG',
  heal_: 'Healing Bonus',
  dmg_: 'All DMG Bonus',
  all_dmg_: 'All DMG Bonus',
  elemental_dmg_: 'All Elemental DMG Bonus',
  energy: 'Energy restored (per trigger)',
  atkSPD_: 'ATK SPD',
  dmgInc: 'Flat DMG increase (all hits)',
  all_dmgInc: 'Flat DMG increase (all hits)',
  mv_: 'Talent multiplier (MV) increase',
  specialDmg_: 'Separate DMG multiplier (elevated)',
  cdRed_: 'Skill + Burst CD reduction',
  skillCDRed_: 'Skill CD reduction',
  burstCDRed_: 'Burst CD reduction',
  def_shred_: 'Enemy DEF reduction',
  enemyDefRed_: 'Enemy DEF reduction',
  res_shred_: 'Enemy RES reduction (all)',
}

/** English label of an effect stat key ("ATK%", "Electro DMG Bonus", "Burst CRIT Rate" …). */
export function statLabel(key: string): string {
  const plain = PLAIN_LABELS[key]
  if (plain) return plain
  const m = /^([a-z]+)_(dmg_|critRate_|critDMG_|dmgInc|mv_|specialDmg_|res_shred_|enemyRes_)$/.exec(key)
  if (m) {
    const [, head = '', tail] = m
    const who = (MOVE_NAMES as Record<string, string>)[head] ?? ELEMENT_NAMES[head as Element] ?? head
    switch (tail) {
      case 'dmg_':
        return `${who} DMG Bonus`
      case 'critRate_':
        return `${who} CRIT Rate`
      case 'critDMG_':
        return `${who} CRIT DMG`
      case 'dmgInc':
        return `${who} flat DMG increase`
      case 'mv_':
        return `${who} talent multiplier (MV) increase`
      case 'specialDmg_':
        return `${who} separate DMG multiplier`
      case 'res_shred_':
        return `Enemy ${who} RES reduction`
      case 'enemyRes_':
        return `Enemy ${who} RES change`
    }
  }
  return key
}

/** Number format for config lines: up to 6 decimals, no float noise, no grouping. */
export function fmtNum(n: number): string {
  const r = Math.round(n * 1e6) / 1e6
  return Object.is(r, -0) ? '0' : String(r)
}
