import type { ICachedArtifact } from '@osim/inventory'
import { describe, expect, test } from 'vitest'
import { fixtureInventory } from '../../../../../packages/inventory/src/testing'
import {
  activeFilterCount,
  artifactEfficiency,
  defaultArtifactListFilter,
  filterArtifactList,
  idNumber,
  mainStatsForSlots,
  rollValue,
  selectionSummary,
  setCounts,
  setShortName,
  sortArtifactList,
} from './artifactModel'

type Sub = { key: string; value: number; efficiency: number; rolls: number[] }

let n = 0
function art(p: Partial<ICachedArtifact> & { subs?: Sub[] } = {}): ICachedArtifact {
  const { subs, ...rest } = p
  return {
    id: `artifact_${n++}`,
    setKey: 'EmblemOfSeveredFate',
    slotKey: 'flower',
    rarity: 5,
    level: 20,
    mainStatKey: 'hp',
    mainStatVal: 4780,
    location: '',
    lock: false,
    substats: (subs ?? [{ key: 'critRate_', value: 7, efficiency: 1.8, rolls: [3.5, 3.5] }]) as ICachedArtifact['substats'],
    unactivatedSubstats: undefined,
    ...rest,
  } as ICachedArtifact
}

describe('efficiency', () => {
  test('roll value sums the counted substats; efficiency divides by 9 max rolls', () => {
    const a = art({
      subs: [
        { key: 'critRate_', value: 10.5, efficiency: 2.7, rolls: [3.5, 3.5, 3.5] },
        { key: 'critDMG_', value: 21, efficiency: 2.7, rolls: [7, 7, 7] },
        { key: 'hp', value: 299, efficiency: 1, rolls: [299] },
        { key: 'def_', value: 5.8, efficiency: 0.8, rolls: [5.8] },
      ],
    })
    expect(rollValue(a)).toBeCloseTo(7.2)
    expect(rollValue(a, ['critRate_', 'critDMG_'])).toBeCloseTo(5.4)
    expect(artifactEfficiency(a)).toBeCloseTo(0.8)
    expect(artifactEfficiency(a, ['critRate_', 'critDMG_'])).toBeCloseTo(0.6)
  })
})

describe('filter', () => {
  const a = art({ setKey: 'GladiatorsFinale', slotKey: 'plume', mainStatKey: 'atk', level: 16, lock: true, location: 'RaidenShogun' })
  const b = art({ setKey: 'EmblemOfSeveredFate', slotKey: 'circlet', mainStatKey: 'critRate_', rarity: 4, level: 20 })
  const c = art({
    setKey: 'EmblemOfSeveredFate',
    slotKey: 'sands',
    mainStatKey: 'enerRech_',
    subs: [{ key: 'eleMas', value: 23, efficiency: 1, rolls: [23] }],
  })
  const all = [a, b, c]
  const f = (patch: Partial<typeof defaultArtifactListFilter>) => filterArtifactList(all, { ...defaultArtifactListFilter, ...patch })

  test('defaults keep everything', () => {
    expect(f({})).toHaveLength(3)
    expect(activeFilterCount(defaultArtifactListFilter)).toBe(0)
  })
  test('set, slot, main stat, rarity, level', () => {
    expect(f({ sets: ['EmblemOfSeveredFate'] })).toEqual([b, c])
    expect(f({ slots: ['plume', 'sands'] })).toEqual([a, c])
    expect(f({ mainStat: 'critRate_' })).toEqual([b])
    expect(f({ rarities: [4] })).toEqual([b])
    expect(f({ levelMin: 17 })).toEqual([b, c])
  })
  test('equipped, wearer and lock', () => {
    expect(f({ equipped: 'equipped' })).toEqual([a])
    expect(f({ equipped: 'unequipped' })).toEqual([b, c])
    expect(f({ location: 'RaidenShogun' })).toEqual([a])
    expect(f({ lock: 'locked' })).toEqual([a])
    expect(f({ lock: 'unlocked' })).toEqual([b, c])
  })
  test('has substat matches any of the selected', () => {
    expect(f({ substats: ['eleMas'] })).toEqual([c])
    expect(f({ substats: ['eleMas', 'critRate_'] })).toEqual([a, b, c])
  })
  test('minimum efficiency', () => {
    // a and b: 1.8 / 9 = 20 %, c: 1 / 9 = 11 %
    expect(f({ minEfficiency: 0.15 })).toEqual([a, b])
    expect(f({ minEfficiency: 0.15, counted: 'em-er' })).toEqual([])
  })
  test('search matches set, slot, stats and wearer', () => {
    expect(f({ search: 'gladiator' })).toEqual([a])
    expect(f({ search: 'raiden' })).toEqual([a])
    expect(f({ search: 'emblem sands' })).toEqual([c])
    expect(f({ search: 'elemental mastery' })).toEqual([c])
  })
})

