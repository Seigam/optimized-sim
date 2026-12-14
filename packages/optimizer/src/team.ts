// Team context for the optimizer: the members' effective equipment (loadouts),
// formula options for the optimized character in its team, equipment overrides
// for a candidate (teammates that lose a piece get the piece it replaces, GO's
// equip swap), and where each candidate piece comes from.
import {
  type ArtifactSlotKey,
  allArtifactSlotKeys,
  type CharacterKey,
  charKeyToLocCharKey,
  isCharacterKey,
} from '@genshin-optimizer/gi/consts'
import type { Build, CustomBuff, CustomEnemy, MemberKey, TargetFormula, Team, WorkshopItem } from '@osim/core'
import {
  type EquipmentOverride,
  enemySettingsFromWorkshop,
  type FormulaOptions,
  type Inventory,
  type StatBuff,
} from '@osim/inventory'
import {
  buffToFormulaBuffs,
  engineBoundMembers,
  resolveSetOverride,
  resolveWeaponOverride,
  type SetOverrideFormula,
  setOverrideFormula,
  stackOnce,
  targetFormulaOptions,
  teamWorkshopItems,
  type WeaponOverrideFormula,
  weaponOverrideFormula,
  withSetOverrides,
  withWeaponOverrides,
} from '@osim/workshop'
import type { ObjectiveTerm } from './problem'

export type ArtifactIds = Record<ArtifactSlotKey, string>

/** Real-character members of a team (custom Workshop members are skipped). */
export function realMembers(team: Team): CharacterKey[] {
  return team.members.filter((m): m is CharacterKey => isCharacterKey(m))
}

/** The saved build a member's loadout points at, if any. */
export function loadoutBuild(team: Team, member: MemberKey, builds: readonly Build[]): Build | undefined {
  const ref = team.loadouts[member]
  return ref?.kind === 'saved' ? builds.find((b) => b.id === ref.buildId) : undefined
}

/** A member's effective equipment: the saved build of its loadout, or what it has equipped. */
export function effectiveEquipment(
  inv: Inventory,
  team: Team,
  member: CharacterKey,
  builds: readonly Build[],
): { weaponId: string; artifactIds: ArtifactIds } {
  const b = loadoutBuild(team, member, builds)
  const char = inv.character(member)
  const artifactIds = {} as ArtifactIds
  for (const s of allArtifactSlotKeys) artifactIds[s] = (b ? b.artifactIds[s] : char?.equippedArtifacts[s]) ?? ''
  return { weaponId: (b ? b.weaponId : char?.equippedWeapon) ?? '', artifactIds }
}

function buildOverride(b: Build): EquipmentOverride {
  return { weaponId: b.weaponId, artifactIds: { ...b.artifactIds } }
}

/**
 * The team's Workshop enemy and buffs (@osim/workshop teamWorkshopItems: its
 * enemy, buffs, custom characters and their passive buffs); buffs that are
 * switched off are left out.
 */
export function teamWorkshop(
  team: Team,
  workshop: readonly WorkshopItem[],
): { enemy?: CustomEnemy; buffs: CustomBuff[] } {
  const items = teamWorkshopItems(team, workshop)
  const enemy = team.workshop.enemyId
    ? items.find((w): w is CustomEnemy => w.kind === 'enemy' && w.id === team.workshop.enemyId)
    : undefined
  const buffs = items.filter((w): w is CustomBuff => w.kind === 'buff' && w.status !== 'off')
  return { ...(enemy ? { enemy } : {}), buffs }
}

/**
 * Formula stat buffs of Workshop buffs for `charKey` in a team (@osim/workshop buffToFormulaBuffs: assumed active, full
 * stacks; team conditions checked; buffs with the same stack key count once per receiving character). `engineMembers`:
 * engine keys of Workshop members bound to an engine character (engineBoundMembers), counted for team requirements.
 */
export function workshopFormulaBuffs(
  buffs: readonly CustomBuff[],
  charKey: CharacterKey,
  members: readonly CharacterKey[],
  engineMembers: readonly string[] = [],
): StatBuff[] {
  const once = stackOnce()
  return buffs.flatMap((b) =>
    once(b, buffToFormulaBuffs(b, { character: charKey, team: members, engineMembers }).buffs),
  )
}

export interface TeamFormulaArgs {
  inventory: Inventory
  team: Team
  charKey: CharacterKey
  builds: readonly Build[]
  workshop: readonly WorkshopItem[]
  /** include the team's Workshop buffs ("experiment content") */
  includeWorkshop: boolean
}

/**
 * Formula options for the optimized character in its team (members, loadouts, enemy, Workshop buffs). The members'
 * set and weapon overrides always apply (they are part of the members' builds, not experiment content): set counts
 * replace the pieces' own sets and beta sets come in as formula buffs (@osim/workshop setOverrideFormula); beta
 * weapons replace the equipped weapons (base ATK + substat) and their passives come in as formula buffs
 * (@osim/workshop weaponOverrideFormula).
 */
