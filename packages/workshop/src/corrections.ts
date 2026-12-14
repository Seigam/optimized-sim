// Character corrections (CharacterCorrection, engine/OSIM.md §5.5): built-in defaults from GO's data,
// talent tables from the engine's talents.json, the engine JSON, which corrections a team gets, the
// constellation-gated buffs, and short summaries / diffs for lists and the history.
import { type CharacterKey, charKeyToLocCharKey, isCharacterKey } from '@genshin-optimizer/gi/consts'
import { allStats } from '@genshin-optimizer/gi/stats'
import type {
  CharacterCorrection,
  CustomBuff,
  EngineTalentTable,
  MemberKey,
  TalentsManifest,
  WorkshopItem,
} from '@osim/core'
import { characterName, type FormulaCorrection } from '@osim/inventory'
import { fmtNum, statLabel } from './keys'

export const CONSTELLATIONS = ['1', '2', '3', '4', '5', '6'] as const
export type ConsKey = (typeof CONSTELLATIONS)[number]
export const BASE_STATS = ['hp', 'atk', 'def'] as const
export type BaseStatKey = (typeof BASE_STATS)[number]
export const BASE_STAT_LABEL: Record<BaseStatKey, string> = { hp: 'HP', atk: 'ATK', def: 'DEF' }

// ---------------------------------------------------------------------------
// built-in values (GO's data)
// ---------------------------------------------------------------------------

export interface CorrectionDefaults {
  /** level 90 (A6) base values, not rounded */
  hp: number
  atk: number
  def: number
  /** ascension bonus stat and its A6 value in GO units (critRate_: 19.2) */
  ascensionStat: { key: string; value: number }
  /** burst energy cost in GO's data, when it can be read (the engine has its own copy) */
  energyCost?: number
}

interface CharData {
  lvlCurves: { key: 'hp' | 'atk' | 'def'; base: number; curve: string }[]
  ascensionBonus: Record<string, number[]>
}

const isTraveler = (key: string) => /^Traveler[A-Z]/.test(key)

/** GO skillParam keys of a character (Travelers have one per gender). */
export function skillParamKeys(key: CharacterKey): string[] {
  return isTraveler(key) ? [`${key}F`, `${key}M`] : [key]
}

const constOf = (v: unknown): number | undefined =>
  Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number' && x === v[0])
    ? (v[0] as number)
    : typeof v === 'number'
      ? v
      : undefined

/** Built-in level 90 values of a real character (GO's data), undefined for unknown keys. */
export function correctionDefaults(key: CharacterKey): CorrectionDefaults | undefined {
  if (!isCharacterKey(key)) return undefined
  const data = (allStats.char.data as unknown as Record<string, CharData | undefined>)[charKeyToLocCharKey(key)]
  if (!data?.lvlCurves) return undefined
  const curves = allStats.char.expCurve as unknown as Record<string, Record<string, number>>
  const at90 = (k: BaseStatKey) => {
    const c = data.lvlCurves.find((x) => x.key === k)
    if (!c) return 0
    return c.base * (curves[c.curve]?.['90'] ?? 1) + (data.ascensionBonus[k]?.[6] ?? 0)
  }
  const ascKey = Object.keys(data.ascensionBonus).find((k) => k !== 'hp' && k !== 'atk' && k !== 'def') ?? 'atk_'
  const raw = data.ascensionBonus[ascKey]?.[6] ?? 0
  const out: CorrectionDefaults = {
    hp: at90('hp'),
    atk: at90('atk'),
    def: at90('def'),
    ascensionStat: { key: ascKey, value: Math.round((ascKey.endsWith('_') ? raw * 100 : raw) * 1e6) / 1e6 },
  }
  const params = (allStats.char.skillParam as unknown as Record<string, Record<string, unknown[]> | undefined>)[
    skillParamKeys(key)[0] ?? key
  ]
  const burst = (params?.['burst'] ?? []).map(constOf)
  for (let i = burst.length - 1; i >= 0; i--) {
    const v = burst[i]
    if (v !== undefined && v >= 20 && v <= 100 && v % 10 === 0) {
      out.energyCost = v
      break
    }
  }
  return out
}

