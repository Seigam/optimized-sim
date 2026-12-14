// Substat roll optimization runs (Optimize screen, "Substat rolls · <name>"): team → the latest script version → the
// member's `<key> add stats …;` statement (its gcsim key from the generated config) — or, for a Workshop character
// without one, its Workshop item's stats — → @osim/optimizer runRollOptimization with the engine. Runs live in module
// scope per team and member, like the energy run (energyRun.ts) and optimize jobs (jobRunner.ts), so one keeps going
// when the user leaves the screen and shows up again on return. Nothing is persisted: a reload forgets the run and its
// result, and the script / the Workshop item only change through "Apply to the script" (applyRollResult → a new script
// version) / "Apply to the Workshop item" (applyWorkshopRollResult → a new item version).
import { type BuildTeamConfigArgs, buildTeamConfig, memberLabel, scriptSetupOf } from '@osim/config-gen'
import type { Build, CustomCharacter, MemberKey, Script, SimEngine, Team, WorkshopItem } from '@osim/core'
import { getInventory, type Inventory } from '@osim/inventory'
import {
  findScriptStatsLine,
  type MainStats,
  type RollRunArgs,
  type RollRunResult,
  type RollSearchProgress,
  type RollSpace,
  type RollStat,
  rollSpace,
  runRollOptimization,
  type ScriptStatsLine,
  type WorkshopRollRunArgs,
} from '@osim/optimizer'
import { configureEngine, EngineError, getEngine, isAbortError, loadEngineInfo } from '@osim/sim-runtime'
import { getSettings, getStorage } from '@osim/storage'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { saveScriptVersion, saveWorkshopItem } from '../../../data'
import { customItemOf } from '../memberStats'
import {
  memberRollSource,
  type RollForm,
  type RollGoal,
  type WorkshopRunSource,
  type WorkshopStatsKind,
  workshopApplyPlan,
  workshopStatsDraft,
} from './rollModel'

/** What the panel asks for (the form + the ER floor it shows). */
export interface RollRunRequest {
  main: MainStats
  movable: RollStat[]
  /** whole ER rolls the search keeps at least (rollModel rollSetup); undefined = none */
  erFloor: number | undefined
  /** the form's "ER may move freely" (restores the form on return) */
  erFree: boolean
  goal: RollGoal
  /** iterations per distribution */
  iterations: number
  /** (added) 'workshop': the member's Workshop stats (prepareWorkshopRollRun); absent: the script's statement */
  source?: 'workshop'
}

/** The form a request came from (the panel shows the last run's settings when the user comes back). */
export function formFromRequest(r: RollRunRequest): RollForm {
  return { main: { ...r.main }, movable: [...r.movable], erFree: r.erFree, goal: r.goal, iterations: r.iterations }
}

/** A failure with a message for the user. */
export class RollRunError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RollRunError'
  }
}

export interface RollRunInputs {
  team: Team
  script: Script | undefined
  workshop: WorkshopItem[]
  builds: Build[]
}

/** What the run used (the result is read against it). */
export interface RollRunMeta {
  scriptVersion: number
  rotation: string
  gcsimKey: string
  line: ScriptStatsLine
  space: RollSpace
  /** set on a Workshop run (WorkshopRollRunMeta) */
  workshop?: undefined
}

/** What a run of a Workshop character's stats used (added). */
export interface WorkshopRollRunMeta {
  scriptVersion: number
  rotation: string
  gcsimKey: string
  space: RollSpace
  workshop: {
    itemId: string
    /** the item's version when the run started */
    itemVersion: number
    mode: WorkshopStatsKind
    /** the item's stats when the run started (setupStats) */
    stats: Record<string, number>
    /** the line the config got for them */
    text: string
  }
}

export interface RollRunContext {
  engine: SimEngine
  /** the engine's extension version (version.json `osim`; null = plain gcsim) */
  osim: string | null
  inventory: Inventory
  concurrency: number
}

/**
 * The arguments of runRollOptimization for a member of the team: the latest script version, buildTeamConfig with the
 * engine's extension bound (as the Optimize screen's runs), the member's gcsim key from the generated config, its
 * statement and the search space of the request. Throws RollRunError when it cannot run (no script, members the engine
 * cannot simulate, no single statement, a space with problems).
 */
