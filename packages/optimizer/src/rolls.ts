// Substat roll optimization of a build written in the script (docs/analysis/05-optimizer.md, "Substat rolls").
//
// Teams made from a pasted gcsim config write each member's artifacts as totals in one `<key> add stats …;`
// statement (main stats + substats summed). The artifact optimizer cannot touch those builds; this one moves whole
// average 5★ substat rolls between chosen stats (ER, CRIT Rate, CRIT DMG, ATK% …), keeping the total number of rolls,
// the main stats and every other stat, with the ER the rotation needs as a floor (energy run, energy.ts), and keeps the
// distribution with the best simulated DPS (common random numbers, greedy moves from coarse to fine steps).
// A Workshop character's own stats setting (Typical / Custom, @osim/workshop setupStats) can be optimized the same way
// (runRollOptimization with a WorkshopStatsSource: each distribution goes into the item as custom stats).
//
// CONTRACT (written by the main session; the implementing agent fills the bodies and may ADD exports, but keeps these
// names, shapes and meanings — the Optimize screen is written against them in parallel).
import { allStats } from '@genshin-optimizer/gi/stats'
import {
  type BuildTeamConfigArgs,
  canonicalGcsimName,
  type GeneratedConfig,
  gcsimStatKeys,
  scanScriptSetup,
  scriptSetupOf,
} from '@osim/config-gen'
import type {
  Build,
  CustomCharacter,
  MemberKey,
  RunOutput,
  ScriptVersion,
  SimEngine,
  Team,
  WorkshopItem,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { customStatsLine, customStatValues, setupStats } from '@osim/workshop'
import { newSeedBase, readSimMetrics, roundSeed } from './sim'
import { isAbortError } from './solve'

/** gcsim stat keys whose substat rolls can be moved. */
export type RollStat = 'er' | 'cr' | 'cd' | 'atk%' | 'hp%' | 'def%' | 'em' | 'atk' | 'hp' | 'def'
export const ROLL_STATS: readonly RollStat[] = ['er', 'cr', 'cd', 'atk%', 'hp%', 'def%', 'em', 'atk', 'hp', 'def']
/** Default movable stats. */
export const DEFAULT_MOVABLE: readonly RollStat[] = ['er', 'cr', 'cd', 'atk%']

export function isRollStat(k: string): k is RollStat {
  return (ROLL_STATS as readonly string[]).includes(k)
}

/** Display names of the movable stats ("Energy Recharge", "CRIT Rate" …). */
export const ROLL_STAT_LABEL: Readonly<Record<RollStat, string>> = {
  er: 'Energy Recharge',
  cr: 'CRIT Rate',
  cd: 'CRIT DMG',
  'atk%': 'ATK%',
  'hp%': 'HP%',
  'def%': 'DEF%',
  em: 'Elemental Mastery',
  atk: 'Flat ATK',
  hp: 'Flat HP',
  def: 'Flat DEF',
}

/** gcsim stats written as flat numbers (the rest are fractions: 0.466 = 46.6%). */
const FLAT_STATS: ReadonlySet<string> = new Set(['hp', 'atk', 'def', 'em'])

const ELEMENTS = ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro'] as const

/** GO artifact stat key → gcsim `add stats` key (allStats.art values are already fractions for % stats). */
function gcsimKeyOfGo(goKey: string): string | undefined {
  switch (goKey) {
    case 'hp':
    case 'atk':
    case 'def':
      return goKey
    case 'hp_':
      return 'hp%'
    case 'atk_':
      return 'atk%'
    case 'def_':
      return 'def%'
    case 'eleMas':
      return 'em'
    case 'enerRech_':
      return 'er'
    case 'critRate_':
      return 'cr'
    case 'critDMG_':
      return 'cd'
    case 'heal_':
      return 'heal'
    case 'physical_dmg_':
      return 'phys%'
    default: {
      const ele = /^([a-z]+)_dmg_$/.exec(goKey)?.[1]
      return ele && (ELEMENTS as readonly string[]).includes(ele) ? `${ele}%` : undefined
    }
  }
}

/**
 * The same means as literals, should Genshin Optimizer's table ever be unreachable (allStats.art.sub[5]: ER
 * 4.53 / 5.18 / 5.83 / 6.48 % → 5.505 %, like energy.ts ER_SUBSTAT_ROLL; gcsim's substat optimizer rounds them, e.g.
 * 0.0551 ER, 0.0331 CR, 0.0662 CD).
 */
const ROLL_VALUE_FALLBACK: Readonly<Record<RollStat, number>> = {
  er: 0.05505,
  cr: 0.03305,
  cd: 0.06605,
  'atk%': 0.04955,
  'hp%': 0.04955,
  'def%': 0.06195,
  em: 19.815,
  atk: 16.535,
  hp: 253.94,
  def: 19.675,
}

/**
 * Average 5★ substat roll in gcsim units (fractions for % stats: 0.05505 = 5.505% ER; flat for em / atk / hp / def):
 * the mean of Genshin Optimizer's four roll tiers (allStats.art.sub[5]), as gcsim's substat optimizer uses.
 */
export const ROLL_VALUE: Record<RollStat, number> = (() => {
  const out: Record<RollStat, number> = { ...ROLL_VALUE_FALLBACK }
  const sub = (
    allStats.art.sub as unknown as Record<string, Record<string, readonly number[] | undefined> | undefined>
  )['5']
  for (const [goKey, tiers] of Object.entries(sub ?? {})) {
    const k = gcsimKeyOfGo(goKey)
    if (k === undefined || !isRollStat(k) || !tiers?.length) continue
    const mean = tiers.reduce((a, b) => a + b, 0) / tiers.length
    if (Number.isFinite(mean) && mean > 0) out[k] = mean
  }
  return out
})()

export type MainSlot = 'sands' | 'goblet' | 'circlet'
export const MAIN_SLOTS: readonly MainSlot[] = ['sands', 'goblet', 'circlet']
/** Main stats of sands / goblet / circlet as gcsim stat keys ('er', 'atk%', 'hydro%', 'cr' …); flower HP and plume ATK are implied. */
export type MainStats = Record<MainSlot, string>
/** Main stat choices per slot (gcsim keys; goblet: the 7 elements + 'phys%', 'atk%', 'hp%', 'def%', 'em'). */
export const MAIN_STAT_CHOICES: Record<MainSlot, readonly string[]> = {
  sands: ['er', 'atk%', 'hp%', 'def%', 'em'],
  goblet: [...ELEMENTS.map((e) => `${e}%`), 'phys%', 'atk%', 'hp%', 'def%', 'em'],
  circlet: ['cr', 'cd', 'atk%', 'hp%', 'def%', 'em', 'heal'],
}

/** 5★ +20 main stat values (GO's allStats.art.main[5][20]) as literals, should GO's table ever be unreachable. */
const MAIN_STAT_FALLBACK: Readonly<Record<string, number>> = {
  hp: 4780,
  atk: 311,
  'hp%': 0.466,
  'atk%': 0.466,
  'def%': 0.583,
  cr: 0.311,
  cd: 0.622,
  em: 186.5,
  er: 0.518,
  heal: 0.359,
  'phys%': 0.583,
  ...Object.fromEntries(ELEMENTS.map((e) => [`${e}%`, 0.466])),
}

/** 5★ +20 main stat values in gcsim units (incl. flower 'hp' 4780 and plume 'atk' 311). */
export const MAIN_STAT_VALUE: Readonly<Record<string, number>> = (() => {
  const out: Record<string, number> = { ...MAIN_STAT_FALLBACK }
  const main = (
    allStats.art.main as unknown as Record<string, Record<string, readonly number[] | undefined> | undefined>
  )['5']
  for (const [goKey, levels] of Object.entries(main ?? {})) {
    const k = gcsimKeyOfGo(goKey)
    const v = levels?.[20]
    if (k !== undefined && v !== undefined && Number.isFinite(v) && v > 0) out[k] = v
  }
  return out
})()

/** What the main stats add to stat `key`: flower HP, plume ATK and every sands / goblet / circlet whose main it is. */
export function mainStatPart(main: Readonly<MainStats>, key: string): number {
  let part = 0
  if (key === 'hp') part += MAIN_STAT_VALUE['hp'] ?? 0
  if (key === 'atk') part += MAIN_STAT_VALUE['atk'] ?? 0
  for (const slot of MAIN_SLOTS) if (main[slot] === key) part += MAIN_STAT_VALUE[key] ?? 0
  return part
}

/** Pieces that can carry `key` as a substat (a piece never has its main stat as a substat). */
function carriers(main: Readonly<MainStats>, key: string): number {
  let n = 0
  if (key !== 'hp') n++ // flower
  if (key !== 'atk') n++ // plume
  for (const slot of MAIN_SLOTS) if (main[slot] !== key) n++
  return n
}

/** Most rolls one substat can have on one piece (1 initial + 5 upgrades). */
const ROLLS_PER_PIECE = 6

/** How far below a main stat value a written total may be and still hold it (values are written rounded). */
const mainTolerance = (key: string) => (FLAT_STATS.has(key) ? 1 : 0.001)

/**
 * Totals are written rounded (3–4 decimals), so a roll count within this much below a whole number is that whole
 * number (Keqing's cr=0.793 with a CRIT DMG circlet is 23.99 average CRIT Rate rolls → 24).
 */
const WHOLE_EPSILON = 0.02
const wholeRolls = (x: number) => Math.max(0, Math.floor(x + WHOLE_EPSILON))

const statName = (k: string) => (isRollStat(k) ? ROLL_STAT_LABEL[k] : k)

function fmtValue(key: string, v: number): string {
  const s = v.toFixed(FLAT_STATS.has(key) ? 1 : 4)
  const t = s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
  return t === '-0' ? '0' : t
}

// ---------- the statement in the script ----------

/** A member's stats statement in the rotation. */
export interface ScriptStatsLine {
  gcsimKey: string
  /** offsets of the statement in the rotation text (first token … after the closing `;`), as scanScriptSetup gives them */
  from: number
  to: number
  /** the statement as written */
  text: string
  /** stat key → value as written (gcsim keys, fractions for %) */
  stats: Record<string, number>
}

interface Tok {
  text: string
  kind: 'word' | 'str' | 'punct'
  from: number
  to: number
}

const WORD = /[\p{L}\p{N}_.%]/u
const NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)$/
const STAT_KEYS: ReadonlySet<string> = new Set(gcsimStatKeys)