export function teamFormulaOptions({
  inventory,
  team,
  charKey,
  builds,
  workshop,
  includeWorkshop,
}: TeamFormulaArgs): FormulaOptions {
  const members = realMembers(team).filter((m) => inventory.character(m))
  const opts: FormulaOptions = { team: members }
  const teamEquipment: Partial<Record<CharacterKey, EquipmentOverride>> = {}
  for (const m of members) {
    const b = loadoutBuild(team, m, builds)
    if (!b) continue
    if (m === charKey) opts.equipment = { weaponId: b.weaponId }
    else teamEquipment[m] = buildOverride(b)
  }
  if (Object.keys(teamEquipment).length) opts.teamEquipment = teamEquipment
  const ws = teamWorkshop(team, workshop)
  if (ws.enemy) opts.enemy = enemySettingsFromWorkshop(ws.enemy)
  if (includeWorkshop && ws.buffs.length)
    opts.buffs = workshopFormulaBuffs(ws.buffs, charKey, members, engineBoundMembers(team.members, workshop))
  return withWeaponOverrides(
    withSetOverrides(opts, teamSetFormula(team, charKey, workshop)),
    teamWeaponFormula(team, charKey, workshop),
  )
}

/** The team's set overrides in the formula of `charKey` (members not in the inventory are left out like elsewhere). */
export function teamSetFormula(
  team: Team,
  charKey: CharacterKey,
  workshop: readonly WorkshopItem[],
): SetOverrideFormula {
  return setOverrideFormula(team, charKey, workshop)
}

/** Why the optimized character's set override cannot be used (missing / off / invalid beta set); undefined when it can. */
export function setOverrideBlock(
  team: Team,
  charKey: CharacterKey,
  workshop: readonly WorkshopItem[],
): string | undefined {
  const ov = team.setOverrides?.[charKey]
  if (!ov) return undefined
  const problems = resolveSetOverride(ov, workshop).problems
  return problems.length ? `${problems.join('; ')}. Choose another set bonus on the team page.` : undefined
}

/** The team's weapon overrides in the formula of `charKey`. */
export function teamWeaponFormula(
  team: Team,
  charKey: CharacterKey,
  workshop: readonly WorkshopItem[],
): WeaponOverrideFormula {
  return weaponOverrideFormula(team, charKey, workshop)
}

/** Why the optimized character's weapon override cannot be used (missing / off / invalid / wrong type); undefined when it can. */
export function weaponOverrideBlock(
  team: Team,
  charKey: CharacterKey,
  workshop: readonly WorkshopItem[],
): string | undefined {
  const ov = team.weaponOverrides?.[charKey]
  if (!ov) return undefined
  const problem = resolveWeaponOverride(ov, workshop, charKey).problem
  return problem ? `${problem}. Choose another weapon on the team page.` : undefined
}

/**
 * A Workshop target formula as objective terms (× its target count) + formula
 * options: its assumptions (@osim/workshop targetFormulaOptions: conditionals,
 * buffs, enemy, reaction) over the team context `base` (members, loadouts,
 * the team's enemy unless the formula assumes one, the team's buffs when
 * included and not already assumed).
 */
export function workshopTarget(
  target: TargetFormula,
  charKey: CharacterKey,
  base: FormulaOptions,
  ctx: {
    workshop: readonly WorkshopItem[]
    members: readonly CharacterKey[]
    /** engine keys of Workshop members bound to an engine character (count for team requirements) */
    engineMembers?: readonly string[]
    teamBuffs?: readonly CustomBuff[]
    /** formula buffs of the team's set and weapon overrides (kept: they are part of the builds) */
    setBuffs?: readonly StatBuff[]
  },
): { objective: ObjectiveTerm[]; options: FormulaOptions; warnings: string[] } {
  const count = Math.max(1, Math.round(target.assumptions.targetCount || 1))
  const objective: ObjectiveTerm[] = target.terms
    .filter((t) => t.enabled && t.multiplier !== 0 && isCharacterKey(t.source))
    .map((t) => ({ source: t.source, targetId: t.hit, multiplier: t.multiplier * count, mode: t.mode }))
  const { options: assumed, warnings } = targetFormulaOptions(target, charKey, {
    items: ctx.workshop,
    team: ctx.members,
    ...(ctx.engineMembers ? { engineMembers: ctx.engineMembers } : {}),
    ...(base.equipment ? { equipment: base.equipment } : {}),
    ...(base.teamEquipment ? { teamEquipment: base.teamEquipment } : {}),
  })
  const options: FormulaOptions = { ...base, ...assumed, team: base.team ?? assumed.team ?? [] }
  if (!assumed.enemy && base.enemy) options.enemy = base.enemy
  const extra = (ctx.teamBuffs ?? []).filter((b) => !target.assumptions.buffIds.includes(b.id))
  const buffs = [
    ...(assumed.buffs ?? []),
    ...workshopFormulaBuffs(extra, charKey, ctx.members, ctx.engineMembers),
    ...(ctx.setBuffs ?? []),
  ]
  if (buffs.length) options.buffs = buffs
  else delete options.buffs
  return { objective, options, warnings }
}

