// Weapons in the config: a member's weapon override (Team.weaponOverrides — the member wields a Workshop beta weapon
// at Lv 90/90 instead of the equipped one; artifacts stay) and Workshop beta weapons that stand in for GO weapons the
// engine lacks (CustomWeapon.goWeaponKey). A beta weapon runs as the engine's reserved generic weapon of its type
// (`osimweapon<type>`, extension ≥ 0.4.0, engine/OSIM.md §5.6) with its base ATK and secondary stat registered per
// wielder; the passive at the refinement becomes Workshop buffs per wielder (@osim/workshop expandWeaponPassive) that
// buildTeamConfig writes as `osim_buff` lines and registers.
import { allWeaponKeys, type WeaponKey, type WeaponTypeKey } from '@genshin-optimizer/gi/consts'
import {
  BETA_WEAPONS_MIN_OSIM,
  type CustomBuff,
  type CustomWeapon,
  EFFECT_EXTRAS_MIN_OSIM,
  hashString,
  type MemberKey,
  osimVersionAtLeast,
  TEAM_CONDITIONS_MIN_OSIM,
  type WeaponOverride,
  type WorkshopItem,
} from '@osim/core'
import { type CharacterEquipment, isGameWeaponKey, weaponName, weaponType } from '@osim/inventory'
import { isUnsupported, toGcsimWeapon } from '@osim/keymap'
import {
  betaWeaponEngineKey,
  clampRefinement,
  type EngineBetaWeapon,
  expandWeaponPassive,
  fmtNum,
  type Refinement,
  resolveWeaponOverride,
  setWearer,
  statLabel,
  usesEffectExtras,
  usesTeamConditions,
  validateWorkshopItem,
  weaponOverrideLabel,
  weaponToEngine,
} from '@osim/workshop'
import type { SetupLine } from './setup'

export { BETA_WEAPONS_MIN_OSIM }

const nameOf = (k: string): string => {
  try {
    return weaponName(k as WeaponKey)
  } catch {
    return k
  }
}
const typeOf = (k: string): WeaponTypeKey | undefined => {
  try {
    return weaponType(k as WeaponKey)
  } catch {
    return undefined
  }
}

/** GO weapons (game ones) the simulation engine does not implement, in GO order; optionally of one weapon type. */
export function engineMissingWeapons(type?: WeaponTypeKey): WeaponKey[] {
  return allWeaponKeys.filter(
    (k) => isGameWeaponKey(k) && isUnsupported(toGcsimWeapon(k)) && (type === undefined || typeOf(k) === type),
  )
}

/**
 * The Workshop beta weapon that stands in for the GO weapon `goWeaponKey` (CustomWeapon.goWeaponKey): active and
 * valid. Only used where the engine lacks that weapon.
 */
export function standInWeapon(goWeaponKey: string, items: readonly WorkshopItem[]): CustomWeapon | undefined {
  return items.find(
    (i): i is CustomWeapon =>
      i.kind === 'weapon' && i.goWeaponKey === goWeaponKey && i.status === 'active' && validateWorkshopItem(i).ok,
  )
}

/** Digest of a weapon override for the run fingerprint (InputFingerprint.weaponOverrides). */
export function weaponOverrideDigest(ov: WeaponOverride): string {
  return hashString(JSON.stringify([ov.weaponId, ov.refinement]))
}

/** A beta weapon passive buff with its config line source ("Beta weapon: Beta · new sword R5 · Keqing"). */
export interface BetaWeaponBuff {
  buff: CustomBuff
  source: string
}

export interface MemberWeapon {
  /** the member's weapon lines (setup region), replacing the equipped weapon's line */
  lines: SetupLine[]
  /** passive buffs for the experiment region */
  buffs: BetaWeaponBuff[]
  /** the wielder's engine entry (registerCustomContent `weapons`) */
  engine?: EngineBetaWeapon
  /** why the member cannot be simulated like this (blocks the run) */
  unsupported?: string
  /** the Workshop beta weapon used (its version goes into the fingerprint) */
  weapon?: CustomWeapon
}

