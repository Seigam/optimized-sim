import type { ArtifactSetKey, ArtifactSlotKey, CharacterKey } from '@genshin-optimizer/gi/consts'
import type { EnergyCharacterSamples } from './engine'
import type { InputFingerprint } from './run'
import type { MemberKey } from './team'

export interface StatConstraint {
  /** GO stat key, e.g. "enerRech_", "critRate_" */
  stat: string
  /** percent stats as GO percent numbers (200 = 200%) */
  min: number
}

/** "Emblem 4", "Emblem 2 + Noblesse 2", "rainbow" … */
export type SetCombo =
  | { kind: 'four'; set: ArtifactSetKey }
  | { kind: 'twoTwo'; a: ArtifactSetKey; b: ArtifactSetKey }
  | { kind: 'two'; set: ArtifactSetKey }
  | { kind: 'rainbow' }

export interface OptimizeOptions {
  useOthersArtifacts: boolean
  excludeLocked: boolean
  includeWorkshop: boolean
  itersPerCandidate: number
  /** simulation: successive halving (100 → 300 → 1000 for 300 per candidate); default true */
  successiveHalving?: boolean
  /** target mode: how many builds to keep (default 20) */
  resultCount?: number
  /** pool: lowest artifact level considered (default 0) */
  minLevel?: number
}

/** Mean ± sd of a simulated DPS figure. */
export interface SimStat {
  mean: number
  sd: number
}

export interface OptimizeCandidate {
  /** GO artifact IDs per slot */
  artifactIds: Record<ArtifactSlotKey, string>
  weaponId: string
  targetValue?: number
  targetRank?: number
  sim?: {
    /** the simulation goal (team or character DPS), pooled over all rounds */
    mean: number
    sd: number
    iterations: number
    /** team DPS and the optimized character's DPS (both kept for display) */
    team?: SimStat
    character?: SimStat
    /** last successive-halving round this candidate ran in (0-based) */
    round?: number
    /** mean DPS of every team member (member key, or gcsim key when unknown), for "her DPS drops 4.1%" notes */
    members?: Record<string, number>
    /** mean seconds the character's actions waited for energy per iteration (gcsim failed_actions) */
    energyWaitS?: number
  }
  simRank?: number
  /** stat totals for display (GO stat keys) */
  stats: Record<string, number>
}

export interface OptimizeJob {
  id: string
  teamId: string
  targetCharacter: CharacterKey
  mode: 'target' | 'simulation'
  prefilter: { enabled: boolean; size: number; targetId: string } | null
  /** target used in 'target' mode: formula catalog key or `workshop:<id>` */
  targetId?: string
  simGoal: 'team_dps' | 'character_dps'
  constraints: StatConstraint[]
  setFilters: SetCombo[]
  mainStats: { sands: string[]; goblet: string[]; circlet: string[] }
  options: OptimizeOptions
  status: 'idle' | 'running' | 'done' | 'cancelled' | 'error'
  progress: { phase: string; done: number; total: number }
  results: OptimizeCandidate[]
  createdAt: number
  error?: string
  /** the character's build when the job ran, scored the same way (for "vs. current") */
  current?: OptimizeCandidate
  /** combinations in the pool after the set filter, candidates sent to simulation, wall time */
  counts?: { combinations: number; candidates?: number; ms?: number }
  /** seed base of the simulation rounds (common random numbers) */
  seed?: string
  /** script version simulated */
  scriptVersion?: number
  /** human-readable notes (e.g. "The build ranked 1st by formula drops to 3rd in simulation …") */
  notes?: string[]
  /**
   * The ER constraint taken from the rotation (the team's EnergyNeeds): `constraints` then holds
   * `{ stat: 'enerRech_', min }` too. Absent in jobs without it (and in jobs from before the feature).
   */
  energy?: OptimizeJobEnergy
}

/** "ER from the rotation ≥ min" of an optimize job. */
export interface OptimizeJobEnergy {
  /** required ER, GO units (141 = 141%, base 100% included) */
  min: number
  /** percentile of the energy run's iterations it was read at (50, 80, 95, 100) */
  percentile: number
  /** EnergyNeeds.createdAt of the energy run it came from */
  computedAt: number
  /** script version of that energy run */
  scriptVersion?: number
}

/**
 * The ER a team's rotation needs, per member: the latest energy run of the team (SimEngine.energy, osim ≥
 * ENERGY_NEEDED_MIN_OSIM). Derived data, one per team (storage `energy_needs`, keyed by teamId), not in backups.
 * The percentile is a UI choice and is not stored.
 */
export interface EnergyNeeds {
  teamId: string
  /** script version the energy run used */
  scriptVersion: number
  /** what the run depended on (as Run.fingerprint; compare with staleReasons for "out of date") */
  fingerprint: InputFingerprint
  engine: { version: string; osim: string | null }
  seed: string
  iterations: number
  /** each character's first burst counted (the version starts with empty energy) */
  includeFirstBurst: boolean
  createdAt: number
  wallMs?: number
  /** member → gcsim key in the config of the run (Workshop characters: osimcustom<n> or their engine key) */
  gcsimKeys: Partial<Record<MemberKey, string>>
  /**
   * Formula final ER (GO units) of the inventory members whose build the run used, when the run was made: the base
   * the required ER is measured from (@osim/optimizer energy.ts). Without the team's Workshop buffs …
   */
  formulaEr: Partial<Record<MemberKey, number>>
  /** … and with them (only when the team has Workshop buffs) */
  formulaErWorkshop?: Partial<Record<MemberKey, number>>
  /** the engine's samples, in the config's character order */
  characters: EnergyCharacterSamples[]
}
