// Character stats at the start of a simulation, from gcsim's `character_details[i].snapshot`: the engine's final stats
// after setup (weapon, artifacts, set bonuses, buffs that are on from the start; nothing that starts later), read with a
// "stats-check" attack before the first action (engine pkg/simulation/details.go). In the snapshot HP / ATK / DEF are
// totals (base × (1 + %) + flat) and their % entries are zeroed; ER, CRIT Rate and CRIT DMG include their bases
// (100%, 5%, 50%). `stats` is the sum of the character's `add stats` lines in the config (artifacts written as stats).
import { num } from './read'
import type { ResultCharacter } from './types'

/** gcsim's stat order (engine pkg/core/attributes StatTypeString): the index of each value in `snapshot` / `stats`. */
export const GCSIM_STAT_ORDER = [
  'n/a',
  'def%',
  'def',
  'hp',
  'hp%',
  'atk',
  'atk%',
  'er',
  'em',
  'cr',
  'cd',
  'heal',
  'pyro%',
  'hydro%',
  'cryo%',
  'electro%',
  'anemo%',
  'geo%',
  'dendro%',
  'phys%',
  'atkspd%',
  'dmg%',
  '',
  'base_hp',
  'base_atk',
  'base_def',
] as const

export type DmgElement = 'pyro' | 'hydro' | 'cryo' | 'electro' | 'anemo' | 'geo' | 'dendro' | 'physical'
export const DMG_ELEMENTS: readonly DmgElement[] = [
  'pyro',
  'hydro',
  'cryo',
  'electro',
  'anemo',
  'geo',
  'dendro',
  'physical',
]
/** gcsim stat key of an element's DMG Bonus ('physical' → 'phys%'). */
export const dmgStatKey = (e: DmgElement): string => (e === 'physical' ? 'phys%' : `${e}%`)

/** A character's stats when the simulation starts. Fractions for every % stat (1.275 = 127.5%). */
export interface StartStats {
  /** totals: base × (1 + %) + flat */
  hp: number
  atk: number
  def: number
  baseHp: number
  baseAtk: number
  baseDef: number
  em: number
  /** Energy Recharge with the base 100% */
  er: number
  /** CRIT Rate with the base 5% (can be above 1: the part over 100% does nothing) */
  cr: number
  /** CRIT DMG with the base 50% */
  cd: number
  heal: number
  /** DMG Bonus per element, physical included */
  dmg: Record<DmgElement, number>
  /** gcsim `dmg%` (DMG Bonus for every hit) */
  allDmg: number
  atkSpd: number
}

const ORDER: readonly string[] = GCSIM_STAT_ORDER
const at = (xs: readonly unknown[], key: string): number => num(xs[ORDER.indexOf(key)])

/** The start stats of a result character, or undefined when the result has no snapshot (older engines, other shapes). */
export function startStatsOf(c: ResultCharacter | undefined): StartStats | undefined {
  const s = c?.snapshot
  if (!Array.isArray(s) || s.length < GCSIM_STAT_ORDER.length) return undefined
  const dmg = {} as Record<DmgElement, number>
  for (const e of DMG_ELEMENTS) dmg[e] = at(s, dmgStatKey(e))
  return {
    hp: at(s, 'hp'),
    atk: at(s, 'atk'),
    def: at(s, 'def'),
    baseHp: at(s, 'base_hp'),
    baseAtk: at(s, 'base_atk'),
    baseDef: at(s, 'base_def'),
    em: at(s, 'em'),
    er: at(s, 'er'),
    cr: at(s, 'cr'),
    cd: at(s, 'cd'),
    heal: at(s, 'heal'),
    dmg,
    allDmg: at(s, 'dmg%'),
    atkSpd: at(s, 'atkspd%'),
  }
}

/**
 * The character's `add stats` lines of the run summed (gcsim keys → values, fractions for %; zeros left out), or
 * undefined when the result does not say. Weapon and set bonuses are not in here.
 */
export function addedStatsOf(c: ResultCharacter | undefined): Record<string, number> | undefined {
  const s = c?.stats
  if (!Array.isArray(s)) return undefined
  const out: Record<string, number> = {}
  GCSIM_STAT_ORDER.forEach((key, i) => {
    const v = num(s[i])
    if (key && key !== 'n/a' && v !== 0) out[key] = v
  })
  return out
}

/**
 * The start stats with the character's added stats (`add stats` values, gcsim keys, fractions) changed from `before`
 * to `after`. Exact in gcsim's model — HP / ATK / DEF = base × (1 + %) + flat, every other stat adds up — as long as
 * nothing else changed since the run (weapon, set, buffs, level).
 */
export function withAddedStats(
  start: StartStats,
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
): StartStats {
  const d = (k: string) => (after[k] ?? 0) - (before[k] ?? 0)
  const dmg = { ...start.dmg }
  for (const e of DMG_ELEMENTS) dmg[e] += d(dmgStatKey(e))
  return {
    ...start,
    hp: start.hp + start.baseHp * d('hp%') + d('hp'),
    atk: start.atk + start.baseAtk * d('atk%') + d('atk'),
    def: start.def + start.baseDef * d('def%') + d('def'),
    em: start.em + d('em'),
    er: start.er + d('er'),
    cr: start.cr + d('cr'),
    cd: start.cd + d('cd'),
    heal: start.heal + d('heal'),
    dmg,
    allDmg: start.allDmg + d('dmg%'),
    atkSpd: start.atkSpd + d('atkspd%'),
  }
}
