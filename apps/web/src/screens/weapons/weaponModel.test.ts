import type { ICachedWeapon } from '@osim/inventory'
import { describe, expect, test } from 'vitest'
import { fixtureInventory } from '../../../../../packages/inventory/src/testing'
import { ascensionFor, defaultWeaponFilter, filterWeapons, isAmbiguousLevel, levelText, safeWeaponStats, sortWeapons } from './weaponModel'

let n = 0
function weapon(key: string, p: Partial<ICachedWeapon> = {}): ICachedWeapon {
  return { id: `weapon_${n++}`, key, level: 90, ascension: 6, refinement: 1, location: '', lock: false, ...p } as ICachedWeapon
}

describe('weapon list', () => {
  const engulfing = weapon('EngulfingLightning', { location: 'RaidenShogun' })
  const theCatch = weapon('TheCatch', { refinement: 5 })
  const tassel = weapon('BlackTassel', { level: 70, ascension: 4 })
  const favonius = weapon('FavoniusSword', { location: 'Bennett' })
  const all = [engulfing, theCatch, tassel, favonius]
  const f = (p: Partial<typeof defaultWeaponFilter>) => filterWeapons(all, { ...defaultWeaponFilter, ...p })

  test('type, rarity, equipped, search by weapon or wearer', () => {
    expect(f({ type: 'polearm' })).toEqual([engulfing, theCatch, tassel])
    expect(f({ rarities: [4] })).toEqual([theCatch, favonius])
    expect(f({ equipped: 'equipped' })).toEqual([engulfing, favonius])
    expect(f({ equipped: 'unequipped' })).toEqual([theCatch, tassel])
    expect(f({ search: 'bennett' })).toEqual([favonius])
    expect(f({ search: 'catch' })).toEqual([theCatch])
  })
  test('sorting', () => {
    expect(sortWeapons([...all], 'rarity')[0]).toBe(engulfing)
    expect(sortWeapons([...all], 'refinement')[0]).toBe(theCatch)
    expect(sortWeapons([...all], 'name').map((w) => w.key)).toEqual(['BlackTassel', 'EngulfingLightning', 'FavoniusSword', 'TheCatch'])
    expect(sortWeapons([...all], 'newest')[0]).toBe(favonius)
  })
})

describe('levels', () => {
  test('ascension from level and the ascended flag', () => {
    expect(ascensionFor(90, false)).toEqual({ level: 90, ascension: 6 })
    expect(ascensionFor(80, false)).toEqual({ level: 80, ascension: 5 })
    expect(ascensionFor(80, true)).toEqual({ level: 80, ascension: 6 })
    expect(ascensionFor(1, true)).toEqual({ level: 1, ascension: 0 })
    expect(ascensionFor(150, false).level).toBe(90)
    expect(isAmbiguousLevel(40)).toBe(true)
    expect(isAmbiguousLevel(90)).toBe(false)
    expect(levelText(80, 6)).toBe('80/90')
  })
})

describe('stats', () => {
  test('base ATK and secondary stat from GO for every fixture weapon (or undefined, never a throw)', () => {
    const inv = fixtureInventory()
    let ok = 0
    for (const w of inv.weapons()) {
      const s = safeWeaponStats(w)
      if (s) {
        ok++
        expect(s.main.value).toBeGreaterThan(0)
      }
    }
    expect(ok).toBeGreaterThan(inv.weapons().length * 0.9)
  })
})
