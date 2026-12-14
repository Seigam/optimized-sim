// English display names and static facts (element, weapon type, rarity) for
// GO keys. Names come from GO's generated localization files; facts from
// gi/stats. Pure functions, safe to call per render.
import {
  type ArtifactSetKey,
  type ArtifactSlotKey,
  allTravelerKeys,
  type CharacterKey,
  type ElementKey,
  type ElementWithPhyKey,
  type GenderKey,
  type LocationCharacterKey,
  type TravelerKey,
  type WeaponKey,
  type WeaponTypeKey,
} from '@genshin-optimizer/gi/consts'
import { getArtSetStat, getCharEle, getCharStat, getWeaponStat } from '@genshin-optimizer/gi/stats'
import { allRegions, type Region } from '@osim/core'
import { gcsimRegionsOf } from '@osim/keymap'
// GO has no alias for its generated localization; these are plain JSON files.
import artifactNamesJson from '../../../genshin-optimizer-master/libs/gi/dm-localization/assets/locales/en/artifactNames_gen.json'
import charNamesJson from '../../../genshin-optimizer-master/libs/gi/dm-localization/assets/locales/en/charNames_gen.json'
import weaponNamesJson from '../../../genshin-optimizer-master/libs/gi/dm-localization/assets/locales/en/weaponNames_gen.json'

const charNames = charNamesJson as Record<string, string>
const weaponNames = weaponNamesJson as Record<string, string>
const artifactNames = artifactNamesJson as Record<string, string>

let defaultGender: GenderKey = 'F'
/** Traveler names follow GO's database gender ('F' = Lumine, 'M' = Aether). Set by the inventory. */
export function setDisplayGender(gender: GenderKey): void {
  defaultGender = gender
}
export function getDisplayGender(): GenderKey {
  return defaultGender
}

export function isTravelerKey(key: string): key is TravelerKey {
  return (allTravelerKeys as readonly string[]).includes(key)
}

/** Splits "RaidenShogun" → "Raiden Shogun" (fallback for keys without a name). */
function humanizeKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
}

/**
 * English character name. Travelers: "Lumine (Anemo)" / "Aether (Anemo)";
 * the location key "Traveler" gives "Lumine" / "Aether".
 */
export function characterName(key: CharacterKey | LocationCharacterKey, gender: GenderKey = defaultGender): string {
  if (key === 'Traveler') return charNames[`Traveler${gender}`] ?? 'Traveler'
  if (isTravelerKey(key)) return charNames[`${key}${gender}`] ?? humanizeKey(key)
  return charNames[key] ?? humanizeKey(key)
}

export function weaponName(key: WeaponKey): string {
  return weaponNames[key] ?? humanizeKey(key)
}

export function artifactSetName(key: ArtifactSetKey): string {
  return artifactNames[key] ?? humanizeKey(key)
}

const slotNames: Record<ArtifactSlotKey, string> = {
  flower: 'Flower of Life',
  plume: 'Plume of Death',
  sands: 'Sands of Eon',
  goblet: 'Goblet of Eonothem',
  circlet: 'Circlet of Logos',
}
const slotShortNames: Record<ArtifactSlotKey, string> = {
  flower: 'Flower',
  plume: 'Plume',
  sands: 'Sands',
  goblet: 'Goblet',
  circlet: 'Circlet',
}
export function artifactSlotName(slot: ArtifactSlotKey, short = false): string {
  return (short ? slotShortNames : slotNames)[slot]
}

const elementNames: Record<ElementWithPhyKey, string> = {
  physical: 'Physical',
  anemo: 'Anemo',
  geo: 'Geo',
  electro: 'Electro',
  hydro: 'Hydro',
  pyro: 'Pyro',
  cryo: 'Cryo',
  dendro: 'Dendro',
}
export function elementName(ele: ElementWithPhyKey): string {
  return elementNames[ele]
}

const weaponTypeNames: Record<WeaponTypeKey, string> = {
  sword: 'Sword',
  claymore: 'Claymore',
  polearm: 'Polearm',
  bow: 'Bow',
  catalyst: 'Catalyst',
}
export function weaponTypeName(type: WeaponTypeKey): string {
  return weaponTypeNames[type]
}

export function characterElement(key: CharacterKey): ElementKey {
  return getCharEle(key)
}
export function characterWeaponType(key: CharacterKey): WeaponTypeKey {
  return getCharStat(key).weaponType as WeaponTypeKey
}
export function characterRarity(key: CharacterKey): 4 | 5 {
  return getCharStat(key).rarity === 4 ? 4 : 5
}
export function characterRegion(key: CharacterKey): string | undefined {
  return (getCharStat(key) as { region?: string }).region
}

/**
 * The regions a character belongs to, for Workshop team conditions (`{ region }` selectors, `requires`), the same as
 * the simulation engine so formula and simulation agree: the engine catalog's zone (@osim/keymap gcsimRegionsOf —
 * Zibai = Liyue + Nod-Krai; Tartaglia / Arlecchino (Fatui), Travelers, Aloy, Skirk, Nicole = none; Odette, Sandrone,
 * Alyosha … = Snezhnaya). Only for a character the engine does not have: GO's `region` lowercased (`nodKrai` → `nodkrai`).
 * Unknown key → []. Workshop custom characters have none.
 */
export function characterRegions(key: CharacterKey): Region[] {
  const engine = gcsimRegionsOf(key)
  if (engine) return engine.filter((r): r is Region => (allRegions as readonly string[]).includes(r))
  if (key === 'Zibai') return ['liyue', 'nodkrai']
  let region: string | undefined
  try {
    region = characterRegion(key)
  } catch {
    return []
  }
  const r = region?.toLowerCase()
  return r && (allRegions as readonly string[]).includes(r) ? [r as Region] : []
}

export function weaponType(key: WeaponKey): WeaponTypeKey {
  return getWeaponStat(key).weaponType as WeaponTypeKey
}
export function weaponRarity(key: WeaponKey): 1 | 2 | 3 | 4 | 5 {
  return getWeaponStat(key).rarity as 1 | 2 | 3 | 4 | 5
}

/** Rarities an artifact set exists in, e.g. [4, 5]. */
export function artifactSetRarities(key: ArtifactSetKey): readonly number[] {
  return getArtSetStat(key).rarities
}
/** Slots an artifact set has (some sets are circlet-only). */
export function artifactSetSlots(key: ArtifactSetKey): readonly ArtifactSlotKey[] {
  return getArtSetStat(key).slots as readonly ArtifactSlotKey[]
}
