import type { ArtifactSetKey, ArtifactSlotKey, CharacterKey } from '@genshin-optimizer/gi/consts'

/** Where a team member's equipment comes from. */
export type LoadoutRef =
  | { kind: 'equipped' } // current equipment in the GO inventory
  | { kind: 'saved'; buildId: string } // a saved Build (optimizer or user)

/**
 * A team member is either a real character from the inventory or a Workshop
 * custom character (`custom:<workshopId>`).
 */
export type MemberKey = CharacterKey | `custom:${string}`

export interface TeamWorkshopSelection {
  enemyId?: string
  buffIds: string[]
  customCharacterIds: string[]
}

/** One set in a set override: a Workshop (beta) set or a game set (GO key). */
export type SetPick = { kind: 'beta'; setId: string } | { kind: 'game'; set: ArtifactSetKey }
/**
 * Simulate a member with a different set bonus than their pieces give; main stats and substats stay.
 * 'none' = no set bonus at all.
 */
export type SetOverride = { kind: 'none' } | { kind: '4pc'; set: SetPick } | { kind: '2+2'; sets: [SetPick, SetPick] }

/** Simulate a member with a Workshop (beta) weapon instead of the equipped one; artifacts stay. */
export interface WeaponOverride {
  weaponId: string
  refinement: 1 | 2 | 3 | 4 | 5
}

export interface Team {
  id: string
  name: string
  /** 1–4 members, in slot order. */
  members: MemberKey[]
  loadouts: Partial<Record<MemberKey, LoadoutRef>>
  scriptId: string
  workshop: TeamWorkshopSelection
  /** per member: set bonus override (beta sets, what-if sets); absent = as equipped */
  setOverrides?: Partial<Record<MemberKey, SetOverride>>
  /** per member: weapon override (beta weapons); absent = as equipped */
  weaponOverrides?: Partial<Record<MemberKey, WeaponOverride>>
  tags: string[]
  createdAt: number
  updatedAt: number
}

/** Fixed equipment list for one character. IDs are GO database IDs. */
export interface Build {
  id: string
  characterKey: CharacterKey
  name: string
  weaponId: string
  artifactIds: Record<ArtifactSlotKey, string | null>
  source: 'user' | 'optimizer'
  createdAt: number
}
