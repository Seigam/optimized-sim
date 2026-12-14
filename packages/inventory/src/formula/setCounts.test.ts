// FormulaOptions.setCounts (set overrides): the pieces' own sets stop counting, the given counts do; main stats and
// substats stay. Raiden's Emblem of Severed Fate 4pc gives ER +20% (2pc); Engulfing Lightning turns ER into ATK.
import { beforeAll, describe, expect, test } from 'vitest'
import type { Inventory } from '../inventory'
import { fixtureInventory } from '../testing'

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

const R = 'RaidenShogun' as const
/** stats that do not depend on ER for Raiden (her A4 turns ER into Electro DMG: 0.4% per 1% above 100%) */
const SAME = ['hp', 'def', 'eleMas', 'critRate_', 'critDMG_', 'heal_', 'physical_dmg_', 'pyro_dmg_', 'base_atk', 'base_hp', 'base_def']
/** ATK of Raiden's gear: base × (1 + 2 × 46.6% + extra ATK% + EL R5 28%... of ER above 100%) + 311 (fixture: see formula.test) */
const atkOf = (s: Record<string, number>, extraAtk = 0) => s['base_atk']! * (1 + 0.466 * 2 + extraAtk + 0.56 * (s['enerRech_']! / 100 - 1)) + 311

describe('setCounts', () => {
  test('{} removes the real set bonus and nothing else', () => {
    const real = inv.formula.computeCharacterStats(R)
    const none = inv.formula.computeCharacterStats(R, { setCounts: { [R]: {} } })
    expect(none['enerRech_']).toBeCloseTo(real['enerRech_']! - 20, 6)
    for (const k of SAME) expect(none[k], k).toBeCloseTo(real[k]!, 6)
    expect(none['atk']).toBeCloseTo(atkOf(none), 0)
    expect(none['electro_dmg_']).toBeCloseTo(real['electro_dmg_']! - 8, 6)
    // the 4-piece (burst DMG from ER) is gone too
    expect(inv.formula.computeTarget(R, 'RaidenShogun.burst.dmg', { setCounts: { [R]: {} } })!.avg).toBeLessThan(
      inv.formula.computeTarget(R, 'RaidenShogun.burst.dmg')!.avg * 0.9,
    )
  })

  test('the real counts give the real stats; other sets give their bonus on the same pieces', () => {
    const real = inv.formula.computeCharacterStats(R)
    const same = inv.formula.computeCharacterStats(R, { setCounts: { [R]: { EmblemOfSeveredFate: 4 } } })
    for (const k of [...SAME, 'atk', 'enerRech_']) expect(same[k], k).toBeCloseTo(real[k]!, 6)
    const glad = inv.formula.computeCharacterStats(R, { setCounts: { [R]: { GladiatorsFinale: 2 } } })
    expect(glad['enerRech_']).toBeCloseTo(real['enerRech_']! - 20, 6)
    expect(glad['atk']).toBeCloseTo(atkOf(glad, 0.18), 0)
    for (const k of SAME) expect(glad[k], k).toBeCloseTo(real[k]!, 6)
    // the overridden sets' formulas are listed, the pieces' own are not
    const targets = inv.formula.listFormulaTargets(R, { setCounts: { [R]: { GladiatorsFinale: 2 } } })
    expect(targets.some((t) => t.sheet === 'EmblemOfSeveredFate')).toBe(false)
  })

  test("a teammate's counts apply in the team context only for that teammate", () => {
    const alone = inv.formula.computeCharacterStats(R, { team: ['Bennett'] })
    const mateOverridden = inv.formula.computeCharacterStats(R, { team: ['Bennett'], setCounts: { Bennett: {} } })
    expect(mateOverridden['enerRech_']).toBeCloseTo(alone['enerRech_']!, 6)
    const calc = inv.formula.build(R, { team: ['Bennett'], setCounts: { Bennett: { GladiatorsFinale: 2 } } })
    const plain = inv.formula.build(R, { team: ['Bennett'] })
    const src = calc.srcOf('Bennett')!
    expect(calc.statsOf(src)['atk']).toBeGreaterThan(plain.statsOf(plain.srcOf('Bennett')!)['atk']!)
  })
})