/** Tokens of one statement (comments and blanks skipped; words as gcsim's lexer groups them: `atk%`, `0.466`). */
function statementTokens(text: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < text.length) {
    const c = text[i] ?? ''
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (c === '#' || (c === '/' && text[i + 1] === '/')) {
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end
      continue
    }
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"' && text[j] !== '\n') j++
      out.push({ text: text.slice(i, j + 1), kind: 'str', from: i, to: Math.min(j + 1, text.length) })
      i = j + 1
      continue
    }
    if (WORD.test(c)) {
      let j = i + 1
      while (j < text.length && WORD.test(text[j] ?? '')) j++
      out.push({ text: text.slice(i, j), kind: 'word', from: i, to: j })
      i = j
      continue
    }
    out.push({ text: c, kind: 'punct', from: i, to: i + 1 })
    i++
  }
  return out
}

interface StatsPair {
  key: string
  value: number
  /** offsets of the value as written (sign included) in the statement text */
  from: number
  to: number
}

type ParsedStatement =
  | { kind: 'stats'; pairs: StatsPair[] /** offset after the last argument (where new keys go) */; end: number }
  | { kind: 'other' }
  | { kind: 'problem'; problem: string }

/** `<name> add stats k=v …;` → its pairs; other `add` statements (weapon, set) → 'other'. */
function parseStatsStatement(text: string, firstLine: number): ParsedStatement {
  const toks = statementTokens(text)
  const t2 = toks[2]
  if (toks[1]?.text !== 'add' || t2?.text !== 'stats') return { kind: 'other' }
  const lineOf = (t: Tok | undefined) => firstLine + (text.slice(0, t?.from ?? text.length).match(/\n/g)?.length ?? 0)
  const problem = (t: Tok | undefined, msg: string): ParsedStatement => ({
    kind: 'problem',
    problem: `Line ${lineOf(t)}: ${msg}`,
  })
  const pairs: StatsPair[] = []
  let end = t2.to
  for (let i = 3; i < toks.length; ) {
    const t = toks[i]
    if (!t) break
    if (t.text === ';' && t.kind === 'punct') {
      if (i !== toks.length - 1) return problem(toks[i + 1], `unexpected "${toks[i + 1]?.text}" after the statement`)
      break
    }
    if (t.kind === 'word' && t.text === 'random')
      return problem(t, '"add stats random …" (random substats) has no rolls to move; write the stats as numbers')
    if (t.kind === 'word' && t.text === 'label') {
      const v = toks[i + 2]
      if (toks[i + 1]?.text !== '=' || v?.kind !== 'word') return problem(t, '"label" needs a name (label=main)')
      end = v.to
      i += 3
      continue
    }
    if (t.kind !== 'word') return problem(t, `unexpected "${t.text}" in the stats`)
    if (!STAT_KEYS.has(t.text)) return problem(t, `"${t.text}" is not a gcsim stat`)
    if (toks[i + 1]?.text !== '=') return problem(t, `"${t.text}" has no value`)
    let j = i + 2
    const sign = toks[j]?.kind === 'punct' && (toks[j]?.text === '-' || toks[j]?.text === '+') ? toks[j] : undefined
    if (sign) j++
    const v = toks[j]
    if (v?.kind !== 'word' || !NUMBER.test(v.text))
      return problem(v ?? t, `the value of "${t.text}" is not a number (${v ? `"${v.text}"` : 'nothing'})`)
    const value = (sign?.text === '-' ? -1 : 1) * Number(v.text)
    if (!Number.isFinite(value)) return problem(v, `the value of "${t.text}" is not a number ("${v.text}")`)
    pairs.push({ key: t.text, value, from: sign?.from ?? v.from, to: v.to })
    end = v.to
    i = j + 1
  }
  return { kind: 'stats', pairs, end }
}