/** The latest version, the bound config generator and the member's gcsim key (both sources). */
function teamRun(member: MemberKey, inputs: RollRunInputs, ctx: RollRunContext) {
  const { team, script, workshop, builds } = inputs
  const version = script?.versions.at(-1)
  if (!version?.rotation.trim())
    throw new RollRunError('The team has no script yet: write its rotation on the Script tab first.')
  const bound = (a: BuildTeamConfigArgs) => buildTeamConfig({ ...a, engineOsim: ctx.osim })
  const engineHasOsim = ctx.osim !== null
  const cfg = bound({ team, version, inventory: ctx.inventory, workshop, builds, engineHasOsim })
  if (cfg.unsupported.length)
    throw new RollRunError(`Some members cannot be simulated: ${cfg.unsupported.map((u) => u.reason).join(' ')}`)
  const name = memberLabel(member, workshop)
  const gcsimKey = cfg.gcsimKeys[member]
  if (!gcsimKey) throw new RollRunError(`${name} is not simulated in this team.`)
  return { version, bound, engineHasOsim, name, gcsimKey }
}

export function prepareRollRun(
  member: MemberKey,
  req: RollRunRequest,
  inputs: RollRunInputs,
  ctx: RollRunContext,
): { args: RollRunArgs; meta: RollRunMeta } {
  const { team, workshop, builds } = inputs
  const { version, bound, engineHasOsim, gcsimKey } = teamRun(member, inputs, ctx)
  const found = findScriptStatsLine(version.rotation, gcsimKey)
  if (!('line' in found)) throw new RollRunError(found.problem)
  const space = rollSpace({ stats: found.line.stats, main: req.main, movable: req.movable, erFloor: req.erFloor })
  if (space.problems.length) throw new RollRunError(space.problems.join(' '))
  return {
    args: {
      engine: ctx.engine,
      team,
      version,
      inventory: ctx.inventory,
      workshop,
      builds,
      buildTeamConfig: bound,
      engineHasOsim,
      member,
      line: found.line,
      space,
      goal: req.goal,
      iterations: req.iterations,
      concurrency: ctx.concurrency,
    },
    meta: { scriptVersion: version.n, rotation: version.rotation, gcsimKey, line: found.line, space },
  }
}

/**
 * The arguments of runRollOptimization for a Workshop character's own stats (added): as prepareRollRun, but the
 * stats are the saved item's (setupStats) and every distribution goes into the item (WorkshopStatsSource). Throws
 * RollRunError when the member is no Workshop character, the script builds it or now writes its own statement, the
 * item adds no stats, or the space has problems.
 */
export function prepareWorkshopRollRun(
  member: MemberKey,
  req: RollRunRequest,
  inputs: RollRunInputs,
  ctx: RollRunContext,
): { args: WorkshopRollRunArgs; meta: WorkshopRollRunMeta } {
  const { team, workshop, builds } = inputs
  const { version, bound, engineHasOsim, name, gcsimKey } = teamRun(member, inputs, ctx)
  const item = customItemOf(member, workshop)
  if (!item) throw new RollRunError(`${name} is not a Workshop character: optimize the script's statement instead.`)
  if (scriptSetupOf(team, version.rotation, undefined, workshop).members.includes(member))
    throw new RollRunError(
      `The script builds ${name} with its own "${gcsimKey} char" line, so the Workshop stats are not used in this team: write ${name}'s stats in the script as one "${gcsimKey} add stats …;" statement to optimize them.`,
    )
  const source = memberRollSource({ rotation: version.rotation, key: gcsimKey, item })
  if (!('kind' in source)) throw new RollRunError(source.problem)
  if (source.kind !== 'workshop')
    throw new RollRunError(
      `The script now writes ${name}'s stats in its own "${gcsimKey} add stats" statement: optimize that statement (open the panel again).`,
    )
  const space = rollSpace({ stats: source.stats, main: req.main, movable: req.movable, erFloor: req.erFloor })
  if (space.problems.length) throw new RollRunError(space.problems.join(' '))
  return {
    args: {
      engine: ctx.engine,
      team,
      version,
      inventory: ctx.inventory,
      workshop,
      builds,
      buildTeamConfig: bound,
      engineHasOsim,
      member,
      source: { kind: 'workshop', item },
      space,
      goal: req.goal,
      iterations: req.iterations,
      concurrency: ctx.concurrency,
    },
    meta: {
      scriptVersion: version.n,
      rotation: version.rotation,
      gcsimKey,
      space,
      workshop: {
        itemId: item.id,
        itemVersion: item.version,
        mode: source.mode,
        stats: source.stats,
        text: source.text,
      },
    },
  }
}

