import { allArtifactSlotKeys, type ArtifactSetKey, type ArtifactSlotKey } from '@genshin-optimizer/gi/consts'
import type { ICachedArtifact } from '@genshin-optimizer/gi/db'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { describe, expect, test } from 'vitest'
import { buildPool, countCombinations, poolExclusion, type PoolOptions, poolGroups } from './pool'
import { matchesSetCombos, setCountsOf } from './sets'

const anyMain = { sands: [], goblet: [], circlet: [] }
const base: PoolOptions = { charKey: 'RaidenShogun', mainStats: anyMain, excludeLocked: false, useOthersArtifacts: true }

function art(id: string, slotKey: ArtifactSlotKey, setKey: string, extra: Partial<ICachedArtifact> = {}): ICachedArtifact {
  return {
    id,
    slotKey,
    setKey: setKey as ArtifactSetKey,
    mainStatKey: slotKey === 'flower' ? 'hp' : slotKey === 'plume' ? 'atk' : 'atk_',
    mainStatVal: 1,
    substats: [],
    level: 20,
    rarity: 5,
    location: '',
    lock: false,
    ...extra,
  } as unknown as ICachedArtifact
}

describe('pool filters', () => {
  test('main stats, level, locks, other characters', () => {
    const own = art('own', 'sands', 'A', { location: 'RaidenShogun', lock: true, mainStatKey: 'enerRech_' })
    const idleLocked = art('idleLocked', 'sands', 'A', { lock: true, mainStatKey: 'enerRech_' })
    const otherLocked = art('otherLocked', 'sands', 'A', { location: 'Xiangling', lock: true, mainStatKey: 'enerRech_' })
    const other = art('other', 'sands', 'A', { location: 'Xiangling', mainStatKey: 'enerRech_' })
    const hpSands = art('hpSands', 'sands', 'A', { mainStatKey: 'hp_' })
    const low = art('low', 'flower', 'A', { level: 4 })
    const mainStats = { sands: ['enerRech_', 'atk_'], goblet: [], circlet: [] }
    const opts: PoolOptions = { ...base, mainStats, minLevel: 8 }
    expect(poolExclusion(own, { ...opts, excludeLocked: true, useOthersArtifacts: false })).toBeUndefined()
    expect(poolExclusion(idleLocked, { ...opts, excludeLocked: true })).toBe('locked')
    expect(poolExclusion(idleLocked, opts)).toBeUndefined()
    expect(poolExclusion(otherLocked, { ...opts, excludeLocked: true })).toBe('locked')
    expect(poolExclusion(other, { ...opts, useOthersArtifacts: false })).toBe('otherCharacter')
    expect(poolExclusion(other, opts)).toBeUndefined()
    expect(poolExclusion(hpSands, opts)).toBe('mainStat')
    expect(poolExclusion(low, opts)).toBe('level')
    expect(poolExclusion(other, { ...opts, exclude: new Set(['other']) })).toBe('excluded')
    const pool = buildPool([own, idleLocked, otherLocked, other, hpSands, low], { ...opts, excludeLocked: true })
    expect(pool.sands.map((a) => a.id)).toEqual(['own', 'other'])
    expect(pool.flower).toEqual([])
  })

  test('the fixture: options shrink the pool as expected', () => {
    const inv: Inventory = fixtureInventory()
    const all = buildPool(inv.artifacts(), base)
    expect(allArtifactSlotKeys.reduce((n, s) => n + all[s].length, 0)).toBe(inv.artifacts().length)
    const mine = buildPool(inv.artifacts(), { ...base, useOthersArtifacts: false })
    for (const s of allArtifactSlotKeys) for (const a of mine[s]) expect(['', 'RaidenShogun']).toContain(a.location)
    // Raiden's own pieces survive every option
    const strict = buildPool(inv.artifacts(), { ...base, useOthersArtifacts: false, excludeLocked: true })
    for (const s of allArtifactSlotKeys) expect(strict[s].map((a) => a.id)).toContain(inv.character('RaidenShogun')!.equippedArtifacts[s])
    for (const s of allArtifactSlotKeys) for (const a of strict[s]) expect(a.location === 'RaidenShogun' || !a.lock).toBe(true)
    const ms = buildPool(inv.artifacts(), { ...base, mainStats: { sands: ['enerRech_'], goblet: ['electro_dmg_'], circlet: ['critDMG_'] } })
    expect(ms.sands.every((a) => a.mainStatKey === 'enerRech_')).toBe(true)
    expect(ms.goblet.every((a) => a.mainStatKey === 'electro_dmg_')).toBe(true)
    expect(ms.circlet.every((a) => a.mainStatKey === 'critDMG_')).toBe(true)
    expect(ms.flower.length).toBe(all.flower.length)
  })
})

describe('pool groups', () => {
  test('groups partition exactly the matching builds', () => {
    const pool = buildPool(
      [
        ...allArtifactSlotKeys.flatMap((s) => [art(`E-${s}`, s, 'EmblemOfSeveredFate'), art(`E2-${s}`, s, 'EmblemOfSeveredFate')]),
        ...allArtifactSlotKeys.map((s) => art(`G-${s}`, s, 'GladiatorsFinale')),
        art('X-goblet', 'goblet', 'ThunderingFury'),
        art('Y-circlet', 'circlet', 'WanderersTroupe'),
      ],
      base
    )
    const combos = [
      { kind: 'four', set: 'EmblemOfSeveredFate' },
      { kind: 'twoTwo', a: 'EmblemOfSeveredFate', b: 'GladiatorsFinale' },
    ] as const
    // brute force
    let matching = 0
    const slots = allArtifactSlotKeys
    const rec = (i: number, sets: string[]) => {
      if (i === slots.length) {
        if (matchesSetCombos(setCountsOf(sets), combos)) matching++
        return
      }
      for (const a of pool[slots[i]!]) rec(i + 1, [...sets, a.setKey])
    }
    rec(0, [])
    expect(countCombinations(pool, combos)).toBe(matching)
    const groups = poolGroups(pool, combos)
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(matching)
    expect(countCombinations(pool, [])).toBe(slots.reduce((n, s) => n * pool[s].length, 1))
  })
})
