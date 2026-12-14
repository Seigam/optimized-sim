// View model of a Workshop character's stats on its Workshop page: the "Stats" card (Typical / Custom / None, the
// custom stat grid) and "Stats in teams" (per team: where the stats come from, weapon / set, the stats at the start of
// the latest run, previews, editing the team script's own `add stats` line). Pure: no React, no storage.
import type { ElementKey } from '@genshin-optimizer/gi/consts'
import type { CustomCharacter, MemberKey, ScriptVersion, Team, WorkshopItem } from '@osim/core'
import { artifactSetName, weaponName } from '@osim/inventory'
import { fromGcsimArtifactSet, fromGcsimWeapon } from '@osim/keymap'
import { renderStatsLine, replaceStatsLine, type ScriptStatsLine } from '@osim/optimizer'
import { type DmgElement, type ResultContext, resultMembers, type StartStats } from '@osim/results'
import {
  customStatLabel,
  customStatValues,
  defaultWeaponFor,
  elementLabel,
  formatStatValue,
  isFlatStatKey,
  setOverrideLabel,
  setupStatsMode,
  weaponOverrideLabel,
} from '@osim/workshop'
import { type MemberStatSource, workshopAddsStats } from '../team/memberStats'

export type StatValues = Readonly<Partial<Record<string, number>>>

// ---------------------------------------------------------------------------
// the stat grid
// ---------------------------------------------------------------------------

export interface StatField {
  /** gcsim `add stats` key */
  key: string
  label: string
  /** shown and typed as a percentage (stored as a fraction) */
  percent: boolean
  hint?: string
}

const ELEMENT_KEYS: readonly ElementKey[] = ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro']

const field = (key: string, hint?: string): StatField => ({
  key,
  label: customStatLabel(key),
  percent: !isFlatStatKey(key),
  ...(hint ? { hint } : {}),
})

/** Keys of the grid's main part (`<element>%` = the character's own element). */
const MAIN_KEYS = ['hp', 'atk', 'def', 'hp%', 'atk%', 'def%', 'er', 'em', 'cr', 'cd'] as const
/** Shown under "More stats" only when they have a value (a copied script line may write them). */
const RARE_KEYS = ['dmg%', 'atkspd%'] as const

/**
 * The fields of the stat grid for a character of `element`: HP, ATK, DEF (flat), HP%, ATK%, DEF%, Energy Recharge
 * (without the base 100%), Elemental Mastery, CRIT Rate, CRIT DMG and the own element's DMG Bonus; "More stats": the
 * other elements, Physical DMG Bonus, Healing Bonus (and DMG Bonus / ATK SPD when `values` has them).
 */
export function statFields(element: string, values: StatValues = {}): { main: StatField[]; more: StatField[] } {
  const own = `${element}%`
  const main = [
    ...MAIN_KEYS.map((k) => (k === 'er' ? field(k, 'without the base 100%') : field(k))),
    field(own),
  ]
  const more = [
    ...ELEMENT_KEYS.filter((e) => e !== element).map((e) => field(`${e}%`)),
    field('phys%'),
    field('heal'),
    ...RARE_KEYS.filter((k) => (values[k] ?? 0) !== 0).map((k) => field(k)),
  ]
  return { main, more }
}

/** The number a field shows for a stored value: percentages for % stats (0.7465 → 74.65), float noise removed. */
export function toFieldValue(key: string, value: number | undefined): number | null {
  if (value === undefined || !Number.isFinite(value)) return null
  return isFlatStatKey(key) ? value : Math.round(value * 100 * 1e6) / 1e6
}

/** The stored value of a typed number: fractions for % stats (74.65 → 0.7465), rounded as the config line writes it. */
export function fromFieldValue(key: string, shown: number): number {
  return Number(formatStatValue(key, isFlatStatKey(key) ? shown : shown / 100))
}

/** `stats` with `key` set (null / 0 removes it). */
export function withStatValue(stats: StatValues, key: string, value: number | null): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(stats)) if (v !== undefined && k !== key) out[k] = v
  if (value !== null && value !== 0) out[key] = value
  return out
}

const pct1 = new Intl.NumberFormat('en', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const int = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })

/** "74.65%", "4,780" — a stored stat value as text. */
export function statValueText(key: string, value: number): string {
  return isFlatStatKey(key) ? int.format(value) : `${pct1.format(Math.round(value * 100 * 1e6) / 1e6)}%`
}

/** "HP 4,780 · ATK 311 · CRIT Rate 61.1% …" (line order). */
export function statsSummary(values: StatValues): string {
  const parts = Object.entries(customStatValues(values)).map(([k, v]) => `${customStatLabel(k)} ${statValueText(k, v)}`)
  return parts.length ? parts.join(' · ') : 'no stats'
}

// ---------------------------------------------------------------------------
// teams
// ---------------------------------------------------------------------------

/** The member key of a Workshop character in teams. */
export const memberKeyOf = (itemId: string): MemberKey => `custom:${itemId}` as MemberKey

/** Teams that have the Workshop character as a member, in the given order. */
export function teamsWithMember<T extends Pick<Team, 'members'>>(teams: readonly T[], member: MemberKey): T[] {
  return teams.filter((t) => t.members.includes(member))
}

/** A team whose script writes the character's stats: what "Copy from <team>" copies. */
export interface StatsCopySource {
  teamId: string
  teamName: string
  /** the line's values as the Workshop line would write them */
  stats: Record<string, number>
}

/** Teams whose script has a readable `add stats` line for the member (for "Copy from <team name>"). */
export function statsCopySources(
  rows: readonly { team: Pick<Team, 'id' | 'name'>; source: MemberStatSource | undefined }[],
): StatsCopySource[] {
  const out: StatsCopySource[] = []
  for (const { team, source } of rows) {
    const s = source?.script
    if (s && 'line' in s) out.push({ teamId: team.id, teamName: team.name, stats: customStatValues(s.line.stats) })
  }
  return out
}

/**
 * Names of the teams where Workshop stats would add up with the team script's own stats line: the script writes an
 * `add stats` statement for the member (readable or not) and does not build it with a `char` line.
 */
export function addUpTeams(
  rows: readonly { team: Pick<Team, 'name'>; source: MemberStatSource | undefined }[],
): string[] {
  return rows.filter((r) => r.source?.script !== undefined && !r.source.scriptBuilt).map((r) => r.team.name)
}

