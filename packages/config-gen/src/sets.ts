// Set bonuses in the config: a member's set override (Team.setOverrides — main stats and substats stay, only the set
// bonus is replaced) and Workshop beta sets that stand in for GO sets the engine lacks (CustomArtifactSet.goSetKey).
// Game sets become `add set` lines in the member's setup; beta sets become Workshop buffs per wearer
// (@osim/workshop expandSetBonus) that buildTeamConfig writes as `osim_buff` lines and registers.
import { type ArtifactSetKey, allArtifactSetKeys } from '@genshin-optimizer/gi/consts'
import {
  type CustomArtifactSet,
  type CustomBuff,
  EFFECT_EXTRAS_MIN_OSIM,
  hashString,
  type MemberKey,
  osimVersionAtLeast,
  type SetOverride,
  TEAM_CONDITIONS_MIN_OSIM,
  type WorkshopItem,
} from '@osim/core'
import { artifactSetName, artifactSetSlots, type CharacterEquipment } from '@osim/inventory'
import { isUnsupported, toGcsimArtifactSet } from '@osim/keymap'
import {
  buffNeedsExtension,
  expandSetBonus,
  resolveSetOverride,
  type SetPieces,
  setOverrideLabel,
  setWearer,
  usesEffectExtras,
  usesMultiplierKeys,
  usesTeamConditions,
  validateWorkshopItem,
} from '@osim/workshop'
import { type SetupLine, setCounts } from './setup'

/** First extension version with `mv_` / `specialDmg_` buff effects (engine/OSIM.md §5.2). */
export const MULTIPLIER_KEYS_MIN_OSIM = '0.3.0'
/**
 * First extension version with team conditions in buffs (engine/OSIM.md §5.2): `{ region }` selectors, `requires`,
 * `stackKey` (a group's "does not stack"), `trigger.alsoOn`, `trigger.move` and `timing.refreshOn` (from @osim/core).
 */
/**
 * First extension version with the effect extras (engine/OSIM.md §5.2): `energy` and `elemental_dmg_` effects and several
 * moves in a trigger's move filter (from @osim/core).
 */
export { EFFECT_EXTRAS_MIN_OSIM, TEAM_CONDITIONS_MIN_OSIM }

const slotsOf = (k: ArtifactSetKey): number => {
  try {
    return artifactSetSlots(k).length
  } catch {
    return 0
  }
}
const nameOf = (k: string): string => {
  try {
    return artifactSetName(k as ArtifactSetKey)
  } catch {
    return k
  }
}

/** GO artifact sets the simulation engine implements (only sets with 2 or more pieces), in GO order. */
export function engineArtifactSets(): ArtifactSetKey[] {
  return allArtifactSetKeys.filter((k) => !isUnsupported(toGcsimArtifactSet(k)) && slotsOf(k) >= 2)
}

/** GO artifact sets the simulation engine does not implement (only sets with 2 or more pieces), in GO order. */
export function engineMissingArtifactSets(): ArtifactSetKey[] {
  return allArtifactSetKeys.filter((k) => isUnsupported(toGcsimArtifactSet(k)) && slotsOf(k) >= 2)
}

/**
 * The Workshop beta set that stands in for the GO set `goSetKey` (CustomArtifactSet.goSetKey): active and valid. Only
 * used where the engine lacks that set.
 */
export function standInSet(goSetKey: string, items: readonly WorkshopItem[]): CustomArtifactSet | undefined {
  return items.find(
    (i): i is CustomArtifactSet =>
      i.kind === 'artifactSet' && i.goSetKey === goSetKey && i.status === 'active' && validateWorkshopItem(i).ok,
  )
}

/** Digest of a set override for the run fingerprint (InputFingerprint.setOverrides). */
export function setOverrideDigest(ov: SetOverride): string {
  return hashString(JSON.stringify(ov))
}

