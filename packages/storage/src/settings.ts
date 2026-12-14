// App-wide settings (one record in the `optimized-sim-app` database). They live
// outside the slot databases because the current slot must be known before a
// slot can be opened, and engine/UI preferences are not per slot.
import { defaultSettings, type Settings } from '@osim/core'
import { AppDB, isSlotNumber } from './schema'
import { type DeepPartial, mergeKnown } from './util'

const SETTINGS_KEY = 'settings'

let appDb: AppDB | undefined
let appDbName: string | undefined

/** The app database (opened lazily). */
export function getAppDb(): AppDB {
  if (!appDb) appDb = new AppDB(appDbName)
  return appDb
}

/** Tests: use another database name (and drop the open handle). */
export function configureAppDb(name: string | undefined): void {
  appDb?.close()
  appDb = undefined
  appDbName = name
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

/** Defaults + stored values, with every field checked. */
export function normalizeSettings(stored: unknown): Settings {
  const s = mergeKnown(defaultSettings, stored)
  return {
    ...s,
    databaseSlot: isSlotNumber(s.databaseSlot) ? s.databaseSlot : defaultSettings.databaseSlot,
    engine: {
      ...s.engine,
      mode: s.engine.mode === 'server' ? 'server' : 'wasm',
      workers: clamp(Math.round(s.engine.workers) || defaultSettings.engine.workers, 1, 30),
    },
    optimizer: {
      ...s.optimizer,
      prefilterSize: clamp(Math.round(s.optimizer.prefilterSize) || 1, 1, 100_000),
      itersPerCandidate: clamp(Math.round(s.optimizer.itersPerCandidate) || 1, 1, 100_000),
    },
    ui: { ...s.ui, numberFormat: s.ui.numberFormat === 'full' ? 'full' : 'compact' },
    runRetentionPerTeam: clamp(Math.round(s.runRetentionPerTeam) || 1, 1, 10_000),
  }
}

/** Current settings (defaults for anything not stored). liveQuery-friendly. */
export async function getSettings(): Promise<Settings> {
  const row = await getAppDb().settings.get(SETTINGS_KEY)
  return normalizeSettings(row?.value)
}

export type SettingsPatch = DeepPartial<Settings>

/** Merges `patch` into the stored settings and returns the result. */
export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  const db = getAppDb()
  return db.transaction('rw', db.settings, async () => {
    const current = normalizeSettings((await db.settings.get(SETTINGS_KEY))?.value)
    const next = normalizeSettings(mergeKnown(current, patch))
    await db.settings.put({ key: SETTINGS_KEY, value: next })
    return next
  })
}

/** Replaces all settings (backup restore). */
export async function replaceSettings(settings: unknown): Promise<Settings> {
  const next = normalizeSettings(settings)
  await getAppDb().settings.put({ key: SETTINGS_KEY, value: next })
  return next
}
