// The Energy Recharge a team's rotation needs (docs/analysis/05-optimizer.md §7), from an energy run
// (SimEngine.energy: gcsim's substat-optimizer ER calculation per iteration, burst energy ignored):
// percentiles over the iterations, per team member, and the required ER the optimizer uses as a constraint.
// Pure, except memberFormulaEr (formula reads at the time of the run).
import { isCharacterKey } from '@genshin-optimizer/gi/consts'
import { allStats } from '@genshin-optimizer/gi/stats'
import { scriptSetupOf } from '@osim/config-gen'
import type {
  Build,
  EnergyCharacterSamples,
  EnergyNeeds,
  MemberKey,
  OptimizeJobEnergy,
  Team,
  WorkshopItem,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { teamFormulaOptions, teamWorkshop } from './team'

/** Iterations of an energy run (gcsim's substat optimizer uses 350). */
export const ENERGY_RUN_ITERATIONS = 500

/** Percentile choices of the UI: the ER that covers this share of the iterations. */
export const ENERGY_PERCENTILES = [50, 80, 95, 100] as const
export type EnergyPercentile = (typeof ENERGY_PERCENTILES)[number]
/** gcsim's own choice (optimization/opt_energy.go: `percentile(AdditionalErNeeded, 0.8)`). */
export const DEFAULT_ENERGY_PERCENTILE: EnergyPercentile = 80

export function isEnergyPercentile(p: unknown): p is EnergyPercentile {
  return (ENERGY_PERCENTILES as readonly unknown[]).includes(p)
}

const LABEL: Record<EnergyPercentile, string> = {
  50: 'Median',
  80: '80% of iterations',
  95: '95% of iterations',
  100: 'Every iteration',
}

/** "Median", "80% of iterations", "95% of iterations", "Every iteration" (the percentile select). */
export function energyPercentileLabel(p: number): string {
  return isEnergyPercentile(p) ? LABEL[p] : `${p}% of iterations`
}

/** The same inside a sentence: "median", "80% of iterations", "every iteration". */
export function energyPercentilePhrase(p: number): string {
  if (p === 50) return 'median'
  if (p >= 100) return 'every iteration'
  return `${p}% of iterations`
}

/**
 * The average 5★ Energy Recharge substat roll in GO units (%): the mean of GO's four roll tiers
 * (allStats.art.sub[5].enerRech_ = 4.53 / 5.18 / 5.83 / 6.48 %) = 5.505 %, the value gcsim's substat optimizer uses
 * too (optimization/substats.go: 0.0551).
 */
export const ER_SUBSTAT_ROLL: number = (() => {
  const tiers = (allStats.art.sub[5] as Record<string, readonly number[] | undefined>)['enerRech_'] ?? []
  // 5.505 = the same mean, should GO's table ever be unreachable
  return tiers.length ? (tiers.reduce((a, b) => a + b, 0) / tiers.length) * 100 : 5.505
})()

/**
 * The value at percentile `p` (50 … 100) of per-iteration values, read like gcsim's optimizer does (sorted ascending,
 * index floor(n × p / 100), the last one for 100). `null` entries (a burst no ER can reach) sort above every number,
 * so a percentile that lands on one is `null` (not reachable). undefined without iterations.
 */
export function energyPercentile(values: readonly (number | null)[], p: number): number | null | undefined {
  const n = values.length
  if (!n) return undefined
  const nums = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b)
  const index = Math.min(n - 1, Math.max(0, Math.floor((n * p) / 100)))
  return index < nums.length ? (nums[index] ?? null) : null
}

/** Median of numbers (mean of the two middle ones for an even count); undefined for none. */
function median(xs: readonly number[]): number | undefined {
  if (!xs.length) return undefined
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2
}

/**
 * The ER a character had in the run (fraction): the median over the iterations with a counted, reachable burst of
 * erNeeded − additional — the ER its particles arrived with in its worst window (= its ER when that is constant). Unlike
 * the samples' `er` (read before the script runs) it includes what the config adds with `osim_buff` lines (Workshop beta
 * set bonuses, beta weapon passives, Workshop buffs). undefined when no iteration has one.
 */
export function engineEffectiveEr(samples: EnergyCharacterSamples): number | undefined {
  const had: number[] = []
  samples.erNeeded.forEach((needed, i) => {
    const additional = samples.additional[i]
    if ((samples.bursts[i] ?? 0) > 0 && needed !== null && additional !== null && additional !== undefined)
      had.push(needed - additional)
  })
  return median(had.filter(Number.isFinite))
}

