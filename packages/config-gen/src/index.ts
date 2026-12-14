// @osim/config-gen — the gcsim config of a team (docs/analysis/04-simulation.md §3):
//   # Setup · generated from inventory     ← characters, weapons, sets, main stats, substats
//   # Experiment · from Workshop           ← custom characters, enemy, buffs (@osim/workshop)
//   options iteration=… swap_delay=…;      ← from the script version
//   # Rotation                             ← the user's rotation text
// The rotation may carry its own setup (a pasted gcsim config): its `char` / `target` / `energy` / `options`
// statements win, and the generated lines they replace are left out (./script.ts, scriptSetupOf).
// The version's starting energy (ScriptOptions.startEnergy) is a `+params` entry on the generated `char` lines only
// (./params.ts); gcsim has no `options` key for it.
// Also the run fingerprint (staleness) and a starter rotation for new teams.
import type { ArtifactSlotKey, CharacterKey } from '@genshin-optimizer/gi/consts'
import {
  BETA_KIT_MIN_OSIM,
  type Build,
  type CharacterCorrection,
  CORRECTIONS_MIN_OSIM,
  type CustomCharacter,
  type InputFingerprint,
  type MemberKey,
  osimVersionAtLeast,
  type ScriptOptions,
  type ScriptVersion,
  type Team,
  type WorkshopItem,
} from '@osim/core'
import {
  type CharacterEquipment,
  characterName,
  type Inventory,
  type EquipmentOverride as InvOverride,
} from '@osim/inventory'
import {
  engineCharacterFacts,
  gcsimKeys as engineKeys,
  engineOnlyCharacter,
  fromGcsimCharacter,
  isUnsupported,
  toGcsimArtifactSet,
  toGcsimCharacter,
  toGcsimWeapon,
} from '@osim/keymap'
import { gcsimCharacterAliases } from '@osim/keymap/gcsim.gen'
import {
  addStatsPairs,
  buffNeedsExtension,
  buffTargets,
  type ConsBuff,
  correctionBuffs,
  correctionComment,
  customCharacterSetup,
  type EngineBetaWeapon,
  engineCharacterOf,
  hasEngineEffect,
  memberEngineCharacter,
  osimBuffLine,
  resolveSetOverride,
  setOverrideLabel,
  sourceLabel,
  teamCorrections,
  teamWorkshopItems,
  validateWorkshopItem,
  weaponOverrideLabel,
  workshopConfigLines,
  workshopCustomContent,
} from '@osim/workshop'
import { equipmentDigest, SCRIPT_BUILD_DIGEST, scriptHash } from './fingerprint'
import { charParamsOf, START_ENERGY_EMPTY, setCharParams } from './params'
import { removeSetupStatements, type ScriptOptionValues, type ScriptSetupScan, scanScriptSetup } from './script'
import { type BetaSetBuff, overrideSetBonus, setOverrideDigest, standInSet, standInSetBonus } from './sets'
import { characterSetup, setCounts as pieceSetCounts } from './setup'
import {
  type BetaWeaponBuff,
  type MemberWeapon,
  overrideWeapon,
  standInWeapon,
  standInWeaponSetup,
  weaponOverrideDigest,
} from './weapons'

/** Stat names gcsim accepts in `<char> add stats` (generated from the engine; re-exported for @osim/optimizer rolls.ts). */
export { gcsimStatKeys } from '@osim/keymap'
export {
  equipmentDigest,
  SCRIPT_BUILD_DIGEST,
  type StaleNames,
  scriptHash,
  staleReasons,
  staleSummary,
} from './fingerprint'
export { charParamsOf, isCharStatement, START_ENERGY_EMPTY, setCharParams } from './params'
export {
  commentOutDecorativeLines,
  type DecorativeHint,
  decorationChar,
  decorativeHintMessage,
  decorativeLineHints,
  decorativeLines,
  isDecorativeLine,
  removeSetupStatements,
  type ScriptOptionValues,
  type ScriptSetupKind,
  type ScriptSetupScan,
  type ScriptSetupStatement,
  scanScriptSetup,
  scriptSetupKey,
} from './script'
export {
  type BetaSetBuff,
  EFFECT_EXTRAS_MIN_OSIM,
  engineArtifactSets,
  engineMissingArtifactSets,
  type MemberSetBonus,
  MULTIPLIER_KEYS_MIN_OSIM,
  overrideSetBonus,
  type SetBonusContext,
  setOverrideDigest,
  standInSet,
  standInSetBonus,
  TEAM_CONDITIONS_MIN_OSIM,
} from './sets'
export { addStatsArgs, characterSetup, formatStatValue, pieceSetLines, setCounts } from './setup'
export {
  BETA_WEAPONS_MIN_OSIM,
  type BetaWeaponBuff,
  betaWeaponEngineProblem,
  betaWeaponPassiveProblem,
  betaWeaponSetupLines,
  engineMissingWeapons,
  type MemberWeapon,
  overrideWeapon,
  standInWeapon,
  standInWeaponSetup,
  type WeaponContext,
  weaponOverrideDigest,
} from './weapons'
/**
 * First extension version with opt-in beta kits (a character fix's `betaKit`, engine/OSIM.md §5.5; from @osim/core). An
 * active fix with the beta kit on an older engine makes the member `unsupported`.
 */
export { BETA_KIT_MIN_OSIM }