/** Rounds a default for display and for "is this the default?" comparisons (2 decimals). */
export const round2 = (n: number) => Math.round(n * 100) / 100

// ---------------------------------------------------------------------------
// talent tables (talents.json)
// ---------------------------------------------------------------------------

/** The manifest entry of a GO character (gcsim key = normalized GO key; Travelers: lumine/aether + element). */
export function manifestTables(
  manifest: TalentsManifest | null | undefined,
  key: CharacterKey,
): { gcsimKey: string; tables: EngineTalentTable[] } | undefined {
  if (!manifest) return undefined
  const n = key.toLowerCase().replace(/[^0-9a-z]/g, '')
  const candidates = isTraveler(key)
    ? [`lumine${n.slice('traveler'.length)}`, `aether${n.slice('traveler'.length)}`]
    : [n]
  for (const k of candidates) {
    const entry = manifest.characters[k]
    if (entry) return { gcsimKey: k, tables: entry.tables }
  }
  return undefined
}

/**
 * The engine's opt-in beta kit of a GO character (talents.json `betaKit`, osim ≥ 0.6.0), e.g. Keqing →
 * `{ label: "GI 7.4 beta (v7.3.50)" }`; undefined when the engine has none (or an older talents.json).
 */
export function manifestBetaKit(
  manifest: TalentsManifest | null | undefined,
  key: CharacterKey,
): { gcsimKey: string; label: string } | undefined {
  const mt = manifestTables(manifest, key)
  const kit = mt ? manifest?.characters[mt.gcsimKey]?.betaKit : undefined
  return mt && kit && typeof kit.label === 'string' ? { gcsimKey: mt.gcsimKey, label: kit.label } : undefined
}

/** gcsim keys of every character the engine has a beta kit for (talents.json `betaKit`), sorted. */
export function betaKitCharacters(manifest: TalentsManifest | null | undefined): string[] {
  if (!manifest) return []
  return Object.entries(manifest.characters)
    .filter(([, e]) => e?.betaKit && typeof e.betaKit.label === 'string')
    .map(([k]) => k)
    .sort()
}

/**
 * A correction's beta kit against the engine's talents.json: the problem when `betaKit` is on but the engine (this
 * talents.json) has no beta kit for the character (the engine would refuse the fix); undefined otherwise or without
 * a manifest.
 */
export function correctionBetaKitIssue(
  c: Pick<CharacterCorrection, 'character' | 'betaKit'>,
  manifest: TalentsManifest | null | undefined,
): { path: string; message: string } | undefined {
  if (!c.betaKit || !manifest) return undefined
  if (manifestBetaKit(manifest, c.character)) return undefined
  return { path: 'betaKit', message: 'This engine build has no beta kit for this character; switch the beta kit off' }
}

const isNumberRow = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number')

/** The rows of a (nested) table, depth first: every innermost array of numbers. */
export function tableRows(values: unknown): number[][] {
  if (isNumberRow(values)) return [values]
  if (!Array.isArray(values)) return []
  return values.flatMap((v) => tableRows(v))
}

/** The table with its rows replaced, in row order (same nesting). */
export function mapTableRows(values: unknown, fn: (row: number[], index: number) => number[]): unknown {
  let i = 0
  const walk = (v: unknown): unknown => {
    if (isNumberRow(v)) return fn(v, i++)
    if (Array.isArray(v)) return v.map(walk)
    return v
  }
  return walk(values)
}

/** The table with one row replaced. */
export function setTableRow(values: unknown, index: number, row: number[]): unknown {
  return mapTableRows(values, (r, i) => (i === index ? row : r))
}

/** Same nesting and lengths. */
export function sameTableShape(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' || typeof b === 'number') return typeof a === 'number' && typeof b === 'number'
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every((x, i) => sameTableShape(x, b[i]))
}

/** Equal within `eps` (and the same shape). */
export function tablesEqual(a: unknown, b: unknown, eps = 1e-9): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= eps
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every((x, i) => tablesEqual(x, b[i], eps))
}

