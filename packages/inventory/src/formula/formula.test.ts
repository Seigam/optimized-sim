import { allStats } from '@genshin-optimizer/gi/stats'
import { beforeAll, describe, expect, test } from 'vitest'
import type { Inventory } from '../inventory'
import { fixtureInventory } from '../testing'

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

describe('computeCharacterStats', () => {
  test("Raiden's final stats with her equipped gear (hand-checked)", () => {
    const s = inv.formula.computeCharacterStats('RaidenShogun')
    // Lv90 base 337.24 + Engulfing Lightning Lv90 608.07
    expect(s['base_atk']).toBeCloseTo(945.32, 1)
    // ER: Raiden ascension 32% + EL 55.1% + Emblem 2pc 20% + substats 5.8 + 16.8 + 6.5 = 236.2% (+ base 100%)
    expect(s['enerRech_']).toBeCloseTo(236.28, 1)
    // ATK = base × (1 + 46.6% sands + 46.6% goblet + EL R5 56% of ER above 100%) + 311 plume
    const expectedAtk = 945.316 * (1 + 0.466 * 2 + 0.56 * (s['enerRech_']! / 100 - 1)) + 311
    expect(s['atk']).toBeCloseTo(expectedAtk, 0)
    expect(s['atk']).toBeCloseTo(2858.8, 0)
    // CRIT: 5 + 14 + 9.3 + 10.1 + 14.4 + 7.4; 50 + circlet 62.2 + 14.8 + 21 + 14.8 + 28
    expect(s['critRate_']).toBeCloseTo(60.2, 1)
    expect(s['critDMG_']).toBeCloseTo(190.7, 0)
    expect(s['hp']).toBeGreaterThan(15000)
    // every element has a DMG bonus key
    for (const k of ['physical_dmg_', 'electro_dmg_', 'pyro_dmg_', 'hydro_dmg_', 'cryo_dmg_', 'anemo_dmg_', 'geo_dmg_', 'dendro_dmg_'])
      expect(typeof s[k]).toBe('number')
  })

  test('equipment overrides change the stats without touching the inventory', () => {
    const base = inv.formula.computeCharacterStats('RaidenShogun')
    const bare = inv.formula.computeCharacterStats('RaidenShogun', {
      equipment: { artifactIds: { flower: null, plume: null, sands: null, goblet: null, circlet: null } },
    })
    expect(bare['critRate_']).toBeCloseTo(5, 5)
    expect(bare['atk']).toBeLessThan(base['atk']!)
    // the equipped gear is unchanged
    expect(Object.values(inv.character('RaidenShogun')!.equippedArtifacts).every(Boolean)).toBe(true)
  })

  test('extra stat buffs (Workshop permanent buffs)', () => {
    const base = inv.formula.computeCharacterStats('Furina')
    const buffed = inv.formula.computeCharacterStats('Furina', {
      buffs: [
        { stat: 'critRate_', value: 10 },
        { stat: 'hydro_dmg_', value: 15 },
        { stat: 'hp', value: 1000 },
      ],
    })
    expect(buffed['critRate_']! - base['critRate_']!).toBeCloseTo(10, 5)
    expect(buffed['hydro_dmg_']! - base['hydro_dmg_']!).toBeCloseTo(15, 5)
    expect(buffed['hp']! - base['hp']!).toBeCloseTo(1000, 3)
  })

  test('team context: teammate buffs reach the character', () => {
    const solo = inv.formula.computeCharacterStats('Navia')
    // Bennett's burst ATK bonus is a conditional on his sheet
    const conds = inv.formula.listConditionals('Navia', { team: ['Bennett'] })
    const bennett = conds.find((c) => c.sheet === 'Bennett' && c.src === 'Bennett')
    expect(bennett).toBeDefined()
    const withBuff = inv.formula.computeCharacterStats('Navia', {
      team: ['Bennett'],
      conditionals: [{ sheet: bennett!.sheet, name: bennett!.name, value: bennett!.type === 'list' ? bennett!.list![0]! : 1 }],
    })
    expect(withBuff['atk']).toBeGreaterThan(solo['atk']! + 100)
  })
})