export type Region = 'setup' | 'experiment' | 'options' | 'rotation'
export interface GeneratedConfig {
  text: string
  regions: Record<Region, { from: number; to: number }>
  lineSources: Record<number, string>
  unsupported: { member: MemberKey; reason: string }[]
  customContent: string | null
  gcsimKeys: Partial<Record<MemberKey, string>>
  /** what the rotation's own setup statements replace (always set by buildTeamConfig) */
  scriptSetup?: ScriptSetupInfo
  /** iterations / swap delay the engine will use: the script's `options` line wins over the version's options */
  effectiveOptions?: EffectiveOptions
}

export interface EffectiveOptions {
  iterations: number
  swapDelay: number
  /** which values come from the script's own `options` line */
  fromScript: { iterations: boolean; swapDelay: boolean }
  /**
   * the version's starting energy (ScriptOptions.startEnergy, absent = 'full'). 'empty' reaches every generated `char`
   * line; the script's own `char` lines (ScriptSetupInfo.members) run as written — see scriptStartEnergy
   */
  startEnergy: 'full' | 'empty'
}

/** The setup a rotation declares itself, resolved against the team. */
export interface ScriptSetupInfo {
  /**
   * members whose build the script writes (`<name> char …;`), in team order: their inventory lines are left out, and
   * their `char` line is the script's own (the version's starting energy does not reach it)
   */
  members: MemberKey[]
  /** member → gcsim key the script uses for it (canonical, e.g. `keq` → "keqing") */
  keys: Partial<Record<MemberKey, string>>
  /** characters the script declares with `char` that are not in the team (blocks the run) */
  extra: { name: string; character?: CharacterKey; label: string }[]
  /** the script has its own `target` lines: the default / Workshop enemy is left out */
  target: boolean
  /** the script has its own `energy` line: the default energy line is left out */
  energy: boolean
  /** values the script's `options` lines set (null without one) */
  options: ScriptOptionValues | null
}
export interface EquipOverride {
  weaponId?: string
  artifactIds?: Partial<Record<ArtifactSlotKey, string | null>>
}
export interface BuildTeamConfigArgs {
  team: Team
  version: ScriptVersion
  inventory: Inventory
  /** Workshop items (all, or the team's); the team's selection is picked with teamWorkshopItems */
  workshop: WorkshopItem[]
  builds?: Build[]
  overrides?: Partial<Record<MemberKey, EquipOverride>>
  engineHasOsim: boolean
  /**
   * The engine's optimized-sim extension version (version.json `osim`, @osim/sim-runtime engineOsimVersion()).
   * Character corrections need 0.2.0 or newer; members with an active correction get an `unsupported` entry on
   * older engines; a correction with the beta kit on (`betaKit`) needs 0.6.0 (BETA_KIT_MIN_OSIM, same handling). Beta
   * weapons (weapon overrides, stand-ins) need 0.4.0. Team conditions (region selectors, team requirements, no-stack,
   * extra trigger events, move filters, refresh triggers) need 0.5.0, effect extras (energy, All Elemental DMG Bonus,
   * several moves) 0.6.0: beta sets / weapons using them make the member unsupported, Workshop buffs using them become a
   * comment line. Omitted: everything is sent whenever `engineHasOsim` is true.
   */
  engineOsim?: string | null
}

export const SETUP_HEADER = '# Setup · generated from inventory'
export const EXPERIMENT_HEADER = '# Experiment · from Workshop'
export const ROTATION_HEADER = '# Rotation'
/** Enemy used when the team has no Workshop enemy (gcsim's usual single target + random particles). */
export const DEFAULT_ENEMY_LINES = [
  'target lvl=100 resist=0.1 pos=0,2.4 radius=1;',
  'energy every interval=480,720 amount=1;',
] as const

const customIdOf = (m: MemberKey): string | undefined =>
  m.startsWith('custom:') ? m.slice('custom:'.length) : undefined

/** Display name of a member for line sources and messages. */
export function memberLabel(m: MemberKey, items: readonly WorkshopItem[] = []): string {
  const cid = customIdOf(m)
  if (cid !== undefined) return items.find((i) => i.id === cid)?.name ?? 'Custom character'
  try {
    return characterName(m as CharacterKey)
  } catch {
    return m
  }
}

/**
 * Workshop slot (1, 2 …) of every custom member, in team order. With `items`, members bound to an engine character
 * (`CustomCharacter.engineCharacter`) take no slot (they run as the engine's own character, e.g. `pingmo`).
 */
export function customSlots(
  members: readonly MemberKey[],
  items?: readonly WorkshopItem[] | undefined,
): Record<string, number> {
  const out: Record<string, number> = {}
  let slot = 0
  for (const m of members) {
    const cid = customIdOf(m)
    if (cid !== undefined && memberEngineCharacter(m, items) === undefined) out[cid] = ++slot
  }
  return out
}

/**
 * gcsim key of every member (real: keymap with the inventory's traveler gender; custom: osimcustom<slot>, or — with
 * `items` — the engine key of a member bound to an engine character, e.g. "pingmo").
 */
