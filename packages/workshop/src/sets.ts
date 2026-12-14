// Beta (Workshop) artifact sets and per-member set overrides (Team.setOverrides): resolving an override into game
// sets and beta sets, expanding a beta set's bonus into Workshop-buff-shaped objects for one wearer (the engine's
// buff form, engine/OSIM.md §5.2), labels, and the formula side (set counts + formula buffs).
import { type ArtifactSetKey, type CharacterKey, isCharacterKey } from '@genshin-optimizer/gi/consts'
import type {
  BuffTiming,
  BuffTrigger,
  CustomArtifactSet,
  CustomBuff,
  MemberKey,
  Region,
  SetBonusEffect,
  SetBonusTrigger,
  SetOverride,
  SetPick,
  Team,
  WorkshopItem,
} from '@osim/core'
import { artifactSetName, type FormulaOptions, type StatBuff } from '@osim/inventory'
import { buffToFormulaBuffs, stackOnce } from './formula'
import { engineBoundMembers, memberEngineCharacter, memberRegions, usesEffectExtras, usesTeamConditions } from './lines'
import { validateWorkshopItem } from './schema'

/** Pieces a set counts for: 2 = its 2-piece bonus, 4 = its 2-piece and 4-piece bonuses. */
export type SetPieces = 2 | 4

export const isBetaSet = (i: WorkshopItem | undefined): i is CustomArtifactSet => i?.kind === 'artifactSet'

export function samePick(a: SetPick, b: SetPick): boolean {
  if (a.kind === 'beta') return b.kind === 'beta' && a.setId === b.setId
  return b.kind === 'game' && a.set === b.set
}

/** The sets of an override and their pieces: 4pc → one set ×4; 2+2 → two sets ×2 (the same set twice = ×4). */
export function overrideParts(ov: SetOverride): { pick: SetPick; pieces: SetPieces }[] {
  if (ov.kind === 'none') return []
  if (ov.kind === '4pc') return [{ pick: ov.set, pieces: 4 }]
  const [a, b] = ov.sets
  if (samePick(a, b)) return [{ pick: a, pieces: 4 }]
  return [
    { pick: a, pieces: 2 },
    { pick: b, pieces: 2 },
  ]
}

/** Beta set ids an override uses. */
export function overrideBetaIds(ov: SetOverride | undefined): string[] {
  if (!ov) return []
  return overrideParts(ov).flatMap((p) => (p.pick.kind === 'beta' ? [p.pick.setId] : []))
}

/** Whether an override uses the beta set `setId`. */
export function overrideUsesSet(ov: SetOverride | undefined, setId: string): boolean {
  return overrideBetaIds(ov).includes(setId)
}

/** A team member's set override (undefined = as equipped). */
export function memberSetOverride(
  team: Partial<Pick<Team, 'setOverrides'>>,
  member: MemberKey,
): SetOverride | undefined {
  return team.setOverrides?.[member]
}

/** Members (in team order) whose override uses the beta set `setId`. */
export function membersUsingSet(
  team: Pick<Team, 'members'> & Partial<Pick<Team, 'setOverrides'>>,
  setId: string,
): MemberKey[] {
  return team.members.filter((m) => overrideUsesSet(team.setOverrides?.[m], setId))
}

/** The beta sets a team's overrides use (existing ones, each once, in team order). */
export function teamBetaSets(
  team: Pick<Team, 'members'> & Partial<Pick<Team, 'setOverrides'>>,
  items: readonly WorkshopItem[],
): CustomArtifactSet[] {
  const out: CustomArtifactSet[] = []
  for (const m of team.members)
    for (const id of overrideBetaIds(team.setOverrides?.[m])) {
      const s = items.find((i): i is CustomArtifactSet => i.kind === 'artifactSet' && i.id === id)
      if (s && !out.includes(s)) out.push(s)
    }
  return out
}

/** Why a beta set cannot be used for a member (missing, switched off, invalid); undefined when it can. */
export function betaSetProblem(set: CustomArtifactSet | undefined): string | undefined {
  if (!set) return 'A beta set of this override no longer exists (it was deleted from the Workshop)'
  if (set.status === 'off') return `Beta set "${set.name}" is switched off in the Workshop`
  if (!validateWorkshopItem(set).ok) return `Beta set "${set.name}" has errors in the Workshop`
  return undefined
}

export type ResolvedSetPart =
  | { kind: 'game'; set: ArtifactSetKey; pieces: SetPieces }
  | { kind: 'beta'; setId: string; set: CustomArtifactSet | undefined; pieces: SetPieces }

