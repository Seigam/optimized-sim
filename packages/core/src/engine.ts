/**
 * Contract between the app and the simulation engine (gcsim compiled to WASM).
 * Implemented by @osim/sim-runtime; screens and the optimizer only use this.
 */

export interface ValidateIssue {
  line: number // 1-based, in the full config text
  column?: number
  message: string
}
export type ValidateResult = { ok: true } | { ok: false; issues: ValidateIssue[] }

/** JSON for the engine's registerCustomContent (engine/OSIM.md §5); null/undefined = no custom content. */
export type CustomContentJson = string | null

export interface RunOptions {
  customContent?: CustomContentJson
  /** overrides the iteration count in the config's options line */
  iterations?: number
  /** fixed seed for reproducibility / common random numbers in the optimizer */
  seed?: string
  priority?: 'manual' | 'optimizer'
  onProgress?: (p: RunProgress) => void
  signal?: AbortSignal
}

export interface RunProgress {
  done: number
  total: number
  /** running mean team DPS so far */
  dpsMean?: number
}

export interface RunOutput {
  /** full gcsim SimulationResult JSON (schema 4.x), kept as unknown here */
  result: unknown
  seed: string
  iterations: number
  wallMs: number
}

/** One talent multiplier table of an engine character (engine/OSIM.md §5.5 `talents.json`). */
export interface EngineTalentTable {
  /** the key for `corrections.tables` (e.g. "burstBase") */
  name: string
  group: 'attack' | 'skill' | 'burst' | 'other'
  /** game labels, one per 15-value row in row order ("" when unknown) */
  labels: string[]
  /** e.g. [15], [6, 2, 15] */
  shape: number[]
  /** built-in values, nested arrays (rows of 15 talent levels; fractions: 1.2 = 120%) */
  values: unknown
}

/** `/engine/talents.json`, built next to main.wasm (engine/OSIM.md §5.5). */
export interface TalentsManifest {
  version: 1
  /** = version.json hash */
  engine: string
  /**
   * gcsim key → tables; `betaKit` (osim ≥ 0.6.0) when the engine has an opt-in beta kit for the character (e.g. keqing:
   * `{ label: "GI 7.4 beta (v7.3.50)" }`), switched on by a character fix's `betaKit` (CharacterCorrection.betaKit)
   */
  characters: Record<string, { tables: EngineTalentTable[]; betaKit?: { label: string } }>
}

/** First optimized-sim extension version with character corrections (engine/OSIM.md §5.5). */
export const CORRECTIONS_MIN_OSIM = '0.2.0'

/** First optimized-sim extension version with beta weapons (reserved `osimweapon<type>` keys, engine/OSIM.md §5.6). */
export const BETA_WEAPONS_MIN_OSIM = '0.4.0'

/**
 * First optimized-sim extension version with team conditions in buffs (engine/OSIM.md §5.2): `{ region }` selectors,
 * `requires`, `stackKey`, `trigger.alsoOn` / `trigger.move` and `timing.refreshOn`.
 */
export const TEAM_CONDITIONS_MIN_OSIM = '0.5.0'

/**
 * First optimized-sim extension version with opt-in beta kits (engine/OSIM.md §5.5): a correction's `betaKit: true`
 * simulates the character with the engine's beta kit (talents.json `betaKit`), e.g. Keqing's GI 7.4 rework.
 */
export const BETA_KIT_MIN_OSIM = '0.6.0'

/**
 * First optimized-sim extension version with the effect extras of buffs / set and weapon groups (engine/OSIM.md §5.2):
 * the `energy` effect (flat energy per trigger), the `elemental_dmg_` effect (All Elemental DMG Bonus) and several moves
 * in a trigger's move filter (`move: [...]`).
 */
export const EFFECT_EXTRAS_MIN_OSIM = '0.6.0'

/**
 * First optimized-sim extension version with the energy run (engine/OSIM.md): `osimEnergySeeded`, gcsim's own ER
 * calculation (the substat optimizer's `optstats.OptimizerERStat`) per iteration, behind `SimEngine.energy`.
 */
export const ENERGY_NEEDED_MIN_OSIM = '0.7.0'

/** Options of `SimEngine.energy` (the ER needed by the rotation). */
export interface EnergyRunOptions {
  customContent?: CustomContentJson
  /** iterations to run (default 500) */
  iterations?: number
  /** fixed seed base (common random numbers); random when absent */
  seed?: string
  /**
   * Count each character's first burst. Use it when the characters start with no energy (ScriptOptions.startEnergy
   * 'empty'); gcsim's own ER calculation skips the first burst because characters start full.
   */
  includeFirstBurst?: boolean
  priority?: 'manual' | 'optimizer'
  onProgress?: (p: { done: number; total: number }) => void
  signal?: AbortSignal
}

/**
 * One character's energy over every iteration of an energy run. The run ignores burst energy (every burst in the
 * rotation goes off when the rotation asks for it) and, for each counted burst, takes the energy gained since the
 * previous burst: flat energy, and particle energy divided by the ER at the time (raw). ER needed for that burst =
 * max(1, (burst cost − flat) / raw), as in gcsim's substat optimizer. Fractions: 1.3 = 130%.
 */
export interface EnergyCharacterSamples {
  /** gcsim key as in the config / result (e.g. "keqing", "pingmo", "osimcustom1") */
  key: string
  /** burst energy cost */
  energyMax: number
  /**
   * the character's ER at the start of an iteration, after initialization (its build: base, weapon, artifacts, permanent
   * buffs). Read before the script runs, so what the config adds with `osim_buff` lines (Workshop beta set bonuses, beta
   * weapon passives, Workshop buffs) is NOT in it — `additional` does see those (the ER the particles arrived with)
   */
  er: number
  /**
   * per iteration: the highest ER needed over the counted bursts; 1 when the iteration has no counted burst; null when
   * a counted burst cannot be reached by any ER (no particle energy in its window and the flat energy falls short)
   */
  erNeeded: (number | null)[]
  /**
   * per iteration: the highest (ER needed − the ER the character had when its particles arrived, weighted by their raw
   * energy) over the counted bursts — how much ER the build lacks (negative = surplus); 1 − er when the iteration has
   * no counted burst; null like erNeeded
   */
  additional: (number | null)[]
  /** per iteration: bursts counted */
  bursts: number[]
}

export interface EnergyOutput {
  /** in the config's character order */
  characters: EnergyCharacterSamples[]
  seed: string
  iterations: number
  wallMs: number
}

/** Whether an extension version (version.json `osim`, e.g. "0.2.0") is at least `min`. null/'' → false. */
export function osimVersionAtLeast(version: string | null | undefined, min: string): boolean {
  if (!version) return false
  const parse = (v: string) =>
    v
      .split(/[.+-]/)
      .slice(0, 3)
      .map((p) => Number.parseInt(p, 10) || 0)
  const a = parse(version)
  const b = parse(min)
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d > 0
  }
  return true
}

export interface SimEngine {
  ready(): Promise<void>
  version(): string
  validate(config: string, opts?: { customContent?: CustomContentJson }): Promise<ValidateResult>
  run(config: string, opts?: RunOptions): Promise<RunOutput>
  /** one iteration with the event log (gcsim "sample") */
  sample(config: string, seed: string, opts?: { customContent?: CustomContentJson }): Promise<unknown>
  /**
   * The ER the rotation needs, per character (osim ≥ ENERGY_NEEDED_MIN_OSIM; absent on engines without it). Runs the
   * config with burst energy ignored; the result is not a damage run.
   */
  energy?(config: string, opts?: EnergyRunOptions): Promise<EnergyOutput>
}
