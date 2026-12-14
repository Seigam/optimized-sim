// @osim/keymap: Genshin Optimizer (GO) keys ↔ gcsim keys for characters, weapons and artifact sets, and GO stat keys →
// gcsim `add stats` keys.
//
// GO → gcsim resolves in this order: the explicit exceptions table (names that differ), the normalized GO key
// (lowercase, non-alphanumerics stripped, the rule gcsim's own GOOD converter uses) if the engine implements it, the
// explicit unsupported table (with a human reason), and finally a generic "not in the simulation engine" result.
// keymap.test.ts fails for any GO key that only reaches that last step, so every GO key is accounted for.
//
// The implemented gcsim keys and the parser aliases come from ./gcsim.gen.ts (generated from engine/, see
// scripts/generate.mjs).
import {
  type ArtifactSetKey,
  allArtifactSetKeys,
  allCharacterKeys,
  allElementKeys,
  allTravelerKeys,
  allWeaponKeys,
  allWeaponTypeKeys,
  type CharacterKey,
  type ElementKey,
  type GenderKey,
  type NonTravelerCharacterKey,
  type TravelerKey,
  type WeaponKey,
  type WeaponTypeKey,
} from '@genshin-optimizer/gi/consts'
import {
  gcsimAddStatKeys,
  gcsimArtifactSetAliases,
  gcsimArtifactSetKeys,
  gcsimCharacterAliases,
  gcsimCharacterFacts,
  gcsimCharacterKeys,
  gcsimCharacterRegions,
  gcsimWeaponAliases,
  gcsimWeaponKeys,
} from './gcsim.gen'

export type Unsupported = { unsupported: string }

export function isUnsupported(r: unknown): r is Unsupported {
  return typeof r === 'object' && r !== null && typeof (r as { unsupported?: unknown }).unsupported === 'string'
}

/** gcsim's key normalization (GOODKeytoGCSIMKey): lowercase, strip everything but [0-9a-z]. */
export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^0-9a-z]/g, '')
}

export interface GcsimKeys {
  characters: readonly string[]
  weapons: readonly string[]
  artifactSets: readonly string[]
}

/** Implemented gcsim keys, canonical (the names gcsim writes in results, e.g. character_details[].name). */
export const gcsimKeys: GcsimKeys = {
  characters: gcsimCharacterKeys,
  weapons: gcsimWeaponKeys,
  artifactSets: gcsimArtifactSetKeys,
}

// ---------------------------------------------------------------------------------------------------------------------
// Explicit tables
// ---------------------------------------------------------------------------------------------------------------------

/**
 * GO key → gcsim key where the normalized GO key is not the gcsim key. Checked before the name match, so an entry here
 * also overrides a name that happens to collide. Travelers are not listed: they depend on gender (travelerGcsimKey).
 * Empty today: every implemented GO key normalizes to its gcsim key.
 */
export const characterExceptions: Readonly<Partial<Record<NonTravelerCharacterKey, string>>> = {}
export const weaponExceptions: Readonly<Partial<Record<WeaponKey, string>>> = {}
export const artifactSetExceptions: Readonly<Partial<Record<ArtifactSetKey, string>>> = {}

const notInEngine = (name: string, detail?: string) =>
  `${name} is not in the simulation engine${detail ? ` (${detail})` : ''}`

/** GO keys the engine does not implement → human reason. Remove an entry once the engine gains the key (tests fail). */
export const unsupportedCharacters: Readonly<Partial<Record<CharacterKey, string>>> = {
  Kachina: notInEngine('Kachina'),
  Linnea: notInEngine('Linnea'),
  Lohen: notInEngine('Lohen'),
  Mitya: notInEngine('Mitya'),
  Nefer: notInEngine('Nefer'),
  Somnia: 'Somnia is a Genshin Optimizer test character, not a game character',
  Valeriy: notInEngine('Valeriy'),
}

export const unsupportedWeapons: Readonly<Partial<Record<WeaponKey, string>>> = {
  HymnOfTheMaelstrom: notInEngine('Hymn of the Maelstrom'),
  QuantumCatalyst: 'Quantum Catalyst is a Genshin Optimizer test weapon, not a game weapon',
}