/** No burst counted in any iteration (e.g. the rotation waits for full energy, which never comes in this mode). */
export function noBurstsCounted(samples: EnergyCharacterSamples): boolean {
  return samples.bursts.length > 0 && samples.bursts.every((b) => b === 0)
}

/** Share (0–1) of iterations with a burst no ER can reach (null entries). */
export function unreachableShare(values: readonly (number | null)[]): number {
  if (!values.length) return 0
  return values.filter((v) => v === null || !Number.isFinite(v)).length / values.length
}

/** The engine samples of a member: the run's member → gcsim key map, then the character with that key. */
export function memberSamples(
  record: Pick<EnergyNeeds, 'gcsimKeys' | 'characters'>,
  member: MemberKey,
): EnergyCharacterSamples | undefined {
  const key = record.gcsimKeys[member]
  return key ? record.characters.find((c) => c.key === key) : undefined
}

export interface MemberEnergy {
  member: MemberKey
  gcsimKey: string | undefined
  /** the member's samples; undefined when the run has none (added to the team since, or not simulated) */
  samples: EnergyCharacterSamples | undefined
  /**
   * How the requirement is measured. 'formula': an inventory member whose build the run used — from its formula final
   * ER when the run was made (the optimizer's units). 'engine': the engine's absolute ER needed — Workshop characters
   * (osimcustom<n>, engine-bound ones like Pingmo), builds written by the script, members with no inventory build.
   */
  basis: 'formula' | 'engine'
  /** 'formula': the formula ER at the run the requirement is measured from (GO units); 'engine': undefined */
  erBase: number | undefined
  /**
   * The ER to compare with (GO units). 'formula': ER now, the current build's formula ER. 'engine': the ER in the run
   * (engineEffectiveEr — never the samples' `er`, which misses the config's osim_buff lines)
   */
  erNow: number | undefined
  /**
   * required ER at the percentile (GO units, ≥ 100); null = not reachable by ER at this percentile; undefined = no
   * samples, or no burst counted in any iteration (`noBursts`)
   */
  required: number | null | undefined
  /** no burst counted in any iteration: nothing to measure (does the rotation wait for full energy?) */
  noBursts: boolean
  /** ER needed as the engine measures it (absolute, with the ER buffs active when particles arrived), GO units */
  erNeeded: number | null | undefined
  /** erNow − required (GO units; negative = short) */
  margin: number | undefined
  /** margin in average 5★ ER substat rolls (ER_SUBSTAT_ROLL) */
  rolls: number | undefined
  /** share of iterations (0–1) with a burst no ER can reach */
  unreachable: number
  /** mean bursts counted per iteration */
  bursts: number
  /** burst energy cost */
  energyMax: number | undefined
}

export interface MemberEnergyArgs {
  record: EnergyNeeds
  member: MemberKey
  percentile: number
  /** the member's current formula final ER (GO units); only used for 'formula' members */
  erNow?: number | undefined
  /** read the formula base with the team's Workshop buffs (the optimizer's "Include experiment content") */
  includeWorkshop?: boolean | undefined
}

/**
 * One member's ER need at a percentile.
 *
 * - Inventory members whose build the run used ('formula'): required = the build's **formula** final ER when the run
 *   was made (EnergyNeeds.formulaEr) + `additional` at the percentile × 100, never below 100. `additional` is how much
 *   ER the character lacked (negative: had to spare) relative to the ER its particles arrived with, a difference that
 *   can be added to any measure of the same build's ER. The optimizer checks candidates with the formula, so measuring
 *   the requirement in formula ER keeps it consistent: what the formula and the engine count differently (buffs the
 *   formula assumes, temporary ER buffs the engine saw at particle time; set / weapon overrides are formula buffs too)
 *   cancels out. The base is frozen at the run, so a build changed since does not move the requirement (only "ER now"
 *   and the margin follow the build).
 * - Workshop characters, builds written by the script and members without an inventory build ('engine'): the formula
 *   does not see them, so required = `erNeeded` at the percentile × 100 (absolute, the effective ER in the fight),
 *   compared with the ER in the run (engineEffectiveEr). The samples' `er` is not used: it is read before the script
 *   runs and misses what `osim_buff` lines add (e.g. a beta set's +20% ER), which the particles did arrive with.
 *
 * No burst counted in any iteration (a rotation that waits for full energy never bursts in this mode): no requirement.
 */
