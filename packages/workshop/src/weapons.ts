// Beta (Workshop) weapons and per-member weapon overrides (Team.weaponOverrides): resolving an override, the
// passive at a refinement expanded into Workshop-buff-shaped objects for one wielder (the engine's buff form,
// engine/OSIM.md §5.2), the engine's beta weapon entry (§5.6), labels, and the formula side (base ATK + substat
// instead of the equipped weapon, passive groups as formula buffs).
import { type CharacterKey, isCharacterKey, type WeaponTypeKey } from '@genshin-optimizer/gi/consts'
import type {
  CustomBuff,
  CustomCharacter,
  CustomWeapon,
  MemberKey,
  SetBonusEffect,
  Team,
  WeaponOverride,
  WeaponPassiveEffect,
  WorkshopItem,
} from '@osim/core'
import {
  characterWeaponType,
  type FormulaOptions,
  type FormulaWeapon,
  type StatBuff,
  weaponTypeName,
} from '@osim/inventory'
import { buffToFormulaBuffs, stackOnce } from './formula'
import { engineBoundMembers, memberEngineCharacter, usesEffectExtras, usesTeamConditions } from './lines'
import { validateWorkshopItem } from './schema'
import { type SetWearer, setGroupAsBuff, setWearer } from './sets'

export type Refinement = WeaponOverride['refinement']
export const REFINEMENTS: readonly Refinement[] = [1, 2, 3, 4, 5]

export const isBetaWeapon = (i: WorkshopItem | undefined): i is CustomWeapon => i?.kind === 'weapon'

/** A whole number 1–5 (anything else is clamped / rounded). */
export function clampRefinement(n: number): Refinement {
  const r = Math.round(Number.isFinite(n) ? n : 1)
  return Math.min(5, Math.max(1, r)) as Refinement
}

/** The engine's reserved generic weapon of a type (extension ≥ 0.4.0): `osimweaponsword` … `osimweaponcatalyst`. */
export function betaWeaponEngineKey(type: WeaponTypeKey | string): string {
  return `osimweapon${type}`
}

export function findBetaWeapon(items: readonly WorkshopItem[], id: string): CustomWeapon | undefined {
  return items.find((i): i is CustomWeapon => i.kind === 'weapon' && i.id === id)
}

/** Weapon type of a team member (real: GO's data; Workshop character: its item), undefined when unknown. */
export function memberWeaponType(member: MemberKey, items: readonly WorkshopItem[]): WeaponTypeKey | undefined {
  if (member.startsWith('custom:')) {
    const id = member.slice('custom:'.length)
    return items.find((i): i is CustomCharacter => i.kind === 'character' && i.id === id)?.base.weapon
  }
  if (!isCharacterKey(member)) return undefined
  try {
    return characterWeaponType(member)
  } catch {
    return undefined
  }
}

/** Why a beta weapon cannot be used (missing, switched off, invalid); undefined when it can. */
export function betaWeaponProblem(weapon: CustomWeapon | undefined): string | undefined {
  if (!weapon) return 'The beta weapon of this override no longer exists (it was deleted from the Workshop)'
  if (weapon.status === 'off') return `Beta weapon "${weapon.name}" is switched off in the Workshop`
  if (!validateWorkshopItem(weapon).ok) return `Beta weapon "${weapon.name}" has errors in the Workshop`
  return undefined
}

/** A team member's weapon override (undefined = as equipped). */
export function memberWeaponOverride(
  team: Partial<Pick<Team, 'weaponOverrides'>>,
  member: MemberKey,
): WeaponOverride | undefined {
  return team.weaponOverrides?.[member]
}

/** Whether an override uses the beta weapon `weaponId`. */
export function overrideUsesWeapon(ov: WeaponOverride | undefined, weaponId: string): boolean {
  return ov?.weaponId === weaponId
}

/** Members (in team order) whose override uses the beta weapon `weaponId`. */
export function membersUsingWeapon(
  team: Pick<Team, 'members'> & Partial<Pick<Team, 'weaponOverrides'>>,
  weaponId: string,
): MemberKey[] {
  return team.members.filter((m) => overrideUsesWeapon(team.weaponOverrides?.[m], weaponId))
}

/** The beta weapons a team's overrides use (existing ones, each once, in team order). */
export function teamBetaWeapons(
  team: Pick<Team, 'members'> & Partial<Pick<Team, 'weaponOverrides'>>,
  items: readonly WorkshopItem[],
): CustomWeapon[] {
  const out: CustomWeapon[] = []
  for (const m of team.members) {
    const ov = team.weaponOverrides?.[m]
    const w = ov ? findBetaWeapon(items, ov.weaponId) : undefined
    if (w && !out.includes(w)) out.push(w)
  }
  return out
}

export interface ResolvedWeaponOverride {
  override: WeaponOverride
  weapon: CustomWeapon | undefined
  /** why it cannot be used (missing / off / invalid / wrong weapon type); undefined = it works */
  problem?: string
}

/**
 * An override with its beta weapon looked up. With `member`, a weapon of another type than the member's is a problem
 * too (storage drops such overrides; this guards older data and scripts).
 */