const canonicalName = (name: string) => canonicalGcsimName(name) ?? name

/**
 * The single `<name> add stats …;` statement of the member with gcsim key `gcsimKey` (names as written are resolved:
 * aliases such as `keq`). problem: none, several, or one that cannot be read (e.g. a `stats` value that is not a number).
 */
export function findScriptStatsLine(
  rotation: string,
  gcsimKey: string,
): { line: ScriptStatsLine } | { problem: string } {
  const want = canonicalName(gcsimKey)
  const found: { from: number; to: number; line: number; text: string; parsed: ParsedStatement }[] = []
  for (const s of scanScriptSetup(rotation).statements) {
    if (s.kind !== 'add' || s.name === undefined || canonicalName(s.name) !== want) continue
    const text = rotation.slice(s.from, s.to)
    const parsed = parseStatsStatement(text, s.line)
    if (parsed.kind !== 'other') found.push({ from: s.from, to: s.to, line: s.line, text, parsed })
  }
  const first = found[0]
  if (!first) return { problem: `The script has no "${want} add stats …;" statement` }
  if (found.length > 1)
    return {
      problem: `The script writes ${want}'s stats in ${found.length} "add stats" statements (lines ${found.map((f) => f.line).join(', ')}); merge them into one to move its rolls`,
    }
  if (first.parsed.kind === 'problem') return { problem: first.parsed.problem }
  if (first.parsed.kind !== 'stats') return { problem: `The script has no "${want} add stats …;" statement` }
  const stats: Record<string, number> = {}
  // gcsim adds repeated keys up (parseCharAddStats: line[pos] += amt)
  for (const p of first.parsed.pairs) stats[p.key] = (stats[p.key] ?? 0) + p.value
  return { line: { gcsimKey: want, from: first.from, to: first.to, text: first.text, stats } }
}

// ---------- main stats ----------

/**
 * A plausible main stat guess from the totals; `element` is the character's element key ('hydro', 'electro' …).
 *
 * Every sands × goblet × circlet choice is scored, and the best by these criteria in order wins:
 * 1. main stats the totals cannot hold: a stat below the sum of its main stat values (beyond rounding) — fewest;
 * 2. DMG Bonus / Healing totals no main stat explains (they are never substats) — fewest;
 * 3. substat rolls above their cap (6 per piece that can carry the stat) — least;
 * 4. the spread of the implied substat rolls: Σ (rolls ÷ cap)² — least. A 5★ main stat is worth ≈ 9.4 average rolls
 *    of its stat (ER 51.8% = 9.41 × 5.505%; CRIT Rate 31.1% = 9.41 × 3.305% …), so every reading leaves the same total
 *    number of substat rolls; only where they sit differs. Real substats spread over the stats, so the reading that
 *    piles fewer rolls into one stat is the plausible one — in effect the stat with the most rolls in total carries
 *    the main stat (Keqing cr=0.793 / cd=1.151: 24.0 CRIT Rate vs 17.4 CRIT DMG rolls → CRIT Rate circlet);
 * 5. ties: sands in MAIN_STAT_CHOICES order (ER first); goblet the character's element, ATK%, HP%, DEF%, EM, Physical,
 *    the other elements; circlet in MAIN_STAT_CHOICES order (CRIT Rate first).
 * Deterministic; the Optimize screen lets the user change each slot.
 */
export function guessMainStats(stats: Readonly<Record<string, number>>, element: string): MainStats {
  const own = `${element}%`
  const otherElements = ELEMENTS.map((e) => `${e}%`).filter((k) => k !== own)
  const goblets = [
    ...(otherElements.length < ELEMENTS.length ? [own] : []),
    'atk%',
    'hp%',
    'def%',
    'em',
    'phys%',
    ...otherElements,
  ]
  const order = { sands: [...MAIN_STAT_CHOICES.sands], goblet: goblets, circlet: [...MAIN_STAT_CHOICES.circlet] }
  const keys = new Set<string>([...Object.keys(stats), ...ROLL_STATS])
  let best: { main: MainStats; score: number[] } | undefined
  for (const sands of order.sands)
    for (const goblet of order.goblet)
      for (const circlet of order.circlet) {
        const main: MainStats = { sands, goblet, circlet }
        let short = 0
        let unexplained = 0
        let over = 0
        let spread = 0
        for (const k of keys) {
          const value = stats[k] ?? 0
          const part = mainStatPart(main, k)
          if (part > 0 && value < part - mainTolerance(k)) short++
          const excess = value - part
          if (isRollStat(k)) {
            const rolls = Math.max(0, excess) / ROLL_VALUE[k]
            const cap = ROLLS_PER_PIECE * carriers(main, k)
            if (rolls > cap + WHOLE_EPSILON) over += rolls - cap
            spread += cap > 0 ? (rolls / cap) ** 2 : 0
          } else if (k in MAIN_STAT_VALUE && excess > mainTolerance(k)) unexplained++
        }
        const score = [short, unexplained, over, spread]
        if (!best || better(score, best.score)) best = { main, score }
      }
  return best?.main ?? { sands: 'atk%', goblet: own, circlet: 'cr' }
}

