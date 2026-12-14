// The Optimize screen's substat roll adapters (rollModel.ts) over fakes of @osim/optimizer rolls.ts (rollTesting.ts):
// whose statement, the ER floor (energy calculation of the run's script version / kept / free / not movable), the
// table rows, the result view and what "Apply to the script" saves.
import type { EnergyCharacterSamples, EnergyNeeds, MemberKey, ScriptVersion } from '@osim/core'
import { defaultScriptOptions } from '@osim/core'
import { describe, expect, test, vi } from 'vitest'
import {
  applyNote,
  applyPlan,
  defaultRollForm,
  mainStatLabel,
  memberRollLine,
  type RollForm,
  type RollRunSource,
  rollResultView,
  rollRows,
  rollSetup,
  statValueText,
} from './rollModel'
import { fakeRolls, PINGMO_STATS_LINE } from './rollTesting'

vi.mock('@osim/optimizer', async (orig) => ({
  ...(await orig<typeof import('@osim/optimizer')>()),
  ...(await import('./rollTesting')).fakeRolls,
}))

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const ROTATION = `pingmo char lvl=90/90 cons=0 talent=9,9,9;\n${PINGMO_STATS_LINE}\nwhile 1 { pingmo skill, burst; }`
const lineOf = (rotation: string) => {
  const r = memberRollLine(rotation, 'pingmo')
  if (!('line' in r)) throw new Error(r.problem)
  return r.line
}
const form = (patch: Partial<RollForm> = {}): RollForm => ({
  ...defaultRollForm(lineOf(ROTATION).stats, 'hydro'),
  ...patch,
})
const version = (n: number, rotation: string): ScriptVersion => ({
  n,
  rotation,
  options: defaultScriptOptions,
  createdAt: 0,
})

/** Pingmo needs 241% ER in every iteration; her particles arrived with 230% (an energy run of script v3). */
const samples: EnergyCharacterSamples = {
  key: 'pingmo',
  energyMax: 60,
  er: 2.1,
  erNeeded: Array.from({ length: 10 }, () => 2.41),
  additional: Array.from({ length: 10 }, () => 0.11),
  bursts: Array.from({ length: 10 }, () => 2),
}
const record = (patch: Partial<EnergyNeeds> = {}): EnergyNeeds => ({
  teamId: 't',
  scriptVersion: 3,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e' },
  engine: { version: 'e', osim: '0.7.0' },
  seed: '1',
  iterations: 10,
  includeFirstBurst: false,
  createdAt: 0,
  gcsimKeys: { [PINGMO]: 'pingmo' },
  formulaEr: {},
  characters: [samples],
  ...patch,
})

