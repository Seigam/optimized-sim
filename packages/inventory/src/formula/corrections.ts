// Workshop character corrections in the formula engine (GO / Pando):
// - base HP / ATK / DEF and the ascension stat as extra entries of the member (userBuff.base / premod deltas, scaled
//   to the member's level and ascension like the engine scales them);
// - talent tables by patching GO's skillParam arrays in place: the character sheets read them through Pando
//   `subscript` nodes that keep a reference to the array, so new values change every formula that uses them.
//   Engine tables (talents.json) are matched to GO's arrays by their built-in values (same datamine). Pristine
//   values are kept and written back before every new application, so turning a correction off restores GO.
// Module-level state: GO's data is global. `formulaCorrectionsVersion()` changes on every application; the bridge
// puts it into its cache key.
import { type CharacterKey, charKeyToLocCharKey } from '@genshin-optimizer/gi/consts'
import { type Member, readStat, type TagMapNodeEntries, userBuff, withMember } from '@genshin-optimizer/gi/formula'
import { allStats } from '@genshin-optimizer/gi/stats'

export interface FormulaCorrectionTables {
  /** every engine table of the character with its built-in values (to match GO's arrays without ambiguity) */
  builtIn: readonly { name: string; values: unknown }[]
  /** corrected tables: name → values, same shape as the built-in one */
  corrected: Readonly<Record<string, unknown>>
}

export interface FormulaCorrection {
  character: CharacterKey
  /** level 90 (A6) base values; other levels are scaled by the same factor (edited / built-in at 90) */
  base?: { hp?: number | undefined; atk?: number | undefined; def?: number | undefined } | undefined
  /** replaces the built-in ascension bonus stat (GO units, A6 value); lower ascensions get the built-in fraction */
  ascensionStat?: { key: string; value: number } | undefined
  tables?: FormulaCorrectionTables | undefined
}

export interface FormulaTableReport {
  name: string
  /** rows (15 talent levels each) of the table */
  rows: number
  /** rows written into GO's data */
  applied: number
  /** why some rows are not applied */
  reason?: string
}

export interface FormulaCorrectionReport {
  character: CharacterKey
  tables: FormulaTableReport[]
}

type Params = Record<string, unknown[]>
type BaseKey = 'hp' | 'atk' | 'def'
interface CharData {
  lvlCurves: { key: BaseKey; base: number; curve: string }[]
  ascensionBonus: Record<string, number[]>
}

const EPS = 1e-6
/** Engine ascension-phase fractions (A0…A6) when GO's own values cannot tell. */
const ASC_FRACTION = [0, 0, 0.25, 0.5, 0.5, 0.75, 1]

let version = 0
let active = new Map<CharacterKey, FormulaCorrection>()
/** patched GO array → its original values */
const pristine = new Map<number[], number[]>()

/** Changes every time corrections are applied (part of the formula cache key). */
export function formulaCorrectionsVersion(): number {
  return version
}

/** Characters with a formula correction applied now. */
export function formulaCorrectedCharacters(): CharacterKey[] {
  return [...active.keys()]
}

const skillParams = () => allStats.char.skillParam as unknown as Record<string, Params | undefined>
const charData = (key: CharacterKey) => (allStats.char.data as unknown as Record<string, CharData | undefined>)[charKeyToLocCharKey(key)]
const expCurve = () => allStats.char.expCurve as unknown as Record<string, Record<string, number>>
const paramKeys = (key: CharacterKey) => (/^Traveler[A-Z]/.test(key) ? [`${key}F`, `${key}M`] : [key])

const isRow = (v: unknown): v is number[] => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number')
function rowsOf(values: unknown): number[][] {
  if (isRow(values)) return [values]
  return Array.isArray(values) ? values.flatMap(rowsOf) : []
}
const sameRow = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => Math.abs(x - (b[i] ?? Number.NaN)) <= EPS)
const isConstant = (r: readonly number[]) => r.every((x) => Math.abs(x - (r[0] ?? 0)) <= EPS)

function restoreAll(): void {
  for (const [arr, orig] of pristine) for (let i = 0; i < orig.length; i++) arr[i] = orig[i] as number
  pristine.clear()
}

function patch(arr: number[], values: readonly number[]): void {
  if (!pristine.has(arr)) pristine.set(arr, [...arr])
  for (let i = 0; i < arr.length && i < values.length; i++) arr[i] = values[i] as number
}

interface GoArray {
  cat: string
  idx: number
  values: number[]
}

/** GO's varying 15-value talent arrays of a character (first param set), in category order. */
function goArrays(key: CharacterKey): GoArray[] {
  const params = skillParams()[paramKeys(key)[0] ?? key]
  if (!params) return []
  const out: GoArray[] = []
  for (const [cat, list] of Object.entries(params)) {
    if (!Array.isArray(list)) continue
    list.forEach((v, idx) => {
      if (isRow(v) && v.length === 15 && !isConstant(v)) out.push({ cat, idx, values: v })
    })
  }
  return out
}

