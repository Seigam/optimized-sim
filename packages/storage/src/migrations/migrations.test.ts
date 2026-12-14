import 'fake-indexeddb/auto'
import { defaultSettings, type EnergyNeeds } from '@osim/core'
import Dexie from 'dexie'
import { afterEach, describe, expect, test } from 'vitest'
import { BACKUP_FORMAT, BACKUP_VERSION, restoreBackup } from '../backup'
import { SlotDB } from '../schema'
import { openSlotStorage, type SlotStorage } from '../slotStorage'
import { m001Initial } from './001-initial'
import { currentSlotSchemaVersion, slotMigrations } from './index'

let n = 0
const name = () => `test-migrations-${n++}-${Date.now()}`
const opened: { close(): unknown }[] = []
afterEach(async () => {
  for (const s of opened.splice(0)) await s.close()
})

const record = (teamId: string, createdAt = 1): EnergyNeeds => ({
  teamId,
  scriptVersion: 2,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e1' },
  engine: { version: 'e1', osim: '0.7.0' },
  seed: '7',
  iterations: 500,
  includeFirstBurst: false,
  createdAt,
  gcsimKeys: { Keqing: 'keqing', 'custom:ws1': 'pingmo' },
  formulaEr: { Keqing: 120.5 },
  characters: [
    { key: 'keqing', energyMax: 40, er: 1.2, erNeeded: [1.3, null], additional: [0.1, null], bursts: [2, 3] },
    { key: 'pingmo', energyMax: 60, er: 1.0, erNeeded: [1], additional: [0], bursts: [0] },
  ],
})

describe('schema history', () => {
  test('versions go up by one and every spec is full (keeps the earlier tables)', () => {
    slotMigrations.forEach((m, i) => {
      expect(m.version).toBe(i + 1)
      const prev = slotMigrations[i - 1]
      if (prev) for (const [table, spec] of Object.entries(prev.stores)) expect(m.stores[table]).toBe(spec)
    })
    expect(currentSlotSchemaVersion).toBe(2)
  })
})

describe('002 energy_needs', () => {
  test('a version-1 database keeps its data and gains an empty energy_needs table', async () => {
    const dbName = name()
    // a database as the app wrote it before this version
    const v1 = new Dexie(dbName)
    v1.version(1).stores(m001Initial.stores)
    await v1.open()
    await v1.table('teams').put({ id: 'team_1', name: 'Keqing aggravate', updatedAt: 1 })
    await v1.table('optimize_jobs').put({ id: 'opt_1', teamId: 'team_1', createdAt: 1, status: 'done' })
    v1.close()

    const s = await openSlotStorage(1, { dbName })
    opened.push(s)
    expect(s.db.verno).toBe(2)
    expect(await s.teams.get('team_1')).toMatchObject({ name: 'Keqing aggravate' })
    expect(await s.optimizeJobs.get('opt_1')).toMatchObject({ status: 'done' })
    expect(await s.db.energy_needs.count()).toBe(0)
    await s.energyNeeds.save(record('team_1'))
    await s.close()
    opened.pop()

    // opening again (already version 2) changes nothing: the upgrade is safe to repeat
    const again = await openSlotStorage(1, { dbName })
    opened.push(again)
    expect(again.db.verno).toBe(2)
    expect(await again.energyNeeds.get('team_1')).toEqual(record('team_1'))
    expect(await again.teams.get('team_1')).toMatchObject({ name: 'Keqing aggravate' })
  })

  test('a new database opens at the current version with the table', async () => {
    const db = new SlotDB(name())
    opened.push(db)
    await db.open()
    expect(db.verno).toBe(currentSlotSchemaVersion)
    expect(db.tables.map((t) => t.name)).toContain('energy_needs')
  })
})

describe('energy needs repo', () => {
  async function fresh(): Promise<SlotStorage> {
    const s = await openSlotStorage(1, { dbName: name() })
    opened.push(s)
    return s
  }

  test('one record per team: save replaces, delete removes', async () => {
    const s = await fresh()
    expect(await s.energyNeeds.get('team_1')).toBeUndefined()
    await s.energyNeeds.save(record('team_1', 1))
    await s.energyNeeds.save(record('team_1', 2))
    await s.energyNeeds.save(record('team_2', 3))
    expect((await s.energyNeeds.get('team_1'))?.createdAt).toBe(2)
    expect(await s.db.energy_needs.count()).toBe(2)
    await s.energyNeeds.delete('team_2')
    expect(await s.energyNeeds.get('team_2')).toBeUndefined()
  })

  test('deleting the team deletes its energy run', async () => {
    const s = await fresh()
    const { team } = await s.teams.create({ name: 'T', members: ['Keqing'] })
    const other = await s.teams.create({ name: 'U', members: ['Keqing'] })
    await s.energyNeeds.save(record(team.id))
    await s.energyNeeds.save(record(other.team.id))
    await s.teams.delete(team.id)
    expect(await s.energyNeeds.get(team.id)).toBeUndefined()
    expect(await s.energyNeeds.get(other.team.id)).toBeDefined()
  })

  test('a backup restore clears the energy runs (they are not in backups)', async () => {
    const s = await fresh()
    const { team, script } = await s.teams.create({ name: 'T', members: ['Keqing'] })
    await s.energyNeeds.save(record(team.id))
    await restoreBackup(
      s,
      {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        app: 'optimized-sim',
        createdAt: 0,
        slot: 1,
        inventory: {},
        teams: [team],
        builds: [],
        scripts: [script],
        workshop: [],
        settings: defaultSettings,
      },
      { restoreSettings: false },
    )
    expect(await s.teams.get(team.id)).toBeDefined()
    expect(await s.db.energy_needs.count()).toBe(0)
  })
})