/** a strictly before b (lexicographic, with a little slack for floating sums) */
function better(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (Math.abs(x - y) > 1e-9) return x < y
  }
  return false
}

// ---------- the space of distributions ----------

/** What can move, for one member. All roll counts are average 5★ rolls. */
export interface RollSpace {
  main: MainStats
  movable: RollStat[]
  /** substat rolls of each movable stat now: (value − its main stat parts) / ROLL_VALUE (fractional) */
  current: Partial<Record<RollStat, number>>
  /** whole rolls distributed among the movable stats (Σ floor(current)); the fractional parts stay where they are */
  total: number
  /** most whole rolls a stat can hold: 6 × the pieces that can carry it as a substat (a piece never has its main stat as a substat) */
  caps: Partial<Record<RollStat, number>>
  /** fewest whole rolls a stat must keep (ER: the rotation's need, erFloorRolls) */
  floors: Partial<Record<RollStat, number>>
  /** why the space cannot be searched as is (a stat below its main stat value, floors above the total, nothing to move …) */
  problems: string[]
  /**
   * worth saying but not blocking (added by the implementation): a stat holding more rolls than its cap (rolls can move
   * out of it, not in), main stats the totals of fixed stats do not reach, ER not movable while the rotation needs more
   */
  notes?: string[]
}

export interface RollSpaceArgs {
  stats: Readonly<Record<string, number>>
  main: MainStats
  movable: readonly RollStat[]
  /** whole ER rolls the rotation needs (erFloorRolls); undefined = no ER floor */
  erFloor?: number | undefined
}

/**
 * The rolls of `movable` in `stats` with these main stats. "Whole rolls" round a count up when it is within 0.02 of the
 * next whole number (totals are written rounded), else down (Σ floor(current)); the fraction stays with its stat.
 */
export function rollSpace(args: RollSpaceArgs): RollSpace {
  const { stats, main } = args
  const movable = [...new Set(args.movable.filter(isRollStat))]
  const current: Partial<Record<RollStat, number>> = {}
  const caps: Partial<Record<RollStat, number>> = {}
  const floors: Partial<Record<RollStat, number>> = {}
  const problems: string[] = []
  const notes: string[] = []
  const rollsOf = (k: RollStat) => Math.max(0, ((stats[k] ?? 0) - mainStatPart(main, k)) / ROLL_VALUE[k])
  let total = 0
  for (const k of movable) {
    const value = stats[k] ?? 0
    const part = mainStatPart(main, k)
    if (value < part - mainTolerance(k))
      problems.push(
        `${statName(k)} (${fmtValue(k, value)}) is below its main stat value (${fmtValue(k, part)}): check the main stats`,
      )
    const rolls = rollsOf(k)
    const cap = ROLLS_PER_PIECE * carriers(main, k)
    current[k] = rolls
    caps[k] = cap
    const whole = wholeRolls(rolls)
    total += whole
    if (whole > cap)
      notes.push(
        `${statName(k)} has ${whole} rolls, more than ${cap} (6 per piece that can carry it with these main stats): rolls can move out of it, not in`,
      )
  }
  if (movable.length < 2) problems.push('Choose at least two stats to move rolls between')
  else if (total === 0) problems.push('These stats have no whole substat rolls to move')
  if (args.erFloor !== undefined && Number.isFinite(args.erFloor)) {
    const need = Math.max(0, Math.ceil(args.erFloor - 1e-9))
    if (movable.includes('er')) {
      floors.er = need
      const cap = caps.er ?? 0
      if (need > cap)
        problems.push(
          `The rotation needs ${need} ER rolls, more than the pieces can hold with these main stats (${cap})`,
        )
      else if (need > total)
        problems.push(`The rotation needs ${need} ER rolls, but only ${total} rolls can move among these stats`)
    } else {
      const have = wholeRolls(rollsOf('er'))
      if (have < need) notes.push(`ER does not move: the rotation needs ${need} ER rolls, the build has ${have}`)
    }
  }
  // main stats of stats that do not move: the totals should still reach them (else the guess is off)
  const fixed = new Set<string>(['hp', 'atk', ...MAIN_SLOTS.map((s) => main[s])])
  for (const k of fixed) {
    if (isRollStat(k) && movable.includes(k)) continue
    const value = stats[k] ?? 0
    const part = mainStatPart(main, k)
    if (value < part - mainTolerance(k))
      notes.push(
        `${statName(k)} (${fmtValue(k, value)}) is below its main stat value (${fmtValue(k, part)}): check the main stats`,
      )
  }
  return { main: { ...main }, movable, current, total, caps, floors, problems, notes }
}

/** Whole rolls per movable stat (their sum = space.total). */
export type RollDistribution = Partial<Record<RollStat, number>>

/** The distribution now: floor(current) per movable stat (see rollSpace for the rounding). */
export function currentDistribution(space: RollSpace): RollDistribution {
  const d: RollDistribution = {}
  for (const k of space.movable) d[k] = wholeRolls(space.current[k] ?? 0)
  return d
}

/** A stable key ("er:20,cr:3,cd:25,atk%:2"), in ROLL_STATS order. */
export function rollKey(d: RollDistribution): string {
  const parts: string[] = []
  for (const k of ROLL_STATS) {
    const n = d[k]
    if (n !== undefined) parts.push(`${k}:${n}`)
  }
  return parts.join(',')
}

