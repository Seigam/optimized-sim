import 'fake-indexeddb/auto'
import { SandboxStorage } from '@genshin-optimizer/common/database'
import { ArtCharDatabase } from '@genshin-optimizer/gi/db'
import { configureAppDb, openSlotStorage } from '@osim/storage'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createFullBackup, parseBackupText, restoreFullBackup } from './backup'
import { Inventory } from './inventory'
import { fixtureInventory } from './testing'

beforeAll(() => configureAppDb(`test-inv-backup-app-${Date.now()}`))
afterAll(() => configureAppDb(undefined))

describe('full backup', () => {
  test('inventory ids survive backup → JSON → restore, so builds still match', async () => {
    const inv = fixtureInventory()
    const a = await openSlotStorage(1, { dbName: `test-inv-backup-a-${Date.now()}` })
    const raiden = inv.character('RaidenShogun')!
    const build = await a.builds.save({
      characterKey: 'RaidenShogun',
      name: 'Current',
      weaponId: raiden.equippedWeapon,
      artifactIds: { ...raiden.equippedArtifacts },
      source: 'user',
    })
    const text = JSON.stringify(await createFullBackup(inv, a))
    await a.close()

    const parsed = parseBackupText(text)
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const b = await openSlotStorage(2, { dbName: `test-inv-backup-b-${Date.now()}` })
    const target = new Inventory(new ArtCharDatabase(2, new SandboxStorage()))
    target.addCharacter('Albedo') // not in the backup: removed by the restore
    const res = await restoreFullBackup(target, b, parsed.backup)
    expect(res.tables.builds).toBe(1)
    expect(target.character('Albedo')).toBeUndefined()
    expect(target.artifacts()).toHaveLength(672)
    const restored = (await b.builds.get(build.id))!
    for (const [slot, id] of Object.entries(restored.artifactIds)) {
      const art = target.artifact(id ?? '')
      expect(art?.slotKey).toBe(slot)
      expect(art?.location).toBe('RaidenShogun')
    }
    expect(target.weapon(restored.weaponId)?.key).toBe('EngulfingLightning')
    await b.close()
  })

  test('bad text', () => {
    expect(parseBackupText('{nope')).toMatchObject({ ok: false })
  })
})