export interface WeaponContext {
  member: MemberKey
  /** the member's key in the config (also the wielder in the engine entry) */
  gcsimKey: string
  /** display name of the member */
  label: string
  items: readonly WorkshopItem[]
  engineHasOsim: boolean
  /** the engine's extension version; undefined = not known (assume current) */
  engineOsim?: string | null | undefined
}

/** Why the engine cannot run beta weapons (no extension, or older than 0.4.0); undefined when it can. */
export function betaWeaponEngineProblem(ctx: Pick<WeaponContext, 'engineHasOsim' | 'engineOsim'>): string | undefined {
  if (!ctx.engineHasOsim)
    return `beta weapons need the optimized-sim engine ${BETA_WEAPONS_MIN_OSIM} or newer (this engine has no extension)`
  if (ctx.engineOsim !== undefined && !osimVersionAtLeast(ctx.engineOsim, BETA_WEAPONS_MIN_OSIM))
    return `beta weapons need the optimized-sim engine ${BETA_WEAPONS_MIN_OSIM} or newer (this engine: ${ctx.engineOsim ?? 'older'})`
  return undefined
}

const statsText = (w: CustomWeapon) =>
  `Lv 90 base ATK ${fmtNum(w.baseAtk)}${w.substat ? `, ${statLabel(w.substat.key)} ${fmtNum(w.substat.value)}${w.substat.key.endsWith('_') ? '%' : ''}` : ''}`

/**
 * The setup lines of a beta weapon on one member (engine/OSIM.md §6.6): a comment with its Lv 90 stats (and `note`), and
 * the engine's reserved generic weapon of its type at refinement `r`. Also used by the Workshop's preview.
 */
export function betaWeaponSetupLines(
  weapon: CustomWeapon,
  r: Refinement,
  member: { gcsimKey: string; label: string },
  note = '',
): [string, string] {
  return [
    `# ${member.label} · beta weapon: ${weapon.name} R${r} (${statsText(weapon)})${note}`,
    `${member.gcsimKey} add weapon="${betaWeaponEngineKey(weapon.weaponType)}" refine=${r} lvl=90/90;`,
  ]
}

/**
 * Why the engine cannot run this beta weapon's passive (team conditions on an engine older than 0.5.0; energy, All
 * Elemental DMG Bonus or several moves older than 0.6.0); undefined when it can. Like the multiplier-keys gate of beta
 * sets.
 */
export function betaWeaponPassiveProblem(
  weapon: CustomWeapon,
  passive: readonly CustomBuff[],
  ctx: Pick<WeaponContext, 'engineHasOsim' | 'engineOsim'>,
): string | undefined {
  if (!ctx.engineHasOsim || ctx.engineOsim === undefined) return undefined
  if (!osimVersionAtLeast(ctx.engineOsim, TEAM_CONDITIONS_MIN_OSIM) && passive.some((b) => usesTeamConditions(b)))
    return `beta weapon "${weapon.name}" uses team conditions (region, team requirement, no-stack, extra trigger events, move filter or refresh), which need the optimized-sim engine ${TEAM_CONDITIONS_MIN_OSIM} or newer (this engine: ${ctx.engineOsim ?? 'older'})`
  if (!osimVersionAtLeast(ctx.engineOsim, EFFECT_EXTRAS_MIN_OSIM) && passive.some((b) => usesEffectExtras(b)))
    return `beta weapon "${weapon.name}" uses energy, All Elemental DMG Bonus or several moves in one move filter, which need the optimized-sim engine ${EFFECT_EXTRAS_MIN_OSIM} or newer (this engine: ${ctx.engineOsim ?? 'older'})`
  return undefined
}

