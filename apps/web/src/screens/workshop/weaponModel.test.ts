import type { CustomWeapon, Team } from '@osim/core'
import { newWeapon, validateWorkshopItem } from '@osim/workshop'
import { describe, expect, test } from 'vitest'
import {
  convertSubstatValue,
  fillFromR1,
  goWeaponLv90,
  hasLv90Stats,
  isFilledFromR1,
  lv90StatsText,
  NEW_PASSIVE_GROUP,
  newPassiveStat,
  SAMPLE_WIELDER,
  standInKeys,
  typeConflicts,
  typicalSubstatValue,
  wielderKeys,
  wielderPreview,
  withGoWeapon,
  withLv90Stats,
  withRefinementValue,
  withSubstatKey,
  withSubstatValue,
  withWeaponType,
} from './weaponModel'

const weapon = (p: Partial<CustomWeapon> = {}): CustomWeapon => ({
  ...newWeapon(),
  id: 'wsw_test',
  version: 3,
  createdAt: 1,
  updatedAt: 2,
  ...p,
})

describe('weapon card', () => {
  test('changing the type clears a GO weapon of another type, keeps one of the new type', () => {
    const w = weapon({ goWeaponKey: 'MistsplitterReforged' })
    expect(withWeaponType(w, 'sword')).toBe(w)
    const claymore = withWeaponType(w, 'claymore')
    expect(claymore.weaponType).toBe('claymore')
    expect('goWeaponKey' in claymore).toBe(false)
    const back = withWeaponType(weapon({ weaponType: 'claymore', goWeaponKey: 'MistsplitterReforged' }), 'sword')
    expect(back.goWeaponKey).toBe('MistsplitterReforged')
  })

  test('GO weapon set / cleared (no undefined key left behind)', () => {
    const w = withGoWeapon(weapon(), 'MistsplitterReforged')
    expect(w.goWeaponKey).toBe('MistsplitterReforged')
    const none = withGoWeapon(w, null)
    expect('goWeaponKey' in none).toBe(false)
    expect(validateWorkshopItem(none).ok).toBe(true)
  })

  test('secondary stat: none, key change in the game ratio, typical value from none', () => {
    const w = weapon() // CRIT Rate 33.1%
    expect(withSubstatKey(w, null).substat).toBeNull()
    expect(withSubstatKey(w, 'critRate_')).toBe(w)
    expect(withSubstatKey(w, 'critDMG_').substat).toEqual({ key: 'critDMG_', value: 66.2 })
    expect(convertSubstatValue({ key: 'atk_', value: 49.6 }, 'eleMas')).toBe(198.4)
    expect(convertSubstatValue({ key: 'atk_', value: 49.6 }, 'enerRech_')).toBe(55.1)
    expect(convertSubstatValue({ key: 'unknown', value: 7 }, 'atk_')).toBe(7)
    expect(typicalSubstatValue('critRate_', 5)).toBe(33.1)
    expect(typicalSubstatValue('atk_', 4)).toBe(41.3)
    expect(withSubstatKey(weapon({ substat: null, rarity: 4 }), 'atk_').substat).toEqual({ key: 'atk_', value: 41.3 })
    expect(withSubstatValue(w, 20).substat).toEqual({ key: 'critRate_', value: 20 })
    const none = weapon({ substat: null })
    expect(withSubstatValue(none, 20)).toBe(none)
  })

  test('a GO weapon’s Lv 90 stats fill base ATK and the secondary stat', () => {
    const s = goWeaponLv90('MistsplitterReforged')
    expect(s).toBeDefined()
    if (!s) return
    expect(s.baseAtk).toBeCloseTo(674, 0)
    expect(s.substat?.key).toBe('critDMG_')
    expect(s.substat?.value).toBeCloseTo(44.1, 1)
    const w = withLv90Stats(weapon(), s)
    expect(hasLv90Stats(w, s)).toBe(true)
    expect(hasLv90Stats(weapon(), s)).toBe(false)
    expect(goWeaponLv90('NoSuchWeapon')).toBeUndefined()
  })

  test('stats text and stand-in options', () => {
    expect(lv90StatsText(weapon())).toBe('Lv 90 base ATK 608, CRIT Rate 33.1%')
    expect(lv90StatsText(weapon({ substat: { key: 'eleMas', value: 165 } }))).toBe(
      'Lv 90 base ATK 608, Elemental Mastery 165',
    )
    expect(lv90StatsText(weapon({ substat: null }))).toBe('Lv 90 base ATK 608')
    const names: Record<string, string> = { b: 'Alpha', a: 'Beta', c: 'Gamma' }
    const nameOf = (k: string) => names[k] ?? k
    expect(standInKeys(['a', 'b'], undefined, nameOf)).toEqual(['b', 'a'])
    expect(standInKeys(['a', 'b'], 'a', nameOf)).toEqual(['b', 'a'])
    expect(standInKeys(['a', 'b'], 'c', nameOf)).toEqual(['b', 'a', 'c'])
  })
})

