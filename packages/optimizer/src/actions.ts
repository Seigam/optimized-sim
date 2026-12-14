// Actions on a result: equip it (GO's equip semantics), save it as a Build, and
// the two configs for "simulate side by side" (current vs candidate).
import { allArtifactSlotKeys, type ArtifactSlotKey, type CharacterKey } from '@genshin-optimizer/gi/consts'
import type { Build, OptimizeCandidate, ScriptVersion, Team, WorkshopItem } from '@osim/core'
import type { BuildTeamConfigArgs, GeneratedConfig } from '@osim/config-gen'
import type { Inventory } from '@osim/inventory'
import { candidateOverrides, type TakenPiece, takenPieces } from './team'

export interface EquipResult {
  ok: boolean
  /** pieces taken from other characters; each of them now has `receives` in that slot ('' = empty) */
  taken: TakenPiece[]
  /** slots that changed on the optimized character */
  changed: ArtifactSlotKey[]
}

/**
 * Equips the candidate's pieces on `charKey` (inventory.equipBuild). A piece
 * worn by another character is swapped: that character gets the optimized
 * character's previous piece in the slot (GO's equip). Returns who lost what.
 */
export function equipCandidate(inv: Inventory, charKey: CharacterKey, candidate: Pick<OptimizeCandidate, 'artifactIds' | 'weaponId'>): EquipResult {
  const char = inv.character(charKey)
  const taken = takenPieces(inv, charKey, candidate.artifactIds)
  const changed = allArtifactSlotKeys.filter((s) => candidate.artifactIds[s] && char?.equippedArtifacts[s] !== candidate.artifactIds[s])
  const artifactIds: Partial<Record<ArtifactSlotKey, string>> = {}
  for (const s of changed) artifactIds[s] = candidate.artifactIds[s]
  const weaponId = candidate.weaponId && char?.equippedWeapon !== candidate.weaponId ? candidate.weaponId : undefined
  const ok = inv.equipBuild(charKey, { ...(weaponId ? { weaponId } : {}), artifactIds })
  return { ok, taken, changed }
}

/** `saveBuild` input for a candidate (`source: 'optimizer'`); link it with `{ kind: 'saved', buildId }`. */
export function candidateBuildInput(
  charKey: CharacterKey,
  candidate: Pick<OptimizeCandidate, 'artifactIds' | 'weaponId'>,
  name: string
): Omit<Build, 'id' | 'createdAt'> {
  const artifactIds = {} as Record<ArtifactSlotKey, string | null>
  for (const s of allArtifactSlotKeys) artifactIds[s] = candidate.artifactIds[s] || null
  return { characterKey: charKey, name, weaponId: candidate.weaponId, artifactIds, source: 'optimizer' }
}

/** Team loadouts with `charKey` on the saved build `buildId`. */
export function loadoutsWithBuild(team: Team, charKey: CharacterKey, buildId: string): Team['loadouts'] {
  return { ...team.loadouts, [charKey]: { kind: 'saved', buildId } }
}

export interface SideBySideArgs {
  inventory: Inventory
  team: Team
  version: ScriptVersion
  workshop: readonly WorkshopItem[]
  builds: readonly Build[]
  engineHasOsim: boolean
  charKey: CharacterKey
  candidate: Pick<OptimizeCandidate, 'artifactIds' | 'weaponId'>
  /** `@osim/config-gen` buildTeamConfig */
  buildTeamConfig: (args: BuildTeamConfigArgs) => GeneratedConfig
}

/** The team's config as it is, and with the candidate equipped (teammates that lose a piece included). */
export function sideBySideConfigs(args: SideBySideArgs): { current: GeneratedConfig; candidate: GeneratedConfig } {
  const base: BuildTeamConfigArgs = {
    team: args.team,
    version: args.version,
    inventory: args.inventory,
    workshop: [...args.workshop],
    builds: [...args.builds],
    engineHasOsim: args.engineHasOsim,
  }
  return {
    current: args.buildTeamConfig(base),
    candidate: args.buildTeamConfig({
      ...base,
      overrides: candidateOverrides(args.inventory, args.team, args.builds, args.charKey, args.candidate),
    }),
  }
}
