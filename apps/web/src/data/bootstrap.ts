// Opens the data layer before the app renders (main.tsx awaits this):
// app settings → current slot → GO inventory. In dev, `?fixture=user` fills
// an empty inventory with fixtures/user-go-database.json.
import type { Settings } from '@osim/core'
import { getInventory, type Inventory, initInventory } from '@osim/inventory'
import { devProjectRootUrl, getSettings, type SlotNumber } from '@osim/storage'
import { startFormulaCorrections } from './corrections'

export interface BootInfo {
  slot: SlotNumber
  settings: Settings
  /** dev only: the user fixture was imported on this start */
  fixtureImported: boolean
}

let boot: Promise<BootInfo> | undefined
let bootInfo: BootInfo | undefined

/** Opens the current slot and the inventory. Safe to call more than once. */
export function bootstrapData(): Promise<void> {
  boot ??= run()
  return boot.then(() => undefined)
}

/** Settings and slot read during startup (undefined before bootstrapData resolved). */
export function getBootInfo(): BootInfo | undefined {
  return bootInfo
}

async function run(): Promise<BootInfo> {
  const settings = await getSettings()
  const inv = await initInventory(settings.databaseSlot)
  installFlushOnHide()
  // Workshop character corrections patch the formula engine; apply them before the first render
  await startFormulaCorrections()
  let fixtureImported = false
  if (import.meta.env.DEV) fixtureImported = await maybeImportDevFixture(inv)
  bootInfo = { slot: settings.databaseSlot, settings, fixtureImported }
  return bootInfo
}

/** GO's writes are batched; push them out when the page is hidden or closed. */
function installFlushOnHide(): void {
  if (typeof window === 'undefined') return
  const flush = () => {
    getInventory()
      .flush()
      .catch((e: unknown) => console.error('Saving the inventory failed', e))
  }
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
}

/**
 * Dev only: with `?fixture=user` and an empty inventory, import the user's
 * GO export from fixtures/ (served by Vite's /@fs/; never part of a build).
 */
async function maybeImportDevFixture(inv: Inventory): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (new URLSearchParams(window.location.search).get('fixture') !== 'user') return false
  if (!inv.isEmpty) return false
  const root = devProjectRootUrl()
  if (!root) {
    console.warn('?fixture=user: cannot locate the project folder (not running on the Vite dev server?)')
    return false
  }
  const res = await fetch(`${root}/fixtures/user-go-database.json`)
  if (!res.ok) {
    console.warn(`?fixture=user: fixture not found (${res.status})`)
    return false
  }
  const result = await inv.applyGood(await res.json())
  if (!result.ok) {
    console.warn('?fixture=user: import failed', result.errors)
    return false
  }
  const c = result.counts
  console.info(`Dev fixture imported: ${c.character.new} characters, ${c.weapon.new} weapons, ${c.artifact.new} artifacts`)
  return true
}
