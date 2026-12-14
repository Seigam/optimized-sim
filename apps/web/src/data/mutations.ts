// Write helpers for screens. Logic lives in @osim/storage / @osim/inventory;
// these only bind them to the current slot and settings.
import {
  type Build,
  type EnergyNeeds,
  type MemberKey,
  newId,
  type OptimizeJob,
  type OsimPack,
  type Script,
  type ScriptVersion,
  type Settings,
  type Team,
  type WorkshopItem,
  type WorkshopRevision,
} from '@osim/core'
import {
  type PackImportPlan,
  type PackImportScope,
  type PackImportSummary,
  planPackImport,
  restoreDraft,
  withHistory,
} from '@osim/workshop'
import {
  createFullBackup,
  type FullRestoreResult,
  getInventory,
  parseBackupText,
  restoreFullBackup,
} from '@osim/inventory'
import {
  type BuildInput,
  backupFileName,
  type CreatePackOptions,
  createPack,
  getSettings,
  getStorage,
  type NewTeamInput,
  type OptimizeJobInput,
  packFileName,
  packImportState,
  parsePackText,
  type SaveRunInput,
  type SaveScriptVersionInput,
  type SettingsPatch,
  type SlotMeta,
  type SlotNumber,
  type StoredRun,
  type TeamPatch,
  updateSettings as storeSettings,
  type WorkshopDraft,
  writePackImport,
} from '@osim/storage'

// ---------- teams & scripts ----------

/** New team with its script (version 1). */
export function createTeam(input: NewTeamInput): Promise<{ team: Team; script: Script }> {
  return getStorage().teams.create(input)
}
export function updateTeam(id: string, patch: TeamPatch | ((team: Team) => TeamPatch)): Promise<Team> {
  return getStorage().teams.update(id, patch)
}
/** Deletes the team with its script, runs, optimizer jobs and energy run. */
export function deleteTeam(id: string): Promise<void> {
  return getStorage().teams.delete(id)
}
export function duplicateTeam(id: string, name?: string): Promise<{ team: Team; script: Script }> {
  return getStorage().teams.duplicate(id, name)
}

/** Saves a new script version (no-op when nothing changed; see `created`). */
export function saveScriptVersion(
  scriptId: string,
  input: SaveScriptVersionInput
): Promise<{ version: ScriptVersion; created: boolean }> {
  return getStorage().scripts.saveVersion(scriptId, input)
}
export function setScriptVersionNote(scriptId: string, n: number, note: string): Promise<Script> {
  return getStorage().scripts.setNote(scriptId, n, note)
}

// ---------- workshop ----------

/**
 * Creates or updates a Workshop item (version + 1 on every save). The state it replaces goes into the item's
 * `history` (@osim/workshop withHistory: capped, nothing added when only metadata changed).
 */
export async function saveWorkshopItem(draft: WorkshopDraft): Promise<WorkshopItem> {
  const existing = draft.id ? await getStorage().workshop.get(draft.id) : undefined
  return getStorage().workshop.save(withHistory(draft, existing))
}
/** Saves an earlier version of an item as its new current version (the current one goes into the history). */
export function restoreWorkshopRevision(item: WorkshopItem, revision: WorkshopRevision): Promise<WorkshopItem> {
  return saveWorkshopItem(restoreDraft(item, revision))
}
/** Deletes a Workshop item; a beta artifact set is also taken out of the teams' set overrides (returned). */
export function deleteWorkshopItem(id: string): Promise<{ clearedOverrides: { teamId: string; members: MemberKey[] }[] }> {
  return getStorage().workshop.delete(id)
}
export function duplicateWorkshopItem(id: string, name?: string): Promise<WorkshopItem> {
  return getStorage().workshop.duplicate(id, name)
}

// ---------- builds ----------

export function saveBuild(input: BuildInput): Promise<Build> {
  return getStorage().builds.save(input)
}
export function deleteBuild(id: string): Promise<void> {
  return getStorage().builds.delete(id)
}

// ---------- runs ----------

/** Stores a run with its result and applies the retention setting. */
export async function saveRun(input: SaveRunInput): Promise<StoredRun> {
  const settings = await getSettings()
  return getStorage().runs.save(input, { keep: settings.runRetentionPerTeam })
}
export function saveRunSample(runId: string, sample: unknown): Promise<void> {
  return getStorage().runs.saveSample(runId, sample)
}
export function deleteRun(id: string): Promise<void> {
  return getStorage().runs.delete(id)
}

// ---------- optimizer ----------

