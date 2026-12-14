// `.osim.json` backup: a versioned envelope with the inventory (GOOD v3) and
// our entities. The inventory part is produced/consumed by @osim/inventory
// (storage does not know GO's format); this module handles the envelope and
// our tables.
import type { Build, OptimizeJob, Script, Settings, Team, WorkshopItem } from '@osim/core'
import { backupEnvelopeSchema } from './backupSchemas'
import type { RunResultRow, RunSampleRow, SlotNumber, StoredRun } from './schema'
import { getSettings, replaceSettings } from './settings'
import type { SlotStorage } from './slotStorage'

export const BACKUP_FORMAT = 'osim-backup' as const
export const BACKUP_VERSION = 1 as const
export const BACKUP_EXTENSION = '.osim.json'

export interface OsimBackup {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  app: string
  createdAt: number
  /** slot the backup was taken from (informational) */
  slot: SlotNumber
  /** GOOD v3, inventory only (characters, weapons, artifacts with GO ids) */
  inventory: unknown
  teams: Team[]
  builds: Build[]
  scripts: Script[]
  workshop: WorkshopItem[]
  settings: Settings
  runs?: StoredRun[]
  runResults?: RunResultRow[]
  runSamples?: RunSampleRow[]
  optimizeJobs?: OptimizeJob[]
}

export interface CreateBackupOptions {
  /** GOOD export of the inventory (see @osim/inventory exportGood) */
  inventory: unknown
  /** include run summaries and full results (can be large) */
  includeRuns?: boolean
  /** include event log samples too (only with includeRuns) */
  includeSamples?: boolean
  includeOptimizeJobs?: boolean
}

export async function createBackup(storage: SlotStorage, opts: CreateBackupOptions): Promise<OsimBackup> {
  const db = storage.db
  const [teams, builds, scripts, workshop, settings] = await Promise.all([
    db.teams.toArray(),
    db.builds.toArray(),
    db.scripts.toArray(),
    db.workshop.toArray(),
    getSettings(),
  ])
  const backup: OsimBackup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: 'optimized-sim',
    createdAt: Date.now(),
    slot: storage.slot,
    inventory: opts.inventory,
    teams,
    builds,
    scripts,
    workshop,
    settings,
  }
  if (opts.includeRuns) {
    backup.runs = await db.runs.toArray()
    backup.runResults = await db.run_results.toArray()
    if (opts.includeSamples) backup.runSamples = await db.run_samples.toArray()
  }
  if (opts.includeOptimizeJobs) backup.optimizeJobs = await db.optimize_jobs.toArray()
  return backup
}

/** `optimized-sim-2026-12-12.osim.json` */
export function backupFileName(date: Date = new Date()): string {
  const d = date.toISOString().slice(0, 10)
  return `optimized-sim-${d}${BACKUP_EXTENSION}`
}

export type ParseBackupResult = { ok: true; backup: OsimBackup } | { ok: false; errors: string[] }

/** Checks an (untrusted) parsed JSON value. Unknown keys are dropped. */
export function parseBackup(raw: unknown): ParseBackupResult {
  if (typeof raw !== 'object' || raw === null) return { ok: false, errors: ['Not a JSON object'] }
  const format = (raw as { format?: unknown }).format
  if (format !== BACKUP_FORMAT) return { ok: false, errors: ['Not an optimized-sim backup (format is not "osim-backup")'] }
  const version = (raw as { version?: unknown }).version
  if (typeof version === 'number' && version > BACKUP_VERSION)
    return { ok: false, errors: [`Backup version ${version} is newer than this app supports (${BACKUP_VERSION})`] }
  const res = backupEnvelopeSchema.safeParse(raw)
  if (!res.success)
    return {
      ok: false,
      errors: res.error.issues.slice(0, 20).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    }
  // The schema checked every field; the cast only bridges zod's optional typing.
  const backup = res.data as unknown as OsimBackup
  return { ok: true, backup }
}

export interface RestoreSummary {
  teams: number
  builds: number
  scripts: number
  workshop: number
  runs: number
  optimizeJobs: number
  settings: boolean
}

/**
 * Replaces our tables in `storage` with the backup's content (teams, scripts,
 * builds, Workshop; runs/results and optimizer jobs — cleared when the backup
 * has none, since they belong to the replaced teams). The teams' energy runs
 * (`energy_needs`, derived data) are never in a backup and are cleared.
 * Settings are restored except the database slot. The inventory is restored by
 * the caller.
 */
export async function restoreBackup(
  storage: SlotStorage,
  backup: OsimBackup,
  opts: { restoreSettings?: boolean } = {}
): Promise<RestoreSummary> {
  const db = storage.db
  await db.transaction(
    'rw',
    [
      db.teams,
      db.scripts,
      db.builds,
      db.workshop,
      db.runs,
      db.run_results,
      db.run_samples,
      db.optimize_jobs,
      db.energy_needs,
    ],
    async () => {
      await Promise.all([
        db.teams.clear(),
        db.scripts.clear(),
        db.builds.clear(),
        db.workshop.clear(),
        db.runs.clear(),
        db.run_results.clear(),
        db.run_samples.clear(),
        db.optimize_jobs.clear(),
        db.energy_needs.clear(),
      ])
      await db.teams.bulkPut(backup.teams)
      await db.scripts.bulkPut(backup.scripts)
      await db.builds.bulkPut(backup.builds)
      await db.workshop.bulkPut(backup.workshop)
      if (backup.runs) {
        const results = new Set((backup.runResults ?? []).map((r) => r.id))
        // A run whose result is not in the backup keeps its summary only.
        const runs = backup.runs.map((r): StoredRun => (results.has(r.resultRef) ? r : { ...r, resultDeleted: true }))
        await db.runs.bulkPut(runs)
      }
      if (backup.runResults) await db.run_results.bulkPut(backup.runResults)
      if (backup.runSamples) await db.run_samples.bulkPut(backup.runSamples)
      if (backup.optimizeJobs) await db.optimize_jobs.bulkPut(backup.optimizeJobs)
    }
  )
  let settings = false
  if (opts.restoreSettings !== false) {
    const current = await getSettings()
    await replaceSettings({ ...backup.settings, databaseSlot: current.databaseSlot })
    settings = true
  }
  return {
    teams: backup.teams.length,
    builds: backup.builds.length,
    scripts: backup.scripts.length,
    workshop: backup.workshop.length,
    runs: backup.runs?.length ?? 0,
    optimizeJobs: backup.optimizeJobs?.length ?? 0,
    settings,
  }
}
