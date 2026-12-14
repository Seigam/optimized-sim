// Running optimize jobs live here (module scope), so a job keeps going when the
// user leaves the screen and its state shows up again on return. Every change is
// mirrored to the job record in IndexedDB (throttled); the screen reads the live
// copy while it exists and the stored job otherwise.
import type { OptimizeJob } from '@osim/core'
import { jobNotes, type OptimizeContext, runOptimizeJob } from '@osim/optimizer'
import type { OptimizeJobInput } from '@osim/storage'
import { useCallback, useSyncExternalStore } from 'react'
import { saveOptimizeJob, updateOptimizeJob } from '../../../data'

interface LiveSnapshot {
  job: OptimizeJob
  running: boolean
}
interface LiveJob {
  /** replaced (never mutated) on every change: it is the useSyncExternalStore snapshot */
  snap: LiveSnapshot
  controller: AbortController
}

const live = new Map<string, LiveJob>()
const listeners = new Set<() => void>()
const notify = () => {
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

const PERSIST_MS = 700

/** Saves the job, starts it and returns its id. Progress, interim results and the outcome are persisted as they come. */
export async function startOptimizeJob(input: OptimizeJobInput, ctx: OptimizeContext): Promise<string> {
  const job = await saveOptimizeJob({
    ...input,
    status: 'running',
    progress: { phase: 'Starting', done: 0, total: 0 },
    results: [],
  })
  const entry: LiveJob = { snap: { job, running: true }, controller: new AbortController() }
  live.set(job.id, entry)
  notify()

  let pending: Partial<OptimizeJob> = {}
  let timer: ReturnType<typeof setTimeout> | undefined
  let writing = Promise.resolve()
  const flush = () => {
    const patch = pending
    pending = {}
    if (!Object.keys(patch).length) return writing
    writing = writing
      .then(() => updateOptimizeJob(job.id, patch).then(() => undefined))
      .catch((e: unknown) => console.error('Saving the optimize job failed', e))
    return writing
  }
  const onUpdate = (patch: Partial<OptimizeJob>) => {
    entry.snap = { job: { ...entry.snap.job, ...patch }, running: true }
    notify()
    pending = { ...pending, ...patch }
    timer ??= setTimeout(() => {
      timer = undefined
      void flush()
    }, PERSIST_MS)
  }

  void (async () => {
    // let the screen paint "running" before the (synchronous) pool + formula setup
    await new Promise((r) => setTimeout(r, 30))
    let final: Partial<OptimizeJob>
    try {
      final = await runOptimizeJob(job, ctx, { signal: entry.controller.signal, onUpdate })
    } catch (e) {
      final = { status: 'error', error: e instanceof Error ? e.message : String(e) }
    }
    const merged = { ...entry.snap.job, ...final }
    // target warnings from the run first, then the result notes
    const notes = [...(merged.notes ?? []), ...(merged.status === 'done' ? jobNotes(ctx.inventory, merged) : [])]
    if (timer) clearTimeout(timer)
    timer = undefined
    entry.snap = { job: { ...merged, notes }, running: false }
    pending = { ...pending, ...final, notes }
    notify()
    await flush()
  })()
  return job.id
}

export function cancelOptimizeJob(id: string): void {
  live.get(id)?.controller.abort()
}

/** True while the job runs in this tab. */
export function isJobRunningHere(id: string): boolean {
  return live.get(id)?.snap.running ?? false
}

/** The live copy of a job started in this tab (undefined otherwise). */
export function useLiveJob(id: string | undefined): LiveSnapshot | undefined {
  const get = useCallback(() => (id ? live.get(id)?.snap : undefined), [id])
  return useSyncExternalStore(subscribe, get)
}

/** Any job of this team running in this tab. */
export function runningJobOf(teamId: string): string | undefined {
  for (const [id, e] of live) if (e.snap.running && e.snap.job.teamId === teamId) return id
  return undefined
}
