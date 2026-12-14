// "Energy Recharge for this rotation": the team's energy run (SimEngine.energy, osim ≥ ENERGY_NEEDED_MIN_OSIM) —
// team → config of the latest script version (config-gen, as the Optimize screen's runs build it) → engine → the
// EnergyNeeds record (per team, replaced by every calculation). Runs live in module scope like optimize jobs
// (jobRunner.ts), so one keeps going when the user leaves the screen.
import { buildTeamConfig, type StaleNames, staleReasons, staleSummary, teamFingerprint } from '@osim/config-gen'
import {
  type Build,
  ENERGY_NEEDED_MIN_OSIM,
  type EnergyNeeds,
  type InputFingerprint,
  osimVersionAtLeast,
  type Script,
  type SimEngine,
  type Team,
  type ValidateIssue,
  type WorkshopItem,
} from '@osim/core'
import { getInventory, type Inventory } from '@osim/inventory'
import { ENERGY_RUN_ITERATIONS, memberFormulaEr } from '@osim/optimizer'
import { configureEngine, EngineError, getEngine, isAbortError, loadEngineInfo, NO_ENERGY_RUN } from '@osim/sim-runtime'
import { getSettings, getStorage } from '@osim/storage'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { saveEnergyNeeds } from '../../../data'

const problemText = (osim: string | null | undefined) =>
  `Calculating the ER the rotation needs requires the optimized-sim engine extension ${ENERGY_NEEDED_MIN_OSIM} or newer (this engine: ${osim ? `extension ${osim}` : 'plain gcsim'}). Rebuild the engine with npm run build:wasm.`

/**
 * Why the engine cannot run the energy calculation; undefined when it can (`engine.energy` exists and version.json's
 * extension is ≥ ENERGY_NEEDED_MIN_OSIM, as @osim/sim-runtime engineHasEnergyRun() checks for the loaded info).
 */
export function energyEngineProblem(
  engine: Pick<SimEngine, 'energy'>,
  osim: string | null | undefined,
): string | undefined {
  if (typeof engine.energy === 'function' && osimVersionAtLeast(osim, ENERGY_NEEDED_MIN_OSIM)) return undefined
  return problemText(osim)
}

/** A failure with a message for the user (and the config issues, when the engine named lines). */
export class EnergyRunError extends Error {
  readonly issues: ValidateIssue[]
  constructor(message: string, issues: ValidateIssue[] = []) {
    super(message)
    this.name = 'EnergyRunError'
    this.issues = issues
  }
}

export interface EnergyRunInputs {
  team: Team
  script: Script | undefined
  workshop: WorkshopItem[]
  builds: Build[]
}

export interface EnergyRunDeps {
  engine: SimEngine
  /** /engine/version.json: hash (engine version of the fingerprint) and the extension version */
  info: { hash: string; osim: string | null }
  inventory: Inventory
  load: (teamId: string) => Promise<EnergyRunInputs>
  save: (record: EnergyNeeds) => Promise<unknown>
  now?: () => number
}

const issueText = (i: ValidateIssue) => (i.line ? `line ${i.line}: ${i.message}` : i.message)

/**
 * Runs the energy calculation of a team and stores the record. Throws EnergyRunError (engine without it, no script,
 * members that cannot be simulated, config errors), the engine's own errors, or an AbortError when cancelled.
 */
export async function calculateEnergyNeeds(
  teamId: string,
  deps: EnergyRunDeps,
  opts: { signal?: AbortSignal; onProgress?: (p: { done: number; total: number }) => void } = {},
): Promise<EnergyNeeds> {
  const { engine, info, inventory } = deps
  const problem = energyEngineProblem(engine, info.osim)
  if (problem) throw new EnergyRunError(problem)
  const { team, script, workshop, builds } = await deps.load(teamId)
  if (!team.members.length) throw new EnergyRunError('The team has no members.')
  const version = script?.versions.at(-1)
  if (!version?.rotation.trim())
    throw new EnergyRunError('The team has no script yet: write its rotation on the Script tab first.')
  // the same config the team's runs use (the Optimize screen's onRun / simulateSideBySide)
  const cfg = buildTeamConfig({
    team,
    version,
    inventory,
    workshop,
    builds,
    engineHasOsim: info.osim !== null,
    engineOsim: info.osim,
  })
  if (cfg.unsupported.length)
    throw new EnergyRunError(`Some members cannot be simulated: ${cfg.unsupported.map((u) => u.reason).join(' ')}`)
  await engine.ready()
  const check = await engine.validate(cfg.text, { customContent: cfg.customContent })
  if (!check.ok)
    throw new EnergyRunError(
      `The team's config has errors (${check.issues.slice(0, 2).map(issueText).join('; ')}). A run on the Script tab shows them in place.`,
      check.issues,
    )
  if (opts.signal?.aborted) throw new DOMException('cancelled', 'AbortError')
  // formula ER of the inventory builds now, the base the requirement is measured from (@osim/optimizer memberEnergy)
  const formula = memberFormulaEr({ inventory, team, builds, workshop, rotation: version.rotation })
  const fingerprint = teamFingerprint({ team, version, inventory, workshop, builds, engineVersion: info.hash })
  const includeFirstBurst = cfg.effectiveOptions?.startEnergy === 'empty'
  const energy = engine.energy?.bind(engine)
  if (!energy) throw new EnergyRunError(problemText(info.osim))
  const out = await energy(cfg.text, {
    customContent: cfg.customContent,
    iterations: ENERGY_RUN_ITERATIONS,
    includeFirstBurst,
    priority: 'manual',
    ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
    ...(opts.signal ? { signal: opts.signal } : {}),
  }).catch((e: unknown) => {
    // the worker's engine build has no energy run although version.json says otherwise (a stale build)
    if (e instanceof Error && e.message === NO_ENERGY_RUN) throw new EnergyRunError(problemText(info.osim))
    throw e
  })
  const record: EnergyNeeds = {
    teamId: team.id,
    scriptVersion: version.n,
    fingerprint,
    engine: { version: info.hash || engine.version(), osim: info.osim },
    seed: out.seed,
    iterations: out.iterations,
    includeFirstBurst,
    createdAt: (deps.now ?? Date.now)(),
    wallMs: out.wallMs,
    gcsimKeys: { ...cfg.gcsimKeys },
    ...formula,
    characters: out.characters,
  }
  await deps.save(record)
  return record
}