export function saveOptimizeJob(input: OptimizeJobInput): Promise<OptimizeJob> {
  return getStorage().optimizeJobs.save(input)
}
export function updateOptimizeJob(id: string, patch: Partial<Omit<OptimizeJob, 'id' | 'teamId' | 'createdAt'>>): Promise<OptimizeJob> {
  return getStorage().optimizeJobs.update(id, patch)
}
export function deleteOptimizeJob(id: string): Promise<void> {
  return getStorage().optimizeJobs.delete(id)
}
/** Stores a team's energy run, replacing its previous one. */
export function saveEnergyNeeds(record: EnergyNeeds): Promise<EnergyNeeds> {
  return getStorage().energyNeeds.save(record)
}
export function deleteEnergyNeeds(teamId: string): Promise<void> {
  return getStorage().energyNeeds.delete(teamId)
}

// ---------- settings & slots ----------

export function updateSettings(patch: SettingsPatch): Promise<Settings> {
  return storeSettings(patch)
}

export function setSlotMeta<K extends keyof SlotMeta>(key: K, value: SlotMeta[K] | undefined): Promise<void> {
  return getStorage().meta.set(key, value)
}

/** Switches to another database slot: saves pending writes, stores the choice, reloads the app. */
export async function switchDatabaseSlot(slot: SlotNumber): Promise<void> {
  await getInventory().flush()
  await storeSettings({ databaseSlot: slot })
  window.location.reload()
}

// ---------- backup ----------

/** `.osim.json` backup of the current slot, as file name + JSON text. */
export async function createBackupFile(opts: { includeRuns?: boolean; includeSamples?: boolean; includeOptimizeJobs?: boolean } = {}): Promise<{ fileName: string; text: string }> {
  const backup = await createFullBackup(getInventory(), getStorage(), opts)
  return { fileName: backupFileName(), text: JSON.stringify(backup) }
}

/**
 * Restores a backup file into the current slot (replaces teams, scripts,
 * builds, Workshop, runs and the inventory). Throws with readable messages.
 */
export async function restoreBackupFile(text: string): Promise<FullRestoreResult> {
  const parsed = parseBackupText(text)
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
  return restoreFullBackup(getInventory(), getStorage(), parsed.backup)
}

// ---------- packs ----------

/**
 * `.osim-pack.json` of chosen Workshop items and teams (with their scripts, saved builds and every Workshop item they
 * use), as file name + JSON text, with what ended up in it.
 */
export async function createPackFile(
  opts: CreatePackOptions,
): Promise<{ fileName: string; text: string; workshop: number; teams: number }> {
  const pack = await createPack(getStorage(), opts)
  return {
    fileName: packFileName(pack.name),
    text: JSON.stringify(pack),
    workshop: pack.workshop.length,
    teams: pack.teams.length,
  }
}

/** The current slot as a pack import sees it (Workshop, teams, scripts, builds, inventory keys and ids). */
async function currentPackState() {
  const inv = getInventory()
  const tables = await packImportState(getStorage())
  return {
    ...tables,
    inventoryCharacters: new Set<string>(inv.allCharacters().map((c) => c.key)),
    inventoryItemIds: new Set<string>([...inv.allWeapons().map((w) => w.id), ...inv.artifacts().map((a) => a.id)]),
  }
}

function planAgainstCurrent(
  pack: OsimPack,
  state: Awaited<ReturnType<typeof currentPackState>>,
  scope: PackImportScope,
): PackImportPlan {
  return planPackImport(pack, state, { now: Date.now(), newId, scope })
}

/**
 * Reads a pack file (untrusted) and plans its import into the current slot (nothing is written). Scope 'all'
 * (Settings): Workshop items, teams and builds; 'workshop' (Workshop): only the Workshop items.
 */
export async function readPackFile(
  text: string,
  scope: PackImportScope = 'all',
): Promise<{ ok: true; pack: OsimPack; plan: PackImportPlan } | { ok: false; errors: string[] }> {
  const parsed = parsePackText(text)
  if (!parsed.ok) return parsed
  return { ok: true, pack: parsed.pack, plan: planAgainstCurrent(parsed.pack, await currentPackState(), scope) }
}

/**
 * Imports a pack into the current slot by adding records only: plans again against what is there now (the review
 * may be stale), then adds the new items, the copies of clashing items (global effects switched off) and — scope
 * 'all' — new / copied teams with their scripts and new builds. Nothing that is here is changed or deleted (a record
 * whose id appeared in the meantime fails the import, nothing written). Screens update through their live queries.
 */
export async function importPack(pack: OsimPack, scope: PackImportScope = 'all'): Promise<PackImportSummary> {
  const plan = planAgainstCurrent(pack, await currentPackState(), scope)
  await writePackImport(getStorage(), plan.writes)
  return plan.summary
}