export const unsupportedArtifactSets: Readonly<Partial<Record<ArtifactSetKey, string>>> = {
  Adventurer: notInEngine('Adventurer', '3★ set'),
  LuckyDog: notInEngine('Lucky Dog', '3★ set'),
  TinyMiracle: notInEngine('Tiny Miracle', '3★ set'),
  TravelingDoctor: notInEngine('Traveling Doctor', '3★ set'),
  PrayersForDestiny: notInEngine('Prayers for Destiny', '1-piece set'),
  PrayersForIllumination: notInEngine('Prayers for Illumination', '1-piece set'),
  PrayersForWisdom: notInEngine('Prayers for Wisdom', '1-piece set'),
  PrayersToSpringtime: notInEngine('Prayers to Springtime', '1-piece set'),
}

// ---------------------------------------------------------------------------------------------------------------------
// Lookup tables (built once)
// ---------------------------------------------------------------------------------------------------------------------

interface KindTable<K extends string> {
  goKeys: readonly K[]
  implemented: ReadonlySet<string>
  /** normalized GO key → gcsim key */
  exceptions: ReadonlyMap<string, string>
  /** normalized GO key → reason */
  unsupported: ReadonlyMap<string, string>
  /** canonical gcsim key or parser alias → GO key */
  reverse: Map<string, K>
}

function normalizedEntries(table: Readonly<Partial<Record<string, string>>>): Map<string, string> {
  const m = new Map<string, string>()
  for (const [k, v] of Object.entries(table)) if (v !== undefined) m.set(normalizeKey(k), v)
  return m
}

function kindTable<K extends string>(
  goKeys: readonly K[],
  implementedKeys: readonly string[],
  exceptions: Readonly<Partial<Record<string, string>>>,
  unsupported: Readonly<Partial<Record<string, string>>>,
): KindTable<K> {
  return {
    goKeys,
    implemented: new Set(implementedKeys),
    exceptions: normalizedEntries(exceptions),
    unsupported: normalizedEntries(unsupported),
    reverse: new Map(),
  }
}

function resolveToGcsim<K extends string>(t: KindTable<K>, key: string): string | Unsupported {
  const n = normalizeKey(key)
  const exception = t.exceptions.get(n)
  if (exception !== undefined) return exception
  if (t.implemented.has(n)) return n
  return { unsupported: t.unsupported.get(n) ?? notInEngine(key, 'no keymap entry') }
}

/** Fills t.reverse from every GO key that maps, then adds the parser aliases of those gcsim keys. */
function fillReverse<K extends string>(
  t: KindTable<K>,
  toGcsim: (key: K) => readonly (string | Unsupported)[],
  aliases: Readonly<Record<string, string>>,
): void {
  for (const goKey of t.goKeys) {
    for (const r of toGcsim(goKey)) if (!isUnsupported(r) && !t.reverse.has(r)) t.reverse.set(r, goKey)
  }
  for (const [alias, canonical] of Object.entries(aliases)) {
    const goKey = t.reverse.get(canonical)
    if (goKey !== undefined && !t.reverse.has(alias)) t.reverse.set(alias, goKey)
  }
}

const characters = kindTable<CharacterKey>(
  allCharacterKeys,
  gcsimCharacterKeys,
  characterExceptions,
  unsupportedCharacters,
)
const weapons = kindTable<WeaponKey>(allWeaponKeys, gcsimWeaponKeys, weaponExceptions, unsupportedWeapons)
const artifactSets = kindTable<ArtifactSetKey>(
  allArtifactSetKeys,
  gcsimArtifactSetKeys,
  artifactSetExceptions,
  unsupportedArtifactSets,
)

/** normalized GO traveler key ("travelerelectro") → element ("electro") */
const travelerElements = new Map<string, string>(
  allTravelerKeys.map((k: TravelerKey) => [normalizeKey(k), normalizeKey(k.slice('Traveler'.length))]),
)

/** gcsim splits each Traveler by gender: lumine<element> ('F') and aether<element> ('M'). */
function travelerGcsimKey(element: string, gender: GenderKey): string {
  return `${gender === 'M' ? 'aether' : 'lumine'}${element}`
}

