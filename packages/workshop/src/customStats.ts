// Artifact stats of a Workshop character's team setup (`CustomCharacterSetup.stats` / `customStats`): typical main
// stats + substats (two `add stats` lines), the user's own stats (one line) or none. The same values feed the Workshop
// page's previews. gcsim units throughout: `add stats` keys, fractions for % stats (0.7465 = 74.65%).
import type { CustomCharacter, CustomCharacterSetup } from '@osim/core'
import { gcsimStatKeys } from '@osim/keymap'

export type SetupStatsMode = 'typical' | 'custom' | 'none'

/** gcsim `add stats` keys written as flat numbers (the rest are fractions). */
const FLAT_STAT_KEYS: ReadonlySet<string> = new Set(['hp', 'atk', 'def', 'em'])

const PREFERRED_ORDER = [
  'hp',
  'atk',
  'def',
  'hp%',
  'atk%',
  'def%',
  'er',
  'em',
  'cr',
  'cd',
  'heal',
  'pyro%',
  'hydro%',
  'electro%',
  'cryo%',
  'anemo%',
  'geo%',
  'dendro%',
  'phys%',
  'dmg%',
  'atkspd%',
]

/**
 * Every gcsim `add stats` key (@osim/keymap gcsimStatKeys), in the order a custom stats line writes them: flat HP / ATK /
 * DEF, their %, ER, EM, CRIT, healing, the element DMG bonuses, then the rest.
 */
export const CUSTOM_STAT_KEYS: readonly string[] = [
  ...PREFERRED_ORDER.filter((k) => gcsimStatKeys.includes(k)),
  ...gcsimStatKeys.filter((k) => !PREFERRED_ORDER.includes(k)),
]
const KEY_SET: ReadonlySet<string> = new Set(gcsimStatKeys)

/** Whether `key` is a gcsim `add stats` key (what `customStats` may hold). */
export function isCustomStatKey(key: string): boolean {
  return KEY_SET.has(key)
}

/** Whether a gcsim stat is a flat number (HP, ATK, DEF, EM) rather than a fraction. */
export function isFlatStatKey(key: string): boolean {
  return FLAT_STAT_KEYS.has(key)
}

const ELEMENT_LABEL: Record<string, string> = {
  pyro: 'Pyro',
  hydro: 'Hydro',
  electro: 'Electro',
  cryo: 'Cryo',
  anemo: 'Anemo',
  geo: 'Geo',
  dendro: 'Dendro',
  phys: 'Physical',
}

/** Display name of a gcsim `add stats` key ("CRIT Rate", "Hydro DMG Bonus", "HP%"). */
export function customStatLabel(key: string): string {
  switch (key) {
    case 'hp':
      return 'HP'
    case 'atk':
      return 'ATK'
    case 'def':
      return 'DEF'
    case 'hp%':
      return 'HP%'
    case 'atk%':
      return 'ATK%'
    case 'def%':
      return 'DEF%'
    case 'er':
      return 'Energy Recharge'
    case 'em':
      return 'Elemental Mastery'
    case 'cr':
      return 'CRIT Rate'
    case 'cd':
      return 'CRIT DMG'
    case 'heal':
      return 'Healing Bonus'
    case 'dmg%':
      return 'DMG Bonus (all)'
    case 'atkspd%':
      return 'ATK SPD'
    default: {
      const ele = /^([a-z]+)%$/.exec(key)?.[1]
      const label = ele ? ELEMENT_LABEL[ele] : undefined
      return label ? `${label} DMG Bonus` : key
    }
  }
}

/**
 * A value as a stats line writes it: 4 decimals for fractions, 1 for flat stats, trailing zeros dropped — the format of
 * the roll optimizer's statements (@osim/optimizer renderStatsLine), so the line reads back as the same numbers.
 */
export function formatStatValue(key: string, value: number): string {
  const s = value.toFixed(isFlatStatKey(key) ? 1 : 4)
  const t = s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
  return t === '-0' ? '0' : t
}

/**
 * The stats a custom stats line writes, in line order: gcsim keys only, finite values rounded as written (4 decimals
 * for fractions, 1 for flat stats), zeros left out.
 */
