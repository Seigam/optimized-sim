// Substat rolls of a build written in the script (Optimize screen, "Substat rolls · <name>"): the screen's adapters
// over @osim/optimizer rolls.ts — whose stats can be optimized (the script's statement, or a Workshop character's own
// Typical / Custom stats when the script has none), the per-member form, the ER floor (from the team's energy
// calculation, or ER kept as written), the table rows, the result view and what "Apply to the script" / "Apply to the
// Workshop item" saves. Pure.
import { canonicalGcsimName, scanScriptSetup } from '@osim/config-gen'
import type { CustomCharacter, EnergyNeeds, MemberKey, Script, ScriptVersion, Team } from '@osim/core'
import {
  currentDistribution,
  DEFAULT_MOVABLE,
  energyPercentilePhrase,
  erFloorRolls,
  findScriptStatsLine,
  guessMainStats,
  type MainStats,
  memberEnergy,
  ROLL_VALUE,
  type RollDistribution,
  type RollEval,
  type RollRunResult,
  type RollSpace,
  type RollStat,
  replaceStatsLine,
  rollKey,
  rollSpace,
  type ScriptStatsLine,
  statsWithRolls,
  withWorkshopStats,
} from '@osim/optimizer'
import type { WorkshopDraft } from '@osim/storage'
import { customStatsLine, customStatValues, setupStats, setupStatsMode } from '@osim/workshop'
import type { MemberStatSource } from '../memberStats'
import { nf0, nf1 } from './display'

export type RollGoal = 'team_dps' | 'character_dps'

/** The roll form of one member (each member keeps its own on the Optimize screen). */
export interface RollForm {
  main: MainStats
  movable: RollStat[]
  /** without a usable energy calculation ER keeps its whole rolls, unless this is on (ER may move freely) */
  erFree: boolean
  goal: RollGoal
  /** iterations per distribution */
  iterations: number
}

export const DEFAULT_ROLL_ITERATIONS = 300
export const ROLL_ITERATIONS_MIN = 30
export const ROLL_ITERATIONS_MAX = 5000

/** A new form: main stats guessed from the statement's totals, the default movable stats, Team DPS, 300 iterations. */
export function defaultRollForm(stats: Readonly<Record<string, number>>, element: string | undefined): RollForm {
  return {
    main: guessMainStats(stats, element ?? ''),
    movable: [...DEFAULT_MOVABLE],
    erFree: false,
    goal: 'team_dps',
    iterations: DEFAULT_ROLL_ITERATIONS,
  }
}

// ---------- labels and values ----------

const ROLL_LABEL: Record<RollStat, string> = {
  er: 'ER',
  cr: 'Crit Rate',
  cd: 'Crit DMG',
  'atk%': 'ATK%',
  'hp%': 'HP%',
  'def%': 'DEF%',
  em: 'EM',
  atk: 'Flat ATK',
  hp: 'Flat HP',
  def: 'Flat DEF',
}

/** "ER", "Crit Rate", "ATK%", "Flat ATK" (chips, table rows). */
export function rollStatLabel(stat: RollStat): string {
  return ROLL_LABEL[stat]
}

const MAIN_LABEL: Record<string, string> = {
  er: 'Energy Recharge',
  cr: 'Crit Rate',
  cd: 'Crit DMG',
  'atk%': 'ATK%',
  'hp%': 'HP%',
  'def%': 'DEF%',
  em: 'Elemental Mastery',
  heal: 'Healing Bonus',
  'phys%': 'Physical DMG',
}

/** A main stat choice (gcsim key): "Energy Recharge", "Hydro DMG", "Crit Rate". */
export function mainStatLabel(key: string): string {
  const known = MAIN_LABEL[key]
  if (known) return known
  const ele = /^([a-z]+)%$/.exec(key)?.[1]
  return ele ? `${ele.charAt(0).toUpperCase()}${ele.slice(1)} DMG` : key
}

const FLAT = new Set(['em', 'atk', 'hp', 'def'])