/** Problems of a correction's tables against the engine's tables of that character. */
export function correctionTableIssues(
  c: Pick<CharacterCorrection, 'talents'>,
  tables: readonly EngineTalentTable[],
): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = []
  for (const [name, values] of Object.entries(c.talents ?? {})) {
    const t = tables.find((x) => x.name === name)
    if (!t) out.push({ path: `talents.${name}`, message: `The engine has no talent table "${name}"` })
    else if (!sameTableShape(values, t.values))
      out.push({ path: `talents.${name}`, message: `Talent table "${name}" does not have the engine's shape` })
  }
  return out
}

// ---------------------------------------------------------------------------
// engine JSON (registerCustomContent `corrections`)
// ---------------------------------------------------------------------------

export interface EngineCorrection {
  character: string
  baseFactor?: Partial<Record<BaseStatKey, number>>
  ascensionStat?: { stat: string; value: number }
  tables?: Record<string, unknown>
  disabledCons?: number[]
  energyCost?: number
  /** simulate with the engine's beta kit (osim ≥ 0.6.0); only written when on */
  betaKit?: true
}

/** Constellations whose built-in effect the correction switches off (1–6). */
export function disabledCons(c: Pick<CharacterCorrection, 'cons'>): number[] {
  return CONSTELLATIONS.filter((n) => c.cons?.[n]?.builtIn === false).map(Number)
}

/** Whether a correction changes anything the engine applies (everything but the constellation buffs). */
export function hasEngineEffect(c: CharacterCorrection): boolean {
  return (
    Object.values(c.base ?? {}).some((v) => v !== undefined) ||
    c.ascensionStat !== undefined ||
    Object.keys(c.talents ?? {}).length > 0 ||
    disabledCons(c).length > 0 ||
    c.energyCost !== undefined ||
    c.betaKit === true
  )
}

/** Nothing set at all (equals the built-in character). */
export function isEmptyCorrection(c: CharacterCorrection): boolean {
  return !hasEngineEffect(c) && !CONSTELLATIONS.some((n) => (c.cons?.[n]?.buffIds.length ?? 0) > 0)
}

/**
 * The engine form of a correction (engine/OSIM.md §5.5): base stats as factors of the built-in level 90 values,
 * the ascension stat as `{ stat, value }`, tables as stored, switched-off constellations, energy cost, and
 * `betaKit: true` only when the beta kit is on (the JSON of other corrections is unchanged).
 * `character`: the key to send (the config's gcsim key); default the GO key. null when nothing reaches the engine.
 */
export function correctionToEngine(
  c: CharacterCorrection,
  opts: { character?: string | undefined } = {},
): EngineCorrection | null {
  if (!hasEngineEffect(c)) return null
  const out: EngineCorrection = { character: opts.character ?? c.character }
  const d = correctionDefaults(c.character)
  if (c.base && d) {
    const f: Partial<Record<BaseStatKey, number>> = {}
    for (const k of BASE_STATS) {
      const v = c.base[k]
      if (v === undefined || !(d[k] > 0)) continue
      const factor = v / d[k]
      if (Math.abs(factor - 1) > 1e-9) f[k] = factor
    }
    if (Object.keys(f).length) out.baseFactor = f
  }
  if (c.ascensionStat) out.ascensionStat = { stat: c.ascensionStat.key, value: c.ascensionStat.value }
  if (c.talents && Object.keys(c.talents).length) out.tables = c.talents
  const off = disabledCons(c)
  if (off.length) out.disabledCons = off
  if (c.energyCost !== undefined) out.energyCost = c.energyCost
  if (c.betaKit === true) out.betaKit = true
  return out
}

/**
 * The formula form of a correction (@osim/inventory applyFormulaCorrections): base stats, ascension stat, and the
 * talent tables with every engine table of the character (from talents.json) so they can be matched to GO's data.
 * Without the manifest the tables are left out (the formula keeps GO's values). The beta kit is simulation only: the
 * formula keeps GO's (live) kit.
 */