describe('passive values by refinement', () => {
  test('edit one refinement, fill R2–R5 from R1', () => {
    const e = newPassiveStat(false)
    expect(e).toEqual({ stat: 'atk_', values: [10, 12.5, 15, 17.5, 20] })
    expect(isFilledFromR1(e)).toBe(true)
    const edited = withRefinementValue(e, 0, 16)
    expect(edited.values).toEqual([16, 12.5, 15, 17.5, 20])
    expect(e.values[0]).toBe(10) // not mutated
    expect(isFilledFromR1(edited)).toBe(false)
    expect(fillFromR1(edited).values).toEqual([16, 20, 24, 28, 32])
    expect(withRefinementValue(e, 7, 1)).toEqual(e)
    expect(newPassiveStat(true).stat).toBe('def_shred_')
  })

  test('a new group is valid', () => {
    expect(validateWorkshopItem(weapon({ passive: [NEW_PASSIVE_GROUP] })).ok).toBe(true)
  })
})

describe('wielders and usage', () => {
  test('owned characters of the type, by name; the sample when none', () => {
    expect(wielderKeys(['Xiangling', 'Keqing', 'Bennett', 'TravelerAnemo'], 'sword')).toEqual(['Bennett', 'Keqing'])
    expect(wielderKeys(['Keqing'], 'bow')).toEqual([SAMPLE_WIELDER.bow])
  })

  test('members whose weapon type does not match', () => {
    const team = {
      id: 't1',
      name: 'Team',
      members: ['Keqing', 'Xiangling', 'Bennett'],
      weaponOverrides: {
        Keqing: { weaponId: 'wsw_test', refinement: 1 },
        Xiangling: { weaponId: 'wsw_test', refinement: 5 },
      },
    } as unknown as Team
    const conflicts = typeConflicts(weapon(), [team], [])
    expect(conflicts.map((c) => [c.member, c.type])).toEqual([['Xiangling', 'polearm']])
  })
})

describe('config for one wielder', () => {
  test('weapon line, passive buffs at the refinement, weapons entry', () => {
    const p = wielderPreview(weapon(), 5, { member: 'Keqing', gcsimKey: 'keqing', label: 'Keqing' })
    expect(p.lines).toEqual([
      '# Keqing · beta weapon: Beta · new sword R5 (Lv 90 base ATK 608, CRIT Rate 33.1%)',
      'keqing add weapon="osimweaponsword" refine=5 lvl=90/90;',
      'osim_buff("wsw_test.r5.0@Keqing");',
      'osim_buff("wsw_test.r5.1@Keqing");',
    ])
    expect(p.json).not.toBeNull()
    const doc = JSON.parse(p.json ?? '{}') as {
      weapons: { character: string; id: string; weaponType: string; baseAtk: number; substat: unknown }[]
      buffs: { id: string; effects: { stat: string; value: number }[]; appliesTo: unknown }[]
    }
    expect(doc.weapons).toEqual([
      {
        character: 'keqing',
        id: 'wsw_test',
        name: 'Beta · new sword',
        weaponType: 'sword',
        baseAtk: 608,
        substat: { key: 'critRate_', value: 33.1 },
      },
    ])
    expect(doc.buffs.map((b) => b.id)).toEqual(['wsw_test.r5.0@Keqing', 'wsw_test.r5.1@Keqing'])
    expect(doc.buffs[0]?.effects).toEqual([{ stat: 'atk_', value: 40 }])
    expect(doc.buffs[0]?.appliesTo).toEqual({ character: 'Keqing' })
  })

  test('game-text-only groups are comments; an off weapon is shown as on', () => {
    const w = weapon({
      status: 'off',
      substat: null,
      passive: [{ ...NEW_PASSIVE_GROUP, text: 'Shown only.', effects: [] }, NEW_PASSIVE_GROUP],
    })
    const p = wielderPreview(w, 1, { member: 'Bennett', gcsimKey: 'bennett', label: 'Bennett' })
    expect(p.lines).toEqual([
      '# Bennett · beta weapon: Beta · new sword R1 (Lv 90 base ATK 608)',
      'bennett add weapon="osimweaponsword" refine=1 lvl=90/90;',
      '# passive #1: game text only (not simulated)',
      'osim_buff("wsw_test.r1.1@Bennett");',
    ])
    const doc = JSON.parse(p.json ?? '{}') as { buffs: { id: string }[]; weapons: { substat: unknown }[] }
    expect(doc.buffs.map((b) => b.id)).toEqual(['wsw_test.r1.1@Bennett'])
    expect(doc.weapons[0]?.substat).toBeNull()
  })
})