export interface ResolvedSetOverride {
  override: SetOverride
  parts: ResolvedSetPart[]
  /** beta parts that cannot be used (see betaSetProblem); empty = every part works */
  problems: string[]
}

/** An override with its beta sets looked up. */
export function resolveSetOverride(ov: SetOverride, items: readonly WorkshopItem[]): ResolvedSetOverride {
  const problems: string[] = []
  const parts = overrideParts(ov).map(({ pick, pieces }): ResolvedSetPart => {
    if (pick.kind === 'game') return { kind: 'game', set: pick.set, pieces }
    const set = items.find((i): i is CustomArtifactSet => i.kind === 'artifactSet' && i.id === pick.setId)
    const p = betaSetProblem(set)
    if (p && !problems.includes(p)) problems.push(p)
    return { kind: 'beta', setId: pick.setId, set, pieces }
  })
  return { override: ov, parts, problems }
}

// ---------------------------------------------------------------------------
// labels
// ---------------------------------------------------------------------------

const safeSetName = (k: ArtifactSetKey): string => {
  try {
    return artifactSetName(k)
  } catch {
    return k
  }
}

/** Name of one set of an override (beta: the Workshop name; game: GO's name, or `nameOf`). */
export function setPickName(
  pick: SetPick,
  items: readonly WorkshopItem[],
  nameOf: (k: ArtifactSetKey) => string = safeSetName,
): string {
  if (pick.kind === 'game') return nameOf(pick.set)
  return items.find((i) => i.kind === 'artifactSet' && i.id === pick.setId)?.name ?? 'Deleted beta set'
}

/** "No set bonus", "Beta · new set ×4", "Gladiator's Finale ×2 + Beta · new set ×2". */
export function setOverrideLabel(
  ov: SetOverride,
  items: readonly WorkshopItem[],
  nameOf?: (k: ArtifactSetKey) => string,
): string {
  if (ov.kind === 'none') return 'No set bonus'
  return overrideParts(ov)
    .map((p) => `${setPickName(p.pick, items, nameOf)} ×${p.pieces}`)
    .join(' + ')
}

// ---------------------------------------------------------------------------
// expansion for one wearer (engine buffs)
// ---------------------------------------------------------------------------

export interface SetWearer {
  member: MemberKey
  /** what "wearer" means for the engine: the GO character key, or the Workshop id of a custom character */
  ref: string
  /** display name, e.g. "Keqing" */
  label: string
  /** the wearer's regions (memberRegions), for groups with `widenIfWearerFrom` */
  regions: readonly Region[]
}

/**
 * The wearer / wielder of a set or weapon. Its regions (for `widenIfWearerFrom`) are the member's (memberRegions); pass
 * the Workshop `items` so a Workshop character bound to an engine character gets that character's engine region.
 */
export function setWearer(member: MemberKey, label: string, items?: readonly WorkshopItem[]): SetWearer {
  return {
    member,
    ref: member.startsWith('custom:') ? member.slice('custom:'.length) : member,
    label,
    regions: memberRegions(member, items),
  }
}

/** Effect groups a member gets from a beta set at `pieces` (4 = the 2-piece groups, then the 4-piece groups). */
export function setBonusGroups(
  set: Pick<CustomArtifactSet, 'bonuses'>,
  pieces: SetPieces,
): { part: SetPieces; index: number; group: SetBonusEffect }[] {
  const out: { part: SetPieces; index: number; group: SetBonusEffect }[] = set.bonuses[2].map((group, index) => ({
    part: 2,
    index,
    group,
  }))
  if (pieces === 4) out.push(...set.bonuses[4].map((group, index) => ({ part: 4 as const, index, group })))
  return out
}

/** Engine buff id of one effect group for one wearer: `<setId>.<2|4>.<i>@<member>`. */
export function setBonusBuffId(setId: string, part: SetPieces, index: number, member: MemberKey): string {
  return `${setId}.${part}.${index}@${member}`
}

/** Engine stack key of a set bonus group that does not stack (`noStack`): `<setId>.<2|4>.<i>` (the same for every wearer). */
export function setBonusStackKey(setId: string, part: SetPieces, index: number): string {
  return `${setId}.${part}.${index}`
}