/** A value as gcsim writes it, for reading: 1.1008 (ER) → "110.1%", 120 (EM) → "120". */
export function statValueText(key: string, v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '—'
  return FLAT.has(key) ? nf0.format(v) : `${nf1.format(v * 100)}%`
}

/** "ER 14 · Crit Rate 9 · Crit DMG 20" */
export function distributionText(d: RollDistribution, order: readonly RollStat[]): string {
  return order
    .filter((s) => d[s] !== undefined)
    .map((s) => `${ROLL_LABEL[s]} ${nf0.format(d[s] ?? 0)}`)
    .join(' · ')
}

// ---------- whose stats ----------

/** The Workshop stats settings that put stats into a config. */
export type WorkshopStatsKind = 'typical' | 'custom'

/** The script source: the member's own `<name> add stats …;` statement in the rotation ("Apply to the script"). */
export interface ScriptRollSource {
  kind: 'script'
  line: ScriptStatsLine
  /** the member's gcsim key */
  key: string
  /**
   * the member's Workshop item adds stats too (Typical / Custom with values): in this team's config they add up with
   * the statement; only the statement's rolls move
   */
  workshopAddsUp?: { mode: WorkshopStatsKind } | undefined
}

/**
 * The Workshop source: a Workshop character whose team script has no stats statement for it (and no `char` line), and
 * whose saved item adds stats ("Apply to the Workshop item"; the item's stats go into every team with the character).
 */
export interface WorkshopRollSource {
  kind: 'workshop'
  /** the member's gcsim key */
  key: string
  /** the saved Workshop character */
  item: CustomCharacter
  mode: WorkshopStatsKind
  /** @osim/workshop setupStats(item): typical = its two lines summed */
  stats: Record<string, number>
  /** the line the config gets for these stats (customStatsLine; typical: its two lines as one) */
  text: string
}

export type RollSource = ScriptRollSource | WorkshopRollSource

/** Why a member's rolls cannot be optimized. */
export interface RollProblem {
  problem: string
  key: string | undefined
  /** 'workshop': a Workshop character without Workshop stats and without a statement (choose Custom / Typical stats …) */
  fix?: 'workshop' | undefined
}

/** A member's stats statement in the rotation (gcsim key `key`), its Workshop stats, or why neither can be optimized. */
export type RollLine = RollSource | RollProblem

/** Whether the member's rolls can be optimized (a script or Workshop source). */
export function isRollSource(r: RollLine | undefined): r is RollSource {
  return !!r && 'kind' in r
}

/** The member's statement in the rotation (the script source), or why there is none. */
export function memberRollLine(rotation: string | undefined, key: string | undefined): ScriptRollSource | RollProblem {
  if (!key) return { problem: 'This member is not simulated in this team.', key }
  if (!rotation?.trim()) return { problem: 'The team has no script yet.', key }
  const found = findScriptStatsLine(rotation, key)
  return 'line' in found ? { kind: 'script', line: found.line, key } : { problem: found.problem, key }
}

/** Whether the rotation has any `<key> add stats …` statement (readable or not; names resolved like config-gen's). */
function scriptHasStatsStatement(rotation: string, key: string): boolean {
  const want = canonicalGcsimName(key) ?? key
  try {
    return scanScriptSetup(rotation).statements.some(
      (s) =>
        s.kind === 'add' &&
        s.name !== undefined &&
        (canonicalGcsimName(s.name) ?? s.name) === want &&
        /^\S+\s+add\s+stats\b/.test(rotation.slice(s.from, s.to)),
    )
  } catch {
    return true
  }
}

/**
 * Whose stats the roll optimizer can move for a member: the script's own statement (as memberRollLine; with
 * `workshopAddsUp` when the member's Workshop item adds stats on top), else — a Workshop character (`item`) that the
 * script neither builds (`char` line) nor writes a stats statement for — its Workshop stats when they add any
 * (Typical, or Custom with values); otherwise why not (`fix: 'workshop'` when choosing Workshop stats would do).
 */
