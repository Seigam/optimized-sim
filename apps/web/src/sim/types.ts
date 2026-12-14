// Public types of the run glue (apps/web/src/sim). Screens import from '../../sim'.
import type { MemberKey, StaleReason, ValidateIssue } from '@osim/core'
import type { StoredRun } from '@osim/storage'

export interface SimProgress {
  done: number
  total: number
  /** running mean team DPS so far */
  dpsMean?: number
}

/**
 * idle → preparing (build config, validate) → running (iterations) → saving → done.
 * error / cancelled are terminal like done; a new simulate() starts over.
 */
export type SimPhase = 'idle' | 'preparing' | 'running' | 'saving' | 'done' | 'error' | 'cancelled'

export interface TeamSimState {
  phase: SimPhase
  progress?: SimProgress
  /** human text for phase 'error' */
  error?: string
  /** config problems (line numbers in the generated config) for phase 'error' */
  issues?: ValidateIssue[]
  /** members the engine cannot simulate (phase 'error' when any) */
  unsupported?: { member: MemberKey; reason: string }[]
  /** the run saved by the last successful simulate() */
  runId?: string
  startedAt?: number
}

export interface SimulateOptions {
  /** overrides the script version's iteration count */
  iterations?: number
}

export interface TeamSimulation extends TeamSimState {
  /** preparing | running | saving */
  running: boolean
  /** Starts a run (no-op returning the pending promise when one is already running for this team). Resolves to the new run id, or undefined on error/cancel. */
  simulate: (opts?: SimulateOptions) => Promise<string | undefined>
  cancel: () => void
}

export interface TeamStaleness {
  /** latest manual/compare run (undefined while loading, null when the team never ran) */
  run: StoredRun | null | undefined
  stale: boolean
  reasons: StaleReason[]
  /** one line for warnings, e.g. "Bennett's artifact changed" or "Bennett's artifact changed (+2 more)" */
  summary: string | undefined
}

export type TimelineActionKind =
  | 'skill'
  | 'burst'
  | 'attack'
  | 'charge'
  | 'plunge'
  | 'dash'
  | 'jump'
  | 'walk'
  | 'swap'
  | 'other'

export interface TimelineAction {
  /** frame the action started (60 fps) */
  frame: number
  /** frame the next action of the team started (or frame + a small default) */
  end: number
  kind: TimelineActionKind
  /** short label as in the design: E, Q, N3, N3C, C, P, D, J … */
  label: string
}

export interface TimelineRow {
  member: MemberKey | undefined
  gcsimKey: string
  actions: TimelineAction[]
  /** faded bars: how long the member's burst/skill effects stay on the field (frames) */
  effects: { from: number; to: number; kind: 'skill' | 'burst' }[]
}

export interface RunTimeline {
  rows: TimelineRow[]
  /** frames covered: the whole iteration of the sample (capped at 15 min) */
  frames: number
  /** one loop of the rotation when the action sequence repeats (a `while` body), else null */
  loopFrames: number | null
}
