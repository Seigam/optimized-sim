// Runs a TargetProblem with GO's Pando solver (game-opt/solver): multi-worker
// branch and bound in Web Workers in the browser; the same GO worker logic
// in-thread where Web Workers are not available (tests, Node).
import { buildCount, type BuildResult, type Progress, Solver } from '@genshin-optimizer/game-opt/solver'
import { type Candidate, prune } from '@genshin-optimizer/pando/engine'
// GO's in-thread worker (not exported from the package index; read-only use).
import { Worker as SolverWorker } from '../../../genshin-optimizer-master/libs/game-opt/solver/src/worker'
import type { TargetProblem } from './problem'

export type SolveProgress = Progress

export interface SolveOptions {
  /** builds to keep */
  topN: number
  /** Web Workers (default: hardware threads − 1, at most 8) */
  numWorkers?: number
  /** force the in-thread path */
  inline?: boolean
  signal?: AbortSignal
  onProgress?: (p: SolveProgress) => void
}

/** A solved build: artifact id per slot (flower, plume, sands, goblet, circlet) and the objective value. */
export interface SolvedBuild {
  ids: string[]
  value: number
}

export function defaultWorkerCount(): number {
  const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
  return Math.max(1, Math.min(8, hc - 1))
}

function abortError(): Error {
  const e = new Error('Cancelled')
  e.name = 'AbortError'
  return e
}

export function isAbortError(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError'
}

/** Best `topN` builds (highest objective first) that meet every constraint. */
export async function solveTargetProblem(problem: TargetProblem, opts: SolveOptions): Promise<SolvedBuild[]> {
  if (opts.signal?.aborted) throw abortError()
  const { nodes, minimum, candidates, filter } = problem
  if (!problem.combinations || !buildCount(candidates) || !filter.length) return []
  const topN = Math.max(1, Math.floor(opts.topN))
  const useWorkers = !opts.inline && typeof Worker !== 'undefined'
  const results = useWorkers
    ? await solveWithWorkers(problem, topN, opts)
    : await solveInline(nodes, minimum, candidates, filter, topN, opts)
  return results
    .map((r) => ({ ids: r.ids.map(String), value: r.value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, topN)
}

async function solveWithWorkers(problem: TargetProblem, topN: number, opts: SolveOptions): Promise<BuildResult<string>[]> {
  const solver = new Solver<string>({
    nodes: problem.nodes,
    minimum: [...problem.minimum],
    candidates: problem.candidates,
    topN,
    numWorkers: opts.numWorkers ?? defaultWorkerCount(),
    setProgress: (p) => opts.onProgress?.(p),
    filter: problem.filter,
  })
  const onAbort = () => solver.terminate(abortError())
  opts.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    return await solver.results
  } finally {
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

/** GO's Solver bookkeeping on one in-thread GO worker, yielding to the event loop. */
async function solveInline(
  nodes: TargetProblem['nodes'],
  minimum: number[],
  candidates: Candidate<string>[][],
  filter: Set<string>[],
  topN: number,
  opts: SolveOptions
): Promise<BuildResult<string>[]> {
  const total = filter.reduce((n, allowed) => n + buildCount(candidates.map((c) => c.filter((x) => allowed.has(x.id)))), 0)
  const pruned = prune(nodes, candidates, 'q', [...minimum], topN)
  const allIds = pruned.candidates.map((slot) => slot.map((c) => c.id))
  const works = filter
    .map((allowed) => {
      const ids = allIds.map((ids) => ids.filter((id) => allowed.has(id)))
      return { ids, count: buildCount(ids) }
    })
    .filter((w) => w.count > 0)
  const progress: Progress = { computed: 0, failed: 0, skipped: 0, remaining: 0, total }
  const worker = new SolverWorker({ nodes: pruned.nodes, minimum: pruned.minimum, candidates: pruned.candidates, topN })
  const remaining = works.reduce((n, w) => n + w.count, 0)
  progress.skipped = total - remaining
  progress.remaining = remaining
  if (works.length) worker.add(works)
  let builds: BuildResult[] = []
  let last = performance.now()
  const take = () => {
    const r = worker.resetProgress()
    progress.computed += r.computed
    progress.failed += r.failed
    progress.skipped += r.skipped
    progress.remaining = Math.max(0, total - progress.computed - progress.skipped)
    builds = r.builds
  }
  while (worker.hasWork()) {
    worker.compute()
    if (performance.now() - last > 30) {
      take()
      opts.onProgress?.({ ...progress })
      await new Promise((r) => setTimeout(r, 0))
      if (opts.signal?.aborted) throw abortError()
      last = performance.now()
    }
  }
  take()
  progress.remaining = 0
  opts.onProgress?.({ ...progress })
  return builds as BuildResult<string>[]
}
