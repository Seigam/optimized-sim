// Workshop character corrections in the formula: base stats, ascension stat and talent tables patched into GO's
// data (matched by value against a small handwritten copy of the engine's talents.json for Raiden), and restored.
import { allStats } from '@genshin-optimizer/gi/stats'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { Inventory } from '../inventory'
import { fixtureInventory } from '../testing'
import { builtInBaseStats, formulaCorrectionsVersion, setFormulaCorrections } from './corrections'

// engine/internal/characters/raiden/zz_raidenshogun.dm.go (abridged: the tables the tests use)
const row = (...v: number[]) => v
const N4 = row(0.28982, 0.31341, 0.337, 0.3707, 0.39429, 0.42125, 0.45832, 0.49539, 0.53246, 0.5729, 0.619237, 0.67373, 0.728223, 0.782716, 0.842163)
const RAIDEN_TABLES = [
  {
    name: 'attack',
    values: [
      [row(0.39646, 0.42873, 0.461, 0.5071, 0.53937, 0.57625, 0.62696, 0.67767, 0.72838, 0.7837, 0.847087, 0.921631, 0.996175, 1.070719, 1.152039)],
      [row(0.39732, 0.42966, 0.462, 0.5082, 0.54054, 0.5775, 0.62832, 0.67914, 0.72996, 0.7854, 0.848925, 0.92363, 0.998336, 1.073041, 1.154538)],
      [row(0.4988, 0.5394, 0.58, 0.638, 0.6786, 0.725, 0.7888, 0.8526, 0.9164, 0.986, 1.06575, 1.159536, 1.253322, 1.347108, 1.44942)],
      [N4, N4],
      [row(0.65446, 0.70773, 0.761, 0.8371, 0.89037, 0.95125, 1.03496, 1.11867, 1.20238, 1.2937, 1.398338, 1.521391, 1.644445, 1.767499, 1.901739)],
    ],
  },
  { name: 'burstBase', values: row(4.008, 4.3086, 4.6092, 5.01, 5.3106, 5.6112, 6.012, 6.4128, 6.8136, 7.2144, 7.6152, 8.016, 8.517, 9.018, 9.519) },
  { name: 'resolveStackGain', values: row(0.15, 0.16, 0.16, 0.17, 0.17, 0.18, 0.18, 0.19, 0.19, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2) },
  { name: 'constantOnly', values: row(...Array(15).fill(2)) },
  { name: 'notInGo', values: row(...Array.from({ length: 15 }, (_, i) => 1 + i / 7)) },
]
const tables = (corrected: Record<string, unknown>) => ({ builtIn: RAIDEN_TABLES, corrected })
const times = (r: number[], f: number) => r.map((x) => x * f)

let inv: Inventory
const params = () => allStats.char.skillParam.RaidenShogun as unknown as Record<string, number[][]>
beforeAll(() => {
  inv = fixtureInventory()
})
afterAll(() => {
  setFormulaCorrections([])
})