/** A trigger of a set bonus / weapon passive group with "wearer" resolved (fields in the engine's order). */
function resolveTrigger(t: SetBonusTrigger, ref: CharacterKey): BuffTrigger {
  return {
    event: t.event,
    by: t.by === 'wearer' ? { character: ref } : t.by,
    ...(t.reaction !== undefined ? { reaction: t.reaction } : {}),
    ...(t.alsoOn !== undefined ? { alsoOn: [...t.alsoOn] } : {}),
    ...(t.move !== undefined ? { move: typeof t.move === 'string' ? t.move : [...t.move] } : {}),
  }
}

/**
 * Whether a group reaches the whole team for this holder: `widenIfWearerFrom` is one of the holder's regions ("if the
 * wielder is from Liyue, nearby party members also receive the bonus").
 */
export function groupWidened(
  group: Pick<SetBonusEffect, 'widenIfWearerFrom'>,
  wearerRegions: readonly Region[] | undefined,
): boolean {
  return group.widenIfWearerFrom !== undefined && (wearerRegions ?? []).includes(group.widenIfWearerFrom)
}

/**
 * A set bonus effect group as a buff of `wearer` ("wearer" resolved, also in the refresh trigger), without the Workshop
 * metadata. `stackKey` is the group's key when it does not stack (`noStack`, see setBonusStackKey / weaponPassiveStackKey);
 * without it a `noStack` group gets none. `wearerRegions`: a group with `widenIfWearerFrom` one of them applies to the
 * whole team ('all'). Fields a group does not use are left out (the JSON of older groups is unchanged).
 */
export function setGroupAsBuff(
  group: SetBonusEffect,
  wearerRef: string,
  stackKey?: string,
  wearerRegions?: readonly Region[],
): Pick<CustomBuff, 'scope' | 'appliesTo' | 'effects' | 'timing' | 'requires' | 'stackKey'> {
  const ref = wearerRef as CharacterKey
  const appliesTo: CustomBuff['appliesTo'] = groupWidened(group, wearerRegions)
    ? 'all'
    : group.appliesTo === 'wearer'
      ? { character: ref }
      : group.appliesTo
  let timing: BuffTiming
  if (group.timing.kind === 'permanent') timing = { kind: 'permanent' }
  else {
    const t = group.timing
    timing = {
      kind: 'triggered',
      trigger: resolveTrigger(t.trigger, ref),
      durationS: t.durationS,
      cooldownS: t.cooldownS,
      maxStacks: t.maxStacks,
      refresh: t.refresh,
      ...(t.refreshOn !== undefined ? { refreshOn: resolveTrigger(t.refreshOn, ref) } : {}),
    }
  }
  return {
    scope: group.scope,
    appliesTo,
    effects: group.effects.map((e) => ({ ...e })),
    timing,
    ...(group.requires !== undefined ? { requires: { ...group.requires } } : {}),
    ...(group.noStack && stackKey !== undefined ? { stackKey } : {}),
  }
}

/**
 * A beta set's bonus at `pieces` for one wearer, as Workshop buffs (one per effect group that has effects; groups
 * with game text only are skipped). "wearer" becomes the wearer's reference; ids are unique per set, part, group and
 * member (setBonusBuffId); a group that does not stack gets the stack key `<setId>.<part>.<i>` (setBonusStackKey, the
 * same for every wearer); status follows the set (off stays off).
 */