export function memberGcsimKeys(
  members: readonly MemberKey[],
  inventory: Pick<Inventory, 'gender'>,
  items?: readonly WorkshopItem[] | undefined,
): Partial<Record<MemberKey, string>> {
  const slots = customSlots(members, items)
  const out: Partial<Record<MemberKey, string>> = {}
  for (const m of members) {
    const cid = customIdOf(m)
    if (cid !== undefined) out[m] = memberEngineCharacter(m, items) ?? `osimcustom${slots[cid] ?? 1}`
    else {
      const k = toGcsimCharacter(m, { gender: inventory.gender })
      if (!isUnsupported(k)) out[m] = k
    }
  }
  return out
}

/** Equipment a member is simulated with: loadout (equipped / saved build) + overrides. Never mutates the inventory. */
export function memberEquipment(
  inventory: Inventory,
  member: CharacterKey,
  team: Pick<Team, 'loadouts'>,
  builds: readonly Build[] | undefined,
  override: EquipOverride | undefined,
): CharacterEquipment | undefined {
  let ov: InvOverride | undefined
  const loadout = team.loadouts[member]
  if (loadout?.kind === 'saved') {
    const b = builds?.find((x) => x.id === loadout.buildId)
    if (b) ov = { weaponId: b.weaponId, artifactIds: { ...b.artifactIds } }
  }
  if (override) {
    const merged: InvOverride = { artifactIds: { ...(ov?.artifactIds ?? {}), ...(override.artifactIds ?? {}) } }
    const weaponId = override.weaponId ?? ov?.weaponId
    if (weaponId !== undefined) merged.weaponId = weaponId
    ov = merged
  }
  return inventory.equipmentWith(member, ov)
}

interface OutLine {
  text: string
  source?: string
}

/**
 * Canonical gcsim key of a character name or parser alias as gcsim's lexer reads it ("keq" → "keqing"); names are
 * case-sensitive there, so "Keqing" is not a character. undefined for a name gcsim does not know (e.g. `osimcustom1`
 * on an engine without the extension). Exported for @osim/optimizer (rolls.ts finds a member's `add stats` line).
 */
export function canonicalGcsimName(name: string): string | undefined {
  if (engineKeys.characters.includes(name)) return name
  return gcsimCharacterAliases[name]
}

/**
 * The team member a script character name refers to: real members by gcsim name / alias, Workshop ones by
 * osimcustom<slot>, and (with `items`) Workshop members bound to an engine character by that character's name
 * (`pingmo char …` = the member simulated by the engine's Pingmo).
 */
function memberOfScriptName(
  name: string,
  members: readonly MemberKey[],
  items?: readonly WorkshopItem[] | undefined,
): MemberKey | undefined {
  const slots = customSlots(members, items)
  const canonical = canonicalGcsimName(name)
  for (const m of members) {
    const cid = customIdOf(m)
    if (cid === undefined) continue
    const engine = memberEngineCharacter(m, items)
    if (engine !== undefined ? canonical === engine : `osimcustom${slots[cid] ?? 1}` === name) return m
  }
  const go = canonical ? fromGcsimCharacter(canonical) : undefined
  return go && members.includes(go) ? go : undefined
}

/**
 * The setup a rotation declares itself (a pasted gcsim config), resolved against the team: members whose build
 * the script writes, characters it adds that are not in the team, and whether it has its own enemy, energy and
 * options. `scan` may be passed when the caller already has it. Pass the Workshop `items` so script names of members
 * bound to an engine character (`pingmo`) resolve to them.
 */
export function scriptSetupOf(
  team: Pick<Team, 'members'>,
  rotation: string,
  scan: ScriptSetupScan = scanScriptSetup(rotation),
  items?: readonly WorkshopItem[] | undefined,
): ScriptSetupInfo {
  const members: MemberKey[] = []
  const keys: Partial<Record<MemberKey, string>> = {}
  const extra: ScriptSetupInfo['extra'] = []
  for (const name of scan.characters) {
    const m = memberOfScriptName(name, team.members, items)
    if (m !== undefined) {
      if (keys[m] === undefined) keys[m] = canonicalGcsimName(name) ?? name
      continue
    }
    // a name gcsim does not know is the engine's own error ("unexpected token"), not an extra character
    const canonical = canonicalGcsimName(name)
    if (canonical === undefined) continue
    const character = fromGcsimCharacter(canonical)
    // an engine-only character (no GO key, e.g. Pingmo): the engine catalog's name
    let label = character ? name : (engineOnlyCharacter(canonical)?.name ?? name)
    if (character) {
      try {
        label = characterName(character)
      } catch {
        label = character
      }
    }
    if (!extra.some((e) => (character ? e.character === character : e.name === name)))
      extra.push({ name, label, ...(character ? { character } : {}) })
  }
  for (const m of team.members) if (keys[m] !== undefined) members.push(m)
  return { members, keys, extra, target: scan.target, energy: scan.energy, options: scan.options }
}

/**
 * Constellations the rotation's own `char` lines set (`raiden char lvl=90/90 cons=2 …;` → RaidenShogun: 2), for
 * members whose build the script writes. A `char` line without `cons=` is C0 (gcsim's default).
 */
export function scriptConstellations(
  team: Pick<Team, 'members'>,
  rotation: string,
  scan: ScriptSetupScan = scanScriptSetup(rotation),
  items?: readonly WorkshopItem[] | undefined,
): Partial<Record<MemberKey, number>> {
  const out: Partial<Record<MemberKey, number>> = {}
  for (const s of scan.statements) {
    if (s.kind !== 'char' || s.name === undefined) continue
    const m = memberOfScriptName(s.name, team.members, items)
    if (m === undefined) continue
    const n = /\bcons\s*=\s*(\d+)/.exec(rotation.slice(s.from, s.to))?.[1]
    out[m] = Math.max(0, Math.min(6, n === undefined ? 0 : Number(n)))
  }
  return out
}

