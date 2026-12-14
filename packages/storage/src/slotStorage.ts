import Dexie from 'dexie'
import { type GoStorageOptions, IdbGoStorage } from './goStorage'
import { BuildsRepo } from './repos/builds'
import { EnergyNeedsRepo } from './repos/energyNeeds'
import { OptimizeJobsRepo } from './repos/optimizeJobs'
import { RunsRepo } from './repos/runs'
import { ScriptsRepo } from './repos/scripts'
import { SlotMetaRepo } from './repos/slotMeta'
import { TeamsRepo } from './repos/teams'
import { WorkshopRepo } from './repos/workshop'
import { isSlotNumber, SlotDB, type SlotNumber, slotDbName } from './schema'

export interface OpenStorageOptions extends GoStorageOptions {
  /** Database name override (tests). Default `optimized-sim-slot-<n>`. */
  dbName?: string
}

/** Everything stored in one slot: GO's records + our entities. */
export class SlotStorage {
  readonly teams: TeamsRepo
  readonly scripts: ScriptsRepo
  readonly builds: BuildsRepo
  readonly workshop: WorkshopRepo
  readonly runs: RunsRepo
  readonly optimizeJobs: OptimizeJobsRepo
  readonly energyNeeds: EnergyNeedsRepo
  readonly meta: SlotMetaRepo

  constructor(
    readonly slot: SlotNumber,
    readonly db: SlotDB,
    /** GO's DBStorage (in memory + write-behind to `go_db`). */
    readonly go: IdbGoStorage
  ) {
    this.teams = new TeamsRepo(db)
    this.scripts = new ScriptsRepo(db)
    this.builds = new BuildsRepo(db)
    this.workshop = new WorkshopRepo(db)
    this.runs = new RunsRepo(db)
    this.optimizeJobs = new OptimizeJobsRepo(db)
    this.energyNeeds = new EnergyNeedsRepo(db)
    this.meta = new SlotMetaRepo(db)
  }

  /** Writes GO's pending changes to IndexedDB. */
  flush(): Promise<void> {
    return this.go.flush()
  }

  /** Flushes and closes the database. */
  async close(): Promise<void> {
    try {
      await this.go.close()
    } finally {
      this.db.close()
    }
  }
}

/** Opens a slot database and loads GO's records into memory. */
export async function openSlotStorage(slot: SlotNumber, opts: OpenStorageOptions = {}): Promise<SlotStorage> {
  if (!isSlotNumber(slot)) throw new Error(`Invalid database slot ${String(slot)}`)
  const { dbName, ...goOpts } = opts
  const db = new SlotDB(dbName ?? slotDbName(slot))
  await db.open()
  const go = await IdbGoStorage.load(db.go_db, goOpts)
  return new SlotStorage(slot, db, go)
}

let current: SlotStorage | undefined

/**
 * Opens `slot` and makes it the current storage (closing the previous one).
 * Reuses the open storage when it already is that slot.
 */
export async function openStorage(slot: SlotNumber, opts: OpenStorageOptions = {}): Promise<SlotStorage> {
  if (current && current.slot === slot && !opts.dbName) return current
  if (current) {
    const old = current
    current = undefined
    await old.close()
  }
  current = await openSlotStorage(slot, opts)
  return current
}

/** The current slot storage. Throws before `openStorage`. */
export function getStorage(): SlotStorage {
  if (!current) throw new Error('Storage is not open yet (call openStorage first)')
  return current
}

export function hasStorage(): boolean {
  return current !== undefined
}

/** Closes the current storage (flushes GO's pending writes first). */
export async function closeStorage(): Promise<void> {
  const old = current
  current = undefined
  await old?.close()
}

/** Deletes a slot database entirely (irreversible). Not allowed for the open slot. */
export async function deleteSlotDatabase(slot: SlotNumber, dbName?: string): Promise<void> {
  if (current?.slot === slot && !dbName) throw new Error('Cannot delete the slot that is open')
  await Dexie.delete(dbName ?? slotDbName(slot))
}