export function expandSetBonus(set: CustomArtifactSet, pieces: SetPieces, wearer: SetWearer): CustomBuff[] {
  const groups = setBonusGroups(set, pieces)
  const count = (part: SetPieces) => groups.filter((g) => g.part === part).length
  return groups
    .filter((g) => g.group.effects.length > 0)
    .map(({ part, index, group }) => ({
      ...setGroupAsBuff(group, wearer.ref, setBonusStackKey(set.id, part, index), wearer.regions),
      kind: 'buff' as const,
      id: setBonusBuffId(set.id, part, index, wearer.member),
      // a buff name has at most 100 characters (the set name is shortened first)
      name: fitName(set.name, ` ${part}pc${count(part) > 1 ? ` #${index + 1}` : ''} · ${wearer.label}`),
      version: set.version,
      createdAt: set.createdAt,
      updatedAt: set.updatedAt,
      source: set.source,
      verified: set.verified,
      notes: group.text,
      status: set.status === 'off' ? ('off' as const) : ('active' as const),
    }))
}

function fitName(head: string, tail: string, max = 100): string {
  const t = tail.length > max - 10 ? tail.slice(0, max - 10) : tail
  const room = max - t.length
  return (head.length > room ? `${head.slice(0, Math.max(1, room - 1))}…` : head) + t
}

/** True when some effect uses talent-multiplier / separate-multiplier keys (engine extension ≥ 0.3.0). */
export function usesMultiplierKeys(set: Pick<CustomArtifactSet, 'bonuses'>): boolean {
  return [...set.bonuses[2], ...set.bonuses[4]].some((g) =>
    g.effects.some((e) => /(^|_)(mv_|specialDmg_)$/.test(e.stat)),
  )
}

/** True when a group with effects uses team conditions (usesTeamConditions; engine extension ≥ 0.5.0). */
export function setUsesTeamConditions(set: Pick<CustomArtifactSet, 'bonuses'>): boolean {
  return [...set.bonuses[2], ...set.bonuses[4]].some((g) => g.effects.length > 0 && usesTeamConditions(g))
}

/** True when a group with effects uses effect extras (usesEffectExtras: energy, All Elemental DMG, several moves; ≥ 0.6.0). */
export function setUsesEffectExtras(set: Pick<CustomArtifactSet, 'bonuses'>): boolean {
  return [...set.bonuses[2], ...set.bonuses[4]].some((g) => g.effects.length > 0 && usesEffectExtras(g))
}

// ---------------------------------------------------------------------------
// formula
// ---------------------------------------------------------------------------

export interface SetOverrideFormula {
  /** FormulaOptions.setCounts: per overridden real member, the game sets' piece counts ({} = no game set bonus) */
  setCounts: Partial<Record<CharacterKey, Partial<Record<ArtifactSetKey, number>>>>
  /** the beta sets' bonuses as formula buffs for the formula's character (assumed active, full stacks) */
  buffs: StatBuff[]
  /** effects the formula cannot use ("Beta · X: Skill CRIT Rate (simulation only)") */
  ignored: string[]
  /** override problems (missing / off / invalid beta sets): those beta parts are left out */
  problems: string[]
}

/**
 * The set overrides of a team for the formula of `character`: every real member with an override gets its game
 * sets as set counts (its own pieces' sets no longer count) and its beta sets as formula buffs. Workshop members bound to
 * an engine character (e.g. Pingmo) are not computed, but their beta sets' groups that reach others (whole team, an
 * element, a region — also through `widenIfWearerFrom` with their engine region) are formula buffs too; other Workshop
 * members are skipped (the formula engine does not know them).
 */
export function setOverrideFormula(
  team: Pick<Team, 'members'> & Partial<Pick<Team, 'setOverrides'>>,
  character: CharacterKey,
  items: readonly WorkshopItem[],
): SetOverrideFormula {
  const out: SetOverrideFormula = { setCounts: {}, buffs: [], ignored: [], problems: [] }
  const real = team.members.filter((m): m is CharacterKey => isCharacterKey(m))
  const others = real.filter((m) => m !== character)
  // Workshop members bound to an engine character count for team requirements (their engine region)
  const engineMembers = engineBoundMembers(team.members, items)
  // a group that does not stack counts once per receiving character, however many members wear the set
  const once = stackOnce()
  const wearers = team.members.filter((m) => isCharacterKey(m) || memberEngineCharacter(m, items) !== undefined)
  for (const m of wearers) {
    const ov = team.setOverrides?.[m]
    if (!ov) continue
    const r = resolveSetOverride(ov, items)
    const counts: Partial<Record<ArtifactSetKey, number>> = {}
    for (const p of r.parts) {
      if (p.kind === 'game') {
        counts[p.set] = (counts[p.set] ?? 0) + p.pieces
        continue
      }
      if (!p.set || betaSetProblem(p.set)) continue
      for (const b of expandSetBonus(p.set, p.pieces, setWearer(m, m, items))) {
        const fb = buffToFormulaBuffs(b, { character, team: others, engineMembers })
        out.buffs.push(...once(b, fb.buffs))
        for (const msg of fb.ignored) {
          const text = `${p.set.name}: ${msg}`
          if (!out.ignored.includes(text)) out.ignored.push(text)
        }
      }
    }
    if (isCharacterKey(m)) out.setCounts[m] = counts
    for (const p of r.problems) if (!out.problems.includes(p)) out.problems.push(p)
  }
  return out
}

/** `opts` with the team's set overrides applied (set counts replaced, beta buffs added). */
export function withSetOverrides(opts: FormulaOptions, f: SetOverrideFormula): FormulaOptions {
  if (Object.keys(f.setCounts).length === 0 && f.buffs.length === 0) return opts
  const out: FormulaOptions = { ...opts, setCounts: { ...(opts.setCounts ?? {}), ...f.setCounts } }
  if (f.buffs.length) out.buffs = [...(opts.buffs ?? []), ...f.buffs]
  return out
}