// ---------- module-scope runner ----------

export type RollRunPhase = 'idle' | 'running' | 'done' | 'error' | 'cancelled'

export interface RollRunState {
  phase: RollRunPhase
  request?: RollRunRequest
  meta?: RollRunMeta | WorkshopRollRunMeta
  /** the search's last progress (kept after a cancel: the best so far) */
  progress?: RollSearchProgress
  result?: RollRunResult
  error?: string
  /** wall time of a finished run */
  ms?: number
}

/** What a run needs from the app (injectable for tests). */
export interface RollRunDeps {
  engine: () => SimEngine
  /** the engine's extension version (loads /engine/version.json) */
  osim: () => Promise<string | null>
  /** applies the worker setting and returns it (the search's concurrency) */
  workers: () => Promise<number>
  inventory: () => Inventory
  load: (teamId: string) => Promise<RollRunInputs>
  run: (args: RollRunArgs) => Promise<RollRunResult>
  /** (added) a run of a Workshop character's stats */
  runWorkshop: (args: WorkshopRollRunArgs) => Promise<RollRunResult>
  now: () => number
}

async function loadInputs(teamId: string): Promise<RollRunInputs> {
  const st = getStorage()
  const team = await st.teams.get(teamId)
  if (!team) throw new RollRunError('The team no longer exists.')
  const [script, workshop, builds] = await Promise.all([
    st.scripts.get(team.scriptId),
    st.workshop.list(),
    st.builds.list(),
  ])
  return { team, script, workshop, builds }
}

const DEFAULT_DEPS: RollRunDeps = {
  engine: () => getEngine(),
  osim: async () => (await loadEngineInfo()).osim,
  workers: async () => {
    const settings = await getSettings()
    configureEngine({ workers: settings.engine.workers })
    return Math.max(1, settings.engine.workers)
  },
  inventory: () => getInventory(),
  load: loadInputs,
  run: (args) => runRollOptimization(args),
  runWorkshop: (args) => runRollOptimization(args),
  now: () => Date.now(),
}

const IDLE: RollRunState = { phase: 'idle' }
const states = new Map<string, RollRunState>()
const aborts = new Map<string, AbortController>()
const listeners = new Set<() => void>()

const runKey = (teamId: string, member: MemberKey) => `${teamId}\u0000${member}`

function set(key: string, s: RollRunState) {
  states.set(key, s)
  for (const l of listeners) l()
}
function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** The run state of a member (idle when none ran in this tab). */
export function rollRunState(teamId: string, member: MemberKey): RollRunState {
  return states.get(runKey(teamId, member)) ?? IDLE
}

/**
 * Starts a roll optimization of a member (no-op while one of the same member runs). Resolves to the result, or
 * undefined on error / cancel (the state says which).
 */
