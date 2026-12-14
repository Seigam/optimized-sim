// @osim/storage — IndexedDB (Dexie) storage: one database per slot with GO's
// records (go_db, via the DBStorage adapter) and our entities, plus app-wide
// settings, `.osim.json` backups and `.osim-pack.json` packs. No React here.
export {
  BACKUP_EXTENSION,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  backupFileName,
  type CreateBackupOptions,
  createBackup,
  type OsimBackup,
  type ParseBackupResult,
  parseBackup,
  type RestoreSummary,
  restoreBackup,
} from './backup'
export { devProjectRootUrl } from './devPaths'
export { type GoStorageOptions, type GoWriteState, IdbGoStorage } from './goStorage'
export { currentSlotSchemaVersion, type SlotMigration, slotMigrations } from './migrations'
export {
  type CreatePackOptions,
  createPack,
  DEFAULT_PACK_NAME,
  PACK_EXTENSION,
  PACK_FORMAT,
  PACK_VERSION,
  type ParsePackResult,
  packFileName,
  packImportState,
  packSlug,
  parsePack,
  parsePackText,
  writePackImport,
} from './pack'
export { type BuildInput, BuildsRepo } from './repos/builds'
export { EnergyNeedsRepo } from './repos/energyNeeds'
export { type OptimizeJobInput, OptimizeJobsRepo } from './repos/optimizeJobs'
export { type RunOrigin, type RunQuery, RunsRepo, type SaveRunInput } from './repos/runs'
export { currentVersion, normalizeScriptOptions, type SaveScriptVersionInput, ScriptsRepo } from './repos/scripts'
export { type SlotMeta, SlotMetaRepo } from './repos/slotMeta'
export {
  MAX_TEAM_MEMBERS,
  type NewTeamInput,
  memberWeaponTypeOf,
  normalizeLoadouts,
  normalizeSetOverrides,
  normalizeWeaponOverrides,
  setOverrideUses,
  setOverridesWithout,
  type TeamPatch,
  TeamsRepo,
  weaponOverridesWithout,
} from './repos/teams'
export { setOverrideSchema, weaponOverrideSchema } from './backupSchemas'
export { type WorkshopDraft, type WorkshopItemOf, WorkshopRepo } from './repos/workshop'
export {
  APP_DB_NAME,
  AppDB,
  allSlots,
  type GoRow,
  isSlotNumber,
  type RunResultRow,
  type RunSampleRow,
  SlotDB,
  type SlotNumber,
  type StoredRun,
  slotDbName,
} from './schema'
export {
  configureAppDb,
  getAppDb,
  getSettings,
  normalizeSettings,
  replaceSettings,
  type SettingsPatch,
  updateSettings,
} from './settings'
export {
  closeStorage,
  deleteSlotDatabase,
  getStorage,
  hasStorage,
  type OpenStorageOptions,
  openSlotStorage,
  openStorage,
  SlotStorage,
} from './slotStorage'
export { type DeepPartial, mergeKnown } from './util'
