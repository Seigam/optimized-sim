// Stat names and number formatting. GO convention: keys ending in `_` are
// percent stats, stored as percent numbers (46.6 = 46.6%).
import { allElementWithPhyKeys, type ElementWithPhyKey } from '@genshin-optimizer/gi/consts'
import { KeyMap } from '@genshin-optimizer/gi/keymap'
import { elementName } from './display'

export function isPercentStat(key: string): boolean {
  return key.endsWith('_')
}

const names: Record<string, string> = {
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
  incHeal_: 'Incoming Healing Bonus',
  shield_: 'Shield Strength',
  dmg_: 'DMG Bonus',
  base_hp: 'Base HP',
  base_atk: 'Base ATK',
  base_def: 'Base DEF',
}
const shortNames: Record<string, string> = {
  hp: 'HP',
  hp_: 'HP%',
  atk: 'ATK',
  atk_: 'ATK%',
  def: 'DEF',
  def_: 'DEF%',
  eleMas: 'EM',
  enerRech_: 'ER',
  critRate_: 'CR',
  critDMG_: 'CD',
  heal_: 'Heal',
}
for (const ele of allElementWithPhyKeys) {
  names[`${ele}_dmg_`] = `${elementName(ele)} DMG Bonus`
  shortNames[`${ele}_dmg_`] = `${elementName(ele)}%`
}

/** "CRIT Rate", "ATK%", "Electro DMG Bonus" … (falls back to GO's KeyMap, then the key). */
export function statName(key: string): string {
  return names[key] ?? KeyMap.getStr(key) ?? key
}

/** "CR", "ATK%", "EM", "Electro%" … for compact UI. */
export function statShortName(key: string): string {
  return shortNames[key] ?? statName(key)
}

/** Element of an elemental DMG bonus key (`electro_dmg_` → 'electro'). */
export function dmgBonusElement(key: string): ElementWithPhyKey | undefined {
  const m = /^([a-z]+)_dmg_$/.exec(key)
  const ele = m?.[1]
  return ele && (allElementWithPhyKeys as readonly string[]).includes(ele) ? (ele as ElementWithPhyKey) : undefined
}

const formatters = new Map<string, Intl.NumberFormat>()
function nf(min: number, max: number): Intl.NumberFormat {
  const k = `${min}:${max}`
  let f = formatters.get(k)
  if (!f) {
    f = new Intl.NumberFormat('en', { minimumFractionDigits: min, maximumFractionDigits: max })
    formatters.set(k, f)
  }
  return f
}

export interface FormatStatOptions {
  /** decimals for percent stats (default 1) */
  percentDecimals?: number
  /** decimals for flat stats (default 0) */
  flatDecimals?: number
  /** append "%" to percent stats (default true) */
  unit?: boolean
}

/** Formats a stat value in GO units: `critRate_` 62.2 → "62.2%", `atk` 2858.8 → "2,859". */
export function formatStat(key: string, value: number, opts: FormatStatOptions = {}): string {
  if (isPercentStat(key)) {
    const d = opts.percentDecimals ?? 1
    return nf(d, d).format(value) + (opts.unit === false ? '' : '%')
  }
  const d = opts.flatDecimals ?? 0
  return nf(d, d).format(value)
}

/** "CRIT Rate 62.2%" */
export function formatStatLine(key: string, value: number, opts: FormatStatOptions = {}): string {
  return `${statName(key)} ${formatStat(key, value, opts)}`
}