/** The line's stats with these rolls: every movable stat = its main parts + (fraction kept + whole rolls) × ROLL_VALUE; the rest untouched. */
export function statsWithRolls(
  stats: Readonly<Record<string, number>>,
  space: RollSpace,
  rolls: RollDistribution,
): Record<string, number> {
  const out: Record<string, number> = { ...stats }
  for (const k of space.movable) {
    const now = wholeRolls(space.current[k] ?? 0)
    const want = rolls[k] ?? now
    if (want === now) continue
    // = main parts + (current − now + want) × roll: the written value moved by whole rolls, so the fraction stays
    out[k] = Math.max(0, (stats[k] ?? 0) + (want - now) * ROLL_VALUE[k])
  }
  return out
}

const sameValue = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

/**
 * The statement text with these stats (same name and stat order as written, values rounded sensibly): a changed value
 * is written with 4 decimals (fractions) or 1 (flat), trailing zeros dropped; untouched values stay as written. A key
 * written twice (gcsim adds them up) gets the new total in its first place and 0 in the others; a key the statement
 * lacks is appended after the last value; a key missing from `stats` stays as written.
 */
export function renderStatsLine(line: ScriptStatsLine, stats: Readonly<Record<string, number>>): string {
  const parsed = parseStatsStatement(line.text, 1)
  if (parsed.kind !== 'stats') throw new Error(`Not a readable "add stats" statement: ${line.text}`)
  const edits: { from: number; to: number; text: string }[] = []
  const done = new Set<string>()
  for (const p of parsed.pairs) {
    const next = stats[p.key]
    if (next === undefined || sameValue(next, line.stats[p.key] ?? 0)) continue
    edits.push({ from: p.from, to: p.to, text: done.has(p.key) ? '0' : fmtValue(p.key, next) })
    done.add(p.key)
  }
  const added = Object.entries(stats).filter(([k, v]) => !(k in line.stats) && !sameValue(v, 0))
  if (added.length)
    edits.push({ from: parsed.end, to: parsed.end, text: added.map(([k, v]) => ` ${k}=${fmtValue(k, v)}`).join('') })
  let text = line.text
  for (const e of edits.sort((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.text + text.slice(e.to)
  return text
}

/** The rotation with the statement replaced (by its offsets); throws when the rotation no longer has it there. */
export function replaceStatsLine(rotation: string, line: ScriptStatsLine, text: string): string {
  if (rotation.slice(line.from, line.to) !== line.text)
    throw new Error(`The "${line.gcsimKey} add stats" statement is no longer where it was in the script; read it again`)
  return rotation.slice(0, line.from) + text + rotation.slice(line.to)
}

/**
 * Whole ER rolls the rotation needs: the line's ER rolls now + (required − ER in the run) / the ER roll, rounded up,
 * never below 0. required / erInRun in GO units (141.3 = 141.3%), from energy.ts memberEnergy (erNeeded at the chosen
 * percentile, and the ER in the run).
 *
 * Pass the line's ER rolls as RollSpace.current.er (fractional): the floor then keeps ER ≥ required (the fraction stays
 * with ER), at most one roll more than strictly needed.
 */
export function erFloorRolls(args: { currentErRolls: number; required: number; erInRun: number }): number {
  const x = args.currentErRolls + (args.required - args.erInRun) / (ROLL_VALUE.er * 100)
  if (!Number.isFinite(x)) throw new RangeError('erFloorRolls: the ER figures are not numbers')
  return Math.max(0, Math.ceil(x - 1e-6))
}

// ---------- search ----------

/** A simulated distribution (pooled over its iterations). */
export interface RollEval {
  mean: number
  sd: number
  iterations: number
}
export interface RollSearchProgress {
  /** "Placing the freed ER rolls", "Moving 4 rolls", "Moving 1 roll" … */
  phase: string
  /** 1-based round of the move search (0 while simulating the current rolls and moving to the ER floor) */
  round: number
  /** candidates simulated so far */
  evaluated: number
  best: RollDistribution
  bestMean?: number
  /** runs of the batch in flight: finished / in the batch (added by the implementation; runRollOptimization sets it) */
  batch?: { done: number; total: number }
}
export interface RollSearchResult {
  /** the distribution now, adjusted to the ER floor (the search's start), and its evaluation */
  start: RollDistribution
  startEval: RollEval
  /** the best distribution found */
  best: RollDistribution
  bestEval: RollEval
  /** the distribution now, unadjusted, when it differs from start (its ER is not the floor), and its evaluation */
  current?: { rolls: RollDistribution; eval: RollEval }
  /** every evaluated distribution, in order */
  history: { rolls: RollDistribution; eval: RollEval }[]
  rounds: number
}
export interface RollSearchArgs {
  space: RollSpace
  /** evaluates distributions, all with the same seeds (common random numbers), in the given order */
  evaluate: (rolls: readonly RollDistribution[]) => Promise<RollEval[]>
  /** move sizes from coarse to fine (default [4, 2, 1]) */
  steps?: readonly number[]
  /** at most this many improving moves in all (default 40) */
  maxRounds?: number
  /** a move must gain more than this share of the incumbent's mean (default ROLL_MIN_GAIN = 0.1%; added) */
  minGain?: number
  /** … and more than this many standard errors of the difference (default ROLL_NOISE_FACTOR = ½; added) */
  noiseFactor?: number
  signal?: AbortSignal
  onProgress?: (p: RollSearchProgress) => void
}

export const DEFAULT_ROLL_STEPS: readonly number[] = [4, 2, 1]
export const DEFAULT_ROLL_ROUNDS = 40
/** A move is kept only when it gains more than 0.1% of the incumbent's mean … */
export const ROLL_MIN_GAIN = 0.001
/** … and more than ½ standard error of the difference (see rollGainThreshold). */
export const ROLL_NOISE_FACTOR = 0.5

/**
 * How much a candidate must beat the incumbent by to replace it: max(minGain × |incumbent mean|, noiseFactor × SE),
 * SE = √(sd₁²/n₁ + sd₂²/n₂), the standard error of the difference of two independent means. The candidates run with the
 * incumbent's seeds (common random numbers), which usually makes the real noise of the difference much smaller — but a
 * change in ER can shift burst timings and desynchronize the random streams, and then the two runs are as good as
 * independent. ½ SE keeps such a run from walking on noise; 0.1% is below what one roll of a useful stat typically moves
 * DPS (≈ 0.3–1%), so real gains pass.
 */
export function rollGainThreshold(
  incumbent: RollEval,
  candidate: RollEval,
  minGain: number = ROLL_MIN_GAIN,
  noiseFactor: number = ROLL_NOISE_FACTOR,
): number {
  const v = (e: RollEval) => (e.iterations > 0 ? (e.sd * e.sd) / e.iterations : 0)
  return Math.max(minGain * Math.abs(incumbent.mean), noiseFactor * Math.sqrt(v(incumbent) + v(candidate)))
}

function abortError(): Error {
  const e = new Error('Cancelled')
  e.name = 'AbortError'
  return e
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError()
}

function moveRolls(d: RollDistribution, from: RollStat, to: RollStat, n: number): RollDistribution {
  return { ...d, [from]: (d[from] ?? 0) - n, [to]: (d[to] ?? 0) + n }
}

function normalizeSteps(steps: readonly number[]): number[] {
  const s = [...new Set(steps.map((x) => Math.floor(x)).filter((x) => Number.isFinite(x) && x >= 1))]
  return s.length ? s.sort((a, b) => b - a) : [...DEFAULT_ROLL_STEPS]
}

const movePhase = (n: number) => (n === 1 ? 'Moving 1 roll' : `Moving ${n} rolls`)

/**
 * Greedy search: start at the ER floor, then keep the best improving move of `step` rolls between two stats.
 *
 * 1. The current distribution is simulated.
 * 2. ER is brought to its floor (space.floors.er, when ER moves): ER rolls above it are freed chunk by chunk (steps
 *    coarse → fine, then single rolls), each chunk going to the stat that simulates best with it (every other movable
 *    stat with room under its cap is tried in one batch); missing ER rolls are taken the same way from the stat whose
 *    loss hurts least. The result is `start` (kept even when it simulates worse: the floor is what the rotation needs).
 * 3. Rounds: every move of `step` rolls from one movable stat to another (the source keeps ≥ its floor, the target stays
 *    ≤ its cap) is simulated in one batch; the best replaces the incumbent when it gains more than rollGainThreshold,
 *    else the next smaller step is tried. Stops after the smallest step finds nothing, or after maxRounds moves.
 *
 * A distribution is never simulated twice (cache by rollKey). Throws an AbortError when `signal` aborts.
 */
export async function searchRolls(args: RollSearchArgs): Promise<RollSearchResult> {
  const { space, evaluate, signal, onProgress } = args
  if (space.problems.length) throw new Error(space.problems.join(' '))
  const steps = normalizeSteps(args.steps ?? DEFAULT_ROLL_STEPS)
  const erSteps = steps.includes(1) ? steps : [...steps, 1]
  const maxRounds = Math.max(0, Math.floor(args.maxRounds ?? DEFAULT_ROLL_ROUNDS))
  const minGain = args.minGain ?? ROLL_MIN_GAIN
  const noiseFactor = args.noiseFactor ?? ROLL_NOISE_FACTOR
  const movable = space.movable
  const cap = (k: RollStat) => space.caps[k] ?? Number.POSITIVE_INFINITY
  const floor = (k: RollStat) => space.floors[k] ?? 0
  const has = (d: RollDistribution, k: RollStat) => d[k] ?? 0

  const cache = new Map<string, RollEval>()
  const history: RollSearchResult['history'] = []
  let evaluated = 0
  let round = 0
  let incumbent: { rolls: RollDistribution; eval?: RollEval } = { rolls: currentDistribution(space) }
  const progress = (phase: string) =>
    onProgress?.({
      phase,
      round,
      evaluated,
      best: { ...incumbent.rolls },
      ...(incumbent.eval ? { bestMean: incumbent.eval.mean } : {}),
    })

  /** evaluations of `ds` (uncached ones in one evaluate call, in order) */
  const run = async (ds: readonly RollDistribution[]): Promise<RollEval[]> => {
    throwIfAborted(signal)
    const fresh: RollDistribution[] = []
    const queued = new Set<string>()
    for (const d of ds) {
      const k = rollKey(d)
      if (cache.has(k) || queued.has(k)) continue
      queued.add(k)
      fresh.push({ ...d })
    }
    if (fresh.length) {
      const evals = await evaluate(fresh)
      throwIfAborted(signal)
      if (evals.length !== fresh.length)
        throw new Error(`evaluate returned ${evals.length} results for ${fresh.length} distributions`)
      for (const [i, d] of fresh.entries()) {
        const e = evals[i]
        if (!e) throw new Error(`evaluate returned no result for ${rollKey(d)}`)
        cache.set(rollKey(d), e)
        history.push({ rolls: d, eval: e })
      }
      evaluated += fresh.length
    }
    return ds.map(cached)
  }
  const cached = (d: RollDistribution): RollEval => {
    const e = cache.get(rollKey(d))
    if (!e) throw new Error(`${rollKey(d)} was not evaluated`)
    return e
  }
  const evalOne = async (d: RollDistribution): Promise<RollEval> => {
    await run([d])
    return cached(d)
  }
  /** the best of `ds` by mean (first on ties) */
  const pick = async (ds: readonly RollDistribution[]): Promise<{ rolls: RollDistribution; eval: RollEval }> => {
    const evals = await run(ds)
    let top: { rolls: RollDistribution; eval: RollEval } | undefined
    for (const [i, rolls] of ds.entries()) {
      const e = evals[i]
      if (e && (top === undefined || e.mean > top.eval.mean)) top = { rolls, eval: e }
    }
    if (!top) throw new Error('No distribution to evaluate')
    return top
  }

  // 1. the current distribution
  const current = incumbent.rolls
  progress('Simulating the current rolls')
  const currentEval = await evalOne(current)
  incumbent = { rolls: current, eval: currentEval }

  // 2. to the ER floor
  let d = { ...current }
  const erFloor = movable.includes('er') ? space.floors.er : undefined
  if (erFloor !== undefined && has(d, 'er') > erFloor) {
    let spare = has(d, 'er') - erFloor
    for (const s of erSteps)
      while (spare >= s) {
        const base = d
        const cands = movable
          .filter((t) => t !== 'er' && has(base, t) + s <= cap(t))
          .map((t) => moveRolls(base, 'er', t, s))
        if (!cands.length) break
        progress('Placing the freed ER rolls')
        const chosen = await pick(cands)
        d = chosen.rolls
        incumbent = chosen
        spare -= s
      }
  } else if (erFloor !== undefined && has(d, 'er') < erFloor) {
    let missing = erFloor - has(d, 'er')
    for (const s of erSteps)
      while (missing >= s) {
        const base = d
        if (has(base, 'er') + s > cap('er')) break
        const cands = movable
          .filter((t) => t !== 'er' && has(base, t) - s >= floor(t))
          .map((t) => moveRolls(base, t, 'er', s))
        if (!cands.length) break
        progress('Adding the ER rolls the rotation needs')
        const chosen = await pick(cands)
        d = chosen.rolls
        incumbent = chosen
        missing -= s
      }
    if (missing > 0)
      throw new Error(`Could not reach the ${erFloor} ER rolls the rotation needs (${has(d, 'er')} at most)`)
  }
  const start = d
  const startEval = await evalOne(start)
  incumbent = { rolls: start, eval: startEval }

  // 3. improving moves, coarse → fine
  let best = { rolls: start, eval: startEval }
  let rounds = 0
  for (let si = 0; si < steps.length && rounds < maxRounds; ) {
    const s = steps[si]
    if (s === undefined) break
    const base = best.rolls
    const cands: RollDistribution[] = []
    for (const from of movable) {
      if (has(base, from) - s < floor(from)) continue
      for (const to of movable)
        if (to !== from && has(base, to) + s <= cap(to)) cands.push(moveRolls(base, from, to, s))
    }
    if (!cands.length) {
      si++
      continue
    }
    round = rounds + 1
    progress(movePhase(s))
    const top = await pick(cands)
    if (top.eval.mean - best.eval.mean > rollGainThreshold(best.eval, top.eval, minGain, noiseFactor)) {
      best = top
      incumbent = top
      rounds++
    } else si++
  }
  progress('Done')
  const out: RollSearchResult = { start, startEval, best: best.rolls, bestEval: best.eval, history, rounds }
  if (rollKey(start) !== rollKey(current)) out.current = { rolls: current, eval: currentEval }
  return out
}

// ---------- with the team's simulation ----------

/** Where the optimized stats live (added): the member's `<name> add stats …;` statement, `RollRunArgs.line` (the default). */
export interface ScriptStatsSource {
  kind: 'script'
}

/**
 * … or a Workshop character's stats setting (added; `CustomCharacterSetup.stats` / `customStats`): the stats are
 * @osim/workshop `setupStats(item)` ("typical": its two lines summed, "custom": its values). Every distribution is
 * simulated with the Workshop list in which that item's setup is `stats: 'custom', customStats: <the distribution's
 * stats>` (withWorkshopStats; nothing else of the item, and nothing of the rotation, changes).
 */
export interface WorkshopStatsSource {
  kind: 'workshop'
  /** the saved Workshop character of the member (`custom:<item.id>`); the same id must be in `workshop` */
  item: CustomCharacter
}

export type RollStatsSource = ScriptStatsSource | WorkshopStatsSource

/** What a roll optimization needs to simulate the team. */
export interface RollRunArgs {
  engine: SimEngine
  team: Team
  version: ScriptVersion
  inventory: Inventory
  workshop: readonly WorkshopItem[]
  builds: readonly Build[]
  /** `@osim/config-gen` buildTeamConfig (with engineOsim already bound, like OptimizeSimContext) */
  buildTeamConfig: (args: BuildTeamConfigArgs) => GeneratedConfig
  engineHasOsim: boolean
  member: MemberKey
  line: ScriptStatsLine
  space: RollSpace
  goal: 'team_dps' | 'character_dps'
  /** iterations per distribution (default 300) */
  iterations?: number
  concurrency?: number
  signal?: AbortSignal
  onProgress?: (p: RollSearchProgress) => void
  /** passed to searchRolls (added) */
  steps?: readonly number[]
  maxRounds?: number
  /** where the stats live (added): absent or 'script' = the statement `line` in the rotation */
  source?: ScriptStatsSource
}

/**
 * A roll optimization of a Workshop character's stats (added): RollRunArgs without the statement. `space` is the
 * rollSpace of `setupStats(source.item)`.
 */
export interface WorkshopRollRunArgs extends Omit<RollRunArgs, 'line' | 'source'> {
  source: WorkshopStatsSource
}

/** Whether the arguments optimize a Workshop character's stats (added). */
export function isWorkshopRollRun(args: RollRunArgs | WorkshopRollRunArgs): args is WorkshopRollRunArgs {
  return args.source?.kind === 'workshop'
}

export interface RollRunResult extends RollSearchResult {
  /**
   * the best distribution's statement text — Workshop source: the line the config gets for the best stats
   * (`customStatsLine` with the member's gcsim key)
   */
  bestLine: string
  /** the rotation with it (for "Apply to the script") — Workshop source: the version's rotation, unchanged */
  bestRotation: string
  seed: string
  /**
   * Workshop source (added): the best distribution's stats as the custom line writes them (`customStatValues`, gcsim
   * keys, fractions for %) — what "Apply to the Workshop item" saves as `customStats`. Absent for the script source.
   */
  bestStats?: Record<string, number>
}

/**
 * The Workshop character with these artifact stats (added): `simulation.setup.stats` 'custom' and `customStats` =
 * the stats as the custom line writes them (`customStatValues`: rounded, zeros left out); everything else as it is.
 */
export function withWorkshopStats(item: CustomCharacter, stats: Readonly<Record<string, number>>): CustomCharacter {
  const setup = item.simulation.setup ?? {}
  return {
    ...item,
    simulation: { ...item.simulation, setup: { ...setup, stats: 'custom', customStats: customStatValues(stats) } },
  }
}

/** Iterations per distribution of a roll optimization. */
export const ROLL_ITERATIONS = 300

/** Runs `fn` over `items` with at most `limit` in flight; the first error stops new work and is rethrown. */
async function inFlight<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0
  let failure: { error: unknown } | undefined
  const worker = async () => {
    while (!failure && next < items.length) {
      if (signal?.aborted) {
        failure ??= { error: abortError() }
        return
      }
      const i = next++
      try {
        await fn(items[i] as T, i)
      } catch (e) {
        failure ??= { error: e }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  if (failure) throw failure.error
}

/** What changes per distribution: the rotation (script source) or the Workshop list (Workshop source). */
interface RollInputs {
  stats: Readonly<Record<string, number>>
  rotationOf: (rolls: RollDistribution) => string
  workshopOf: (rolls: RollDistribution) => WorkshopItem[]
}

function rollInputs(args: RollRunArgs | WorkshopRollRunArgs): RollInputs {
  const { version, space, member, team } = args
  if (!isWorkshopRollRun(args)) {
    const { line } = args
    return {
      stats: line.stats,
      rotationOf: (rolls) =>
        replaceStatsLine(version.rotation, line, renderStatsLine(line, statsWithRolls(line.stats, space, rolls))),
      workshopOf: () => [...args.workshop],
    }
  }
  const { item } = args.source
  if (member !== `custom:${item.id}`) throw new Error(`${member} is not the Workshop character "${item.name}"`)
  if (!args.workshop.some((w) => w.id === item.id))
    throw new Error(`The Workshop character "${item.name}" is not among the Workshop items`)
  if (scriptSetupOf(team, version.rotation, undefined, args.workshop).members.includes(member))
    throw new Error(
      `The script builds ${item.name} with its own "char" line, so the Workshop stats are not used in this team`,
    )
  const stats = setupStats(item)
  if (!Object.keys(stats).length) throw new Error(`${item.name}'s Workshop item adds no artifact stats to move`)
  return {
    stats,
    rotationOf: () => version.rotation,
    workshopOf: (rolls) =>
      args.workshop.map((w) => (w.id === item.id ? withWorkshopStats(item, statsWithRolls(stats, space, rolls)) : w)),
  }
}

/**
 * Runs searchRolls with each distribution simulated as the team's config with the member's stats replaced — the
 * script source: buildTeamConfig over the version with the rendered statement; the Workshop source (added): over the
 * version as it is, with the Workshop list in which the member's item has the distribution's stats as custom stats
 * (withWorkshopStats) — run with ONE seed for every distribution (common random numbers) and `iterations` (default
 * 300), the goal read like the optimizer's simulation stage (readSimMetrics). A member that cannot be simulated
 * (GeneratedConfig.unsupported) or a failed run stops the search with an error; so does, for the Workshop source, a
 * member that is not the item's, an item missing from `workshop`, a member the script builds (`char` line: the
 * Workshop stats are not used) and an item without stats.
 */
export async function runRollOptimization(args: RollRunArgs | WorkshopRollRunArgs): Promise<RollRunResult> {
  const { engine, team, version, space, member, goal, signal } = args
  const iterations = Math.max(1, Math.round(args.iterations ?? ROLL_ITERATIONS))
  const seed = roundSeed(newSeedBase(), 0)
  const inputs = rollInputs(args)
  const configOf = (rolls: RollDistribution): GeneratedConfig => {
    const cfg = args.buildTeamConfig({
      team,
      version: { ...version, rotation: inputs.rotationOf(rolls) },
      inventory: args.inventory,
      workshop: inputs.workshopOf(rolls),
      builds: [...args.builds],
      engineHasOsim: args.engineHasOsim,
    })
    if (cfg.unsupported.length)
      throw new Error(`Some members cannot be simulated: ${cfg.unsupported.map((u) => u.reason).join(' ')}`)
    return cfg
  }
  // the statement must still be in this version, and the team must be simulatable, before anything runs
  const first = configOf(currentDistribution(space))

  let last: RollSearchProgress | undefined
  const evaluate = async (ds: readonly RollDistribution[]): Promise<RollEval[]> => {
    const out: RollEval[] = new Array(ds.length)
    const before = last
    let done = 0
    await inFlight(
      ds,
      args.concurrency ?? 4,
      async (rolls, i) => {
        const cfg = configOf(rolls)
        let res: RunOutput
        try {
          res = await engine.run(cfg.text, {
            customContent: cfg.customContent,
            iterations,
            seed,
            priority: 'optimizer',
            ...(signal ? { signal } : {}),
          })
        } catch (e) {
          if (isAbortError(e) || signal?.aborted) throw isAbortError(e) ? e : abortError()
          throw new Error(
            `The simulation failed: ${e instanceof Error ? e.message : String(e)}. Check the team on the Script tab (a run there should work first).`,
          )
        }
        const m = readSimMetrics(res.result, goal, {
          gcsimKey: cfg.gcsimKeys[member],
          index: team.members.indexOf(member),
        })
        out[i] = { mean: m.goal.mean, sd: m.goal.sd, iterations: res.iterations || iterations }
        done++
        if (before)
          args.onProgress?.({ ...before, evaluated: before.evaluated + done, batch: { done, total: ds.length } })
      },
      signal,
    )
    return out
  }
  const result = await searchRolls({
    space,
    evaluate,
    ...(args.steps ? { steps: args.steps } : {}),
    ...(args.maxRounds !== undefined ? { maxRounds: args.maxRounds } : {}),
    ...(signal ? { signal } : {}),
    onProgress: (p) => {
      last = p
      args.onProgress?.(p)
    },
  })
  if (isWorkshopRollRun(args)) {
    const bestStats = customStatValues(statsWithRolls(inputs.stats, space, result.best))
    const key = first.gcsimKeys[member] ?? member
    return {
      ...result,
      bestLine: customStatsLine(key, bestStats) ?? '',
      bestRotation: version.rotation,
      seed,
      bestStats,
    }
  }
  const { line } = args
  const bestLine = renderStatsLine(line, statsWithRolls(line.stats, space, result.best))
  return { ...result, bestLine, bestRotation: replaceStatsLine(version.rotation, line, bestLine), seed }
}
