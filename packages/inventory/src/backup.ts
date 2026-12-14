// Full `.osim.json` backups: our tables (via @osim/storage) + the inventory as
// GOOD v3 with GO ids (so builds and teams keep pointing at the same items).
import {
  type CreateBackupOptions,
  createBackup,
  type OsimBackup,
  type ParseBackupResult,
  parseBackup,
  type RestoreSummary,
  restoreBackup,
  type SlotStorage,
} from '@osim/storage'
import type { ApplyGoodResult } from './good'
import type { Inventory } from './inventory'

/** Backup of everything in the slot (the inventory included). */
export async function createFullBackup(
  inv: Inventory,
  storage: SlotStorage,
  opts: Omit<CreateBackupOptions, 'inventory'> = {}
): Promise<OsimBackup> {
  await inv.flush()
  return createBackup(storage, { ...opts, inventory: inv.exportGood() })
}

export interface FullRestoreResult {
  tables: RestoreSummary
  inventory: ApplyGoodResult
}

/**
 * Replaces the slot's content with the backup: our tables, settings (except
 * the database slot) and the inventory (items not in the backup are deleted).
 */
export async function restoreFullBackup(
  inv: Inventory,
  storage: SlotStorage,
  backup: OsimBackup,
  opts: { restoreSettings?: boolean } = {}
): Promise<FullRestoreResult> {
  const inventory = await inv.applyGood(backup.inventory, { deleteMissing: true })
  if (!inventory.ok) throw new Error(`The backup's inventory could not be read: ${inventory.errors.join('; ')}`)
  const tables = await restoreBackup(storage, backup, opts)
  return { tables, inventory }
}

/** Parses a backup file's text (untrusted). */
export function parseBackupText(text: string): ParseBackupResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['The file is not valid JSON'] }
  }
  return parseBackup(raw)
}