export function toFormulaCorrection(
  c: CharacterCorrection,
  manifest: TalentsManifest | null | undefined,
): FormulaCorrection {
  const out: FormulaCorrection = { character: c.character }
  if (c.base && Object.values(c.base).some((v) => v !== undefined)) out.base = c.base
  if (c.ascensionStat) out.ascensionStat = c.ascensionStat
  const mt = manifestTables(manifest, c.character)
  if (mt && c.talents && Object.keys(c.talents).length)
    out.tables = { builtIn: mt.tables.map((t) => ({ name: t.name, values: t.values })), corrected: c.talents }
  return out
}

/** Whether a correction changes anything the formula can apply (base stats, ascension stat, talent tables). */
export function hasFormulaEffect(c: CharacterCorrection): boolean {
  return (
    Object.values(c.base ?? {}).some((v) => v !== undefined) ||
    c.ascensionStat !== undefined ||
    Object.keys(c.talents ?? {}).length > 0
  )
}

// ---------------------------------------------------------------------------
// which corrections apply
// ---------------------------------------------------------------------------

/** The correction that applies to a character: the most recently saved active one (one per character). */
export function activeCorrection(character: string, items: readonly WorkshopItem[]): CharacterCorrection | undefined {
  let best: CharacterCorrection | undefined
  for (const i of items)
    if (
      i.kind === 'correction' &&
      i.status === 'active' &&
      i.character === character &&
      (!best || i.updatedAt > best.updatedAt)
    )
      best = i
  return best
}

/** The correction item of a character, whatever its status (the editor opens it instead of creating a second one). */
export function correctionOf(character: string, items: readonly WorkshopItem[]): CharacterCorrection | undefined {
  let best: CharacterCorrection | undefined
  for (const i of items)
    if (i.kind === 'correction' && i.character === character && (!best || i.updatedAt > best.updatedAt)) best = i
  return best
}

/** Active corrections of a team's real members (custom members have none), in team order. */
export function teamCorrections(
  members: readonly MemberKey[],
  items: readonly WorkshopItem[],
): { member: MemberKey; correction: CharacterCorrection }[] {
  const out: { member: MemberKey; correction: CharacterCorrection }[] = []
  for (const m of members) {
    if (m.startsWith('custom:')) continue
    const c = activeCorrection(m, items)
    if (c) out.push({ member: m, correction: c })
  }
  return out
}

export interface ConsBuff {
  /** constellation 1–6 the buff needs */
  cons: number
  buff: CustomBuff
}

/** The buffs a correction adds per constellation (missing buffs are skipped), ordered by constellation. */
export function correctionBuffs(c: Pick<CharacterCorrection, 'cons'>, items: readonly WorkshopItem[]): ConsBuff[] {
  const out: ConsBuff[] = []
  for (const n of CONSTELLATIONS)
    for (const id of c.cons?.[n]?.buffIds ?? []) {
      const b = items.find((i): i is CustomBuff => i.kind === 'buff' && i.id === id)
      if (b && !out.some((x) => x.buff.id === b.id)) out.push({ cons: Number(n), buff: b })
    }
  return out
}

// ---------------------------------------------------------------------------
// summaries
// ---------------------------------------------------------------------------

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Short parts for lists and config comments: "beta kit", "base ATK", "2 talent tables", "C2 off", "C4 +1 effect",
 * "energy 80".
 */
export function correctionSummary(c: CharacterCorrection): string[] {
  const out: string[] = []
  if (c.betaKit) out.push('beta kit')
  const base = BASE_STATS.filter((k) => c.base?.[k] !== undefined).map((k) => BASE_STAT_LABEL[k])
  if (base.length) out.push(`base ${base.join('/')}`)
  if (c.ascensionStat) out.push('ascension stat')
  const t = Object.keys(c.talents ?? {}).length
  if (t) out.push(plural(t, 'talent table'))
  for (const n of CONSTELLATIONS) {
    const e = c.cons?.[n]
    if (!e) continue
    if (!e.builtIn) out.push(`C${n} off`)
    if (e.buffIds.length) out.push(`C${n} +${plural(e.buffIds.length, 'effect')}`)
  }
  if (c.energyCost !== undefined) out.push(`energy ${fmtNum(c.energyCost)}`)
  return out
}