export function memberRollSource(args: {
  rotation: string | undefined
  key: string | undefined
  /** the member's saved Workshop character (Workshop / engine-bound members); undefined for inventory characters */
  item?: CustomCharacter | undefined
  /** the script builds the member with its own `char` line (the Workshop stats are not used) */
  scriptBuilt?: boolean | undefined
}): RollLine {
  const { rotation, key, item } = args
  const found = memberRollLine(rotation, key)
  if (!item || args.scriptBuilt || !key || !rotation?.trim()) return found
  const mode = setupStatsMode(item.simulation.setup)
  const stats = setupStats(item)
  const adds: WorkshopStatsKind | undefined = mode !== 'none' && Object.keys(stats).length > 0 ? mode : undefined
  if ('line' in found) return adds ? { ...found, workshopAddsUp: { mode: adds } } : found
  // several statements, or one that cannot be read: the script's problem (the Workshop stats add up with it)
  if (scriptHasStatsStatement(rotation, key)) return found
  if (adds) return { kind: 'workshop', key, item, mode: adds, stats, text: customStatsLine(key, stats) ?? '' }
  return {
    problem:
      mode === 'none'
        ? `${item.name}’s Workshop item has no artifact stats (Stats: None), and the script has no "${key} add stats …;" statement.`
        : `${item.name}’s Workshop item has Custom stats without values, and the script has no "${key} add stats …;" statement.`,
    key,
    fix: 'workshop',
  }
}

/** The stats a source optimizes (the statement's / the Workshop item's). */
export function sourceStats(source: RollSource): Readonly<Record<string, number>> {
  return source.kind === 'script' ? source.line.stats : source.stats
}

/** "Pingmo’s Workshop stats (Custom)" */
export function workshopStatsLabel(name: string, mode: WorkshopStatsKind): string {
  return `${name}’s Workshop stats (${mode === 'typical' ? 'Typical' : 'Custom'})`
}

// ---------- the teams that use a Workshop item's stats ----------

/** Teams with the Workshop character, by where its stats come from there. */
export interface WorkshopStatsTeams {
  /** the Workshop stats alone: the script has no stats statement for the member and does not build it */
  uses: string[]
  /** the Workshop stats on top of the script's own statement (they add up) */
  addsUp: string[]
  /** every team with the member (their runs depend on the item's version) */
  all: string[]
}

/**
 * The teams of `rows` (the teams with the member and where its stats come from there: memberStatSource) by whether
 * they use the Workshop stats alone, add them up with their script's own statement, or not at all (the script builds
 * the member). Rows still loading (no source) only count in `all`.
 */
export function workshopStatsTeams(
  rows: readonly { team: Pick<Team, 'name'>; source: MemberStatSource | undefined }[],
): WorkshopStatsTeams {
  const out: WorkshopStatsTeams = { uses: [], addsUp: [], all: [] }
  for (const { team, source } of rows) {
    out.all.push(team.name)
    if (!source || source.scriptBuilt || source.gcsimKey === undefined) continue
    if (source.script === undefined) out.uses.push(team.name)
    else out.addsUp.push(team.name)
  }
  return out
}

