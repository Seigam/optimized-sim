// "Stats at the start" view model over gcsim's own sample result (fixtures/gcsim-sample.json: Bennett, Chevreuse,
// Fischl, Yae Miko) and a Pingmo-like member whose CRIT Rate is above 100% at the start.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type ResultMember, resultMembers, type StartStats } from '@osim/results'
import { describe, expect, test } from 'vitest'
import { critExcess, critExcessNote, dmgBonusOf, startStatsTable } from './startStatsModel'

const sample: unknown = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../../../fixtures/gcsim-sample.json'), 'utf8'),
)

const zeroDmg = { pyro: 0, hydro: 0, cryo: 0, electro: 0, anemo: 0, geo: 0, dendro: 0, physical: 0 }
function startOf(patch: Partial<StartStats> = {}): StartStats {
  return {
    hp: 19717,
    atk: 2240,
    def: 900,
    baseHp: 12000,
    baseAtk: 900,
    baseDef: 700,
    em: 0,
    er: 1.2751,
    cr: 1.017,
    cd: 2.1556,
    heal: 0,
    dmg: { ...zeroDmg, hydro: 0.466 },
    allDmg: 0,
    atkSpd: 0,
    ...patch,
  }
}
function memberOf(index: number, key: string, name: string, element: string, start?: StartStats): ResultMember {
  return {
    index,
    key,
    name,
    element,
    level: 90,
    maxLevel: 90,
    cons: 0,
    weapon: { key: '', refine: 1, level: 90 },
    talents: { attack: 9, skill: 9, burst: 9 },
    sets: {},
    ...(start ? { start } : {}),
  }
}

describe('startStatsTable', () => {
  test("gcsim's sample: flat stats as integers, % stats with their bases, the own element's DMG Bonus", () => {
    const table = startStatsTable(resultMembers(sample))
    expect(table?.rows).toHaveLength(4)
    expect(table?.showHeal).toBe(false)
    const bennett = table?.rows[0]
    expect(bennett).toMatchObject({
      known: true,
      hp: '18,915',
      atk: '1,817',
      def: '906',
      em: '134',
      er: '137.7%',
      cr: '69.2%',
      cd: '129.4%',
      crOver: undefined,
      heal: '0.0%',
    })
    expect(bennett?.baseTitles?.atk).toBe('Base ATK 811 (character + weapon)')
    // Pyro 46.6% + DMG Bonus on every hit (gcsim dmg%) 12% in the note; the other non-zero bonus in the tooltip
    expect(bennett?.dmg).toMatchObject({ element: 'pyro', label: 'Pyro', value: '46.6%', note: '+12.0% all' })
    expect(bennett?.dmg?.title).toBe('Pyro DMG Bonus 46.6% · Electro DMG Bonus 15.0% · DMG Bonus on every hit 12.0%')
    expect(table?.rows[2]?.dmg).toMatchObject({ label: 'Electro', value: '46.6%', note: undefined })
  })

  test('CRIT Rate above 100% gets a note (the excess does nothing)', () => {
    const table = startStatsTable([memberOf(0, 'pingmo', 'Pingmo', 'hydro', startOf())])
    const row = table?.rows[0]
    expect(row).toMatchObject({ cr: '101.7%', cd: '215.6%', er: '127.5%', hp: '19,717', atk: '2,240' })
    expect(row?.crOver).toBe('1.7% over 100% at the start')
    expect(row?.crTitle).toMatch(/^1\.7% over 100% at the start: the part over 100% does nothing/)
    expect(row?.dmg).toMatchObject({ label: 'Hydro', value: '46.6%' })
  })

  test('no start stats anywhere (an older result) → no table; a member without them → dashes', () => {
    expect(startStatsTable([memberOf(0, 'keqing', 'Keqing', 'electro')])).toBeUndefined()
    expect(startStatsTable([])).toBeUndefined()
    const table = startStatsTable([
      memberOf(0, 'keqing', 'Keqing', 'electro'),
      memberOf(1, 'pingmo', 'Pingmo', 'hydro', startOf()),
    ])
    expect(table?.rows[0]).toMatchObject({ known: false, hp: '—', cr: '—', dmg: undefined, crOver: undefined })
    expect(table?.rows[1]?.known).toBe(true)
  })

  test('the Healing Bonus column only when some member heals', () => {
    const table = startStatsTable([
      memberOf(0, 'pingmo', 'Pingmo', 'hydro', startOf()),
      memberOf(1, 'bennett', 'Bennett', 'pyro', startOf({ heal: 0.15 })),
    ])
    expect(table?.showHeal).toBe(true)
    expect(table?.rows.map((r) => r.heal)).toEqual(['0.0%', '15.0%'])
  })
})

describe('dmgBonusOf', () => {
  test('a physical build shows physical; anything that is not an element too', () => {
    const eula = startOf({ dmg: { ...zeroDmg, physical: 0.583 } })
    expect(dmgBonusOf(eula, 'cryo')).toMatchObject({ element: 'physical', label: 'Physical', value: '58.3%' })
    expect(dmgBonusOf(startOf(), 'physical')).toMatchObject({ element: 'physical', value: '0.0%' })
    expect(dmgBonusOf(startOf(), 'unknown').element).toBe('physical')
    // a cryo bonus wins over a physical one for a cryo member
    expect(dmgBonusOf(startOf({ dmg: { ...zeroDmg, cryo: 0.2, physical: 0.3 } }), 'cryo').label).toBe('Cryo')
    expect(dmgBonusOf(startOf({ allDmg: -0.1 }), 'hydro').note).toBe('−10.0% all')
  })
})

describe('critExcess', () => {
  test('only above 100% (by at least 0.05%)', () => {
    expect(critExcess(0.9)).toBeUndefined()
    expect(critExcess(1)).toBeUndefined()
    expect(critExcess(1.0004)).toBeUndefined()
    expect(critExcess(1.017)).toBeCloseTo(0.017, 6)
    expect(critExcessNote(0.017)).toBe('1.7% over 100% at the start')
  })
})