/**
 * The starting energy the rotation's own `char` lines set (`keqing char … +params=[start_energy=0];` → Keqing: 0), for
 * members whose build the script writes. A member whose script `char` line has no `start_energy` is absent: it starts
 * full whatever the version's ScriptOptions.startEnergy says (that option only reaches generated `char` lines).
 */
export function scriptStartEnergy(
  team: Pick<Team, 'members'>,
  rotation: string,
  scan: ScriptSetupScan = scanScriptSetup(rotation),
  items?: readonly WorkshopItem[] | undefined,
): Partial<Record<MemberKey, number>> {
  const out: Partial<Record<MemberKey, number>> = {}
  for (const s of scan.statements) {
    if (s.kind !== 'char' || s.name === undefined) continue
    const m = memberOfScriptName(s.name, team.members, items)
    if (m === undefined) continue
    const params = charParamsOf(rotation.slice(s.from, s.to))
    // gcsim: a later `char` line of the same character replaces the params only when it has a `+params` list itself
    if (params === undefined) continue
    const e = params['start_energy']
    if (e === undefined) delete out[m]
    else out[m] = e
  }
  return out
}

/**
 * Iterations / swap delay a version runs with: its options, overridden per key by the rotation's own `options` lines;
 * and its starting energy (no `options` key in gcsim, so never from the script).
 */
export function effectiveScriptOptions(
  version: Pick<ScriptVersion, 'rotation' | 'options'>,
  scan: ScriptSetupScan = scanScriptSetup(version.rotation),
): EffectiveOptions {
  const s = scan.options ?? {}
  return {
    iterations: s.iterations ?? version.options.iterations,
    swapDelay: s.swapDelay ?? version.options.swapDelay,
    fromScript: { iterations: s.iterations !== undefined, swapDelay: s.swapDelay !== undefined },
    startEnergy: version.options.startEnergy === 'empty' ? 'empty' : 'full',
  }
}

/**
 * The rotation with the script's `char` / `add` statements of team members whose build the script writes
 * removed, so the inventory builds are used again ("Use inventory builds instead"). With `environment`, the
 * script's `target`, `energy` and `options` statements go too. `items`: see scriptSetupOf.
 */
export function withoutScriptSetup(
  team: Pick<Team, 'members'>,
  rotation: string,
  what: { builds?: boolean; environment?: boolean } = { builds: true },
  items?: readonly WorkshopItem[] | undefined,
): string {
  const info = scriptSetupOf(team, rotation, undefined, items)
  const built = new Set(info.members)
  return removeSetupStatements(rotation, (s) => {
    if (s.kind === 'char' || s.kind === 'add') {
      if (!what.builds || s.name === undefined) return false
      const m = memberOfScriptName(s.name, team.members, items)
      return m !== undefined && built.has(m)
    }
    return !!what.environment
  })
}

// ---------- character corrections ----------

export interface CorrectionPlanEntry {
  member: MemberKey
  correction: CharacterCorrection
  /** constellation the member runs with: the script's `char … cons=` when the script writes the build, else the inventory */
  cons: number
  /** the correction's constellation buffs; `on` when the member's constellation is at least `cons` */
  buffs: (ConsBuff & { on: boolean })[]
}

export interface CorrectionPlanArgs {
  team: Pick<Team, 'members' | 'loadouts'>
  rotation: string
  inventory: Inventory
  /** all Workshop items (corrections are global, not selected per team) */
  workshop: readonly WorkshopItem[]
  builds?: readonly Build[] | undefined
  overrides?: Partial<Record<MemberKey, EquipOverride>> | undefined
  scan?: ScriptSetupScan
}

/** The active Workshop corrections of a team's real members, with their constellation-gated buffs. */
export function teamCorrectionPlan(args: CorrectionPlanArgs): CorrectionPlanEntry[] {
  const found = teamCorrections(args.team.members, args.workshop)
  if (found.length === 0) return []
  const scan = args.scan ?? scanScriptSetup(args.rotation)
  const fromScript = scriptConstellations(args.team, args.rotation, scan, args.workshop)
  const scriptKeys = scriptSetupOf(args.team, args.rotation, scan, args.workshop).keys
  return found.map(({ member, correction }) => {
    const cons =
      scriptKeys[member] !== undefined
        ? (fromScript[member] ?? 0)
        : (memberEquipment(args.inventory, member as CharacterKey, args.team, args.builds, args.overrides?.[member])
            ?.character.constellation ?? 0)
    const buffs = correctionBuffs(correction, args.workshop).map((b) => ({ ...b, on: cons >= b.cons }))
    return { member, correction, cons, buffs }
  })
}

/** The generated `options` line without the keys the script sets itself (null: nothing left to write). */
function optionsLineText(o: ScriptOptions, script: ScriptOptionValues | null): string | null {
  const extra = o.extraOptions?.trim().replace(/;+\s*$/, '')
  const parts: string[] = []
  if (script?.iterations === undefined) parts.push(`iteration=${o.iterations}`)
  if (script?.swapDelay === undefined) parts.push(`swap_delay=${o.swapDelay}`)
  if (extra) parts.push(extra)
  return parts.length ? `options ${parts.join(' ')};` : null
}