describe('formula corrections', () => {
  test('base ATK and the ascension stat (Raiden, Lv 90 A6)', () => {
    const before = inv.formula.computeCharacterStats('RaidenShogun')
    const b90 = builtInBaseStats('RaidenShogun', 90, 6)!
    expect(b90.atk).toBeCloseTo(337.24, 1)
    const v0 = formulaCorrectionsVersion()
    setFormulaCorrections([
      { character: 'RaidenShogun', base: { atk: b90.atk * 1.1 }, ascensionStat: { key: 'critRate_', value: 19.2 } },
    ])
    expect(formulaCorrectionsVersion()).toBeGreaterThan(v0)
    const after = inv.formula.computeCharacterStats('RaidenShogun')
    expect(after['base_atk']! - before['base_atk']!).toBeCloseTo(0.1 * b90.atk, 3)
    expect(after['base_hp']).toBeCloseTo(before['base_hp']!, 6)
    // ER 32% (Raiden's ascension stat) is replaced by CRIT Rate 19.2%
    expect(before['enerRech_']! - after['enerRech_']!).toBeCloseTo(32, 4)
    expect(after['critRate_']! - before['critRate_']!).toBeCloseTo(19.2, 4)
    // other characters are untouched
    const furina = inv.formula.computeCharacterStats('Furina')
    setFormulaCorrections([])
    expect(inv.formula.computeCharacterStats('Furina')['atk']).toBeCloseTo(furina['atk']!, 6)
    expect(inv.formula.computeCharacterStats('RaidenShogun')['atk']).toBeCloseTo(before['atk']!, 6)
  })

  test('base stats scale with the level like the engine (factor of the Lv 90 value)', () => {
    const at60 = builtInBaseStats('RaidenShogun', 60, 3)!
    const at90 = builtInBaseStats('RaidenShogun', 90, 6)!
    expect(at60.atk).toBeLessThan(at90.atk)
    expect(at60.hp).toBeGreaterThan(0)
  })

  test('talent tables are patched in GO data (also as teammate), reported, and restored', () => {
    const burst0 = [...params()['burst']![0]!]
    const q = inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg')!
    const reports = setFormulaCorrections([
      {
        character: 'RaidenShogun',
        tables: tables({
          burstBase: times(RAIDEN_TABLES[1]!.values as number[], 2),
          resolveStackGain: times(RAIDEN_TABLES[2]!.values as number[], 2),
        }),
      },
    ])
    expect(reports[0]!.tables).toEqual([
      { name: 'burstBase', rows: 1, applied: 1 },
      { name: 'resolveStackGain', rows: 1, applied: 1 },
    ])
    expect(params()['burst']![0]![12]).toBeCloseTo(2 * 8.517, 6)
    const q2 = inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg')!
    expect(q2.nonCrit / q.nonCrit).toBeCloseTo(2, 4)
    // restore: the very same array gets its values back
    setFormulaCorrections([])
    expect(params()['burst']![0]).toEqual(burst0)
    expect(inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg')!.nonCrit).toBeCloseTo(q.nonCrit, 6)
  })

  test('identical rows pair up in order; constant and unknown rows are reported', () => {
    const n41 = [...params()['auto']![3]!]
    const n42 = [...params()['auto']![4]!]
    const attack = structuredClone(RAIDEN_TABLES[0]!.values) as number[][][]
    attack[3] = [times(N4, 1.5), times(N4, 3)]
    const [report] = setFormulaCorrections([
      {
        character: 'RaidenShogun',
        tables: tables({ attack, constantOnly: Array(15).fill(3), notInGo: Array(15).fill(1) }),
      },
    ])
    expect(report!.tables[0]).toEqual({ name: 'attack', rows: 6, applied: 6 })
    expect(params()['auto']![3]![0]).toBeCloseTo(n41[0]! * 1.5, 9)
    expect(params()['auto']![4]![0]).toBeCloseTo(n42[0]! * 3, 9)
    expect(report!.tables[1]).toMatchObject({ name: 'constantOnly', applied: 0, reason: 'GO reads it as a constant' })
    expect(report!.tables[2]).toMatchObject({ name: 'notInGo', applied: 0, reason: 'no GO table has the same values' })
    setFormulaCorrections([])
    expect(params()['auto']![3]).toEqual(n41)
    expect(params()['auto']![4]).toEqual(n42)
  })

  test('a new application replaces the previous one (tables not in it go back to GO)', () => {
    const b0 = params()['burst']![0]![9]!
    setFormulaCorrections([{ character: 'RaidenShogun', tables: tables({ burstBase: times(RAIDEN_TABLES[1]!.values as number[], 3) }) }])
    expect(params()['burst']![0]![9]).toBeCloseTo(3 * b0, 6)
    setFormulaCorrections([{ character: 'RaidenShogun', base: { hp: 20000 } }])
    expect(params()['burst']![0]![9]).toBe(b0)
    setFormulaCorrections([])
  })
})