/** "A", "A and B", "A, B and C" */
export function namesText(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

export type SourceTone = 'normal' | 'muted' | 'warn' | 'danger'

export interface StatSourceView {
  text: string
  tone: SourceTone
  /** the team script's stats line (editable on the page) */
  line?: { line: ScriptStatsLine; lineNumber: number }
  /** the Workshop setting reaches this team's config (the member is not built by the script) */
  usesWorkshop: boolean
}

const MODE_TEXT = { typical: 'typical stats', custom: 'custom stats', none: 'none' } as const

/**
 * Where the member's stats come from in one team: the team script's line N / the Workshop setting / both ("they add
 * up", warn) / none / built by the script / why the script's statement cannot be read. `item` is the saved Workshop
 * character (what the team's config uses). `scriptLine` = the statement's line as the team's Script tab numbers it
 * (the whole config, generated lines first: team/overview `editorLine`); undefined → no number is named.
 */
export function statSourceView(
  source: MemberStatSource | undefined,
  item: Pick<CustomCharacter, 'simulation'>,
  scriptLine?: number | undefined,
): StatSourceView {
  if (!source) return { text: 'Loading the script…', tone: 'muted', usesWorkshop: false }
  if (source.gcsimKey === undefined) return { text: 'Not simulated in this team', tone: 'muted', usesWorkshop: false }
  const key = source.gcsimKey
  const mode = setupStatsMode(item.simulation.setup)
  const workshop = !source.scriptBuilt && workshopAddsStats(item)
  const s = source.script
  const line = s && 'line' in s ? s : undefined
  const lineRef = line ? { line } : {}
  const at = scriptLine !== undefined ? `, line ${scriptLine}` : ''
  if (source.scriptBuilt)
    return {
      text: line
        ? `Built by the script (its own "${key} char" line), stats from the script's "${key} add stats" statement${scriptLine !== undefined ? ` (line ${scriptLine})` : ''}; the Workshop stats and defaults are not used`
        : `Built by the script (its own "${key} char" line); the Workshop stats and defaults are not used`,
      tone: 'muted',
      usesWorkshop: false,
      ...lineRef,
    }
  if (s && 'problem' in s)
    return {
      text: `The script's stats cannot be read: ${s.problem}${workshop ? ` (the Workshop's ${MODE_TEXT[mode]} apply too)` : ''}`,
      tone: 'danger',
      usesWorkshop: true,
    }
  if (line && workshop)
    return {
      text: `The team's script${at}, and the Workshop's ${MODE_TEXT[mode]}: they add up`,
      tone: 'warn',
      usesWorkshop: true,
      line,
    }
  if (line) return { text: `The team's script${at}`, tone: 'normal', usesWorkshop: true, line }
  if (workshop) return { text: `The Workshop's ${MODE_TEXT[mode]}`, tone: 'normal', usesWorkshop: true }
  return {
    text: 'None: no Workshop stats and no stats line in the script (no artifact stats)',
    tone: 'muted',
    usesWorkshop: true,
  }
}

function safeName(fn: () => string, fallback: string): string {
  try {
    return fn()
  } catch {
    return fallback
  }
}

/** "Favonius Lance" for a gcsim weapon key (the key itself when Genshin Optimizer does not know it). */
export function gcsimWeaponName(key: string): string {
  const go = fromGcsimWeapon(key)
  return go ? safeName(() => weaponName(go), key) : key
}

/** "Emblem of Severed Fate" for a gcsim set key (the key itself when Genshin Optimizer does not know it). */
export function gcsimSetName(key: string): string {
  const go = fromGcsimArtifactSet(key)
  return go ? safeName(() => artifactSetName(go), key) : key
}

export interface GearView {
  weapon: string
  set: string
  /** from the team: override / from the script / the Workshop default */
  weaponFrom: 'team' | 'script' | 'workshop'
  setFrom: 'team' | 'script' | 'workshop'
}

/** The member's weapon and set in a team: the team's override, the script's own lines, or the Workshop default. */
export function gearView(args: {
  team: Pick<Team, 'weaponOverrides' | 'setOverrides'>
  member: MemberKey
  item: Pick<CustomCharacter, 'base' | 'simulation'>
  items: readonly WorkshopItem[]
  scriptBuilt: boolean
}): GearView {
  const { team, member, item, items } = args
  if (args.scriptBuilt)
    return { weapon: "the script's own lines", set: "the script's own lines", weaponFrom: 'script', setFrom: 'script' }
  const s = item.simulation.setup ?? {}
  const wov = team.weaponOverrides?.[member]
  const sov = team.setOverrides?.[member]
  const weapon = wov
    ? weaponOverrideLabel(wov, items)
    : `${gcsimWeaponName(s.weapon || defaultWeaponFor(item.base.weapon))} R${s.refine ?? 3}`
  const set = sov
    ? safeName(() => setOverrideLabel(sov, items), 'Set override')
    : s.set
      ? `${gcsimSetName(s.set)} ×4`
      : 'No set'
  return { weapon, set, weaponFrom: wov ? 'team' : 'workshop', setFrom: sov ? 'team' : 'workshop' }
}

// ---------------------------------------------------------------------------
// start stats of the latest run
// ---------------------------------------------------------------------------

/**
 * The member's stats at the start of a run: the run's result matched with `resultMembers` and the Results screen's
 * context (`ctx` = team/results `resultContextFor(team, items)`); `gcsimKey` = the member's key in this team when the
 * script names it (a script `char` line). undefined when the result has no such member or no start stats.
 */
export function memberStartStats(
  result: unknown,
  args: { ctx: ResultContext; member: MemberKey; gcsimKey: string | undefined },
): StartStats | undefined {
  const { ctx, member, gcsimKey } = args
  const gcsimKeys = gcsimKey ? { ...ctx.gcsimKeys, [member]: gcsimKey } : ctx.gcsimKeys
  return resultMembers(result, { ...ctx, gcsimKeys }).find((m) => m.member === member)?.start
}

export interface StartStatView {
  key: 'cr' | 'cd' | 'atk' | 'hp' | 'er' | 'dmg'
  label: string
  value: string
  /** CRIT Rate over 100%: "12.3% over 100%" */
  warn?: string
}

const pctOne = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const pctText = (fraction: number) => `${pctOne.format(fraction * 100)}%`

const dmgElement = (element: string): DmgElement => element as DmgElement

/** CRIT Rate, CRIT DMG, ATK, HP, Energy Recharge and the own element's DMG Bonus of start stats, as text. */
export function startStatsView(start: StartStats, element: string): StartStatView[] {
  const over = start.cr - 1
  return [
    {
      key: 'cr',
      label: 'CRIT Rate',
      value: pctText(start.cr),
      ...(over > 1e-9 ? { warn: `${pctText(over)} over 100%` } : {}),
    },
    { key: 'cd', label: 'CRIT DMG', value: pctText(start.cd) },
    { key: 'atk', label: 'ATK', value: whole.format(start.atk) },
    { key: 'hp', label: 'HP', value: whole.format(start.hp) },
    { key: 'er', label: 'Energy Recharge', value: pctText(start.er) },
    {
      key: 'dmg',
      label: `${elementLabel(element)} DMG`,
      value: pctText(start.dmg[dmgElement(element)] ?? 0),
    },
  ]
}

/** One stat before → after (`changed` when the text differs). */
export interface PreviewStatView extends StartStatView {
  before: string
  changed: boolean
}

/** The start stats now and after a change of added stats (`after` = withAddedStats(...)), as text. */
export function previewView(start: StartStats, after: StartStats, element: string): PreviewStatView[] {
  const now = startStatsView(start, element)
  return startStatsView(after, element).map((a, i) => {
    const b = now[i]
    return { ...a, before: b?.value ?? '', changed: b?.value !== a.value }
  })
}

/** Whether two stat sets differ (as the config lines would write them). */
export function sameStats(a: StatValues, b: StatValues): boolean {
  const x = customStatValues(a)
  const y = customStatValues(b)
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  for (const k of keys) if (x[k] !== y[k]) return false
  return true
}

// ---------------------------------------------------------------------------
// saving an edited script line
// ---------------------------------------------------------------------------

/** The script state an editor was opened on: version, rotation and the statement (offsets into that rotation). */
export interface OpenedScriptLine {
  version: number
  rotation: string
  line: ScriptStatsLine
}

/**
 * The statement's values after an edit: the edited values, and 0 for every stat of the statement the edit cleared
 * (renderStatsLine keeps a stat that is missing from its input as written).
 */
export function editedLineStats(line: ScriptStatsLine, edited: StatValues): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of Object.keys(line.stats)) out[k] = 0
  for (const [k, v] of Object.entries(edited)) if (v !== undefined) out[k] = v
  return out
}