export function resolveWeaponOverride(
  ov: WeaponOverride,
  items: readonly WorkshopItem[],
  member?: MemberKey,
): ResolvedWeaponOverride {
  const weapon = findBetaWeapon(items, ov.weaponId)
  let problem = betaWeaponProblem(weapon)
  if (!problem && weapon && member !== undefined) {
    const type = memberWeaponType(member, items)
    if (type && type !== weapon.weaponType)
      problem = `Beta weapon "${weapon.name}" is a ${weaponTypeLabel(weapon.weaponType)}, but this character uses a ${weaponTypeLabel(type)}`
  }
  return problem ? { override: ov, weapon, problem } : { override: ov, weapon }
}

// ---------------------------------------------------------------------------
// labels
// ---------------------------------------------------------------------------

export function weaponTypeLabel(type: WeaponTypeKey | string): string {
  try {
    return weaponTypeName(type as WeaponTypeKey)
  } catch {
    return type
  }
}

/** "Beta · new sword R5" ("Deleted beta weapon R5" when it is gone). */
export function weaponOverrideLabel(ov: WeaponOverride, items: readonly WorkshopItem[]): string {
  return `${findBetaWeapon(items, ov.weaponId)?.name ?? 'Deleted beta weapon'} R${ov.refinement}`
}

// ---------------------------------------------------------------------------
// passive for one wielder (engine buffs)
// ---------------------------------------------------------------------------

/** A passive group at refinement `r`: each effect takes its R`r` value (team condition and "does not stack" kept). */
export function passiveGroupAt(group: WeaponPassiveEffect, r: Refinement): SetBonusEffect {
  return {
    text: group.text,
    scope: group.scope,
    appliesTo: group.appliesTo,
    timing: group.timing,
    effects: group.effects.map((e) => ({
      stat: e.stat,
      value: e.values[r - 1] ?? e.values[0],
      ...(e.window ? { window: { ...e.window } } : {}),
    })),
    ...(group.requires !== undefined ? { requires: group.requires } : {}),
    ...(group.noStack !== undefined ? { noStack: group.noStack } : {}),
    ...(group.widenIfWearerFrom !== undefined ? { widenIfWearerFrom: group.widenIfWearerFrom } : {}),
  }
}

/** Engine buff id of one passive group for one wielder: `<weaponId>.r<R>.<i>@<member>`. */
export function weaponPassiveBuffId(weaponId: string, r: Refinement, index: number, member: MemberKey): string {
  return `${weaponId}.r${r}.${index}@${member}`
}

/**
 * Engine stack key of a passive group that does not stack (`noStack`): `<weaponId>.<i>` — the same for every wielder and
 * refinement, so two wielders of the weapon share one effect.
 */
export function weaponPassiveStackKey(weaponId: string, index: number): string {
  return `${weaponId}.${index}`
}

function fitName(head: string, tail: string, max = 100): string {
  const t = tail.length > max - 10 ? tail.slice(0, max - 10) : tail
  const room = max - t.length
  return (head.length > room ? `${head.slice(0, Math.max(1, room - 1))}…` : head) + t
}

/**
 * A beta weapon's passive at refinement `r` for one wielder, as Workshop buffs (one per group that has effects; groups
 * with game text only are skipped). "wearer" becomes the wielder's reference; a group with `widenIfWearerFrom` one of the
 * wielder's regions applies to the whole team; ids are unique per weapon, refinement, group and member
 * (weaponPassiveBuffId); a group that does not stack gets the stack key `<weaponId>.<i>` (weaponPassiveStackKey); status
 * follows the weapon (off stays off).
 */
