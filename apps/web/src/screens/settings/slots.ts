// Database slot helpers for Settings: what is in each slot (other slots are opened read-only
// for a moment and closed again), and clearing a slot.
import { defaultSettings } from '@osim/core'
import { getInventory } from '@osim/inventory'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  deleteSlotDatabase,
  getStorage,
  type OsimBackup,
  restoreBackup,
  SlotDB,
  type SlotMeta,
  type SlotNumber,
  slotDbName,
} from '@osim/storage'
import Dexie from 'dexie'

export interface SlotSummary {
  slot: SlotNumber
  exists: boolean
  characters: number
  weapons: number
  artifacts: number
  teams: number
  meta: SlotMeta
}

/** Counts of a slot that is not open (GO record keys: char_*, weapon_*, artifact_*). */
export async function readSlotSummary(slot: SlotNumber): Promise<SlotSummary> {
  const empty: SlotSummary = { slot, exists: false, characters: 0, weapons: 0, artifacts: 0, teams: 0, meta: {} }
  const name = slotDbName(slot)
  if (!(await Dexie.exists(name))) return empty
  const db = new SlotDB(name)
  try {
    await db.open()
    const [characters, weapons, artifacts, teams, rows] = await Promise.all([
      db.go_db.where('key').startsWith('char_').count(),
      db.go_db.where('key').startsWith('weapon_').count(),
      db.go_db.where('key').startsWith('artifact_').count(),
      db.teams.count(),
      db.settings.toArray(),
    ])
    const meta: Record<string, unknown> = {}
    for (const r of rows) meta[r.key] = r.value
    return { slot, exists: true, characters, weapons, artifacts, teams, meta: meta as SlotMeta }
  } catch {
    return { ...empty, exists: true }
  } finally {
    db.close()
  }
}

export function isEmptySummary(s: Pick<SlotSummary, 'characters' | 'weapons' | 'artifacts' | 'teams'>): boolean {
  return s.characters + s.weapons + s.artifacts + s.teams === 0
}

/**
 * Empties the open slot: every character, weapon and artifact, and our tables (teams,
 * scripts, builds, Workshop, runs, optimizer jobs). App settings and the slot name stay.
 */
export async function clearCurrentSlot(): Promise<void> {
  const inv = getInventory()
  for (const c of [...inv.allCharacters()]) inv.removeCharacter(c.key)
  for (const a of [...inv.artifacts()]) inv.deleteArtifact(a.id)
  for (const w of [...inv.allWeapons()]) inv.deleteWeapon(w.id)
  await inv.flush()
  const storage = getStorage()
  const empty: OsimBackup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: 'optimized-sim',
    createdAt: Date.now(),
    slot: storage.slot,
    inventory: null,
    teams: [],
    builds: [],
    scripts: [],
    workshop: [],
    settings: defaultSettings,
  }
  await restoreBackup(storage, empty, { restoreSettings: false })
  await storage.meta.set('lastImport', undefined)
}

/** Deletes another (not open) slot's database. */
export function clearOtherSlot(slot: SlotNumber): Promise<void> {
  return deleteSlotDatabase(slot)
}
