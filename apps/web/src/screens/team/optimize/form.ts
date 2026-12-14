// Optimize screen form: what the user picks (mode, targets, constraints, sets,
// main stats, options), its defaults for a character, and the OptimizeJob it becomes.
import { type ArtifactSetKey, allArtifactSlotKeys, type CharacterKey } from '@genshin-optimizer/gi/consts'
import type { Build, OptimizeJob, OptimizeJobEnergy, SetCombo, Settings, StatConstraint, Team } from '@osim/core'
import { characterElement, type FormulaTarget, type Inventory } from '@osim/inventory'
import { activeSetBonuses, effectiveEquipment, sameSetCombo, setCountsOf } from '@osim/optimizer'
import type { OptimizeJobInput } from '@osim/storage'

export type MainStatSlot = 'sands' | 'goblet' | 'circlet'
export const MAIN_STAT_SLOTS: readonly MainStatSlot[] = ['sands', 'goblet', 'circlet']

export interface OptimizeForm {
  mode: 'simulation' | 'target'
  prefilter: boolean
  prefilterSize: number
  simGoal: 'team_dps' | 'character_dps'
  /** formula target id or `workshop:<id>` (target mode, and the prefilter in simulation mode) */
  targetId: string
  constraints: StatConstraint[]
  /** selected combos */
  setFilters: SetCombo[]
  /** chips shown (selected or not) */
  setChoices: SetCombo[]
  mainStats: Record<MainStatSlot, string[]>
  useOthersArtifacts: boolean
  excludeLocked: boolean
  includeWorkshop: boolean
  itersPerCandidate: number
  resultCount: number
  /**
   * Use the ER the rotation needs (the team's energy run) as a constraint: on by default; it applies only when the run
   * has a requirement for the character and no manual ER constraint replaces it (energyConstraintState).
   */
  energyConstraint: boolean
}

/**
 * The rotation's ER constraint for the form: 'on' / 'off' (switched off by the user), 'replaced' (a manual ER
 * constraint wins) or 'none' (no requirement for the character: no energy run, not reachable by ER at the percentile).
 */
export type EnergyConstraintState = 'on' | 'off' | 'replaced' | 'none'

export function energyConstraintState(
  form: Pick<OptimizeForm, 'constraints' | 'energyConstraint'>,
  requirement: OptimizeJobEnergy | undefined,
): EnergyConstraintState {
  if (!requirement) return 'none'
  if (form.constraints.some((c) => c.stat === 'enerRech_')) return 'replaced'
  return form.energyConstraint ? 'on' : 'off'
}

/** The default formula target: the character's burst damage, else its first damage formula. */
export function defaultTargetId(charKey: CharacterKey, targets: readonly FormulaTarget[]): string {
  const burst = targets.find((t) => t.id === `${charKey}.burst.dmg`)
  if (burst) return burst.id
  const dmg = targets.find((t) => t.sheet === charKey && t.kind === 'dmg')
  return dmg?.id ?? targets.find((t) => t.group !== 'stat')?.id ?? targets[0]?.id ?? 'stat.atk.final'
}

/** The current build's set combo ("Emblem 4", "A 2 + B 2", "A 2"), if it has a set bonus. */
export function currentSetCombo(
  inv: Inventory,
  team: Team,
  charKey: CharacterKey,
  builds: readonly Build[],
): SetCombo | undefined {
  const { artifactIds } = effectiveEquipment(inv, team, charKey, builds)
  const counts = setCountsOf(allArtifactSlotKeys.map((s) => inv.artifact(artifactIds[s])?.setKey))
  const bonuses = activeSetBonuses(counts)
  const four = bonuses.find((b) => b.pieces === 4)
  if (four) return { kind: 'four', set: four.set }
  const twos = bonuses.filter((b) => b.pieces === 2)
  if (twos.length >= 2) return { kind: 'twoTwo', a: twos[0]!.set, b: twos[1]!.set }
  if (twos.length === 1) return { kind: 'two', set: twos[0]!.set }
  return undefined
}

/**
 * Main stats that make sense for the character: Energy Recharge / ATK% sands,
 * elemental / ATK% goblet, CRIT circlet, plus whatever the current build uses.
 */
export function defaultMainStats(
  inv: Inventory,
  team: Team,
  charKey: CharacterKey,
  builds: readonly Build[],
): Record<MainStatSlot, string[]> {
  const { artifactIds } = effectiveEquipment(inv, team, charKey, builds)
  const cur = (slot: MainStatSlot) => inv.artifact(artifactIds[slot])?.mainStatKey
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))]
  return {
    sands: uniq(['enerRech_', 'atk_', cur('sands')]),
    goblet: uniq([`${characterElement(charKey)}_dmg_`, 'atk_', cur('goblet')]),
    circlet: uniq(['critRate_', 'critDMG_', cur('circlet')]),
  }
}