/**
 * What changed since the energy run ("Script changed (v3 → v4)", "Keqing's artifact (sands) changed"), the same way a
 * run goes out of date (its input fingerprint, staleReasons), plus a newer script version; undefined = up to date.
 */
export function energyStaleness(
  record: Pick<EnergyNeeds, 'fingerprint' | 'scriptVersion'>,
  current: InputFingerprint,
  currentScriptVersion: number | undefined,
  names: Omit<StaleNames, 'currentScriptVersion'> = {},
): string | undefined {
  const reasons = staleReasons(record, current, {
    ...names,
    ...(currentScriptVersion !== undefined ? { currentScriptVersion } : {}),
  })
  if (reasons.length) return staleSummary(reasons)
  if (currentScriptVersion !== undefined && currentScriptVersion !== record.scriptVersion)
    return `Script changed (v${record.scriptVersion} → v${currentScriptVersion})`
  return undefined
}

// ---------- module-scope runner ----------

export type EnergyRunPhase = 'idle' | 'running' | 'done' | 'error' | 'cancelled'

export interface EnergyRunState {
  phase: EnergyRunPhase
  progress?: { done: number; total: number }
  error?: string
  issues?: ValidateIssue[]
}

const IDLE: EnergyRunState = { phase: 'idle' }
const states = new Map<string, EnergyRunState>()
const aborts = new Map<string, AbortController>()
const listeners = new Set<() => void>()

function set(teamId: string, s: EnergyRunState) {
  states.set(teamId, s)
  for (const l of listeners) l()
}
function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

async function loadInputs(teamId: string): Promise<EnergyRunInputs> {
  const st = getStorage()
  const team = await st.teams.get(teamId)
  if (!team) throw new EnergyRunError('The team no longer exists.')
  const [script, workshop, builds] = await Promise.all([
    st.scripts.get(team.scriptId),
    st.workshop.list(),
    st.builds.list(),
  ])
  return { team, script, workshop, builds }
}

/** Starts the team's energy run (no-op while one runs). Resolves to the record, or undefined on error / cancel. */
export async function startEnergyRun(teamId: string): Promise<EnergyNeeds | undefined> {
  if (aborts.has(teamId)) return undefined
  const abort = new AbortController()
  aborts.set(teamId, abort)
  set(teamId, { phase: 'running', progress: { done: 0, total: ENERGY_RUN_ITERATIONS } })
  try {
    const settings = await getSettings()
    configureEngine({ workers: settings.engine.workers })
    const info = await loadEngineInfo()
    const record = await calculateEnergyNeeds(
      teamId,
      { engine: getEngine(), info, inventory: getInventory(), load: loadInputs, save: saveEnergyNeeds },
      { signal: abort.signal, onProgress: (p) => set(teamId, { phase: 'running', progress: p }) },
    )
    set(teamId, { phase: 'done' })
    return record
  } catch (e) {
    if (isAbortError(e) || abort.signal.aborted) set(teamId, { phase: 'cancelled' })
    else if (e instanceof EnergyRunError || e instanceof EngineError)
      set(teamId, { phase: 'error', error: e.message, issues: e.issues })
    else {
      console.error('Energy run failed', e)
      set(teamId, { phase: 'error', error: `The engine failed: ${e instanceof Error ? e.message : String(e)}` })
    }
    return undefined
  } finally {
    aborts.delete(teamId)
  }
}

export function cancelEnergyRun(teamId: string): void {
  aborts.get(teamId)?.abort()
}

/** The team's energy run state (running / progress / last error) + start / cancel. */
export function useEnergyRun(teamId: string | undefined): EnergyRunState & {
  running: boolean
  start: () => void
  cancel: () => void
} {
  const state = useSyncExternalStore(subscribe, () => (teamId && states.get(teamId)) || IDLE)
  const start = useCallback(() => {
    if (teamId) void startEnergyRun(teamId)
  }, [teamId])
  const cancel = useCallback(() => {
    if (teamId) cancelEnergyRun(teamId)
  }, [teamId])
  return useMemo(() => ({ ...state, running: state.phase === 'running', start, cancel }), [state, start, cancel])
}
