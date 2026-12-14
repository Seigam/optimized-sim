import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { ArtCharDatabase } from '@genshin-optimizer/gi/db'
import type { Table } from 'dexie'
import { afterEach, describe, expect, test } from 'vitest'
import { IdbGoStorage } from './goStorage'
import { type GoRow, SlotDB } from './schema'

let n = 0
const opened: SlotDB[] = []
async function freshDb(): Promise<SlotDB> {
  const db = new SlotDB(`test-go-${n++}-${Date.now()}`)
  await db.open()
  opened.push(db)
  return db
}
afterEach(() => {
  for (const db of opened.splice(0)) db.close()
})

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('IdbGoStorage', () => {
  test('reads are synchronous and see writes immediately', async () => {
    const db = await freshDb()
    const s = await IdbGoStorage.load(db.go_db, { debounceMs: 10_000 })
    expect(s.get('a')).toBeUndefined()
    s.set('a', { x: 1 })
    expect(s.get('a')).toEqual({ x: 1 })
    expect(s.getString('a')).toBe('{"x":1}')
    expect(s.keys).toEqual(['a'])
    // GO mutates what it reads; every get must return a fresh object
    const first = s.get('a')
    first.x = 2
    expect(s.get('a')).toEqual({ x: 1 })
    await s.close()
  })

  test('write-behind: nothing in IndexedDB until the debounce fires, then one batch', async () => {
    const db = await freshDb()
    const s = await IdbGoStorage.load(db.go_db, { debounceMs: 20 })
    s.set('char_RaidenShogun', { key: 'RaidenShogun', level: 90 })
    s.setString('db_ver', '26')
    expect(s.hasPendingWrites).toBe(true)
    expect(await db.go_db.count()).toBe(0)
    await sleep(80)
    expect(s.hasPendingWrites).toBe(false)
    expect(await db.go_db.get('db_ver')).toEqual({ key: 'db_ver', value: '26' })
    expect(JSON.parse((await db.go_db.get('char_RaidenShogun'))!.value)).toEqual({ key: 'RaidenShogun', level: 90 })
  })

  test('maxWait bounds the delay while writes keep coming', async () => {
    const db = await freshDb()
    const s = await IdbGoStorage.load(db.go_db, { debounceMs: 40, maxWaitMs: 60 })
    const start = Date.now()
    while (Date.now() - start < 400) {
      s.set('k', Date.now())
      await sleep(10)
    }
    // with a pure debounce nothing would have been written yet
    expect(await db.go_db.get('k')).toBeDefined()
    await s.close()
  })

  test('flush, remove, clear and reload', async () => {
    const db = await freshDb()
    const s = await IdbGoStorage.load(db.go_db, { debounceMs: 10_000 })
    s.set('a', 1)
    s.set('b', 2)
    s.set('c', 3)
    await s.flush()
    expect(await db.go_db.count()).toBe(3)
    s.remove('b')
    s.removeForKeys((k) => k === 'c')
    await s.flush()
    expect((await db.go_db.toArray()).map((r) => r.key)).toEqual(['a'])

    const reloaded = await IdbGoStorage.load(db.go_db)
    expect(reloaded.get('a')).toBe(1)
    expect(reloaded.get('b')).toBeUndefined()

    s.clear()
    s.set('z', 'after clear')
    await s.flush()
    expect(await db.go_db.toArray()).toEqual([{ key: 'z', value: '"after clear"' }])
  })

  test('unchanged values are not rewritten; unreadable records are dropped', async () => {
    const db = await freshDb()
    await db.go_db.put({ key: 'broken', value: '{not json' })
    const s = await IdbGoStorage.load(db.go_db, { debounceMs: 10_000 })
    s.setString('x', '1')
    await s.flush()
    s.setString('x', '1')
    expect(s.hasPendingWrites).toBe(false)
    expect(s.get('broken')).toBeUndefined()
    expect(s.keys).not.toContain('broken')
    await s.flush()
    expect(await db.go_db.get('broken')).toBeUndefined()
  })

  test('a failed write keeps the batch pending and reports the error', async () => {
    let fail = true
    const rows = new Map<string, string>()
    const fakeTable = {
      db: {
        transaction: async (_mode: string, _t: unknown, fn: () => Promise<void>) => {
          if (fail) throw new Error('quota exceeded')
          await fn()
        },
      },
      clear: async () => rows.clear(),
      bulkDelete: async (keys: string[]) => {
        for (const k of keys) rows.delete(k)
      },
      bulkPut: async (list: GoRow[]) => {
        for (const r of list) rows.set(r.key, r.value)
      },
    } as unknown as Table<GoRow, string>
    const errors: unknown[] = []
    const s = new IdbGoStorage(fakeTable, [], { debounceMs: 10_000, onError: (e) => errors.push(e) })
    s.set('a', 1)
    await expect(s.flush()).rejects.toThrow('quota exceeded')
    expect(errors).toHaveLength(1)
    expect(s.writeState).toBe('error')
    expect(s.hasPendingWrites).toBe(true)
    fail = false
    await s.flush()
    expect(rows.get('a')).toBe('1')
    expect(s.writeState).toBe('idle')
  })

  test("GO's ArtCharDatabase round-trips through the adapter", async () => {
    const good = JSON.parse(readFileSync('fixtures/user-go-database.json', 'utf8'))
    const db = await freshDb()
    const s = await IdbGoStorage.load(db.go_db, { debounceMs: 10_000 })
    const goDb = new ArtCharDatabase(1, s)
    goDb.importGOOD(
      {
        format: 'GOOD',
        source: good.source,
        version: 3,
        dbVersion: good.dbVersion,
        characters: good.characters,
        weapons: good.weapons,
        artifacts: good.artifacts,
      },
      false,
      false,
      false
    )
    const counts = [goDb.chars.keys.length, goDb.weapons.keys.length, goDb.arts.keys.length]
    expect(counts).toEqual([86, 182, 672])
    await s.flush()

    const reloaded = new ArtCharDatabase(1, await IdbGoStorage.load(db.go_db))
    expect([reloaded.chars.keys.length, reloaded.weapons.keys.length, reloaded.arts.keys.length]).toEqual(counts)
    const raiden = reloaded.chars.get('RaidenShogun')!
    expect(raiden.equippedWeapon).toBe(goDb.chars.get('RaidenShogun')!.equippedWeapon)
    expect(raiden.equippedArtifacts).toEqual(goDb.chars.get('RaidenShogun')!.equippedArtifacts)
    expect(reloaded.arts.get('artifact_15')).toEqual(goDb.arts.get('artifact_15'))
  })
})