export function defaultForm(args: {
  inv: Inventory
  team: Team
  charKey: CharacterKey
  builds: readonly Build[]
  targets: readonly FormulaTarget[]
  settings: Settings
}): OptimizeForm {
  const { inv, team, charKey, builds, targets, settings } = args
  const combo = currentSetCombo(inv, team, charKey, builds)
  return {
    mode: 'simulation',
    prefilter: true,
    prefilterSize: settings.optimizer.prefilterSize,
    simGoal: 'team_dps',
    targetId: defaultTargetId(charKey, targets),
    constraints: [],
    setFilters: combo ? [combo] : [],
    setChoices: [...(combo ? [combo] : []), { kind: 'rainbow' }],
    mainStats: defaultMainStats(inv, team, charKey, builds),
    useOthersArtifacts: true,
    // In-game locks usually mark the pieces players keep (their best ones); excluding them is opt-in.
    excludeLocked: false,
    includeWorkshop: false,
    itersPerCandidate: settings.optimizer.itersPerCandidate,
    resultCount: 20,
    energyConstraint: true,
  }
}

/**
 * The form a finished job was run with (to restore the screen). A job with the rotation's ER constraint (`energy`)
 * restores it switched on and without its `enerRech_` entry among the manual constraints (the value then follows the
 * team's current energy run); a job without one keeps the default (on).
 */
export function formFromJob(job: OptimizeJob, fallback: OptimizeForm): OptimizeForm {
  const targetId =
    job.mode === 'target' ? (job.targetId ?? fallback.targetId) : (job.prefilter?.targetId ?? fallback.targetId)
  const choices = [...job.setFilters]
  for (const c of fallback.setChoices) if (!choices.some((x) => sameSetCombo(x, c))) choices.push(c)
  const energy = job.energy
  const fromRotation = energy ? job.constraints.findIndex((c) => c.stat === 'enerRech_' && c.min === energy.min) : -1
  return {
    mode: job.mode,
    prefilter: job.prefilter?.enabled ?? fallback.prefilter,
    prefilterSize: job.prefilter?.size ?? fallback.prefilterSize,
    simGoal: job.simGoal,
    targetId,
    constraints: job.constraints.filter((_, i) => i !== fromRotation),
    setFilters: [...job.setFilters],
    setChoices: choices,
    mainStats: {
      sands: [...job.mainStats.sands],
      goblet: [...job.mainStats.goblet],
      circlet: [...job.mainStats.circlet],
    },
    useOthersArtifacts: job.options.useOthersArtifacts,
    excludeLocked: job.options.excludeLocked,
    includeWorkshop: job.options.includeWorkshop,
    itersPerCandidate: job.options.itersPerCandidate,
    resultCount: job.options.resultCount ?? fallback.resultCount,
    energyConstraint: energy ? true : fallback.energyConstraint,
  }
}

/**
 * The job to save and run. `energy`: the character's requirement from the team's energy run (at the chosen
 * percentile); when the form uses it (energyConstraintState 'on') the job gets `{ stat: 'enerRech_', min }` among its
 * constraints and `energy` saying where it came from.
 */
export function jobInput(
  form: OptimizeForm,
  teamId: string,
  charKey: CharacterKey,
  settings: Settings,
  energy?: OptimizeJobEnergy | undefined,
): OptimizeJobInput {
  const sim = form.mode === 'simulation'
  const rotation = energy && energyConstraintState(form, energy) === 'on' ? energy : undefined
  return {
    teamId,
    targetCharacter: charKey,
    mode: form.mode,
    prefilter: sim ? { enabled: form.prefilter, size: form.prefilterSize, targetId: form.targetId } : null,
    ...(sim ? {} : { targetId: form.targetId }),
    simGoal: form.simGoal,
    constraints: rotation ? [...form.constraints, { stat: 'enerRech_', min: rotation.min }] : form.constraints,
    ...(rotation ? { energy: { ...rotation } } : {}),
    setFilters: form.setFilters,
    mainStats: form.mainStats,
    options: {
      useOthersArtifacts: form.useOthersArtifacts,
      excludeLocked: form.excludeLocked,
      includeWorkshop: form.includeWorkshop,
      itersPerCandidate: form.itersPerCandidate,
      successiveHalving: settings.optimizer.successiveHalving,
      resultCount: form.resultCount,
    },
    status: 'idle',
    progress: { phase: 'Queued', done: 0, total: 0 },
    results: [],
  }
}

/** Sets with at least one piece in the inventory, most pieces first (for the set picker). */
export function inventorySets(inv: Inventory): { set: ArtifactSetKey; count: number }[] {
  const counts = new Map<ArtifactSetKey, number>()
  for (const a of inv.artifacts()) counts.set(a.setKey, (counts.get(a.setKey) ?? 0) + 1)
  return [...counts.entries()].map(([set, count]) => ({ set, count })).sort((a, b) => b.count - a.count)
}