/** The lines, passive buffs and engine entry of a usable beta weapon on one member (or why its passive cannot run). */
function betaWeapon(
  weapon: CustomWeapon,
  r: Refinement,
  ctx: WeaponContext,
  part: SetupLine['part'],
  standIn?: { for: string; note: string; reason: string },
): MemberWeapon {
  const source = `Beta weapon: ${weapon.name} R${r}${standIn ? ` (for ${standIn.for})` : ''} · ${ctx.label}`
  const note = standIn ? ` · stands in for ${standIn.for}${standIn.note}` : ''
  const passive = expandWeaponPassive(weapon, r, setWearer(ctx.member, ctx.label, ctx.items))
  const problem = betaWeaponPassiveProblem(weapon, passive, ctx)
  if (problem) {
    const text = standIn
      ? `# ${standIn.for}: Workshop beta weapon "${weapon.name}" stands in, but ${problem}`
      : `# ${ctx.label} · weapon override: ${weapon.name} R${r} cannot be used`
    return {
      lines: [{ text, part: standIn ? 'note' : part }],
      buffs: [],
      unsupported: standIn
        ? `${standIn.reason}; the Workshop beta weapon "${weapon.name}" stands in for it, but ${problem}`
        : `${ctx.label}: ${problem}. Set ${ctx.label}'s weapon back to "As equipped" to simulate without it.`,
      weapon,
    }
  }
  return {
    lines: betaWeaponSetupLines(weapon, r, ctx, note).map((text) => ({ text, part })),
    buffs: passive.map((buff) => ({ buff, source })),
    engine: weaponToEngine(weapon, ctx.gcsimKey),
    weapon,
  }
}

/**
 * A member's weapon override as config: the reserved generic weapon line, the passive as buffs and the engine entry.
 * A missing, switched-off, invalid or wrong-type beta weapon, or an engine without beta weapons, makes the member
 * unsupported (the override is the user's explicit choice: never silently dropped).
 */
export function overrideWeapon(ov: WeaponOverride, ctx: WeaponContext): MemberWeapon {
  const r = resolveWeaponOverride(ov, ctx.items, ctx.member)
  const label = weaponOverrideLabel(ov, ctx.items)
  if (r.problem || !r.weapon) {
    return {
      lines: [{ text: `# ${ctx.label} · weapon override: ${label} cannot be used`, part: 'weapon override' }],
      buffs: [],
      unsupported: `${ctx.label}: ${r.problem ?? 'the beta weapon no longer exists'}. Choose another weapon for ${ctx.label} on the team page.`,
    }
  }
  const engine = betaWeaponEngineProblem(ctx)
  if (engine) {
    return {
      lines: [{ text: `# ${ctx.label} · weapon override: ${label} cannot be used`, part: 'weapon override' }],
      buffs: [],
      unsupported: `${ctx.label}: ${engine}. Set ${ctx.label}'s weapon back to "As equipped" to simulate without it.`,
      weapon: r.weapon,
    }
  }
  return betaWeapon(r.weapon, clampRefinement(ov.refinement), ctx, 'weapon override')
}

/**
 * The equipped weapon when the engine lacks it and an active Workshop beta weapon stands in for it (goWeaponKey): the
 * beta weapon at the equipped refinement, with Lv 90 values (noted when the equipped weapon has another level).
 * Undefined when no stand-in applies (use the default weapon line). A stand-in the engine cannot run is reported as
 * `unsupported` together with the original reason.
 */
export function standInWeaponSetup(
  eq: Pick<CharacterEquipment, 'weapon'>,
  ctx: WeaponContext,
): MemberWeapon | undefined {
  const w = eq.weapon
  if (!w) return undefined
  const g = toGcsimWeapon(w.key)
  if (!isUnsupported(g)) return undefined
  const stand = standInWeapon(w.key, ctx.items)
  if (!stand) return undefined
  if (stand.weaponType !== typeOf(w.key)) return undefined
  const engine = betaWeaponEngineProblem(ctx)
  if (engine)
    return {
      lines: [
        { text: `# ${nameOf(w.key)}: Workshop beta weapon "${stand.name}" stands in, but ${engine}`, part: 'note' },
      ],
      buffs: [],
      unsupported: `${g.unsupported}; the Workshop beta weapon "${stand.name}" stands in for it, but ${engine}`,
      weapon: stand,
    }
  const level = w.level === 90 ? '' : ` (Lv 90 values; equipped Lv ${w.level})`
  return betaWeapon(stand, clampRefinement(w.refinement), ctx, 'weapon', {
    for: nameOf(w.key),
    note: level,
    reason: g.unsupported,
  })
}