export function customStatValues(stats: Readonly<Partial<Record<string, number>>> | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of CUSTOM_STAT_KEYS) {
    const v = stats?.[k]
    if (v === undefined || typeof v !== 'number' || !Number.isFinite(v)) continue
    const written = Number(formatStatValue(k, v))
    if (written !== 0) out[k] = written
  }
  return out
}

/** The custom stats line `<gcsimKey> add stats k=v …;` (fixed key order), or undefined when no stat is left. */
export function customStatsLine(
  gcsimKey: string,
  stats: Readonly<Partial<Record<string, number>>> | undefined,
): string | undefined {
  const pairs = Object.entries(customStatValues(stats)).map(([k, v]) => `${k}=${formatStatValue(k, v)}`)
  return pairs.length ? `${gcsimKey} add stats ${pairs.join(' ')};` : undefined
}

// ---------------------------------------------------------------------------
// typical stats
// ---------------------------------------------------------------------------

/** 5★ main stats: flower HP, plume ATK, ATK% sands, an own-element goblet, a CRIT Rate circlet. */
const typicalMain = (element: string): [string, number][] => [
  ['hp', 4780],
  ['atk', 311],
  ['atk%', 0.466],
  [`${element}%`, 0.466],
  ['cr', 0.311],
]
/** Typical substats. */
const TYPICAL_SUBS: [string, number][] = [
  ['atk%', 0.2],
  ['cr', 0.3],
  ['cd', 0.8],
  ['er', 0.2],
  ['em', 40],
]

/** The two typical lines (main stats, substats) of a character of `element`. */
export function typicalStatsLines(gcsimKey: string, element: string): string[] {
  return [typicalMain(element), TYPICAL_SUBS].map(
    (pairs) => `${gcsimKey} add stats ${pairs.map(([k, v]) => `${k}=${v}`).join(' ')};`,
  )
}

/** Float noise of sums (0.466 + 0.2) rounded away. */
const clean = (x: number) => Math.round(x * 1e9) / 1e9

/** What the two typical lines add up to (gcsim keys, fractions), in line order. */
export function typicalStats(element: string): Record<string, number> {
  const sum: Record<string, number> = {}
  for (const [k, v] of [...typicalMain(element), ...TYPICAL_SUBS]) sum[k] = clean((sum[k] ?? 0) + v)
  const out: Record<string, number> = {}
  for (const k of CUSTOM_STAT_KEYS) if (sum[k] !== undefined) out[k] = sum[k]
  return out
}

// ---------------------------------------------------------------------------
// a setup's stats
// ---------------------------------------------------------------------------

/** The stats setting of a setup ("typical" when unset). */
export function setupStatsMode(setup: Pick<CustomCharacterSetup, 'stats'> | undefined): SetupStatsMode {
  return setup?.stats ?? 'typical'
}

/**
 * The artifact stats a Workshop character's setting puts into every team config it is in (gcsim keys, fractions; in
 * line order): "typical" = the two typical lines summed, "custom" = `customStats` as the line writes them (zeros and
 * unknown keys left out), "none" = {}. A team script's own `add stats` line for the member comes on top.
 */
export function setupStats(item: Pick<CustomCharacter, 'base' | 'simulation'>): Record<string, number> {
  const setup = item.simulation.setup
  switch (setupStatsMode(setup)) {
    case 'typical':
      return typicalStats(item.base.element)
    case 'custom':
      return customStatValues(setup?.customStats)
    case 'none':
      return {}
  }
}

/** The `add stats` lines of a setting for gcsim key `gcsimKey`: two (typical), one or none (custom), none. */
export function setupStatsLines(item: Pick<CustomCharacter, 'base' | 'simulation'>, gcsimKey: string): string[] {
  const setup = item.simulation.setup
  switch (setupStatsMode(setup)) {
    case 'typical':
      return typicalStatsLines(gcsimKey, item.base.element)
    case 'custom': {
      const line = customStatsLine(gcsimKey, setup?.customStats)
      return line ? [line] : []
    }
    case 'none':
      return []
  }
}