fillReverse(
  characters,
  (k) => {
    const element = travelerElements.get(normalizeKey(k))
    if (element === undefined) return [toGcsimCharacter(k)]
    return [toGcsimCharacter(k, { gender: 'F' }), toGcsimCharacter(k, { gender: 'M' })]
  },
  gcsimCharacterAliases,
)
fillReverse(weapons, (k) => [toGcsimWeapon(k)], gcsimWeaponAliases)
fillReverse(artifactSets, (k) => [toGcsimArtifactSet(k)], gcsimArtifactSetAliases)

// ---------------------------------------------------------------------------------------------------------------------
// GO → gcsim
// ---------------------------------------------------------------------------------------------------------------------

/**
 * GO character key → canonical gcsim key (the name in results' character_details[].name), e.g. RaidenShogun →
 * "raidenshogun". Travelers depend on gender: TravelerElectro → "lumineelectro" ('F', the default) / "aetherelectro" ('M').
 */
export function toGcsimCharacter(key: string, opts?: { gender?: GenderKey | undefined }): string | Unsupported {
  const element = travelerElements.get(normalizeKey(key))
  if (element !== undefined) {
    const k = travelerGcsimKey(element, opts?.gender ?? 'F')
    return characters.implemented.has(k) ? k : { unsupported: notInEngine(key) }
  }
  return resolveToGcsim(characters, key)
}

/**
 * The Workshop regions (team conditions) a GO character has in the simulation engine: its catalog zone
 * (gcsimCharacterRegions; Zibai = Liyue + Nod-Krai, Fatui / Travelers / Aloy / Skirk … = none). Undefined when the engine
 * does not have the character (callers fall back to GO's `region`).
 */
export function gcsimRegionsOf(key: string): readonly string[] | undefined {
  const g = toGcsimCharacter(key)
  return isUnsupported(g) ? undefined : gcsimCharacterRegions[g]
}

// ---------------------------------------------------------------------------------------------------------------------
// Engine catalog facts, engine-only characters
// ---------------------------------------------------------------------------------------------------------------------

/** A character as the engine's catalog has it at level 90/90 (GO keys and units; gcsimCharacterFacts). */
export interface EngineCharacterFacts {
  /** canonical gcsim key, e.g. "pingmo" */
  key: string
  /** the engine's enum identifier as words ("Pingmo"); not always the game name */
  name: string
  element: ElementKey
  weapon: WeaponTypeKey
  rarity: 4 | 5
  /** Workshop regions (team conditions), see gcsimRegionsOf */
  regions: readonly string[]
  /** base HP / ATK / DEF at level 90/90, ascension included */
  hp: number
  atk: number
  def: number
  /** the ascension bonus at 90/90 in GO units (critDMG_ 38.4 = 38.4%); null = none */
  ascensionStat: { key: string; value: number } | null
  burstEnergy?: number
}

const isElementKey = (e: string): e is ElementKey => (allElementKeys as readonly string[]).includes(e)
const isWeaponTypeKey = (w: string): w is WeaponTypeKey => (allWeaponTypeKeys as readonly string[]).includes(w)

/** Level 90/90 facts of an implemented gcsim character (canonical key or parser alias); undefined when unknown. */
export function engineCharacterFacts(gcsimKey: string): EngineCharacterFacts | undefined {
  const n = normalizeKey(gcsimKey)
  const key = characters.implemented.has(n) ? n : gcsimCharacterAliases[n]
  const f = key === undefined ? undefined : gcsimCharacterFacts[key]
  if (key === undefined || f === undefined) return undefined
  const [name, element, weapon, rarity, hp, atk, def, ascKey, ascValue, burstEnergy] = f
  if (!isElementKey(element) || !isWeaponTypeKey(weapon)) return undefined
  return {
    key,
    name,
    element,
    weapon,
    rarity,
    regions: gcsimCharacterRegions[key] ?? [],
    hp,
    atk,
    def,
    ascensionStat: ascKey === null ? null : { key: ascKey, value: ascValue },
    ...(burstEnergy !== null ? { burstEnergy } : {}),
  }
}

let engineOnly: readonly EngineCharacterFacts[] | undefined

