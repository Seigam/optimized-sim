// Version history of Workshop items: push on save, cap, restore as a new version, change summaries.
import type { CharacterCorrection, CustomBuff, WorkshopItem } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  HISTORY_LIMIT,
  historyEntries,
  newCorrection,
  newPermanentBuff,
  restoreDraft,
  revisionChanges,
  sameContent,
  withHistory,
} from './index'

/** What storage does on save: version + 1, new timestamps. */
function save<T extends WorkshopItem>(draft: object, existing: T | undefined, now: number): T {
  const d = withHistory(draft as never, existing) as object
  return {
    ...d,
    id: existing?.id ?? 'wsb_x',
    version: existing ? existing.version + 1 : 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  } as T
}

describe('withHistory', () => {
  test('every save pushes the replaced state; snapshots have no history', () => {
    const v1 = save<CustomBuff>(newPermanentBuff(), undefined, 100)
    expect(v1.history).toBeUndefined()
    const v2 = save<CustomBuff>({ ...v1, effects: [{ stat: 'atk_', value: 30 }] }, v1, 200)
    const v3 = save<CustomBuff>({ ...v2, name: 'Renamed' }, v2, 300)
    expect(v3.version).toBe(3)
    expect(v3.history?.map((r) => [r.version, r.savedAt])).toEqual([
      [1, 100],
      [2, 200],
    ])
    expect(v3.history?.[1]?.snapshot['history']).toBeUndefined()
    expect(v3.history?.[0]?.snapshot['effects']).toEqual(v1.effects)
  })

  test('a save without content changes adds no revision; the draft cannot overwrite history', () => {
    const v1 = save<CustomBuff>(newPermanentBuff(), undefined, 100)
    const v2 = save<CustomBuff>({ ...v1, notes: 'x' }, v1, 200)
    const v3 = save<CustomBuff>({ ...v2, history: [] }, v2, 300)
    expect(v3.history).toEqual(v2.history)
    expect(sameContent(v2, v3)).toBe(true)
  })

  test(`capped at ${HISTORY_LIMIT}, oldest dropped`, () => {
    let item = save<CustomBuff>(newPermanentBuff(), undefined, 0)
    for (let i = 1; i <= HISTORY_LIMIT + 5; i++) item = save<CustomBuff>({ ...item, notes: `n${i}` }, item, i)
    expect(item.history).toHaveLength(HISTORY_LIMIT)
    expect(item.history?.[0]?.version).toBe(6)
    expect(historyEntries(item).at(-1)?.changes).toEqual(['Oldest kept version'])
  })
})

describe('restore and entries', () => {
  test('restoring saves the old state as a new version, which can itself be undone', () => {
    const v1 = save<CharacterCorrection>(newCorrection('RaidenShogun'), undefined, 100)
    const v2 = save<CharacterCorrection>({ ...v1, energyCost: 80, base: { atk: 370 } }, v1, 200)
    const draft = restoreDraft(v2, v2.history![0]!)
    expect(draft).toMatchObject({ id: v2.id, kind: 'correction', character: 'RaidenShogun' })
    expect('energyCost' in draft).toBe(false)
    const v3 = save<CharacterCorrection>(draft, v2, 300)
    expect(v3.version).toBe(3)
    expect(v3.energyCost).toBeUndefined()
    expect(v3.history?.map((r) => r.version)).toEqual([1, 2])
    const entries = historyEntries(v3)
    expect(entries.map((e) => [e.version, e.current])).toEqual([
      [3, true],
      [2, false],
      [1, false],
    ])
    expect(entries[0]?.changes).toEqual(['Base ATK 370 → built-in', 'Energy cost 80 → built-in'])
    expect(entries[1]?.changes).toEqual(['Base ATK built-in → 370', 'Energy cost built-in → 80'])
    expect(entries[2]?.changes).toEqual(['Created'])
    expect(() => restoreDraft({ ...v3, kind: 'buff' } as unknown as WorkshopItem, v3.history![0]!)).toThrow()
  })

  test('generic change summary for other kinds', () => {
    const a = { kind: 'buff', name: 'A', status: 'draft', effects: [], timing: { kind: 'permanent' }, notes: '' }
    const b = { ...a, name: 'B', status: 'active', effects: [{ stat: 'atk_', value: 1 }], notes: 'x' }
    expect(revisionChanges(a, b)).toEqual([
      'Renamed to "B"',
      'Status draft → active',
      'Effects changed',
      'Note changed',
    ])
    expect(revisionChanges(a, a)).toEqual(['No changes'])
  })
})