export function buildTeamConfig(args: BuildTeamConfigArgs): GeneratedConfig {
  const { team, version, inventory, engineHasOsim } = args
  const items = teamWorkshopItems(team, args.workshop)
  const slots = customSlots(team.members, args.workshop)
  const gcsimKeys: Partial<Record<MemberKey, string>> = {}
  const unsupported: { member: MemberKey; reason: string }[] = []
  const scan = scanScriptSetup(version.rotation)
  const script = scriptSetupOf(team, version.rotation, scan, args.workshop)
  for (const e of script.extra)
    unsupported.push({
      member: (e.character ?? e.name) as MemberKey,
      reason: `The script adds ${e.label}, who is not in this team. Add ${e.label} to the team${
        e.character === undefined && engineOnlyCharacter(canonicalGcsimName(e.name) ?? '')
          ? ' (Workshop › New › Beta character from the engine)'
          : ''
      } or remove the script's "${e.name} char" line.`,
    })
  // engine character → the member bound to it (a team can have each engine character once)
  const engineBound = new Map<string, string>()

  // ---- setup ----
  const setup: OutLine[] = [{ text: SETUP_HEADER }]
  const customLines: OutLine[] = []
  let prevFromScript = false
  // beta set bonuses (set overrides, stand-ins) of every member, written in the experiment region
  const betaBuffs: BetaSetBuff[] = []
  const setCtx = { items: args.workshop, engineHasOsim, engineOsim: args.engineOsim }
  // beta weapons (weapon overrides, stand-ins) of every member: passive buffs and the engine's per-wielder entries
  const weaponBuffs: BetaWeaponBuff[] = []
  const engineWeapons: EngineBetaWeapon[] = []
  const useWeapon = (m: MemberKey, mw: MemberWeapon | undefined) => {
    if (!mw) return
    if (mw.unsupported) unsupported.push({ member: m, reason: mw.unsupported })
    weaponBuffs.push(...mw.buffs)
    if (mw.engine) engineWeapons.push(mw.engine)
  }
  /** a script `<member> add …;` line (additive, kept) that sets `what`: conflicts with an override */
  const scriptAddLine = (m: MemberKey, what: 'set' | 'weapon'): string | undefined => {
    const re = what === 'set' ? /\bset\s*=/ : /\bweapon\s*=/
    for (const s of scan.statements) {
      if (s.kind !== 'add' || s.name === undefined || memberOfScriptName(s.name, team.members, args.workshop) !== m)
        continue
      const text = version.rotation.slice(s.from, s.to)
      if (re.test(text)) return text.trim().replace(/\s+/g, ' ')
    }
    return undefined
  }
  for (const m of team.members) {
    const label = memberLabel(m, items)
    const scriptKey = script.keys[m]
    if (scriptKey !== undefined) {
      // the script writes this member's build (`<name> char …;`): no inventory / Workshop lines
      gcsimKeys[m] = scriptKey
      const ov = team.setOverrides?.[m]
      if (ov)
        unsupported.push({
          member: m,
          reason: `${label}'s set override (${setOverrideLabel(ov, args.workshop)}) cannot be applied: the script writes ${label}'s build, set lines included. Use the inventory builds on the Script tab ("Use inventory builds instead"), or set ${label}'s set bonus back to "As equipped".`,
        })
      const wov = team.weaponOverrides?.[m]
      if (wov)
        unsupported.push({
          member: m,
          reason: `${label}'s weapon override (${weaponOverrideLabel(wov, args.workshop)}) cannot be applied: the script writes ${label}'s build, weapon line included. Use the inventory builds on the Script tab ("Use inventory builds instead"), or set ${label}'s weapon back to "As equipped".`,
        })
      const line = {
        text: `# ${label} · build from the script (inventory not used)`,
        source: `${label} · build from the script`,
      }
      if (customIdOf(m) !== undefined) customLines.push(line)
      else {
        if (setup.length > 1 && !prevFromScript) setup.push({ text: '' })
        setup.push(line)
        prevFromScript = true
      }
      continue
    }
    const cid = customIdOf(m)
    if (cid !== undefined) {
      const item = items.find((i): i is CustomCharacter => i.kind === 'character' && i.id === cid)
      const slot = slots[cid] ?? 1
      if (!item) {
        unsupported.push({ member: m, reason: `${label}: the Workshop character no longer exists` })
        continue
      }
      // bound to a built-in engine character (e.g. Pingmo): plain gcsim lines, no slot, no extension needed
      const engine = engineCharacterOf(item)
      if (!engine && !engineHasOsim) {
        unsupported.push({ member: m, reason: `${label} needs the optimized-sim engine extension` })
        continue
      }
      if (item.status === 'off') {
        unsupported.push({ member: m, reason: `${label} is switched off in the Workshop` })
        continue
      }
      if (!validateWorkshopItem(item).ok) {
        unsupported.push({ member: m, reason: `${label} has errors in the Workshop` })
        continue
      }
      if (engine) {
        const first = engineBound.get(engine)
        if (first !== undefined) {
          const name = engineCharacterFacts(engine)?.name ?? engine
          unsupported.push({
            member: m,
            reason: `${label} and ${first} are both simulated by the engine's ${name}; a team can have ${name} only once. Remove one of them from the team.`,
          })
          continue
        }
        engineBound.set(engine, label)
      }
      const cs = customCharacterSetup(item, engine ? undefined : slot)
      gcsimKeys[m] = cs.gcsimKey
      // set / weapon override: the Workshop character's own set / weapon line is replaced
      const ov = team.setOverrides?.[m]
      const ob = ov ? overrideSetBonus(ov, { ...setCtx, member: m, gcsimKey: cs.gcsimKey, label }) : undefined
      if (ob?.unsupported) unsupported.push({ member: m, reason: ob.unsupported })
      const wov = team.weaponOverrides?.[m]
      const ow = wov ? overrideWeapon(wov, { ...setCtx, member: m, gcsimKey: cs.gcsimKey, label }) : undefined
      useWeapon(m, ow)
      for (const text of cs.lines) {
        if (ob && /^\S+ add set=/.test(text)) continue
        if (ow && /^\S+ add weapon=/.test(text)) {
          for (const l of ow.lines) customLines.push({ text: l.text, source: `${label} · ${l.part}` })
          continue
        }
        customLines.push({
          text,
          source: engine ? `${label} · Workshop character (engine's ${engine})` : `${label} · Workshop character`,
        })
      }
      for (const l of ob?.lines ?? []) customLines.push({ text: l.text, source: `${label} · ${l.part}` })
      if (ob) betaBuffs.push(...ob.buffs)
      continue
    }
    const key = m as CharacterKey
    const gk = toGcsimCharacter(key, { gender: inventory.gender })
    if (isUnsupported(gk)) {
      unsupported.push({ member: m, reason: gk.unsupported })
      continue
    }
    const eq = memberEquipment(inventory, key, team, args.builds, args.overrides?.[m])
    if (!eq) {
      unsupported.push({ member: m, reason: `${label} is not in the inventory` })
      continue
    }
    // set bonus: the member's set override, or a Workshop beta set standing in for a set the engine lacks
    const ov = team.setOverrides?.[m]
    const ctx = { ...setCtx, member: m, gcsimKey: gk, label }
    const sb = ov ? overrideSetBonus(ov, ctx) : standInSetBonus(eq, ctx)
    if (ov) {
      if (sb?.unsupported) unsupported.push({ member: m, reason: sb.unsupported })
      const scriptAdd = scriptAddLine(m, 'set')
      if (scriptAdd)
        unsupported.push({
          member: m,
          reason: `${label}: the script adds a set to ${label} ("${scriptAdd}"), so the set override would come on top of it. Remove that line from the script, or set ${label}'s set bonus back to "As equipped".`,
        })
    }
    if (sb) betaBuffs.push(...sb.buffs)
    // weapon: the member's weapon override, or a Workshop beta weapon standing in for a weapon the engine lacks
    const wov = team.weaponOverrides?.[m]
    const mw = wov ? overrideWeapon(wov, ctx) : standInWeaponSetup(eq, ctx)
    useWeapon(m, mw)
    if (wov) {
      const scriptAdd = scriptAddLine(m, 'weapon')
      if (scriptAdd)
        unsupported.push({
          member: m,
          reason: `${label}: the script gives ${label} a weapon ("${scriptAdd}"), which would replace the weapon override. Remove that line from the script, or set ${label}'s weapon back to "As equipped".`,
        })
    }
    const r = characterSetup(gk, eq, { ...(sb ? { sets: sb.lines } : {}), ...(mw ? { weapon: mw.lines } : {}) })
    if (r.unsupported) {
      unsupported.push({ member: m, reason: `${label} ${r.unsupported}` })
      setup.push({ text: `# ${label}: ${r.unsupported}` })
      continue
    }
    gcsimKeys[m] = gk
    if (setup.length > 1) setup.push({ text: '' })
    prevFromScript = false
    for (const l of r.lines) setup.push({ text: l.text, source: `${label} · ${l.part}` })
  }

  // ---- character corrections (global: every active one of a member, engine/OSIM.md §5.5) ----
  const canCorrect =
    engineHasOsim && (args.engineOsim === undefined || osimVersionAtLeast(args.engineOsim, CORRECTIONS_MIN_OSIM))
  const plan = teamCorrectionPlan({
    team,
    rotation: version.rotation,
    inventory,
    workshop: args.workshop,
    builds: args.builds,
    overrides: args.overrides,
    scan,
  })
  const sentCorrections: CharacterCorrection[] = []
  const fixLines: OutLine[] = []
  const consBuffSource = new Map<string, string>()
  const lineItems = [...items]
  for (const p of plan) {
    const c = p.correction
    const label = memberLabel(p.member, items)
    const source = `Fix: ${c.name}`
    // schema only: a deleted constellation buff is skipped (correctionBuffs), not a reason to drop the whole fix
    if (!validateWorkshopItem(c).ok) {
      fixLines.push({ text: `# Fix · ${label}: "${c.name}" has errors in the Workshop and was left out`, source })
      continue
    }
    if (hasEngineEffect(c)) {
      if (!canCorrect)
        unsupported.push({
          member: p.member,
          reason: `${label}: the Workshop fix "${c.name}" needs the optimized-sim engine 0.2.0 or newer (this engine: ${
            engineHasOsim ? (args.engineOsim ?? 'older') : 'without the extension'
          }). Switch the fix off to simulate without it.`,
        })
      else if (c.betaKit && args.engineOsim !== undefined && !osimVersionAtLeast(args.engineOsim, BETA_KIT_MIN_OSIM))
        // the beta kit is the fix's point: never silently simulate the live kit instead
        unsupported.push({
          member: p.member,
          reason: `${label}: the Workshop fix "${c.name}" simulates ${label}'s beta kit, which needs the optimized-sim engine ${BETA_KIT_MIN_OSIM} or newer (this engine: ${
            args.engineOsim ?? 'older'
          }). Rebuild the engine (npm run build:wasm), or set the fix's kit back to Live to simulate the live kit.`,
        })
      else if (gcsimKeys[p.member] !== undefined) {
        sentCorrections.push(c)
        fixLines.push({ text: correctionComment(c), source })
      }
    }
    for (const b of p.buffs) {
      if (!b.on) {
        fixLines.push({ text: `# Fix · ${label} C${b.cons}: "${b.buff.name}" is off (${label} is C${p.cons})`, source })
        continue
      }
      if (lineItems.some((i) => i.id === b.buff.id)) continue
      lineItems.push(b.buff)
      consBuffSource.set(sourceLabel(b.buff), `Fix: ${c.name} · C${b.cons}: ${b.buff.name}`)
    }
  }

  // ---- experiment ----
  const experiment: OutLine[] = [{ text: EXPERIMENT_HEADER }, ...customLines]
  const wl = workshopConfigLines(lineItems, {
    members: team.members,
    engineHasOsim,
    gcsimKeys,
    engineOsim: args.engineOsim,
  }).map((l) => {
    const s = consBuffSource.get(l.source)
    return s ? { ...l, source: s } : l
  })
  const isTarget = (text: string) => /^\s*target\s/.test(text)
  const hasEnemy = wl.some((l) => isTarget(l.text))
  if (script.target) experiment.push({ text: '# Enemy · from the script', source: 'Enemy · from the script' })
  else if (!hasEnemy) {
    const [targetLine, energyLine] = DEFAULT_ENEMY_LINES
    experiment.push({ text: targetLine, source: 'Default enemy (no Workshop enemy)' })
    // the default energy belongs to the default enemy (a Workshop or script enemy brings none)
    if (!script.energy) experiment.push({ text: energyLine, source: 'Default enemy (no Workshop enemy)' })
  }
  if (script.energy) experiment.push({ text: '# Energy · from the script', source: 'Energy · from the script' })
  experiment.push(...fixLines)
  for (const l of wl) {
    if (script.target && isTarget(l.text)) continue
    experiment.push({ text: l.text, source: l.source })
  }
  // beta set bonuses: osim_buff per effect group and wearer (plain permanent ones as add stats without the extension)
  for (const { buff, source } of betaBuffs) {
    if (engineHasOsim) experiment.push({ text: osimBuffLine(buff), source })
    else if (!buffNeedsExtension(buff)) {
      const pairs = addStatsPairs(buff)
      for (const t of buffTargets(buff, team.members, items)) {
        const k = gcsimKeys[t]
        if (k && pairs.length) experiment.push({ text: `${k} add stats ${pairs.join(' ')};`, source })
      }
    }
  }

  // beta weapon passives: osim_buff per effect group and wielder (beta weapons always need the extension)
  if (engineHasOsim) for (const { buff, source } of weaponBuffs) experiment.push({ text: osimBuffLine(buff), source })

  // ---- options ----
  const o = version.options
  const effectiveOptions = effectiveScriptOptions(version, scan)
  const optionsText = optionsLineText(o, script.options)
  const scriptSets = [
    ...(effectiveOptions.fromScript.iterations ? ['iteration'] : []),
    ...(effectiveOptions.fromScript.swapDelay ? ['swap_delay'] : []),
  ]
  const options: OutLine[] = [
    optionsText
      ? {
          text: optionsText,
          source: `Script v${version.n} · options${scriptSets.length ? ` (${scriptSets.join(', ')} from the script)` : ''}`,
        }
      : { text: '# Options · from the script', source: 'Options · from the script' },
  ]

  // ---- rotation ----
  const rotation: OutLine[] = [
    { text: ROTATION_HEADER },
    ...version.rotation
      .replace(/\s+$/, '')
      .split(/\r?\n/)
      .map((text) => ({ text })),
  ]
  if (version.rotation.trim() === '') rotation.splice(1)

  // ---- starting energy ----
  // ScriptOptions.startEnergy 'empty': every generated `char` line — setup and experiment regions: inventory members,
  // Workshop characters, engine-bound ones such as `pingmo` — gets `+params=[start_energy=0]`. The script's own `char`
  // lines are in the rotation region and run as written (the script's setup wins).
  const startEmpty = effectiveOptions.startEnergy === 'empty'
  const withStartEnergy = (lines: OutLine[]): OutLine[] =>
    startEmpty
      ? lines.map((l) => {
          const text = setCharParams(l.text, START_ENERGY_EMPTY)
          if (text === l.text) return l
          return { text, ...(l.source ? { source: `${l.source} · starting energy 0` } : {}) }
        })
      : lines

  // ---- assemble ----
  const all: OutLine[] = []
  const regions = {} as GeneratedConfig['regions']
  const lineSources: Record<number, string> = {}
  const add = (region: Region, lines: OutLine[], gapAfter: boolean) => {
    const from = all.length + 1
    for (const l of lines) {
      all.push(l)
      if (l.source) lineSources[all.length] = l.source
    }
    regions[region] = { from, to: all.length }
    if (gapAfter) all.push({ text: '' })
  }
  add('setup', withStartEnergy(setup), true)
  add('experiment', withStartEnergy(experiment), false)
  add('options', options, true)
  add('rotation', rotation, false)

  const customContent = engineHasOsim
    ? workshopCustomContent(
        [...lineItems, ...betaBuffs.map((b) => b.buff), ...weaponBuffs.map((b) => b.buff), ...sentCorrections],
        {
          customSlots: slots,
          gcsimKeys,
          weapons: engineWeapons,
          engineOsim: args.engineOsim,
        },
      )
    : null
  return {
    text: `${all.map((l) => l.text).join('\n')}\n`,
    regions,
    lineSources,
    unsupported,
    customContent,
    gcsimKeys,
    scriptSetup: script,
    effectiveOptions,
  }
}

