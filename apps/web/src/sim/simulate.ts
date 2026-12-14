// Team simulation: team → config (config-gen) → validate → run (sim-runtime) → summary
// (results) → saveRun. State is kept per team outside React so a run started on the Teams screen
// still shows its progress on the team page.
import { buildTeamConfig, teamFingerprint } from '@osim/config-gen'
import type { Build, MemberKey, RunSummary, Script, Team, WorkshopItem } from '@osim/core'
import { getInventory } from '@osim/inventory'
import { summarizeResult } from '@osim/results'
import {
  configureEngine,
  EngineError,
  engineVersion,
  getEngine,
  isAbortError,
  iterationSeed,
  loadEngineInfo,
} from '@osim/sim-runtime'
import { getSettings, getStorage } from '@osim/storage'
import { saveRun } from '../data'
import type { SimulateOptions, TeamSimState } from './types'

type Listener = () => void

const IDLE: TeamSimState = { phase: 'idle' }
const states = new Map<string, TeamSimState>()
const listeners = new Set<Listener>()
const pending = new Map<string, { promise: Promise<string | undefined>; abort: AbortController }>()

function set(teamId: string, state: TeamSimState) {
  states.set(teamId, state)
  for (const l of listeners) l()
}

export function subscribeSimulations(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function simulationState(teamId: string | undefined): TeamSimState {
  return (teamId && states.get(teamId)) || IDLE
}

export function isSimulating(teamId: string): boolean {
  return pending.has(teamId)
}

/** Stops the team's run (queued or running). */
export function cancelTeamSimulation(teamId: string): void {
  pending.get(teamId)?.abort.abort()
}

/**
 * Simulates the team with its current script version and saves a manual run. Resolves to the
 * run id, or undefined when it failed or was cancelled (the state says why).
 */
export function simulateTeam(teamId: string, opts: SimulateOptions = {}): Promise<string | undefined> {
  const running = pending.get(teamId)
  if (running) return running.promise
  const abort = new AbortController()
  const promise = run(teamId, opts, abort.signal).finally(() => pending.delete(teamId))
  pending.set(teamId, { promise, abort })
  return promise
}

/** Inputs a run reads from storage. */
async function loadInputs(
  teamId: string,
): Promise<{ team: Team; script: Script; workshop: WorkshopItem[]; builds: Build[] }> {
  const st = getStorage()
  const team = await st.teams.get(teamId)
  if (!team) throw new Error('The team no longer exists')
  const script = await st.scripts.get(team.scriptId)
  if (!script || script.versions.length === 0) throw new Error('The team has no script')
  const workshop = await st.workshop.list()
  const needsBuilds = Object.values(team.loadouts).some((l) => l?.kind === 'saved')
  const builds = needsBuilds ? await st.builds.list() : []
  return { team, script, workshop, builds }
}

/** Fills `member` of each character summary from the config's member → gcsim key map. */
export function attachMembers(summary: RunSummary, gcsimKeys: Partial<Record<MemberKey, string>>): RunSummary {
  const byKey = new Map<string, MemberKey>()
  for (const [m, k] of Object.entries(gcsimKeys) as [MemberKey, string][]) byKey.set(k, m)
  return {
    ...summary,
    characters: summary.characters.map((c) => {
      const member = c.member ?? byKey.get(c.key)
      return member ? { ...c, member } : c
    }),
  }
}

async function run(teamId: string, opts: SimulateOptions, signal: AbortSignal): Promise<string | undefined> {
  const startedAt = Date.now()
  set(teamId, { phase: 'preparing', startedAt })
  try {
    const settings = await getSettings()
    configureEngine({ workers: settings.engine.workers })
    const engine = getEngine()
    await engine.ready() // also loads version.json (engineHasOsim / engineVersion)
    const info = await loadEngineInfo()
    const { team, script, workshop, builds } = await loadInputs(teamId)
    if (team.members.length === 0) throw new Error('The team has no members')
    const version = script.versions[script.versions.length - 1]
    if (!version) throw new Error('The team has no script')
    if (!version.rotation.trim()) throw new Error('The script has no rotation yet')
    const inventory = getInventory()
    const engineHasOsim = info.osim !== null
    const cfg = buildTeamConfig({ team, version, inventory, workshop, builds, engineHasOsim, engineOsim: info.osim })
    if (cfg.unsupported.length > 0) {
      set(teamId, {
        phase: 'error',
        startedAt,
        error: 'Some members cannot be simulated',
        unsupported: cfg.unsupported,
      })
      return undefined
    }
    const fingerprint = teamFingerprint({ team, version, inventory, workshop, builds, engineVersion: info.hash })
    const customContent = cfg.customContent
    const check = await engine.validate(cfg.text, { customContent })
    if (!check.ok) {
      set(teamId, { phase: 'error', startedAt, error: 'The config has errors', issues: check.issues })
      return undefined
    }
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError')

    // the engine runs the config's effective iteration count (the script's own `options` line wins)
    const total = opts.iterations ?? cfg.effectiveOptions?.iterations ?? version.options.iterations
    set(teamId, { phase: 'running', startedAt, progress: { done: 0, total } })
    const out = await engine.run(cfg.text, {
      customContent,
      ...(opts.iterations !== undefined ? { iterations: opts.iterations } : {}),
      priority: 'manual',
      signal,
      onProgress: (p) => set(teamId, { phase: 'running', startedAt, progress: p }),
    })

    set(teamId, { phase: 'saving', startedAt, progress: { done: out.iterations, total: out.iterations } })
    const summary = attachMembers(
      summarizeResult(out.result, { gcsimKeys: cfg.gcsimKeys as Record<string, string> }),
      cfg.gcsimKeys,
    )
    // one iteration with the event log for the rotation timeline / event log (first seed of the run)
    let sample: unknown
    try {
      sample = await engine.sample(cfg.text, iterationSeed(out.seed, 0), { customContent })
    } catch (e) {
      console.warn('Sample iteration failed', e)
    }
    const saved = await saveRun({
      run: {
        teamId,
        scriptVersion: version.n,
        fingerprint,
        engine: { version: info.hash || engineVersion() },
        config: cfg.text,
        summary,
        seed: out.seed,
        iterations: out.iterations,
        createdAt: Date.now(),
        origin: 'manual',
      },
      result: out.result,
      ...(sample !== undefined ? { sample } : {}),
    })
    set(teamId, {
      phase: 'done',
      startedAt,
      runId: saved.id,
      progress: { done: out.iterations, total: out.iterations },
    })
    return saved.id
  } catch (e) {
    if (isAbortError(e)) {
      set(teamId, { phase: 'cancelled', startedAt })
      return undefined
    }
    if (e instanceof EngineError) {
      set(teamId, { phase: 'error', startedAt, error: e.message, issues: e.issues })
      return undefined
    }
    console.error('Simulation failed', e)
    set(teamId, { phase: 'error', startedAt, error: e instanceof Error ? e.message : String(e) })
    return undefined
  }
}