/**
 * Characters the engine implements that Genshin Optimizer does not have (e.g. a beta character added to engine/):
 * implemented gcsim keys with no GO key, without the Workshop's custom slots (`osimcustom1…4`) and Travelers. Sorted by
 * key. They join teams as Workshop custom characters bound to the engine character (`CustomCharacter.engineCharacter`).
 */
export function engineOnlyCharacters(): readonly EngineCharacterFacts[] {
  if (!engineOnly)
    engineOnly = gcsimCharacterKeys
      .filter(
        (k) =>
          fromGcsimCharacter(k) === undefined && !/^osimcustom\d+$/.test(k) && !/^(aether|lumine|traveler)/.test(k),
      )
      .map(engineCharacterFacts)
      .filter((f): f is EngineCharacterFacts => f !== undefined)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return engineOnly
}

/** The engine-only character with this canonical gcsim key (engineOnlyCharacters), else undefined. */
export function engineOnlyCharacter(gcsimKey: string): EngineCharacterFacts | undefined {
  return engineOnlyCharacters().find((c) => c.key === gcsimKey)
}

export function toGcsimWeapon(key: string): string | Unsupported {
  return resolveToGcsim(weapons, key)
}

export function toGcsimArtifactSet(key: string): string | Unsupported {
  return resolveToGcsim(artifactSets, key)
}

// ---------------------------------------------------------------------------------------------------------------------
// gcsim → GO
// ---------------------------------------------------------------------------------------------------------------------

/** Canonical gcsim key or parser alias ("raiden", "kazuha") → GO key. aether<element>/lumine<element> → Traveler<Element>. */
export function fromGcsimCharacter(key: string): CharacterKey | undefined {
  return characters.reverse.get(normalizeKey(key))
}

export function fromGcsimWeapon(key: string): WeaponKey | undefined {
  return weapons.reverse.get(normalizeKey(key))
}

export function fromGcsimArtifactSet(key: string): ArtifactSetKey | undefined {
  return artifactSets.reverse.get(normalizeKey(key))
}

// ---------------------------------------------------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------------------------------------------------

/** gcsim `add stats` key; gcsim value = GO value × scale (GO percentages are 0–100, gcsim fractions). */
export interface GcsimStat {
  key: string
  scale: number
}

const statTable = new Map<string, GcsimStat>([
  ['hp', { key: 'hp', scale: 1 }],
  ['hp_', { key: 'hp%', scale: 0.01 }],
  ['atk', { key: 'atk', scale: 1 }],
  ['atk_', { key: 'atk%', scale: 0.01 }],
  ['def', { key: 'def', scale: 1 }],
  ['def_', { key: 'def%', scale: 0.01 }],
  ['eleMas', { key: 'em', scale: 1 }],
  ['enerRech_', { key: 'er', scale: 0.01 }],
  ['critRate_', { key: 'cr', scale: 0.01 }],
  ['critDMG_', { key: 'cd', scale: 0.01 }],
  ['heal_', { key: 'heal', scale: 0.01 }],
  ['physical_dmg_', { key: 'phys%', scale: 0.01 }],
  ...allElementKeys.map((e): [string, GcsimStat] => [`${e}_dmg_`, { key: `${e}%`, scale: 0.01 }]),
  ['dmg_', { key: 'dmg%', scale: 0.01 }],
  ['all_dmg_', { key: 'dmg%', scale: 0.01 }],
  ['atkSPD_', { key: 'atkspd%', scale: 0.01 }],
])

/** GO stat keys with an `add stats` equivalent. */
export const mappedGoStatKeys: readonly string[] = [...statTable.keys()]

/**
 * GO stat key → gcsim `add stats` key and scale. hp_ → hp% ×0.01, eleMas → em ×1, pyro_dmg_ → pyro% ×0.01 …
 * Note: computed GO stats include the base 100% in enerRech_; only bonuses belong in `add stats`.
 */
export function toGcsimStat(goStatKey: string): GcsimStat | Unsupported {
  const s = statTable.get(goStatKey)
  if (s === undefined) return { unsupported: `${goStatKey} has no gcsim "add stats" equivalent` }
  return { key: s.key, scale: s.scale }
}

/** gcsim `add stats` keys the engine accepts (generated). */
export const gcsimStatKeys: readonly string[] = gcsimAddStatKeys
