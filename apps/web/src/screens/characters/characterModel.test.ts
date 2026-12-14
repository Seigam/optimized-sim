import type { Team } from '@osim/core'
import type { ICachedCharacter } from '@osim/inventory'
import { describe, expect, test } from 'vitest'
import {
  bestTeams,
  defaultCharacterFilter,
  filterCharacters,
  keyStats,
  ownedEntry,
  setSummary,
  sortCharacters,
  type TeamWithRun,
} from './characterModel'

function char(key: string, level = 90, constellation = 0): ICachedCharacter {
  return {
    key,
    level,
    ascension: 6,
    constellation,
    talent: { auto: 9, skill: 9, burst: 9 },
    equippedArtifacts: { flower: '', plume: '', sands: '', goblet: '', circlet: '' },
    equippedWeapon: '',
  } as ICachedCharacter
}

function team(id: string, members: string[]): Team {
  return { id, name: `Team ${id}`, members, loadouts: {}, scriptId: `s-${id}`, workshop: { buffIds: [], customCharacterIds: [] }, tags: [], createdAt: 0, updatedAt: 0 } as Team
}
function run(dps: number): TeamWithRun['latest'] {
  return { createdAt: 1, summary: { teamDps: { mean: dps, sd: 0, min: 0, max: 0 }, characters: [], elements: {}, durationS: 90, iterations: 100, warnings: [] } }
}

describe('best team per member', () => {
  test('highest latest DPS wins; unsimulated teams only when nothing else', () => {
    const best = bestTeams([
      { team: team('a', ['RaidenShogun', 'Bennett']), latest: run(30000) },
      { team: team('b', ['RaidenShogun', 'Xiangling']), latest: run(41280) },
      { team: team('c', ['Nahida', 'Bennett']), latest: undefined },
    ])
    expect(best.get('RaidenShogun')).toEqual({ teamId: 'b', teamName: 'Team b', dps: 41280 })
    expect(best.get('Bennett')?.teamId).toBe('a')
    expect(best.get('Nahida')).toEqual({ teamId: 'c', teamName: 'Team c', dps: null })
    expect(best.has('Furina')).toBe(false)
  })
})

describe('filter and sort', () => {
  const entries = [ownedEntry(char('RaidenShogun', 90, 2)), ownedEntry(char('Bennett', 80, 6)), ownedEntry(char('Nahida', 90, 0)), ownedEntry(char('Xiangling', 70, 6))]
  const best = bestTeams([{ team: team('a', ['RaidenShogun', 'Xiangling']), latest: run(40000) }, { team: team('b', ['Nahida']), latest: undefined }])

  test('element, weapon, rarity, in-team and search', () => {
    const f = (p: Partial<typeof defaultCharacterFilter>) => filterCharacters(entries, { ...defaultCharacterFilter, ...p }, best).map((e) => e.name)
    expect(f({ element: 'pyro' })).toEqual(['Bennett', 'Xiangling'])
    expect(f({ weapon: 'polearm' })).toEqual(['Raiden Shogun', 'Xiangling'])
    expect(f({ rarities: [5] })).toEqual(['Raiden Shogun', 'Nahida'])
    expect(f({ onlyInTeam: true })).toEqual(['Raiden Shogun', 'Nahida', 'Xiangling'])
    expect(f({ search: 'shogun' })).toEqual(['Raiden Shogun'])
  })
  test('sort by best team DPS, then level; by name; by constellation', () => {
    const s = (sort: Parameters<typeof sortCharacters>[1]) => sortCharacters([...entries], sort, best).map((e) => e.name)
    expect(s('dps')).toEqual(['Raiden Shogun', 'Xiangling', 'Nahida', 'Bennett'])
    expect(s('name')).toEqual(['Bennett', 'Nahida', 'Raiden Shogun', 'Xiangling'])
    expect(s('constellation')).toEqual(['Bennett', 'Xiangling', 'Raiden Shogun', 'Nahida'])
    expect(s('level')[0]).toBe('Nahida') // 90, 5★, then name
  })
})

describe('card content', () => {
  test('key stats follow the build', () => {
    const keys = (s: Record<string, number>) => keyStats(s).map((k) => k.key)
    expect(keys({ critRate_: 68, critDMG_: 142, enerRech_: 268, eleMas: 40 })).toEqual(['critRate_', 'critDMG_', 'enerRech_'])
    expect(keys({ critRate_: 60, critDMG_: 120, eleMas: 300 })).toEqual(['critRate_', 'critDMG_', 'eleMas'])
    expect(keys({ critRate_: 20, critDMG_: 60, eleMas: 900, enerRech_: 150 })).toEqual(['eleMas', 'enerRech_', 'critRate_'])
    expect(keys({ hp: 24100, enerRech_: 232, heal_: 35.9 })).toEqual(['hp', 'enerRech_', 'heal_'])
    expect(keys({ hp: 52000, enerRech_: 141, atk: 1100 })).toEqual(['hp', 'enerRech_', 'critRate_'])
  })
  test('set summary', () => {
    const e = { setKey: 'EmblemOfSeveredFate' } as const
    const g = { setKey: 'GladiatorsFinale' } as const
    expect(setSummary([e, e, e, e, g])).toBe('Emblem ×4')
    expect(setSummary([g, g, e, e, undefined])).toBe('Gladiator 2 + Emblem 2')
    expect(setSummary([g, e, { setKey: 'NoblesseOblige' }])).toBe('Rainbow')
    expect(setSummary([undefined, undefined])).toBe('No artifacts')
  })
})