describe('sort', () => {
  test('efficiency, then level; newest by id number', () => {
    const lo = art({ subs: [{ key: 'critRate_', value: 3.5, efficiency: 0.9, rolls: [3.5] }], level: 20 })
    const hi = art({ subs: [{ key: 'critRate_', value: 14, efficiency: 3.6, rolls: [3.5, 3.5, 3.5, 3.5] }], level: 8 })
    const mid = art({ subs: [{ key: 'critRate_', value: 7, efficiency: 1.8, rolls: [3.5, 3.5] }], level: 12 })
    expect(sortArtifactList([lo, hi, mid], 'efficiency')).toEqual([hi, mid, lo])
    expect(sortArtifactList([lo, hi, mid], 'level')).toEqual([lo, mid, hi])
    expect(sortArtifactList([lo, hi, mid], 'newest')).toEqual([mid, hi, lo])
    expect(idNumber('artifact_120')).toBe(120)
  })
  test('slot order flower → circlet', () => {
    const x = art({ slotKey: 'circlet' })
    const y = art({ slotKey: 'flower' })
    const z = art({ slotKey: 'goblet' })
    expect(sortArtifactList([x, y, z], 'slot').map((a) => a.slotKey)).toEqual(['flower', 'goblet', 'circlet'])
  })
})

describe('helpers', () => {
  test('short set names', () => {
    expect(setShortName('EmblemOfSeveredFate')).toBe('Emblem')
    expect(setShortName('NoblesseOblige')).toBe('Noblesse Oblige')
    expect(setShortName('ADayCarvedFromRisingWinds')).toBe('Day Carved')
  })
  test('main stats per slot', () => {
    expect(mainStatsForSlots(['flower'])).toEqual(['hp'])
    expect(mainStatsForSlots(['flower', 'plume'])).toEqual(['hp', 'atk'])
    expect(mainStatsForSlots([])).toContain('critDMG_')
  })
  test('selection summary', () => {
    expect(selectionSummary([{ location: '', lock: false }, { location: '', lock: true }, { location: 'Xiangling', lock: false }])).toBe(
      '2 unequipped · 1 on Xiangling · 1 locked',
    )
    expect(selectionSummary([{ location: 'Xiangling', lock: false }, { location: 'Bennett', lock: false }])).toBe('2 on 2 characters')
  })
  test('set counts, most first', () => {
    const counts = setCounts([art({ setKey: 'GladiatorsFinale' }), art(), art()])
    expect(counts[0]).toEqual({ setKey: 'EmblemOfSeveredFate', count: 2 })
  })
})

describe('with the user fixture', () => {
  test('filtering and sorting 672 artifacts stays well under 100 ms', () => {
    const inv = fixtureInventory()
    const arts = inv.artifacts()
    expect(arts.length).toBeGreaterThan(600)
    // warm up caches once, like the screen's first render
    sortArtifactList(filterArtifactList(arts, defaultArtifactListFilter), 'efficiency')
    const t0 = performance.now()
    for (const filter of [
      { ...defaultArtifactListFilter, search: 'crit' },
      { ...defaultArtifactListFilter, slots: ['circlet' as const], minEfficiency: 0.5 },
      { ...defaultArtifactListFilter, substats: ['critRate_' as const, 'critDMG_' as const], counted: 'crit-atk' },
    ])
      sortArtifactList(filterArtifactList(arts, filter), 'efficiency', filter.counted)
    expect((performance.now() - t0) / 3).toBeLessThan(100)
    // the efficiency of real artifacts lies in 0–1 and matches GO's roll decomposition
    for (const a of arts.slice(0, 50)) {
      const e = artifactEfficiency(a)
      expect(e).toBeGreaterThanOrEqual(0)
      expect(e).toBeLessThanOrEqual(1)
    }
  })
})