/** A beta set bonus buff with its config line source ("Beta set: Beta · new set 4pc · Keqing"). */
export interface BetaSetBuff {
  buff: CustomBuff
  source: string
}

export interface MemberSetBonus {
  /** the member's set lines (setup region), replacing the lines of the pieces' own sets */
  lines: SetupLine[]
  /** beta set bonuses for the experiment region */
  buffs: BetaSetBuff[]
  /** why the member cannot be simulated like this (blocks the run) */
  unsupported?: string
  /** Workshop beta sets used (their versions go into the fingerprint) */
  sets: CustomArtifactSet[]
}

export interface SetBonusContext {
  member: MemberKey
  gcsimKey: string
  /** display name of the member */
  label: string
  items: readonly WorkshopItem[]
  engineHasOsim: boolean
  /** the engine's extension version; undefined = not known (assume current) */
  engineOsim?: string | null | undefined
}

const partOf = (id: string): string => /\.(2|4)\.\d+@/.exec(id)?.[1] ?? '?'

/** The beta set's bonus at `pieces` for the member, or why the engine cannot run it. */
function betaBuffs(
  set: CustomArtifactSet,
  pieces: SetPieces,
  ctx: SetBonusContext,
  standsFor?: string,
): { buffs: BetaSetBuff[]; problem?: string } {
  const buffs = expandSetBonus(set, pieces, setWearer(ctx.member, ctx.label, ctx.items)).map((buff) => ({
    buff,
    source: `Beta set: ${set.name} ${partOf(buff.id)}pc${standsFor ? ` (for ${standsFor})` : ''} · ${ctx.label}`,
  }))
  if (!ctx.engineHasOsim && buffs.some((b) => buffNeedsExtension(b.buff)))
    return {
      buffs: [],
      problem: `beta set "${set.name}" has triggered, team or enemy parts that need the optimized-sim engine extension`,
    }
  if (
    ctx.engineHasOsim &&
    ctx.engineOsim !== undefined &&
    usesMultiplierKeys(set) &&
    !osimVersionAtLeast(ctx.engineOsim, MULTIPLIER_KEYS_MIN_OSIM)
  )
    return {
      buffs: [],
      problem: `beta set "${set.name}" uses talent-multiplier or separate-multiplier effects, which need the optimized-sim engine ${MULTIPLIER_KEYS_MIN_OSIM} or newer (this engine: ${ctx.engineOsim ?? 'older'})`,
    }
  if (
    ctx.engineHasOsim &&
    ctx.engineOsim !== undefined &&
    buffs.some((b) => usesTeamConditions(b.buff)) &&
    !osimVersionAtLeast(ctx.engineOsim, TEAM_CONDITIONS_MIN_OSIM)
  )
    return {
      buffs: [],
      problem: `beta set "${set.name}" uses team conditions (region, team requirement, no-stack, extra trigger events, move filter or refresh), which need the optimized-sim engine ${TEAM_CONDITIONS_MIN_OSIM} or newer (this engine: ${ctx.engineOsim ?? 'older'})`,
    }
  if (
    ctx.engineHasOsim &&
    ctx.engineOsim !== undefined &&
    buffs.some((b) => usesEffectExtras(b.buff)) &&
    !osimVersionAtLeast(ctx.engineOsim, EFFECT_EXTRAS_MIN_OSIM)
  )
    return {
      buffs: [],
      problem: `beta set "${set.name}" uses energy, All Elemental DMG Bonus or several moves in one move filter, which need the optimized-sim engine ${EFFECT_EXTRAS_MIN_OSIM} or newer (this engine: ${ctx.engineOsim ?? 'older'})`,
    }
  return { buffs }
}

/**
 * A member's set override as config: game sets as `add set` lines (a set the engine lacks: its active Workshop
 * stand-in, else a note), beta sets as buffs. A missing, switched-off or invalid beta set, or one the engine cannot
 * run, makes the member unsupported (the override is the user's explicit choice: never silently dropped).
 */