describe('formula targets', () => {
  test('Raiden targets are listed with ids, labels and groups', () => {
    const targets = inv.formula.listFormulaTargets('RaidenShogun')
    const ids = targets.map((t) => t.id)
    expect(ids).toContain('RaidenShogun.burst.dmg')
    expect(ids).toContain('RaidenShogun.normal_0.dmg')
    expect(ids).toContain('stat.atk.final')
    const burst = targets.find((t) => t.id === 'RaidenShogun.burst.dmg')!
    expect(burst).toMatchObject({ group: 'burst', kind: 'dmg', move: 'burst', ele: 'electro', label: 'Elemental Burst' })
    expect(targets.find((t) => t.id === 'RaidenShogun.normal_0.dmg')?.label).toBe('Hit 1')
    // kit constants (CD, energy cost) are not targets
    expect(ids.some((id) => id.includes('burst_cd'))).toBe(false)
  })

  test('Raiden burst initial slash, hand-checked', () => {
    const s = inv.formula.computeCharacterStats('RaidenShogun')
    const v = inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg')!
    // C3 → burst talent 10 + 3 = 13; Musou no Hitotachi base 851.7% of ATK
    const mult = allStats.char.skillParam.RaidenShogun.burst[0]![12]! as number
    expect(mult).toBeCloseTo(8.517, 3)
    const er = s['enerRech_']! / 100
    const emblem = Math.min(0.75, 0.25 * er)
    const dmgBonus = 1 + emblem + s['electro_dmg_']! / 100
    const defMult = (90 + 100) / (90 + 100 + (100 + 100)) // char 90 vs enemy 100
    const resMult = 1 - 0.1
    const nonCrit = s['atk']! * mult * dmgBonus * defMult * resMult
    expect(v.nonCrit).toBeCloseTo(nonCrit, -1)
    expect(v.crit / v.nonCrit).toBeCloseTo(1 + s['critDMG_']! / 100, 4)
    expect(v.avg / v.nonCrit).toBeCloseTo(1 + (s['critRate_']! / 100) * (s['critDMG_']! / 100), 4)
    expect(v.ele).toBe('electro')
    // short ids work too
    expect(inv.formula.computeTarget('RaidenShogun', 'burst')?.avg).toBeCloseTo(v.avg, 6)
    expect(inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.nope.dmg')).toBeUndefined()
  })

  test('enemy settings: level, resistance and DEF reduction', () => {
    const base = inv.formula.computeTarget('RaidenShogun', 'burst')!
    const highRes = inv.formula.computeTarget('RaidenShogun', 'burst', { enemy: { resist: { electro: 0.5 } } })!
    expect(highRes.nonCrit / base.nonCrit).toBeCloseTo(0.5 / 0.9, 4)
    const otherEle = inv.formula.computeTarget('RaidenShogun', 'burst', { enemy: { resist: { pyro: 0.9 } } })!
    expect(otherEle.nonCrit).toBeCloseTo(base.nonCrit, 4)
    const negative = inv.formula.computeTarget('RaidenShogun', 'burst', { enemy: { resist: -0.2 } })!
    expect(negative.nonCrit / base.nonCrit).toBeCloseTo(1.1 / 0.9, 4)
    const lvl90 = inv.formula.computeTarget('RaidenShogun', 'burst', { enemy: { level: 90 } })!
    expect(lvl90.nonCrit / base.nonCrit).toBeCloseTo(0.5 / (190 / 390), 4)
    const shred = inv.formula.computeTarget('RaidenShogun', 'burst', { enemy: { defRed_: 0.3 } })!
    expect(shred.nonCrit).toBeGreaterThan(base.nonCrit)
  })

  test('stat targets are in GO units', () => {
    const s = inv.formula.computeCharacterStats('RaidenShogun')
    expect(inv.formula.computeTarget('RaidenShogun', 'stat.atk.final')?.avg).toBeCloseTo(s['atk']!, 6)
    expect(inv.formula.computeTarget('RaidenShogun', 'stat.enerRech_.final')?.avg).toBeCloseTo(s['enerRech_']!, 6)
  })

  test('targets for the other fixture characters compute finite values', () => {
    for (const key of ['Furina', 'Navia', 'Skirk'] as const) {
      const targets = inv.formula.listFormulaTargets(key)
      expect(targets.length).toBeGreaterThan(5)
      for (const t of targets.filter((t) => t.group !== 'stat')) {
        const v = inv.formula.computeTarget(key, t.id)!
        expect(Number.isFinite(v.avg)).toBe(true)
        expect(v.crit).toBeGreaterThanOrEqual(v.nonCrit - 1e-9)
      }
    }
  })

  test('calculators are cached and fast enough per keystroke', () => {
    const opts = { team: ['Furina', 'Navia'], enemy: { level: 95 } }
    const t0 = performance.now()
    inv.formula.computeTarget('Skirk', 'Skirk.burst.dmg', opts)
    const first = performance.now() - t0
    const t1 = performance.now()
    for (let i = 0; i < 100; i++) inv.formula.computeTarget('Skirk', 'Skirk.burst.dmg', { ...opts })
    const repeated = (performance.now() - t1) / 100
    expect(repeated).toBeLessThan(5)
    expect(first).toBeLessThan(2000)
  })

  test('cache is invalidated by inventory changes', () => {
    const before = inv.formula.computeCharacterStats('RaidenShogun')
    const sands = inv.character('RaidenShogun')!.equippedArtifacts.sands
    inv.unequipArtifact(sands)
    const after = inv.formula.computeCharacterStats('RaidenShogun')
    expect(after['atk']).toBeLessThan(before['atk']!)
    inv.equipArtifact('RaidenShogun', sands)
    expect(inv.formula.computeCharacterStats('RaidenShogun')['atk']).toBeCloseTo(before['atk']!, 6)
  })

  test('unknown inputs become warnings, not errors', () => {
    const calc = inv.formula.build('RaidenShogun', {
      team: ['custom:ws_1', 'NotAChar'],
      buffs: [{ stat: 'banana_', value: 1 }],
      conditionals: { 'RaidenShogun:noSuchCond': 1 },
    })
    expect(calc.warnings.length).toBe(3)
    expect(() => inv.formula.build('Albedo' as never)).toThrow()
  })
})
