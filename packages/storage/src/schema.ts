// IndexedDB schema (Dexie). One database per inventory slot ("Database 1 … 4"),
// plus one small app-wide database for settings that must be known before a
// slot is opened (which slot is current, engine workers …).
import type { Build, EnergyNeeds, OptimizeJob, Run, Script, Settings, Team, WorkshopItem } from '@osim/core'
import Dexie, { type Table } from 'dexie'
import { slotMigrations } from './migrations'

export type SlotNumber = Settings['databaseSlot']
export const allSlots: readonly SlotNumber[] = [1, 2, 3, 4]

export function isSlotNumber(n: unknown): n is SlotNumber {
  return n === 1 || n === 2 || n === 3 || n === 4
}

export function slotDbName(slot: SlotNumber): string {
  return `optimized-sim-slot-${slot}`
}
export const APP_DB_NAME = 'optimized-sim-app'

/** One key/value record of GO's database (GO stores JSON strings). */
export interface GoRow {
  key: string
  value: string
}

/**
 * A run as stored. `resultDeleted` is set by run retention: the summary is kept
 * but the full result (and sample) were removed to save space.
 */
export interface StoredRun extends Run {
  resultDeleted?: true
}

export interface RunResultRow {
  /** = Run.resultRef */
  id: string
  runId: string
  teamId: string
  result: unknown
}

export interface RunSampleRow {
  /** = Run.sampleRef */
  id: string
  runId: string
  teamId: string
  sample: unknown
}

/** Slot-scoped key/value records (slot name, last import …). */
export interface SlotSettingRow {
  key: string
  value: unknown
}

export class SlotDB extends Dexie {
  declare go_db: Table<GoRow, string>
  declare teams: Table<Team, string>
  declare builds: Table<Build, string>
  declare scripts: Table<Script, string>
  declare workshop: Table<WorkshopItem, string>
  declare runs: Table<StoredRun, string>
  declare run_results: Table<RunResultRow, string>
  declare run_samples: Table<RunSampleRow, string>
  declare optimize_jobs: Table<OptimizeJob, string>
  /** latest energy run per team (schema v2), keyed by teamId */
  declare energy_needs: Table<EnergyNeeds, string>
  declare settings: Table<SlotSettingRow, string>

  constructor(name: string) {
    super(name)
    // Schema history lives in ./migrations; every version is listed there.
    for (const m of slotMigrations) {
      const v = this.version(m.version).stores(m.stores)
      if (m.upgrade) v.upgrade(m.upgrade)
    }
  }
}

export interface AppSettingRow {
  key: string
  value: unknown
}

export class AppDB extends Dexie {
  declare settings: Table<AppSettingRow, string>
  constructor(name: string = APP_DB_NAME) {
    super(name)
    this.version(1).stores({ settings: 'key' })
  }
}
