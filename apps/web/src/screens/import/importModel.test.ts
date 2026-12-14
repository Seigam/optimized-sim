import type { Team } from '@osim/core'
import type { GoodDiff, ItemChange } from '@osim/inventory'
import { describe, expect, test } from 'vitest'
import { fixtureInventory, loadFixtureGood } from '../../../../../packages/inventory/src/testing'
import {
  affectedCharacters,
  buildChangeRows,
  describeMissing,
  describeNewItems,
  describeSource,
  impactedTeams,
  importButtonText,
  type MissingItems,
  type NewItems,
  parseImportText,
} from './importModel'

const zero = { inFile: 0, new: 0, changed: 0, unchanged: 0, missing: 0, invalid: 0 }
function counts(p: Partial<Record<'character' | 'weapon' | 'artifact', Partial<typeof zero>>> = {}): GoodDiff['counts'] {
  return {
    character: { ...zero, ...p.character },
    weapon: { ...zero, ...p.weapon },
    artifact: { ...zero, ...p.artifact },
  }
}
const noNew: NewItems = { characters: [], weapons: [], artifacts: [] }
const noMissing: MissingItems = { characters: [], weapons: [], artifacts: [] }

describe('file', () => {
  test('GOOD, backup, pack, other JSON, not JSON', () => {
    expect(parseImportText('{"format":"GOOD","version":2,"source":"x"}', 'a.json', 5)).toMatchObject({ kind: 'good', fileName: 'a.json', readAt: 5 })
    expect(parseImportText('{"format":"osim-backup","version":1}', 'b.osim.json').kind).toBe('backup')
    expect(parseImportText('{"format":"osim-pack","version":1}', 'p.osim-pack.json')).toEqual({ kind: 'pack', fileName: 'p.osim-pack.json' })
    expect(parseImportText('{"hello":1}', 'c.json')).toMatchObject({ kind: 'error' })
    expect(parseImportText('[1,2]', 'd.json')).toMatchObject({ kind: 'error' })
    expect(parseImportText('not json', 'e.json')).toMatchObject({ kind: 'error', message: 'The file is not valid JSON.' })
  })
  test('source line', () => {
    expect(describeSource({ version: 3, source: 'Inventory_Kamera', isGoDatabase: false })).toBe('GOOD v3 · exported by Inventory_Kamera')
    expect(describeSource({ version: 2, source: 'Genshin Optimizer', isGoDatabase: true })).toBe('full GO database · exported by Genshin Optimizer')
  })
})

describe('change table', () => {
  const change = (kind: ItemChange['kind'], id: string, name: string, text: string): ItemChange => ({ kind, id, name, changes: [{ field: 'level', from: 1, to: 2, text }] })

  test('few changed characters are listed one by one, many are grouped', () => {
    const few = buildChangeRows({ diff: { counts: counts(), changes: [change('character', 'RaidenShogun', 'Raiden Shogun', 'Elemental Burst 9 → 10')] }, newItems: noNew, missing: noMissing, deleteMissing: false })
    expect(few).toEqual([{ id: 'character-RaidenShogun', change: 'changed', kind: 'character', item: 'Raiden Shogun', detail: 'Elemental Burst 9 → 10' }])

    const names = ['Bennett', 'Xiangling', 'Xingqiu', 'Nahida', 'Fischl', 'Zhongli']
    const many = buildChangeRows({ diff: { counts: counts(), changes: names.map((n) => change('character', n, n, 'Level 80 → 90')) }, newItems: noNew, missing: noMissing, deleteMissing: false })
    expect(many).toHaveLength(4)
    expect(many[3]).toMatchObject({ item: '3 more characters', detail: 'Nahida, Fischl, Zhongli', change: 'changed' })
    expect(many[3]?.children).toHaveLength(3)
  })

  test('new artifacts are one group with rarities and equipped count; missing items say what happens', () => {
    const arts = [
      { id: 'artifact_900', setKey: 'EmblemOfSeveredFate', slotKey: 'sands', rarity: 5, level: 20, mainStatKey: 'enerRech_', location: 'RaidenShogun' },
      { id: 'artifact_901', setKey: 'GladiatorsFinale', slotKey: 'plume', rarity: 4, level: 16, mainStatKey: 'atk', location: '' },
      { id: 'artifact_902', setKey: 'GladiatorsFinale', slotKey: 'flower', rarity: 5, level: 0, mainStatKey: 'hp', location: '' },
    ] as NewItems['artifacts']
    const missing = {
      characters: [],
      weapons: [],
      artifacts: [
        { id: 'artifact_1', setKey: 'NoblesseOblige', slotKey: 'circlet', rarity: 5, lock: true, location: '' },
        { id: 'artifact_2', setKey: 'NoblesseOblige', slotKey: 'goblet', rarity: 5, lock: false, location: '' },
      ],
    } as MissingItems
    const rows = buildChangeRows({ diff: { counts: counts({ artifact: { new: 3, missing: 2 } }), changes: [] }, newItems: { ...noNew, artifacts: arts }, missing, deleteMissing: false })
    expect(rows.map((r) => [r.change, r.item])).toEqual([
      ['new', '3 artifacts'],
      ['missing', '2 artifacts'],
    ])
    expect(rows[0]?.detail).toBe('2 five-star, 1 four-star · 1 equipped')
    expect(rows[0]?.children?.[0]?.item).toBe('Emblem of Severed Fate · Sands')
    expect(rows[1]?.detail).toBe('2 artifacts not in file · 1 locked, none equipped · kept unless deletion is on')
    const del = buildChangeRows({ diff: { counts: counts(), changes: [] }, newItems: noNew, missing, deleteMissing: true })
    expect(del[0]?.detail).toMatch(/deleted on import$/)
  })

  test('import button text', () => {
    expect(importButtonText(counts({ artifact: { new: 52, changed: 2 }, character: { changed: 4, new: 3 }, weapon: { new: 2 } }))).toEqual({
      label: 'Import 52 artifacts and 6 changes',
      also: 'Also adds 3 characters and 2 weapons',
    })
    expect(importButtonText(counts({ character: { new: 1 } }))).toEqual({ label: 'Import 1 character', also: null })
  })
})