export type ScriptStatsSave =
  | { kind: 'save'; rotation: string; text: string }
  | { kind: 'same' }
  | { kind: 'changed'; message: string }

/**
 * What "Save to the team's script" saves: the rotation of `latest` with the statement replaced by the edited one —
 * only when the script is still the version the editor was opened on (otherwise 'changed', nothing is saved); 'same'
 * when the edit writes the statement as it is.
 */
export function scriptStatsSave(args: {
  opened: OpenedScriptLine
  latest: Pick<ScriptVersion, 'n' | 'rotation'> | undefined
  edited: StatValues
}): ScriptStatsSave {
  const { opened, latest } = args
  if (!latest || latest.n !== opened.version || latest.rotation !== opened.rotation)
    return {
      kind: 'changed',
      message: `Not saved: the team's script changed since the editor was opened (${
        latest ? `v${opened.version} → v${latest.n}` : 'it is gone'
      }). Cancel and edit again to start from the current script.`,
    }
  const text = renderStatsLine(opened.line, editedLineStats(opened.line, args.edited))
  if (text === opened.line.text) return { kind: 'same' }
  try {
    return { kind: 'save', rotation: replaceStatsLine(latest.rotation, opened.line, text), text }
  } catch (e) {
    return { kind: 'changed', message: `Not saved: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** The new script version's note. */
export function scriptStatsNote(name: string): string {
  return `${name}'s stats edited in the Workshop`
}
