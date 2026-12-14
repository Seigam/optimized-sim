// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import type { WorkshopItem } from '@osim/core'
import { getInventory } from '@osim/inventory'
import type { WorkshopDraft } from '@osim/storage'
import { newCorrection } from '@osim/workshop'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeAll, describe, expect, test } from 'vitest'
import { bootstrapData, getBootInfo } from './bootstrap'
import { useSettings, useTeams, useTeamScript, useWorkshopItems } from './entityHooks'
import { useArtifacts, useCharacter, useCharacters, useCharacterStats, useEquipment, useTargetValue } from './inventoryHooks'
import { createTeam, restoreWorkshopRevision, saveScriptVersion, saveWorkshopItem, updateSettings } from './mutations'

const toDraft = (item: WorkshopItem): WorkshopDraft => {
  const { version: _v, createdAt: _c, updatedAt: _u, ...rest } = item
  return rest as WorkshopDraft
}

beforeAll(async () => {
  await bootstrapData()
  const good = JSON.parse(readFileSync('fixtures/user-go-database.json', 'utf8'))
  await getInventory().applyGood(good)
})

describe('bootstrap', () => {
  test('opens the slot from settings', () => {
    expect(getBootInfo()).toMatchObject({ slot: 1, fixtureImported: false })
  })
})

describe('inventory hooks', () => {
  test('characters, character and equipment follow inventory changes', async () => {
    const chars = renderHook(() => useCharacters())
    expect(chars.result.current).toHaveLength(85) // GO's made-up Somnia is hidden
    const raiden = renderHook(() => useCharacter('RaidenShogun'))
    expect(raiden.result.current?.constellation).toBe(3)
    const eq = renderHook(() => useEquipment('RaidenShogun'))
    const first = eq.result.current
    eq.rerender()
    expect(eq.result.current).toBe(first) // stable snapshot

    const sands = first!.artifacts.sands!.id
    act(() => {
      getInventory().unequipArtifact(sands)
    })
    expect(eq.result.current?.artifacts.sands).toBeUndefined()
    act(() => {
      getInventory().equipArtifact('RaidenShogun', sands)
    })
    expect(eq.result.current?.artifacts.sands?.id).toBe(sands)

    act(() => {
      getInventory().updateCharacter('RaidenShogun', { constellation: 4 })
    })
    expect(raiden.result.current?.constellation).toBe(4)
  })

  test('filtered artifacts', () => {
    const { result } = renderHook(() => useArtifacts({ slotKeys: ['circlet'] }))
    expect(result.current.length).toBeGreaterThan(0)
    expect(result.current.every((a) => a.slotKey === 'circlet')).toBe(true)
  })

  test('formula hooks', () => {
    const stats = renderHook(() => useCharacterStats('Furina'))
    expect(stats.result.current?.['hp']).toBeGreaterThan(20000)
    const t = renderHook(() => useTargetValue('RaidenShogun', 'RaidenShogun.burst.dmg'))
    expect(t.result.current?.avg).toBeGreaterThan(10000)
    expect(renderHook(() => useCharacterStats('Albedo')).result.current).toBeUndefined()
  })
})

describe('entity hooks', () => {
  test('teams and scripts are live', async () => {
    const teams = renderHook(() => useTeams())
    await waitFor(() => expect(teams.result.current).toEqual([]))
    let scriptId = ''
    let teamId = ''
    await act(async () => {
      const { team, script } = await createTeam({ name: 'Raiden National', members: ['RaidenShogun', 'Xiangling', 'Xingqiu', 'Bennett'] })
      scriptId = script.id
      teamId = team.id
    })
    await waitFor(() => expect(teams.result.current?.map((t) => t.name)).toEqual(['Raiden National']))

    const script = renderHook(() => useTeamScript(teamId))
    await waitFor(() => expect(script.result.current?.versions).toHaveLength(1))
    await act(async () => {
      await saveScriptVersion(scriptId, { rotation: 'raiden skill;' })
    })
    await waitFor(() => expect(script.result.current?.versions).toHaveLength(2))
    expect(renderHook(() => useTeamScript('missing')).result.current).toBeUndefined() // loading first
  })

  test('workshop items by kind', async () => {
    const buffs = renderHook(() => useWorkshopItems('buff'))
    await waitFor(() => expect(buffs.result.current).toEqual([]))
    await act(async () => {
      await saveWorkshopItem({
        kind: 'buff',
        name: 'ATK +20%',
        source: '',
        verified: true,
        notes: '',
        status: 'active',
        scope: 'team',
        appliesTo: 'all',
        effects: [{ stat: 'atk_', value: 20 }],
        timing: { kind: 'permanent' },
      })
    })
    await waitFor(() => expect(buffs.result.current?.map((b) => b.version)).toEqual([1]))
  })

  test('character fixes: history on save, restore as a new version, formula follows', async () => {
    const stats = renderHook(() => useCharacterStats('RaidenShogun'))
    const before = stats.result.current!['base_atk']!
    const fixes = renderHook(() => useWorkshopItems('correction'))
    let fix: WorkshopItem | undefined
    await act(async () => {
      fix = await saveWorkshopItem(newCorrection('RaidenShogun'))
      fix = await saveWorkshopItem({ ...toDraft(fix), base: { atk: 337.2423 * 1.1 } } as WorkshopDraft)
    })
    expect(fix?.version).toBe(2)
    expect(fix?.history?.map((r) => r.version)).toEqual([1])
    // the formula picks the active fix up (live query → applyFormulaCorrections → inventory version bump)
    await waitFor(() => expect(stats.result.current!['base_atk']! - before).toBeCloseTo(33.72, 1))
    await act(async () => {
      fix = await restoreWorkshopRevision(fix!, fix!.history![0]!)
    })
    expect(fix).toMatchObject({ version: 3 })
    expect(fix && 'base' in fix).toBe(false)
    expect(fix?.history?.map((r) => r.version)).toEqual([1, 2])
    await waitFor(() => expect(stats.result.current!['base_atk']).toBeCloseTo(before, 6))
    await waitFor(() => expect(fixes.result.current?.map((f) => f.version)).toEqual([3]))
  })

  test('settings', async () => {
    const s = renderHook(() => useSettings())
    expect(s.result.current.engine.workers).toBe(8)
    await act(async () => {
      await updateSettings({ engine: { workers: 4 } })
    })
    await waitFor(() => expect(s.result.current.engine.workers).toBe(4))
  })
})
