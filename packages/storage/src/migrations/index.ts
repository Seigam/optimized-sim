// Schema history of the slot databases. Append a new entry for every change;
// never edit a released one. Dexie runs `upgrade` once when an older database
// is opened. Each upgrade must be idempotent (safe to run on partially
// migrated data) and get a test next to it.
import type { Transaction } from 'dexie'
import { m001Initial } from './001-initial'
import { m002EnergyNeeds } from './002-energy-needs'

export interface SlotMigration {
  version: number
  /** Dexie store spec for this version (full spec, not a diff). */
  stores: Record<string, string | null>
  upgrade?: (tx: Transaction) => Promise<void> | void
}

export const slotMigrations: readonly SlotMigration[] = [m001Initial, m002EnergyNeeds]

export const currentSlotSchemaVersion = slotMigrations[slotMigrations.length - 1]?.version ?? 1