describe('impact on teams', () => {
  const team = (id: string, members: string[]) => ({ id, name: id, members }) as unknown as Team
  test('changed characters, owners of changed / new items, owners of deleted items', () => {
    const loc: Record<string, string> = { artifact_5: 'Bennett', weapon_7: '' }
    const affected = affectedCharacters({
      changes: [
        { kind: 'character', id: 'RaidenShogun', name: 'Raiden', changes: [] },
        { kind: 'artifact', id: 'artifact_5', name: 'x', changes: [{ field: 'level', from: 16, to: 20, text: '' }] },
        { kind: 'weapon', id: 'weapon_7', name: 'y', changes: [{ field: 'location', from: '', to: 'Xingqiu', text: '' }] },
      ],
      newLocations: ['', 'Traveler'],
      missingLocations: ['Nahida'],
      deleteMissing: false,
      currentLocation: (_k, id) => loc[id] ?? '',
      resolve: (l) => (l === 'Traveler' ? 'TravelerAnemo' : l),
    })
    expect([...affected].sort()).toEqual(['Bennett', 'RaidenShogun', 'TravelerAnemo', 'Xingqiu'])
    const teams = [team('National', ['RaidenShogun', 'Xiangling']), team('Hyperbloom', ['Nahida', 'Kuki']), team('Custom', ['custom:abc'])]
    expect(impactedTeams(teams, affected).map((t) => t.id)).toEqual(['National'])
  })
})

describe('with the user fixture', () => {
  test('re-importing the same file: everything unchanged, nothing new or missing', () => {
    const inv = fixtureInventory()
    const diff = inv.diffGood(loadFixtureGood())
    if (!diff.ok) throw new Error(diff.errors.join())
    for (const k of ['character', 'weapon', 'artifact'] as const) {
      expect(diff.counts[k].new + diff.counts[k].changed + diff.counts[k].missing).toBe(0)
      expect(diff.counts[k].unchanged).toBe(diff.counts[k].inFile)
    }
    expect(buildChangeRows({ diff, newItems: describeNewItems(inv, loadFixtureGood(), diff, {}), missing: describeMissing(inv, diff), deleteMissing: false })).toEqual([])
  })

  test('new and missing items are described from the sandbox import', () => {
    const inv = fixtureInventory()
    const good = loadFixtureGood() as { artifacts: Record<string, unknown>[]; weapons: Record<string, unknown>[] }
    const removed = good.artifacts.splice(0, 3)
    const copy = structuredClone(good.weapons[0]) as Record<string, unknown>
    delete copy['id']
    copy['location'] = ''
    good.weapons.push(copy)
    const diff = inv.diffGood(good)
    if (!diff.ok) throw new Error(diff.errors.join())
    expect(diff.counts.artifact.missing).toBe(removed.length)
    expect(diff.counts.weapon.new).toBe(1)
    const newItems = describeNewItems(inv, good, diff, {})
    expect(newItems.weapons).toHaveLength(1)
    expect(newItems.weapons[0]?.key).toBe(copy['key'])
    const missing = describeMissing(inv, diff)
    expect(missing.artifacts.map((a) => a.id).sort()).toEqual(removed.map((a) => a['id']).sort())
    // nothing was changed in the real inventory
    expect(inv.artifacts()).toHaveLength(good.artifacts.length + removed.length)
  })
})