/** "# Fix · Raiden Shogun: base ATK, 1 talent table, C2 off (engine correction)" */
export function correctionComment(c: CharacterCorrection): string {
  const parts = correctionSummary(c).filter((p) => !/^C\d \+/.test(p))
  return `# Fix · ${safeName(c.character)}: ${parts.join(', ') || 'nothing to change'} (engine correction)`
}

function safeName(key: string): string {
  try {
    return characterName(key as CharacterKey)
  } catch {
    return key
  }
}

const num = (n: number | undefined) => (n === undefined ? 'built-in' : fmtNum(Math.round(n * 100) / 100))
const ascText = (a: CharacterCorrection['ascensionStat']) =>
  a ? `${statLabel(a.key)} ${fmtNum(a.value)}${a.key.endsWith('_') ? '%' : ''}` : 'built-in'

/**
 * What changed between two versions of a correction ("Base ATK 337.24 → 370.96", "Talent table burstBase changed",
 * "C2 effect off", "Energy cost built-in → 80"). `before` undefined = the first version.
 */
export function correctionDiff(
  before: Partial<CharacterCorrection> | undefined,
  after: Partial<CharacterCorrection>,
): string[] {
  const out: string[] = []
  const a = before ?? {}
  if ((a.betaKit ?? false) !== (after.betaKit ?? false))
    out.push(after.betaKit ? 'Kit: live → beta kit' : 'Kit: beta kit → live')
  for (const k of BASE_STATS) {
    const x = a.base?.[k]
    const y = after.base?.[k]
    if (x !== y) out.push(`Base ${BASE_STAT_LABEL[k]} ${num(x)} → ${num(y)}`)
  }
  if (JSON.stringify(a.ascensionStat) !== JSON.stringify(after.ascensionStat))
    out.push(`Ascension stat ${ascText(a.ascensionStat)} → ${ascText(after.ascensionStat)}`)
  const ta = a.talents ?? {}
  const tb = after.talents ?? {}
  for (const name of new Set([...Object.keys(ta), ...Object.keys(tb)])) {
    if (!(name in ta)) out.push(`Talent table ${name} edited`)
    else if (!(name in tb)) out.push(`Talent table ${name} reset`)
    else if (!tablesEqual(ta[name], tb[name])) out.push(`Talent table ${name} changed`)
  }
  for (const n of CONSTELLATIONS) {
    const x = a.cons?.[n]
    const y = after.cons?.[n]
    if ((x?.builtIn ?? true) !== (y?.builtIn ?? true))
      out.push(`C${n} built-in effect ${(y?.builtIn ?? true) ? 'on' : 'off'}`)
    if (JSON.stringify(x?.buffIds ?? []) !== JSON.stringify(y?.buffIds ?? []))
      out.push(`C${n} extra effects: ${y?.buffIds.length ?? 0}`)
  }
  if (a.energyCost !== after.energyCost) out.push(`Energy cost ${num(a.energyCost)} → ${num(after.energyCost)}`)
  return out
}

/** Drops empty parts (no base values, no tables, constellations back to built-in without buffs, beta kit off). */
export function normalizeCorrection<T extends Partial<CharacterCorrection>>(c: T): T {
  const out = { ...c }
  if (out.betaKit !== true) delete out.betaKit
  if (out.base) {
    const b = Object.fromEntries(Object.entries(out.base).filter(([, v]) => v !== undefined))
    if (Object.keys(b).length) out.base = b
    else delete out.base
  }
  if (out.talents && Object.keys(out.talents).length === 0) delete out.talents
  if (out.cons) {
    const cons = Object.fromEntries(
      Object.entries(out.cons).filter(([, v]) => v && (!v.builtIn || v.buffIds.length > 0)),
    )
    if (Object.keys(cons).length) out.cons = cons
    else delete out.cons
  }
  return out
}