/** "A", "A and B", "A, B and C" */
export function namesText(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * What the Workshop stats reach, for the panel (before applying) and after a save: "Every team with Pingmo that has
 * no stats statement of its own gets these Workshop stats: A and B. In C they add up with the script’s own statement."
 */
export function workshopTeamsText(name: string, teams: WorkshopStatsTeams | undefined): string {
  if (!teams) return `These are the Workshop stats every team with ${name} gets unless its script builds ${name}.`
  const uses = teams.uses.length
    ? `Every team with ${name} that has no stats statement of its own gets these Workshop stats: ${namesText(teams.uses)}.`
    : `No team with ${name} uses these Workshop stats alone.`
  const addsUp = teams.addsUp.length
    ? ` In ${namesText(teams.addsUp)} they add up with the script’s own statement.`
    : ''
  return `${uses}${addsUp}`
}

// ---------- ER floor ----------

export interface ErFloor {
  /** whole ER rolls the search keeps at least; undefined = no floor */
  rolls: number | undefined
  /**
   * energy: from the team's energy calculation · kept: ER keeps its whole rolls (no usable calculation) ·
   * free: ER may move freely · fixed: ER is not a movable stat (it stays as written)
   */
  source: 'energy' | 'kept' | 'free' | 'fixed'
  /** energy: the ER needed at the percentile and the ER in the run (GO units, 241.0 = 241%) */
  required?: number
  erInRun?: number
  /** energy: the ER rolls the statement had in the calculation's script version (Workshop source: the item's now) */
  runRolls?: number
  /** energy: the script version of the calculation */
  scriptVersion?: number
  /** kept / free with a calculation: why it gives no floor */
  reason?: string
}

export interface RollSetupArgs {
  /** the statement (script source), or `{ stats }` of the Workshop stats (Workshop source, with `workshop`) */
  line: Pick<ScriptStatsLine, 'stats'>
  /** the member's gcsim key (to find the statement in the calculation's script version) */
  key: string
  form: RollForm
  member: MemberKey
  name: string
  record: EnergyNeeds | null | undefined
  percentile: number
  /** the team's script (the calculation's version: the ER rolls the statement had in that run) */
  script?: Pick<Script, 'versions'> | null | undefined
  /**
   * (added) The Workshop source: the energy calculation counts the item's current ER rolls, but only while it is up to
   * date for the team; `stale` = what changed since (the Energy card's check, energyStaleness) — then it gives no floor.
   */
  workshop?: { stale: string | undefined } | undefined
}

export interface RollSetup {
  space: RollSpace
  floor: ErFloor
}

type EnergyFloor = { floor: ErFloor } | { reason: string | undefined }

function energyFloor(args: RollSetupArgs, base: RollSpace): EnergyFloor {
  const { record, member, percentile, name, script, form, key, workshop } = args
  if (!record) return { reason: undefined }
  // the Workshop stats of the calculation are known only while it is up to date (the item's version is in its inputs)
  if (workshop?.stale)
    return {
      reason: `The energy calculation is out of date (${workshop.stale}), so it gives no ER floor for ${name}'s Workshop stats.`,
    }
  const e = memberEnergy({ record, member, percentile })
  if (!e.samples) return { reason: `${name} is not in the last energy calculation.` }
  if (e.noBursts) return { reason: `The energy run counted no burst of ${name}.` }
  if (e.required === null)
    return { reason: `${name}'s burst is not reachable by ER at ${energyPercentilePhrase(percentile)}.` }
  if (typeof e.required !== 'number' || e.erNow === undefined || e.basis !== 'engine')
    return {
      reason: `The energy calculation gives no ER need for ${name}'s ${workshop ? 'Workshop stats' : 'statement'}.`,
    }
  // the ER rolls the statement had when the calculation ran (the script may have changed since, e.g. by Apply); the
  // Workshop source: the item's stats now (the calculation is up to date, so they are the ones it ran with)
  const runVersion = workshop ? undefined : script?.versions.find((v) => v.n === record.scriptVersion)
  const runLine = runVersion ? findScriptStatsLine(runVersion.rotation, key) : undefined
  const runSpace =
    runLine && 'line' in runLine
      ? rollSpace({ stats: runLine.line.stats, main: form.main, movable: form.movable })
      : base
  const runRolls = runSpace.current['er']
  // floors count whole rolls (each stat keeps its fractional part), so start from the run's whole ER rolls: from the
  // fractional count the floor could come out one roll above what the rotation needs
  const rolls = erFloorRolls({
    currentErRolls: currentDistribution(runSpace)['er'] ?? 0,
    required: e.required,
    erInRun: e.erNow,
  })
  return {
    floor: {
      rolls,
      source: 'energy',
      required: e.required,
      erInRun: e.erNow,
      ...(runRolls !== undefined ? { runRolls } : {}),
      scriptVersion: record.scriptVersion,
    },
  }
}

/**
 * The search space of the form and its ER floor: from the energy calculation at the percentile (erFloorRolls: the
 * ER rolls the statement had in that run + the ER it lacked or had to spare, in rolls), or — without a usable
 * calculation — ER keeps its whole rolls unless the form lets it move freely. ER not movable: no floor.
 */
export function rollSetup(args: RollSetupArgs): RollSetup {
  const { line, form } = args
  const base = rollSpace({ stats: line.stats, main: form.main, movable: form.movable })
  let floor: ErFloor
  if (!form.movable.includes('er')) floor = { rolls: undefined, source: 'fixed' }
  else {
    const e = energyFloor(args, base)
    if ('floor' in e) floor = e.floor
    else {
      const reason = e.reason !== undefined ? { reason: e.reason } : {}
      floor = form.erFree
        ? { rolls: undefined, source: 'free', ...reason }
        : { rolls: Math.max(0, currentDistribution(base)['er'] ?? 0), source: 'kept', ...reason }
    }
  }
  const space =
    floor.rolls === undefined
      ? base
      : rollSpace({ stats: line.stats, main: form.main, movable: form.movable, erFloor: floor.rolls })
  return { space, floor }
}

// ---------- tables ----------

export interface RollRow {
  stat: RollStat
  label: string
  /** the statement's value now */
  value: string
  /** one average 5★ roll */
  roll: string
  /** substat rolls now (fractional) */
  now: number | undefined
  floor: number | undefined
  cap: number | undefined
}

/** One row per movable stat: value in the statement (or the Workshop stats: `{ stats }`), one roll, rolls now, floor, cap. */
export function rollRows(line: Pick<ScriptStatsLine, 'stats'>, space: RollSpace): RollRow[] {
  return space.movable.map((stat) => ({
    stat,
    label: ROLL_LABEL[stat],
    value: statValueText(stat, line.stats[stat] ?? 0),
    roll: statValueText(stat, ROLL_VALUE[stat]),
    now: space.current[stat],
    floor: space.floors[stat],
    cap: space.caps[stat],
  }))
}

export interface RollColumn {
  id: 'current' | 'start' | 'best'
  label: string
  rolls: RollDistribution
  eval: RollEval
  /** mean vs. the current distribution's (undefined for the current one) */
  vsCurrent: number | undefined
}

export interface RollResultView {
  columns: RollColumn[]
  rows: { stat: RollStat; label: string; rolls: (number | undefined)[]; bestValue: string; delta: number }[]
  /** the best distribution is the current one */
  same: boolean
}

/** current → start (ER floor) → best, per stat (the run's line — or `{ stats }` of its Workshop stats — and space). */
export function rollResultView(
  line: Pick<ScriptStatsLine, 'stats'>,
  space: RollSpace,
  result: RollSearchLike,
): RollResultView {
  const cur = result.current ?? { rolls: result.start, eval: result.startEval }
  const columns: RollColumn[] = [
    { id: 'current', label: 'Current', rolls: cur.rolls, eval: cur.eval, vsCurrent: undefined },
  ]
  const vs = (e: RollEval) => (cur.eval.mean ? e.mean / cur.eval.mean - 1 : undefined)
  if (result.current)
    columns.push({
      id: 'start',
      label: 'Start · ER floor',
      rolls: result.start,
      eval: result.startEval,
      vsCurrent: vs(result.startEval),
    })
  columns.push({ id: 'best', label: 'Best', rolls: result.best, eval: result.bestEval, vsCurrent: vs(result.bestEval) })
  const best = statsWithRolls(line.stats, space, result.best)
  return {
    columns,
    rows: space.movable.map((stat) => ({
      stat,
      label: ROLL_LABEL[stat],
      rolls: columns.map((c) => c.rolls[stat]),
      bestValue: statValueText(stat, best[stat]),
      delta: (result.best[stat] ?? 0) - (cur.rolls[stat] ?? 0),
    })),
    same: rollKey(result.best) === rollKey(cur.rolls),
  }
}
type RollSearchLike = Pick<RollRunResult, 'start' | 'startEval' | 'best' | 'bestEval' | 'current'>

// ---------- Apply to the script ----------

export interface RollRunSource {
  /** the script version the run used and its rotation */
  scriptVersion: number
  rotation: string
  gcsimKey: string
  line: ScriptStatsLine
  bestLine: string
  bestRotation: string
}

/**
 * What "Apply to the script" would save: the run's best rotation when the script is still the run's version; the
 * latest rotation with the statement replaced when only other lines changed since; nothing when the best is the
 * statement as it stands ('same'), it is already in the script ('applied') or the statement changed ('changed').
 */
export type ApplyPlan =
  | { kind: 'save'; rotation: string }
  | { kind: 'same' }
  | { kind: 'applied'; version: number }
  | { kind: 'changed' }

const norm = (s: string) => s.trim().replace(/\s+/g, ' ')

export function applyPlan(latest: Pick<ScriptVersion, 'n' | 'rotation'> | undefined, run: RollRunSource): ApplyPlan {
  if (norm(run.bestLine) === norm(run.line.text)) return { kind: 'same' }
  if (!latest) return { kind: 'changed' }
  const found = findScriptStatsLine(latest.rotation, run.gcsimKey)
  if (!('line' in found)) return { kind: 'changed' }
  const now = norm(found.line.text)
  if (now === norm(run.bestLine)) return { kind: 'applied', version: latest.n }
  if (now !== norm(run.line.text)) return { kind: 'changed' }
  if (latest.n === run.scriptVersion && latest.rotation === run.rotation)
    return { kind: 'save', rotation: run.bestRotation }
  return { kind: 'save', rotation: replaceStatsLine(latest.rotation, found.line, run.bestLine) }
}

/** The new script version's note: "Substat rolls of Pingmo (Optimize): ER 18 → 14 · Crit DMG 20 → 24". */
export function applyNote(name: string, view: RollResultView): string {
  const changes = view.rows
    .filter((r) => r.delta !== 0)
    .map((r) => `${r.label} ${nf0.format(r.rolls[0] ?? 0)} → ${nf0.format(r.rolls.at(-1) ?? 0)}`)
  return `Substat rolls of ${name} (Optimize)${changes.length ? `: ${changes.join(' · ')}` : ''}`
}

// ---------- Apply to the Workshop item ----------

/** What a Workshop run used and found. */
export interface WorkshopRunSource {
  itemId: string
  /** the item's stats when the run started (setupStats) */
  stats: Readonly<Record<string, number>>
  /** the best distribution's stats (RollRunResult.bestStats) */
  best: Readonly<Record<string, number>>
}

/**
 * What "Apply to the Workshop item" would save: the best stats as Custom stats (`typical`: the item has Typical stats,
 * which become Custom); nothing when the best is the stats as they stand ('same'), the item already has them
 * ('applied', its version) or its stats are no longer the run's (changed, or the item is gone: 'changed').
 */
export type WorkshopApplyPlan =
  | { kind: 'save'; customStats: Record<string, number>; typical: boolean }
  | { kind: 'same' }
  | { kind: 'applied'; version: number }
  | { kind: 'changed' }

/** Whether two stat sets are the same as a custom stats line writes them. */
function sameStats(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): boolean {
  const x = customStatValues(a)
  const y = customStatValues(b)
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  for (const k of keys) if (x[k] !== y[k]) return false
  return true
}

/** The plan against the item as saved now (`item`: the member's Workshop character, undefined when gone). */
export function workshopApplyPlan(item: CustomCharacter | undefined, run: WorkshopRunSource): WorkshopApplyPlan {
  if (sameStats(run.best, run.stats)) return { kind: 'same' }
  if (!item || item.id !== run.itemId) return { kind: 'changed' }
  const now = setupStats(item)
  if (sameStats(now, run.best)) return { kind: 'applied', version: item.version }
  if (!sameStats(now, run.stats)) return { kind: 'changed' }
  return {
    kind: 'save',
    customStats: customStatValues(run.best),
    typical: setupStatsMode(item.simulation.setup) === 'typical',
  }
}

/** The item with these stats as Custom stats, ready for saveWorkshopItem (storage-managed fields left out). */
export function workshopStatsDraft(
  item: CustomCharacter,
  customStats: Readonly<Record<string, number>>,
): WorkshopDraft {
  const { version: _v, createdAt: _c, updatedAt: _u, ...draft } = withWorkshopStats(item, customStats)
  return draft
}