export async function startRollRun(
  teamId: string,
  member: MemberKey,
  req: RollRunRequest,
  deps: Partial<RollRunDeps> = {},
): Promise<RollRunResult | undefined> {
  const d: RollRunDeps = { ...DEFAULT_DEPS, ...deps }
  const key = runKey(teamId, member)
  if (aborts.has(key)) return undefined
  const abort = new AbortController()
  aborts.set(key, abort)
  const t0 = d.now()
  let state: RollRunState = { phase: 'running', request: req }
  set(key, state)
  try {
    const [osim, concurrency, inputs] = await Promise.all([d.osim(), d.workers(), d.load(teamId)])
    const runCtx: RollRunContext = { engine: d.engine(), osim, inventory: d.inventory(), concurrency }
    const hooks = {
      signal: abort.signal,
      onProgress: (progress: RollSearchProgress) => {
        state = { ...state, progress }
        set(key, state)
      },
    }
    let meta: RollRunMeta | WorkshopRollRunMeta
    let go: () => Promise<RollRunResult>
    if (req.source === 'workshop') {
      const p = prepareWorkshopRollRun(member, req, inputs, runCtx)
      meta = p.meta
      go = () => d.runWorkshop({ ...p.args, ...hooks })
    } else {
      const p = prepareRollRun(member, req, inputs, runCtx)
      meta = p.meta
      go = () => d.run({ ...p.args, ...hooks })
    }
    if (abort.signal.aborted) throw new DOMException('cancelled', 'AbortError')
    state = { ...state, meta }
    set(key, state)
    const result = await go()
    set(key, { ...state, phase: 'done', result, ms: d.now() - t0 })
    return result
  } catch (e) {
    if (isAbortError(e) || abort.signal.aborted) set(key, { ...state, phase: 'cancelled' })
    else if (e instanceof RollRunError || e instanceof EngineError)
      set(key, { ...state, phase: 'error', error: e.message })
    else {
      console.error('Roll optimization failed', e)
      set(key, {
        ...state,
        phase: 'error',
        error: `The roll optimization failed: ${e instanceof Error ? e.message : String(e)}`,
      })
    }
    return undefined
  } finally {
    aborts.delete(key)
  }
}

export function cancelRollRun(teamId: string, member: MemberKey): void {
  aborts.get(runKey(teamId, member))?.abort()
}

/** A member's roll run (state, start, cancel). */
export function useRollRun(
  teamId: string | undefined,
  member: MemberKey | undefined,
): RollRunState & { running: boolean; start: (req: RollRunRequest) => void; cancel: () => void } {
  const state = useSyncExternalStore(subscribe, () => (teamId && member ? rollRunState(teamId, member) : IDLE))
  const start = useCallback(
    (req: RollRunRequest) => {
      if (teamId && member) void startRollRun(teamId, member, req)
    },
    [teamId, member],
  )
  const cancel = useCallback(() => {
    if (teamId && member) cancelRollRun(teamId, member)
  }, [teamId, member])
  return useMemo(() => ({ ...state, running: state.phase === 'running', start, cancel }), [state, start, cancel])
}

// ---------- Apply to the script ----------

/**
 * Saves the rotation with the new statement as a new script version (the Script screen's save path, options kept),
 * with a note saying what moved. Returns the version number and whether a version was created.
 */
export async function applyRollResult(
  scriptId: string,
  rotation: string,
  note: string,
  save: typeof saveScriptVersion = saveScriptVersion,
): Promise<{ n: number; created: boolean }> {
  const { version, created } = await save(scriptId, { rotation, note })
  return { n: version.n, created }
}

// ---------- Apply to the Workshop item ----------

/** What "Apply to the Workshop item" did. */
export type WorkshopApplyOutcome =
  | { kind: 'saved'; version: number; typical: boolean }
  | { kind: 'applied'; version: number }
  | { kind: 'same' }
  | { kind: 'changed' }

export interface WorkshopApplyDeps {
  /** the item as stored right now */
  read: (id: string) => Promise<WorkshopItem | undefined>
  /** the Workshop's save path (a new version, the replaced state in the item's history) */
  save: typeof saveWorkshopItem
}

/**
 * Saves the run's best stats as the Workshop item's Custom stats (a new item version through saveWorkshopItem, which
 * records the history; Typical becomes Custom). The item is read again first: nothing is saved when its stats are no
 * longer the run's starting stats ('changed'), already the best ('applied') or the best is the start ('same').
 */
export async function applyWorkshopRollResult(
  run: WorkshopRunSource,
  deps: Partial<WorkshopApplyDeps> = {},
): Promise<WorkshopApplyOutcome> {
  const read = deps.read ?? ((id: string) => getStorage().workshop.get(id))
  const save = deps.save ?? saveWorkshopItem
  const stored = await read(run.itemId)
  const item: CustomCharacter | undefined = stored?.kind === 'character' ? stored : undefined
  const plan = workshopApplyPlan(item, run)
  if (plan.kind !== 'save') return plan
  if (!item) return { kind: 'changed' }
  const saved = await save(workshopStatsDraft(item, plan.customStats))
  return { kind: 'saved', version: saved.version, typical: plan.typical }
}