// ---------- fingerprint ----------

export interface TeamFingerprintArgs {
  team: Team
  version: Pick<ScriptVersion, 'rotation' | 'options'>
  inventory: Inventory
  workshop: WorkshopItem[]
  builds?: Build[]
  overrides?: Partial<Record<MemberKey, EquipOverride>>
  engineVersion: string
}

/** What a run of the team depends on now (compare with a run's fingerprint via staleReasons). */
export function teamFingerprint(args: TeamFingerprintArgs): InputFingerprint {
  const characters: Partial<Record<MemberKey, string>> = {}
  const fromScript = new Set(scriptSetupOf(args.team, args.version.rotation, undefined, args.workshop).members)
  for (const m of args.team.members) {
    if (fromScript.has(m)) {
      // the build is in the script (covered by scriptHash); inventory changes do not affect the run
      characters[m] = SCRIPT_BUILD_DIGEST
      continue
    }
    if (customIdOf(m) !== undefined) {
      characters[m] = 'custom'
      continue
    }
    characters[m] = equipmentDigest(
      memberEquipment(args.inventory, m as CharacterKey, args.team, args.builds, args.overrides?.[m]),
    )
  }
  const workshop: Record<string, number> = {}
  for (const it of teamWorkshopItems(args.team, args.workshop)) workshop[it.id] = it.version
  // active corrections of the members (global) and their constellation buffs that are on
  const plan = teamCorrectionPlan({
    team: args.team,
    rotation: args.version.rotation,
    inventory: args.inventory,
    workshop: args.workshop,
    builds: args.builds,
    overrides: args.overrides,
  })
  for (const p of plan) {
    workshop[p.correction.id] = p.correction.version
    for (const b of p.buffs) if (b.on) workshop[b.buff.id] = b.buff.version
  }
  // set overrides (their beta sets are in teamWorkshopItems) and Workshop beta sets standing in for sets the engine lacks
  const setOverrides: Partial<Record<MemberKey, string>> = {}
  const standIn = (goSet: string) => {
    if (!isUnsupported(toGcsimArtifactSet(goSet))) return
    const s = standInSet(goSet, args.workshop)
    if (s) workshop[s.id] = s.version
  }
  // weapon overrides (their beta weapons are in teamWorkshopItems) and Workshop beta weapons standing in for weapons the
  // engine lacks
  const weaponOverrides: Partial<Record<MemberKey, string>> = {}
  for (const m of args.team.members) {
    const wov = args.team.weaponOverrides?.[m]
    if (wov) weaponOverrides[m] = weaponOverrideDigest(wov)
    const ov = args.team.setOverrides?.[m]
    if (ov) {
      setOverrides[m] = setOverrideDigest(ov)
      for (const p of resolveSetOverride(ov, args.workshop).parts) if (p.kind === 'game') standIn(p.set)
    }
    if (fromScript.has(m) || customIdOf(m) !== undefined) continue
    const eq = memberEquipment(args.inventory, m as CharacterKey, args.team, args.builds, args.overrides?.[m])
    if (!eq) continue
    if (!ov) for (const [set] of pieceSetCounts(eq.artifacts)) standIn(set)
    if (!wov && eq.weapon && isUnsupported(toGcsimWeapon(eq.weapon.key))) {
      const w = standInWeapon(eq.weapon.key, args.workshop)
      if (w) workshop[w.id] = w.version
    }
  }
  const out: InputFingerprint = {
    characters,
    scriptHash: scriptHash(args.version),
    workshop,
    engineVersion: args.engineVersion,
  }
  if (Object.keys(setOverrides).length) out.setOverrides = setOverrides
  if (Object.keys(weaponOverrides).length) out.weaponOverrides = weaponOverrides
  return out
}

// ---------- starter rotation ----------

/**
 * A rotation that runs for any team: every member uses its skill (waiting for the cooldown),
 * then its burst when it is ready; the first member fills with normal attacks.
 */
export function defaultRotation(gcsimKeys: readonly string[]): string {
  const keys = gcsimKeys.filter(Boolean)
  const first = keys[0]
  if (!first) return ''
  const body = keys.flatMap((k) => [`  ${k} skill;`, `  if .${k}.burst.ready { ${k} burst; }`])
  return [`active ${first};`, 'while 1 {', ...body, `  ${first} attack:3;`, '}', ''].join('\n')
}
