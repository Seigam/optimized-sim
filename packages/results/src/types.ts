// TypeScript view of the gcsim SimulationResult (schema 4.x) fields this app reads.
// Source of truth: engine/protos/model/result.proto + sim.proto + sample.proto.
//
// proto3 JSON drops default values (0, "", false, empty maps/lists), so almost every
// field is optional here and the readers in this package fill in the defaults.

export interface DescriptiveStats {
  min?: number
  max?: number
  mean?: number
  sd?: number
}

export interface OverviewStats extends DescriptiveStats {
  q1?: number
  q2?: number
  q3?: number
  /** Iteration counts per bin; bins span [min, max] evenly (gcsim agg.ToOverviewStats). */
  histogram?: number[]
}

export interface SourceStats {
  sources?: Record<string, DescriptiveStats>
}

export interface FailedActions {
  /** Seconds per iteration the character waited for burst energy. */
  insufficient_energy?: DescriptiveStats
  /** Seconds per iteration waiting for stamina (charged attacks, dashes). */
  insufficient_stamina?: DescriptiveStats
  /** Seconds per iteration waiting for the swap cooldown. */
  swap_cd?: DescriptiveStats
  skill_cd?: DescriptiveStats
  dash_cd?: DescriptiveStats
  burst_cd?: DescriptiveStats
}

export type FailureReason = keyof FailedActions

export interface Warnings {
  target_overlap?: boolean
  insufficient_energy?: boolean
  insufficient_stamina?: boolean
  swap_cd?: boolean
  skill_cd?: boolean
  dash_cd?: boolean
  burst_cd?: boolean
}

export interface BucketStats {
  /** frames per bucket (30 = half a second) */
  bucket_size?: number
  buckets?: DescriptiveStats[]
}

export interface EndStats {
  ending_energy?: DescriptiveStats
}

export interface SimulationStatistics {
  min_seed?: string
  max_seed?: string
  p25_seed?: string
  p50_seed?: string
  p75_seed?: string
  iterations?: number
  /** seconds */
  duration?: OverviewStats
  dps?: OverviewStats
  /** reactions per second */
  rps?: OverviewStats
  /** energy per second */
  eps?: OverviewStats
  hps?: OverviewStats
  shp?: OverviewStats
  total_damage?: DescriptiveStats
  warnings?: Warnings
  /** per character, team order */
  failed_actions?: FailedActions[]
  element_dps?: Record<string, DescriptiveStats>
  target_dps?: Record<string, DescriptiveStats>
  /** per character, team order */
  character_dps?: DescriptiveStats[]
  dps_by_element?: { elements?: Record<string, DescriptiveStats> }[]
  dps_by_target?: { targets?: Record<string, DescriptiveStats> }[]
  source_dps?: SourceStats[]
  source_damage_instances?: SourceStats[]
  /** team damage per bucket (not per second) */
  damage_buckets?: BucketStats
  cumu_damage_contrib?: { bucket_size?: number; characters?: { buckets?: DescriptiveStats[] }[] }
  field_time?: DescriptiveStats[]
  /** per character: energy received per iteration by source */
  total_source_energy?: SourceStats[]
  /** per character: reactions triggered per iteration */
  source_reactions?: SourceStats[]
  /** per character: actions executed per iteration */
  character_actions?: SourceStats[]
  /** per target: aura uptime % per element */
  target_aura_uptime?: SourceStats[]
  end_stats?: EndStats[]
}

export interface ResultWeapon {
  name?: string
  refine?: number
  level?: number
  max_level?: number
}

export interface ResultCharacter {
  /** canonical gcsim key ("raidenshogun", "osimcustom1") */
  name: string
  element?: string
  level?: number
  max_level?: number
  cons?: number
  weapon?: ResultWeapon
  talents?: { attack?: number; skill?: number; burst?: number }
  sets?: Record<string, number>
  stats?: number[]
  snapshot?: number[]
}

export interface ResultEnemy {
  level?: number
  hp?: number
  resist?: Record<string, number>
  position?: { x?: number; y?: number; r?: number }
  particle_drop_threshold?: number
  particle_drop_count?: number
  particle_element?: string
  name?: string
  modified?: boolean
}

export interface SimulationResult {
  schema_version?: { major?: string; minor?: string }
  sim_version?: string
  modified?: boolean
  build_date?: string
  sample_seed?: string
  config_file?: string
  simulator_settings?: {
    duration?: number
    damage_mode?: boolean
    enable_hitlag?: boolean
    def_halt?: boolean
    number_of_workers?: number
    iterations?: number
    delays?: Partial<Record<'skill' | 'burst' | 'attack' | 'charge' | 'aim' | 'dash' | 'jump' | 'swap', number>>
    ignore_burst_energy?: boolean
  }
  energy_settings?: { active?: boolean; once?: boolean; start?: number; end?: number; amount?: number }
  initial_character?: string
  character_details?: ResultCharacter[]
  target_details?: ResultEnemy[]
  player_position?: { x?: number; y?: number; r?: number }
  incomplete_characters?: string[]
  statistics?: SimulationStatistics
  key_type?: string
}

// ---------------------------------------------------------------------------
// Sample (one iteration with the event log): engine/protos/model/sample.proto
// ---------------------------------------------------------------------------

/** One gcsim log line (pkg/core/glog LogEvent). */
export interface SampleLogLine {
  /** "damage", "action", "energy", "status", "element", "user" … */
  event: string
  frame: number
  ended?: number
  /** -1 when not from a character */
  char_index: number
  msg: string
  logs?: Record<string, unknown>
  ordering?: Record<string, number>
}

export interface SimulationSample {
  build_date?: string
  sim_version?: string
  config?: string
  initial_character?: string
  character_details?: ResultCharacter[]
  target_details?: ResultEnemy[]
  seed?: string
  /** an array of log lines; older samples store it as a JSON string */
  logs?: SampleLogLine[] | string
}