// ---------- pieces ----------

export type PieceSource =
  | { kind: 'own' } // equipped on the optimized character
  | { kind: 'idle' } // not equipped
  | { kind: 'other'; from: CharacterKey } // equipped on another character
  | { kind: 'missing' } // no longer in the inventory

/** Where an artifact is now, relative to the optimized character. */
export function pieceSource(inv: Inventory, charKey: CharacterKey, artifactId: string): PieceSource {
  const art = inv.artifact(artifactId)
  if (!art) return { kind: 'missing' }
  if (!art.location) return { kind: 'idle' }
  if (art.location === charKeyToLocCharKey(charKey)) return { kind: 'own' }
  return { kind: 'other', from: inv.locationToCharacterKey(art.location) }
}

/** A piece the candidate takes from another character, and what that character gets back (GO's swap). */
export interface TakenPiece {
  slot: ArtifactSlotKey
  artifactId: string
  from: CharacterKey
  /** the optimized character's current piece in that slot, which goes to `from` ('' = none) */
  receives: string
}

/** Pieces of `artifactIds` equipped on other characters (by the inventory). */
export function takenPieces(
  inv: Inventory,
  charKey: CharacterKey,
  artifactIds: Partial<Record<ArtifactSlotKey, string>>,
): TakenPiece[] {
  const char = inv.character(charKey)
  const out: TakenPiece[] = []
  for (const slot of allArtifactSlotKeys) {
    const id = artifactIds[slot]
    if (!id) continue
    const src = pieceSource(inv, charKey, id)
    if (src.kind !== 'other') continue
    out.push({ slot, artifactId: id, from: src.from, receives: char?.equippedArtifacts[slot] ?? '' })
  }
  return out
}

/** buildTeamConfig overrides (`@osim/config-gen`), one per member. */
export type MemberOverrides = Partial<
  Record<MemberKey, { weaponId?: string; artifactIds?: Partial<Record<ArtifactSlotKey, string | null>> }>
>

/**
 * Overrides that put the candidate on the optimized character. A teammate
 * (equipped loadout) whose piece the candidate takes gets the optimized
 * character's current piece in that slot, as Equip would do (GO's swap).
 * Teammates on a saved build keep their build.
 */
export function candidateOverrides(
  inv: Inventory,
  team: Team,
  /** saved builds (unused today: saved loadouts are recognised from the team; kept for a stable signature) */
  _builds: readonly Build[],
  charKey: CharacterKey,
  candidate: { artifactIds: Partial<Record<ArtifactSlotKey, string>>; weaponId?: string },
): MemberOverrides {
  const artifactIds: Partial<Record<ArtifactSlotKey, string | null>> = {}
  for (const s of allArtifactSlotKeys) artifactIds[s] = candidate.artifactIds[s] || null
  const own: { weaponId?: string; artifactIds: typeof artifactIds } = { artifactIds }
  if (candidate.weaponId) own.weaponId = candidate.weaponId
  const out: MemberOverrides = { [charKey]: own }
  const members = new Set<MemberKey>(team.members)
  for (const t of takenPieces(inv, charKey, candidate.artifactIds)) {
    if (!members.has(t.from) || team.loadouts[t.from]?.kind === 'saved') continue
    const prev = out[t.from]
    out[t.from] = { ...prev, artifactIds: { ...prev?.artifactIds, [t.slot]: t.receives || null } }
  }
  return out
}

/** Teammates whose saved build shares a piece with the candidate (both would wear it in the simulation). */
export function sharedWithSavedBuilds(
  team: Team,
  builds: readonly Build[],
  charKey: CharacterKey,
  artifactIds: Partial<Record<ArtifactSlotKey, string>>,
): { member: CharacterKey; slot: ArtifactSlotKey }[] {
  const out: { member: CharacterKey; slot: ArtifactSlotKey }[] = []
  for (const m of realMembers(team)) {
    if (m === charKey) continue
    const b = loadoutBuild(team, m, builds)
    if (!b) continue
    for (const s of allArtifactSlotKeys)
      if (artifactIds[s] && b.artifactIds[s] === artifactIds[s]) out.push({ member: m, slot: s })
  }
  return out
}