export function expandWeaponPassive(weapon: CustomWeapon, r: Refinement, wielder: SetWearer): CustomBuff[] {
  const many = weapon.passive.length > 1
  return weapon.passive
    .map((group, index) => ({ group, index }))
    .filter(({ group }) => group.effects.length > 0)
    .map(({ group, index }) => ({
      ...setGroupAsBuff(
        passiveGroupAt(group, r),
        wielder.ref,
        weaponPassiveStackKey(weapon.id, index),
        wielder.regions,
      ),
      kind: 'buff' as const,
      id: weaponPassiveBuffId(weapon.id, r, index, wielder.member),
      name: fitName(weapon.name, ` R${r}${many ? ` #${index + 1}` : ''} · ${wielder.label}`),
      version: weapon.version,
      createdAt: weapon.createdAt,
      updatedAt: weapon.updatedAt,
      source: weapon.source,
      verified: weapon.verified,
      notes: group.text,
      status: weapon.status === 'off' ? ('off' as const) : ('active' as const),
    }))
}

/** True when some passive effect uses talent-multiplier / separate-multiplier keys (engine extension ≥ 0.3.0). */
export function weaponUsesMultiplierKeys(weapon: Pick<CustomWeapon, 'passive'>): boolean {
  return weapon.passive.some((g) => g.effects.some((e) => /(^|_)(mv_|specialDmg_)$/.test(e.stat)))
}

/** True when a passive group with effects uses team conditions (usesTeamConditions; engine extension ≥ 0.5.0). */
export function weaponUsesTeamConditions(weapon: Pick<CustomWeapon, 'passive'>): boolean {
  return weapon.passive.some((g) => g.effects.length > 0 && usesTeamConditions(g))
}

/** True when a passive group with effects uses effect extras (usesEffectExtras: energy, All Elemental DMG, several moves; ≥ 0.6.0). */
export function weaponUsesEffectExtras(weapon: Pick<CustomWeapon, 'passive'>): boolean {
  return weapon.passive.some((g) => g.effects.length > 0 && usesEffectExtras(g))
}

// ---------------------------------------------------------------------------
// engine entry (registerCustomContent `weapons`, engine/OSIM.md §5.6)
// ---------------------------------------------------------------------------

/** One wielder's beta weapon as the engine registers it. */
export interface EngineBetaWeapon {
  /** the wielder: a GO character key, gcsim key, or a Workshop custom character id */
  character: string
  id: string
  name: string
  weaponType: WeaponTypeKey
  /** Lv 90 base ATK */
  baseAtk: number
  /** Lv 90 secondary stat, GO units */
  substat: { key: string; value: number } | null
}

export function weaponToEngine(weapon: CustomWeapon, character: string): EngineBetaWeapon {
  return {
    character,
    id: weapon.id,
    name: weapon.name,
    weaponType: weapon.weaponType,
    baseAtk: weapon.baseAtk,
    substat: weapon.substat ? { key: weapon.substat.key, value: weapon.substat.value } : null,
  }
}

// ---------------------------------------------------------------------------
// formula
// ---------------------------------------------------------------------------

export interface WeaponOverrideFormula {
  /** FormulaOptions.weapons: per overridden real member, the beta weapon's Lv 90 base ATK and substat */
  weapons: Partial<Record<CharacterKey, FormulaWeapon>>
  /** the beta weapons' passives as formula buffs for the formula's character (assumed active, full stacks) */
  buffs: StatBuff[]
  /** effects the formula cannot use ("Beta · X: Skill CRIT Rate (simulation only)") */
  ignored: string[]
  /** override problems (missing / off / invalid beta weapons): those members keep their equipped weapon */
  problems: string[]
}

/**
 * The weapon overrides of a team for the formula of `character`: every real member with a usable override wields the
 * beta weapon (Lv 90 base ATK + substat, no GO weapon sheet) and its passive (at the override's refinement) becomes
 * formula buffs. Workshop members bound to an engine character (e.g. Pingmo) are not computed, but their beta weapon's
 * groups that reach others (whole team, an element, a region — also through `widenIfWearerFrom` with their engine
 * region) are formula buffs too; other Workshop members are skipped (the formula engine does not know them).
 */
export function weaponOverrideFormula(
  team: Pick<Team, 'members'> & Partial<Pick<Team, 'weaponOverrides'>>,
  character: CharacterKey,
  items: readonly WorkshopItem[],
): WeaponOverrideFormula {
  const out: WeaponOverrideFormula = { weapons: {}, buffs: [], ignored: [], problems: [] }
  const real = team.members.filter((m): m is CharacterKey => isCharacterKey(m))
  const others = real.filter((m) => m !== character)
  // Workshop members bound to an engine character count for team requirements (their engine region)
  const engineMembers = engineBoundMembers(team.members, items)
  // a passive group that does not stack counts once per receiving character (the first wielder in team order)
  const once = stackOnce()
  const wielders = team.members.filter((m) => isCharacterKey(m) || memberEngineCharacter(m, items) !== undefined)
  for (const m of wielders) {
    const ov = team.weaponOverrides?.[m]
    if (!ov) continue
    const r = resolveWeaponOverride(ov, items, m)
    if (r.problem || !r.weapon) {
      if (r.problem && !out.problems.includes(r.problem)) out.problems.push(r.problem)
      continue
    }
    const w = r.weapon
    if (isCharacterKey(m)) out.weapons[m] = { baseAtk: w.baseAtk, substat: w.substat ? { ...w.substat } : null }
    for (const b of expandWeaponPassive(w, clampRefinement(ov.refinement), setWearer(m, m, items))) {
      const fb = buffToFormulaBuffs(b, { character, team: others, engineMembers })
      out.buffs.push(...once(b, fb.buffs))
      for (const msg of fb.ignored) {
        const text = `${w.name}: ${msg}`
        if (!out.ignored.includes(text)) out.ignored.push(text)
      }
    }
  }
  return out
}

/** `opts` with the team's weapon overrides applied (beta weapons replace the equipped ones, passive buffs added). */
export function withWeaponOverrides(opts: FormulaOptions, f: WeaponOverrideFormula): FormulaOptions {
  if (Object.keys(f.weapons).length === 0 && f.buffs.length === 0) return opts
  const out: FormulaOptions = { ...opts, weapons: { ...(opts.weapons ?? {}), ...f.weapons } }
  if (f.buffs.length) out.buffs = [...(opts.buffs ?? []), ...f.buffs]
  return out
}