export function overrideSetBonus(ov: SetOverride, ctx: SetBonusContext): MemberSetBonus {
  const r = resolveSetOverride(ov, ctx.items)
  const label = setOverrideLabel(ov, ctx.items, nameOf)
  const out: MemberSetBonus = {
    lines: [
      {
        text: `# ${ctx.label} · set override: ${label} (main stats and substats from the pieces)`,
        part: 'set override',
      },
    ],
    buffs: [],
    sets: [],
  }
  if (r.problems.length) {
    out.unsupported = `${ctx.label}: ${r.problems.join('; ')}. Choose another set bonus for ${ctx.label} on the team page.`
    return out
  }
  const problems: string[] = []
  for (const p of r.parts) {
    if (p.kind === 'game') {
      const g = toGcsimArtifactSet(p.set)
      if (!isUnsupported(g)) {
        out.lines.push({ text: `${ctx.gcsimKey} add set="${g}" count=${p.pieces};`, part: 'set override' })
        continue
      }
      const stand = standInSet(p.set, ctx.items)
      if (!stand) {
        out.lines.push({ text: `# ${p.set} ${p.pieces}-piece bonus skipped: ${g.unsupported}`, part: 'set override' })
        continue
      }
      const b = betaBuffs(stand, p.pieces, ctx, nameOf(p.set))
      if (b.problem) problems.push(b.problem)
      out.lines.push({
        text: `# ${nameOf(p.set)} ${p.pieces}-piece: Workshop beta set "${stand.name}" stands in (osim_buff below)`,
        part: 'set override',
      })
      out.buffs.push(...b.buffs)
      if (!out.sets.includes(stand)) out.sets.push(stand)
      continue
    }
    const set = p.set!
    const b = betaBuffs(set, p.pieces, ctx)
    if (b.problem) problems.push(b.problem)
    out.buffs.push(...b.buffs)
    if (!out.sets.includes(set)) out.sets.push(set)
  }
  if (problems.length) out.unsupported = `${ctx.label}: ${problems.join('; ')}.`
  return out
}

/**
 * Set lines of a member's own pieces when a Workshop beta set stands in for a set the engine lacks (≥ 2 pieces of it):
 * the other sets as usual, the stand-in as buffs. Undefined when no stand-in applies (use the default set lines).
 * A stand-in the engine cannot run is noted and skipped (it is automatic, not the user's choice for this team).
 */
export function standInSetBonus(
  eq: Pick<CharacterEquipment, 'artifacts'>,
  ctx: SetBonusContext,
): MemberSetBonus | undefined {
  const out: MemberSetBonus = { lines: [], buffs: [], sets: [] }
  for (const [setKey, count] of setCounts(eq.artifacts)) {
    const g = toGcsimArtifactSet(setKey)
    if (!isUnsupported(g)) {
      out.lines.push({ text: `${ctx.gcsimKey} add set="${g}" count=${count};`, part: 'sets' })
      continue
    }
    const stand = standInSet(setKey, ctx.items)
    if (!stand) {
      out.lines.push({ text: `# ${setKey} ${count}-piece bonus skipped: ${g.unsupported}`, part: 'note' })
      continue
    }
    out.sets.push(stand)
    const b = betaBuffs(stand, count >= 4 ? 4 : 2, ctx, nameOf(setKey))
    if (b.problem) {
      out.lines.push({
        text: `# ${nameOf(setKey)} ${count}-piece: Workshop beta set "${stand.name}" skipped: ${b.problem}`,
        part: 'sets',
      })
      continue
    }
    out.lines.push({
      text: `# ${nameOf(setKey)} ${count}-piece: Workshop beta set "${stand.name}" stands in (osim_buff below)`,
      part: 'sets',
    })
    out.buffs.push(...b.buffs)
  }
  return out.sets.length ? out : undefined
}