export function memberEnergy({
  record,
  member,
  percentile,
  erNow,
  includeWorkshop = false,
}: MemberEnergyArgs): MemberEnergy {
  const samples = memberSamples(record, member)
  const formulaBase = (includeWorkshop ? record.formulaErWorkshop?.[member] : undefined) ?? record.formulaEr[member]
  const basis: MemberEnergy['basis'] = formulaBase !== undefined ? 'formula' : 'engine'
  const noBursts = samples ? noBurstsCounted(samples) : false
  const inRun = samples && basis === 'engine' ? engineEffectiveEr(samples) : undefined
  const now = basis === 'formula' ? erNow : inRun === undefined ? undefined : inRun * 100
  const additional = samples ? energyPercentile(samples.additional, percentile) : undefined
  const needed = samples ? energyPercentile(samples.erNeeded, percentile) : undefined
  let required: number | null | undefined
  if (!samples || noBursts) required = undefined
  else if (basis === 'formula') {
    if (additional === null) required = null
    else if (additional !== undefined && formulaBase !== undefined)
      required = Math.max(100, formulaBase + additional * 100)
  } else if (needed === null) required = null
  else if (needed !== undefined) required = Math.max(100, needed * 100)
  const margin = typeof required === 'number' && now !== undefined ? now - required : undefined
  const bursts = samples?.bursts.length ? samples.bursts.reduce((a, b) => a + b, 0) / samples.bursts.length : 0
  return {
    member,
    gcsimKey: record.gcsimKeys[member],
    samples,
    basis,
    erBase: basis === 'formula' ? formulaBase : undefined,
    erNow: now,
    required,
    noBursts,
    erNeeded: needed === null ? null : needed === undefined ? undefined : needed * 100,
    margin,
    rolls: margin === undefined ? undefined : margin / ER_SUBSTAT_ROLL,
    unreachable: samples ? unreachableShare(samples.additional) : 0,
    bursts,
    energyMax: samples?.energyMax,
  }
}

/**
 * The optimizer constraint of a member: ER ≥ the required ER (GO units, rounded up to 0.1). undefined when the run has
 * no samples of the member, counted no burst of it, or the requirement is not reachable by ER at this percentile.
 */
export function energyRequirement(args: MemberEnergyArgs): number | undefined {
  const r = memberEnergy(args).required
  return typeof r === 'number' ? roundUpTenth(r) : undefined
}

/** 141.23 → 141.3 (a constraint never asks for less than the requirement). */
export function roundUpTenth(x: number): number {
  return Math.ceil(x * 10 - 1e-9) / 10
}

const nf1 = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })

/** "ER ≥ 141% from the rotation (80% of iterations)" — the job note of an energy constraint. */
export function energyConstraintNote(e: Pick<OptimizeJobEnergy, 'min' | 'percentile'>): string {
  return `ER ≥ ${nf1.format(e.min)}% from the rotation (${energyPercentilePhrase(e.percentile)})`
}

export interface MemberFormulaErArgs {
  inventory: Inventory
  team: Team
  builds: readonly Build[]
  workshop: readonly WorkshopItem[]
  /** the rotation of the script version run (members whose build it writes are left out) */
  rotation: string
}

/**
 * Formula final ER (GO units) of the team's inventory members whose build the simulation uses — not written by the
 * script, owned — in their team (loadouts, enemy, set / weapon overrides): EnergyNeeds.formulaEr, and with the
 * team's Workshop buffs (EnergyNeeds.formulaErWorkshop) when it has any.
 */
export function memberFormulaEr({ inventory, team, builds, workshop, rotation }: MemberFormulaErArgs): {
  formulaEr: Partial<Record<MemberKey, number>>
  formulaErWorkshop?: Partial<Record<MemberKey, number>>
} {
  const fromScript = new Set(scriptSetupOf(team, rotation, undefined, workshop).members)
  const hasBuffs = teamWorkshop(team, workshop).buffs.length > 0
  const formulaEr: Partial<Record<MemberKey, number>> = {}
  const formulaErWorkshop: Partial<Record<MemberKey, number>> = {}
  for (const m of team.members) {
    if (!isCharacterKey(m) || fromScript.has(m) || !inventory.character(m)) continue
    const read = (includeWorkshop: boolean) =>
      inventory.formula.computeCharacterStats(
        m,
        teamFormulaOptions({ inventory, team, charKey: m, builds, workshop, includeWorkshop }),
      )['enerRech_']
    const er = read(false)
    if (er === undefined || !Number.isFinite(er)) continue
    formulaEr[m] = er
    if (hasBuffs) {
      const w = read(true)
      if (w !== undefined && Number.isFinite(w)) formulaErWorkshop[m] = w
    }
  }
  return hasBuffs ? { formulaEr, formulaErWorkshop } : { formulaEr }
}