/** Applies the tables of one correction; returns the per-table report. */
function applyTables(key: CharacterKey, t: FormulaCorrectionTables): FormulaTableReport[] {
  const go = goArrays(key)
  // every engine row, in table order, with the GO arrays it matches
  const engineRows: { table: string; row: number; values: number[]; matches: GoArray[] }[] = []
  for (const table of t.builtIn)
    rowsOf(table.values).forEach((values, row) => {
      const matches = values.length === 15 && !isConstant(values) ? go.filter((g) => sameRow(g.values, values)) : []
      engineRows.push({ table: table.name, row, values, matches })
    })
  // rows with the same candidates pair up in order when the counts agree (e.g. two identical 4-hit rows ↔ two GO arrays)
  const target = new Map<string, GoArray | 'ambiguous' | 'constant' | 'unmatched'>()
  const groups = new Map<string, typeof engineRows>()
  for (const r of engineRows) {
    const id = `${r.table}#${r.row}`
    if (r.values.length === 15 && isConstant(r.values)) target.set(id, 'constant')
    else if (r.matches.length === 0) target.set(id, 'unmatched')
    else {
      const g = r.matches.map((m) => `${m.cat}.${m.idx}`).join('|')
      groups.set(g, [...(groups.get(g) ?? []), r])
    }
  }
  for (const rows of groups.values()) {
    const cands = rows[0]?.matches ?? []
    rows.forEach((r, i) => target.set(`${r.table}#${r.row}`, cands.length === rows.length ? (cands[i] as GoArray) : 'ambiguous'))
  }

  const reports: FormulaTableReport[] = []
  for (const [name, values] of Object.entries(t.corrected)) {
    const builtIn = t.builtIn.find((b) => b.name === name)
    const rows = rowsOf(values)
    const report: FormulaTableReport = { name, rows: rows.length, applied: 0 }
    const reasons = new Set<string>()
    if (!builtIn) reasons.add('unknown table')
    else
      rows.forEach((corrected, row) => {
        const m = target.get(`${name}#${row}`)
        if (m === undefined || typeof m === 'string') {
          reasons.add(
            m === 'constant'
              ? 'GO reads it as a constant'
              : m === 'ambiguous'
                ? 'it matches more than one of GO’s tables'
                : 'no GO table has the same values',
          )
          return
        }
        for (const pk of paramKeys(key)) {
          const arr = skillParams()[pk]?.[m.cat]?.[m.idx]
          if (isRow(arr) && sameRow(pristine.get(arr) ?? arr, m.values)) patch(arr, corrected)
        }
        report.applied++
      })
    if (reasons.size) report.reason = [...reasons].join('; ')
    reports.push(report)
  }
  return reports
}

/**
 * Replaces every formula correction with `list` (an empty list restores GO's data). Talent tables are written into
 * GO's skillParam arrays where they can be matched; the report says which rows were applied. Callers must drop
 * cached calculators afterwards (the inventory's applyFormulaCorrections does).
 */
export function setFormulaCorrections(list: readonly FormulaCorrection[]): FormulaCorrectionReport[] {
  restoreAll()
  active = new Map()
  const reports: FormulaCorrectionReport[] = []
  for (const c of list) {
    active.set(c.character, c)
    reports.push({ character: c.character, tables: c.tables ? applyTables(c.character, c.tables) : [] })
  }
  version++
  return reports
}

/** Built-in base HP / ATK / DEF of a character at a level and ascension (GO's data, not corrected). */
export function builtInBaseStats(key: CharacterKey, level: number, ascension: number): Record<BaseKey, number> | undefined {
  const data = charData(key)
  if (!data?.lvlCurves) return undefined
  const out = { hp: 0, atk: 0, def: 0 }
  for (const c of data.lvlCurves)
    out[c.key] = c.base * (expCurve()[c.curve]?.[String(level)] ?? 1) + (data.ascensionBonus[c.key]?.[ascension] ?? 0)
  return out
}

const toDecimal = (key: string, v: number) => (key.endsWith('_') ? v / 100 : v)

/** Extra formula entries for the members that have a correction (base stats and ascension stat). */
export function correctionEntries(members: readonly { src: Member; key: CharacterKey; level: number; ascension: number }[]): TagMapNodeEntries {
  if (active.size === 0) return []
  const out: TagMapNodeEntries = []
  for (const m of members) {
    const c = active.get(m.key)
    if (!c) continue
    const data = charData(m.key)
    if (!data?.lvlCurves) continue
    const asc = Math.max(0, Math.min(6, Math.round(m.ascension)))
    const entries: TagMapNodeEntries = []
    if (c.base) {
      const now = builtInBaseStats(m.key, m.level, asc)
      const at90 = builtInBaseStats(m.key, 90, 6)
      for (const k of ['hp', 'atk', 'def'] as const) {
        const v = c.base[k]
        const b90 = at90?.[k] ?? 0
        if (v === undefined || !(b90 > 0) || !now) continue
        const delta = (v / b90 - 1) * now[k]
        if (Math.abs(delta) > 1e-9) entries.push(userBuff.base[k].add(delta))
      }
    }
    if (c.ascensionStat) {
      const oldKey = Object.keys(data.ascensionBonus).find((k) => k !== 'hp' && k !== 'atk' && k !== 'def')
      const old = oldKey ? (data.ascensionBonus[oldKey] ?? []) : []
      const top = old[6] ?? 0
      const fraction = top > 0 ? (old[asc] ?? 0) / top : (ASC_FRACTION[asc] ?? 1)
      const premod = userBuff.premod as unknown as Parameters<typeof readStat>[0]
      if (oldKey && (old[asc] ?? 0) !== 0) entries.push(readStat(premod, oldKey as never).add(-(old[asc] ?? 0)))
      const add = toDecimal(c.ascensionStat.key, c.ascensionStat.value) * fraction
      if (add !== 0) entries.push(readStat(premod, c.ascensionStat.key as never).add(add))
    }
    if (entries.length) out.push(...withMember(m.src, ...entries))
  }
  return out
}