describe('memberRollLine', () => {
  test('the statement, or why there is none', () => {
    expect(lineOf(ROTATION).text).toBe(PINGMO_STATS_LINE)
    // a bare regex inside toMatchObject matches any value: use expect.stringMatching
    expect(memberRollLine(ROTATION, undefined)).toMatchObject({ problem: expect.stringMatching(/not simulated/) })
    expect(memberRollLine('  ', 'pingmo')).toMatchObject({ problem: expect.stringMatching(/no script yet/) })
    expect(memberRollLine('pingmo skill;', 'pingmo')).toMatchObject({
      problem: expect.stringMatching(/no "pingmo add stats/),
      key: 'pingmo',
    })
  })
})

describe('rollSetup: the ER floor', () => {
  const base = { line: lineOf(ROTATION), key: 'pingmo', member: PINGMO, name: 'Pingmo', percentile: 80 }

  test('from the energy calculation: the ER rolls of the run + what she lacked, in rolls', () => {
    const s = rollSetup({ ...base, form: form(), record: record(), script: { versions: [version(3, ROTATION)] } })
    // ER sands 51.8% + 10.59 rolls; needs 241% with 230% in the run: + 1.998 rolls → 12.588 in all. The 0.59 stays
    // (floors count whole rolls), so 12 whole rolls (12.59) are enough — not 13
    expect(s.floor).toMatchObject({ source: 'energy', rolls: 12, scriptVersion: 3 })
    expect(s.floor.required).toBeCloseTo(241, 6)
    expect(s.floor.erInRun).toBeCloseTo(230, 6)
    expect(s.floor.runRolls).toBeCloseTo((1.1008 - 0.518) / 0.05505, 6)
    expect(s.space.floors).toEqual({ er: 12 })
  })

  test('the ER rolls the statement had in the calculation’s script version, not the ones written since', () => {
    // v4 = after "Apply": five ER rolls fewer; the calculation still describes v3
    const applied = ROTATION.replace('er=1.1008', 'er=0.8256')
    const s = rollSetup({
      ...base,
      line: lineOf(applied),
      form: form(),
      record: record(),
      script: { versions: [version(3, ROTATION), version(4, applied)] },
    })
    expect(s.floor).toMatchObject({ source: 'energy', rolls: 12 })
    // without the run's version (pruned history): the statement as it is now (5.59 ER rolls: 5 whole + 2 → 7)
    const now = rollSetup({ ...base, line: lineOf(applied), form: form(), record: record(), script: { versions: [] } })
    expect(now.floor.rolls).toBe(7)
  })

  test('no usable calculation: ER keeps its whole rolls, or moves freely; not movable: no floor', () => {
    const kept = rollSetup({ ...base, form: form(), record: null })
    expect(kept.floor).toEqual({ rolls: 10, source: 'kept' })
    expect(kept.space.floors).toEqual({ er: 10 })
    const free = rollSetup({ ...base, form: form({ erFree: true }), record: null })
    expect(free.floor).toEqual({ rolls: undefined, source: 'free' })
    expect(free.space.floors).toEqual({})
    const fixed = rollSetup({ ...base, form: form({ movable: ['cr', 'cd'] }), record: record() })
    expect(fixed.floor).toEqual({ rolls: undefined, source: 'fixed' })

    // a calculation without her / with no burst counted / not reachable: why, and ER kept
    const without = rollSetup({ ...base, form: form(), record: record({ characters: [] }) })
    expect(without.floor).toMatchObject({
      source: 'kept',
      rolls: 10,
      reason: 'Pingmo is not in the last energy calculation.',
    })
    const noBurst = record({ characters: [{ ...samples, bursts: samples.bursts.map(() => 0) }] })
    expect(rollSetup({ ...base, form: form(), record: noBurst }).floor.reason).toMatch(/no burst of Pingmo/)
    const unreachable = record({
      characters: [
        { ...samples, erNeeded: samples.erNeeded.map(() => null), additional: samples.additional.map(() => null) },
      ],
    })
    expect(rollSetup({ ...base, form: form({ erFree: true }), record: unreachable }).floor).toMatchObject({
      source: 'free',
      reason: "Pingmo's burst is not reachable by ER at 80% of iterations.",
    })
  })
})

describe('tables and the result', () => {
  const line = lineOf(ROTATION)
  const { space } = rollSetup({
    line,
    key: 'pingmo',
    member: PINGMO,
    name: 'Pingmo',
    percentile: 80,
    form: form(),
    record: null,
  })

  test('a row per movable stat', () => {
    const rows = rollRows(line, space)
    expect(rows.map((r) => r.label)).toEqual(['ER', 'Crit Rate', 'Crit DMG', 'ATK%'])
    expect(rows[0]).toMatchObject({ value: '110.1%', roll: '5.5%', floor: 10, cap: 30 })
    expect(rows[0]?.now).toBeCloseTo(10.587, 3)
  })

  test('current → start → best, with DPS against the current one', () => {
    const view = rollResultView(line, space, {
      current: { rolls: { er: 10, cr: 3, cd: 2, 'atk%': 2 }, eval: { mean: 40_000, sd: 900, iterations: 300 } },
      start: { er: 13, cr: 2, cd: 1, 'atk%': 1 },
      startEval: { mean: 39_000, sd: 880, iterations: 300 },
      best: { er: 13, cr: 0, cd: 4, 'atk%': 0 },
      bestEval: { mean: 42_000, sd: 910, iterations: 300 },
    })
    expect(view.columns.map((c) => c.label)).toEqual(['Current', 'Start · ER floor', 'Best'])
    expect(view.columns[1]?.vsCurrent).toBeCloseTo(-0.025, 6)
    expect(view.columns[2]?.vsCurrent).toBeCloseTo(0.05, 6)
    expect(view.rows.find((r) => r.stat === 'cd')).toMatchObject({ rolls: [2, 1, 4], delta: 2 })
    expect(view.same).toBe(false)
    expect(applyNote('Pingmo', view)).toBe(
      'Substat rolls of Pingmo (Optimize): ER 10 → 13 · Crit Rate 3 → 0 · Crit DMG 2 → 4 · ATK% 2 → 0',
    )
    // no `current`: the start is the distribution now
    const same = rollResultView(line, space, {
      start: { er: 10, cr: 3 },
      startEval: { mean: 40_000, sd: 900, iterations: 300 },
      best: { er: 10, cr: 3 },
      bestEval: { mean: 40_000, sd: 900, iterations: 300 },
    })
    expect(same.columns.map((c) => c.label)).toEqual(['Current', 'Best'])
    expect(same.same).toBe(true)
  })
})

describe('applyPlan', () => {
  const line = lineOf(ROTATION)
  const bestLine = PINGMO_STATS_LINE.replace('cr=0.416', 'cr=0.350').replace('cd=0.8093', 'cd=0.9413')
  const bestRotation = ROTATION.replace(PINGMO_STATS_LINE, bestLine)
  const run: RollRunSource = { scriptVersion: 3, rotation: ROTATION, gcsimKey: 'pingmo', line, bestLine, bestRotation }

  test('the run’s rotation while the script is the run’s version', () => {
    expect(applyPlan(version(3, ROTATION), run)).toEqual({ kind: 'save', rotation: bestRotation })
  })
  test('other lines changed since: the latest rotation with the statement replaced', () => {
    const edited = `${ROTATION}\n# a note`
    expect(applyPlan(version(4, edited), run)).toEqual({ kind: 'save', rotation: `${bestRotation}\n# a note` })
  })
  test('already applied, nothing to apply, the statement changed', () => {
    expect(applyPlan(version(4, bestRotation), run)).toEqual({ kind: 'applied', version: 4 })
    expect(applyPlan(version(3, ROTATION), { ...run, bestLine: line.text, bestRotation: ROTATION })).toEqual({
      kind: 'same',
    })
    expect(applyPlan(version(4, ROTATION.replace('def=44', 'def=60')), run)).toEqual({ kind: 'changed' })
    expect(applyPlan(version(4, 'pingmo skill;'), run)).toEqual({ kind: 'changed' })
    expect(applyPlan(undefined, run)).toEqual({ kind: 'changed' })
  })
})

describe('labels', () => {
  test('main stats and values', () => {
    expect(mainStatLabel('er')).toBe('Energy Recharge')
    expect(mainStatLabel('hydro%')).toBe('Hydro DMG')
    expect(mainStatLabel('phys%')).toBe('Physical DMG')
    expect(statValueText('er', 1.1008)).toBe('110.1%')
    expect(statValueText('em', 120)).toBe('120')
    expect(statValueText('def', 44)).toBe('44')
    expect(statValueText('cr', undefined)).toBe('—')
    expect(fakeRolls.DEFAULT_MOVABLE).toEqual(form().movable)
  })
})
