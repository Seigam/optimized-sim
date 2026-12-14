// @osim/inventory — GO's ArtCharDatabase as the app's inventory: reads with
// stable snapshots + subscriptions, GO's equip/lock/edit semantics, GOOD
// import preview/import/export, display helpers and the formula bridge
// (final stats, formula targets, target values). No React here.
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import { ArtCharDatabase } from '@genshin-optimizer/gi/db'
import { type OpenStorageOptions, openStorage, type SlotNumber } from '@osim/storage'
import {
  type CharacterStats,
  type ConditionalInfo,
  type FormulaCorrection,
  type FormulaCorrectionReport,
  type FormulaOptions,
  type FormulaTarget,
  setFormulaCorrections,
  type TargetValue,
} from './formula'
import { Inventory } from './inventory'

// GO types the screens work with.
export type {
  ArtifactRarity,
  ArtifactSetKey,
  ArtifactSlotKey,
  CharacterKey,
  ElementKey,
  ElementWithPhyKey,
  LocationCharacterKey,
  MainStatKey,
  SubstatKey,
  WeaponKey,
  WeaponTypeKey,
} from '@genshin-optimizer/gi/consts'
export type { ICachedArtifact, ICachedCharacter, ICachedSubstat, ICachedWeapon } from '@genshin-optimizer/gi/db'
export type { IArtifact, ICharacter, IGOOD, ISubstat, IWeapon } from '@genshin-optimizer/gi/good'
export {
  type ArtifactCheck,
  type ArtifactFilter,
  artifactRollValue,
  artifactSubstats,
  checkArtifact,
  defaultArtifactFilter,
  filterArtifacts,
  type SubstatInfo,
} from './artifacts'
export { createFullBackup, type FullRestoreResult, parseBackupText, restoreFullBackup } from './backup'
export {
  artifactSetName,
  artifactSetRarities,
  artifactSetSlots,
  artifactSlotName,
  characterElement,
  characterName,
  characterRarity,
  characterRegion,
  characterRegions,
  characterWeaponType,
  elementName,
  getDisplayGender,
  isTravelerKey,
  setDisplayGender,
  weaponName,
  weaponRarity,
  weaponType,
  weaponTypeName,
} from './display'
export * from './formula'
export {
  type ApplyGoodOptions,
  type ApplyGoodResult,
  type ExportedGood,
  type FieldChange,
  type GoodDiff,
  type GoodDiffOptions,
  type GoodDiffResult,
  type GoodItemKind,
  type ItemChange,
  type KindCounts,
  OSIM_GOOD_SOURCE,
  sandboxCopy,
} from './good'
export {
  type CharacterEquipment,
  type EquipmentOverride,
  Inventory,
  type InventoryOptions,
  type Listener,
} from './inventory'
export { isGameCharacterKey, isGameWeaponKey, nonGameCharacterKeys, nonGameWeaponKeys } from './nonGame'
export {
  dmgBonusElement,
  type FormatStatOptions,
  formatStat,
  formatStatLine,
  isPercentStat,
  statName,
  statShortName,
} from './stats'
export { type WeaponStatLine, type WeaponStats, weaponStats } from './weaponStats'

let current: Inventory | undefined

/**
 * Opens storage for `slot` (see @osim/storage openStorage), loads GO's
 * records and constructs the inventory. Returns the existing inventory when
 * that slot is already loaded.
 */
export async function initInventory(slot: SlotNumber, opts: OpenStorageOptions = {}): Promise<Inventory> {
  if (current && current.db.dbIndex === slot && !opts.dbName) return current
  const storage = await openStorage(slot, opts)
  current?.dispose()
  const db = new ArtCharDatabase(slot, storage.go)
  current = new Inventory(db, { flush: () => storage.flush() })
  return current
}

/** The current inventory. Throws before initInventory. */
export function getInventory(): Inventory {
  if (!current) throw new Error('Inventory is not initialized (call initInventory first)')
  return current
}

export function hasInventory(): boolean {
  return current !== undefined
}

/** Replaces the current inventory (tests, or an inventory over another storage). */
export function setInventory(inv: Inventory | undefined): void {
  if (current && current !== inv) current.dispose()
  current = inv
}

// ---------- Workshop character corrections in the formula ----------

/**
 * Applies Workshop character corrections to the formula engine (base stats, ascension stat, talent tables; see
 * formula/corrections.ts) and makes the current inventory's formulas recompute. An empty list restores GO's data.
 */
export function applyFormulaCorrections(list: readonly FormulaCorrection[]): FormulaCorrectionReport[] {
  const reports = setFormulaCorrections(list)
  current?.formulaChanged()
  return reports
}

/** Talent levels (normal / skill / burst) the formulas use for a character, constellation boosts included. */
export function computeTalentLevels(charKey: CharacterKey): { auto: number; skill: number; burst: number } {
  return getInventory().formula.build(charKey).talentLevels()
}

// ---------- formula functions over the current inventory ----------

/** Final stats of a character in a team context (GO stat keys and units). */
export function computeCharacterStats(charKey: CharacterKey, opts: FormulaOptions = {}): CharacterStats {
  return getInventory().formula.computeCharacterStats(charKey, opts)
}
/** Damage/heal/shield/stat formulas available for a character. */
export function listFormulaTargets(charKey: CharacterKey, opts: FormulaOptions = {}): FormulaTarget[] {
  return getInventory().formula.listFormulaTargets(charKey, opts)
}
/** Value of a formula target (avg / crit / non-crit). */
export function computeTarget(
  charKey: CharacterKey,
  targetId: string,
  opts: FormulaOptions = {},
): TargetValue | undefined {
  return getInventory().formula.computeTarget(charKey, targetId, opts)
}
/** Conditionals that affect a character's formulas in a team context. */
export function listFormulaConditionals(charKey: CharacterKey, opts: FormulaOptions = {}): ConditionalInfo[] {
  return getInventory().formula.listConditionals(charKey, opts)
}
