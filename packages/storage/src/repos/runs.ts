import { newId, type Run } from '@osim/core'
import Dexie from 'dexie'
import type { RunResultRow, RunSampleRow, SlotDB, StoredRun } from '../schema'

export type RunOrigin = Run['origin']

export interface SaveRunInput {
  /** the run without storage refs; `id` is generated when missing */
  run: Omit<Run, 'id' | 'resultRef' | 'sampleRef'> & { id?: string }
  /** full gcsim SimulationResult JSON */
  result: unknown
  /** optional event log sample */
  sample?: unknown
}

export interface RunQuery {
  origin?: RunOrigin | readonly RunOrigin[]
  limit?: number
}

/** Retention groups: optimizer runs never push manual/compare runs out (and vice versa). */
function retentionGroup(origin: RunOrigin): 'user' | 'optimizer' {
  return origin === 'optimizer' ? 'optimizer' : 'user'
}

export class RunsRepo {
  constructor(private readonly db: SlotDB) {}

  /** Runs of a team, newest first. */
  async byTeam(teamId: string, query: RunQuery = {}): Promise<StoredRun[]> {
    const origins = query.origin === undefined ? undefined : new Set<RunOrigin>(typeof query.origin === 'string' ? [query.origin] : query.origin)
    let coll = this.db.runs
      .where('[teamId+createdAt]')
      .between([teamId, Dexie.minKey], [teamId, Dexie.maxKey])
      .reverse()
    if (origins) coll = coll.filter((r) => origins.has(r.origin))
    if (query.limit !== undefined) coll = coll.limit(query.limit)
    return coll.toArray()
  }

  /** Newest run of a team (manual runs by default). */
  async latest(teamId: string, origin: RunOrigin | readonly RunOrigin[] = ['manual', 'compare']): Promise<StoredRun | undefined> {
    const [run] = await this.byTeam(teamId, { origin, limit: 1 })
    return run
  }

  get(id: string): Promise<StoredRun | undefined> {
    return this.db.runs.get(id)
  }

  /** The full result of a run, or undefined if it was removed by retention. */
  async result(resultRef: string): Promise<unknown | undefined> {
    return (await this.db.run_results.get(resultRef))?.result
  }

  async sample(sampleRef: string): Promise<unknown | undefined> {
    return (await this.db.run_samples.get(sampleRef))?.sample
  }

  /**
   * Stores a run with its full result (and sample), then applies retention:
   * only the newest `keep` runs of the team (per group, see retentionGroup)
   * keep their full result.
   */
  async save(input: SaveRunInput, opts: { keep?: number } = {}): Promise<StoredRun> {
    const db = this.db
    const id = input.run.id ?? newId('run')
    const run: StoredRun = {
      ...input.run,
      id,
      resultRef: id,
      ...(input.sample !== undefined ? { sampleRef: id } : {}),
    }
    await db.transaction('rw', db.runs, db.run_results, db.run_samples, async () => {
      await db.runs.put(run)
      const resultRow: RunResultRow = { id, runId: id, teamId: run.teamId, result: input.result }
      await db.run_results.put(resultRow)
      if (input.sample !== undefined) {
        const sampleRow: RunSampleRow = { id, runId: id, teamId: run.teamId, sample: input.sample }
        await db.run_samples.put(sampleRow)
      }
    })
    if (opts.keep !== undefined) await this.applyRetention(run.teamId, opts.keep)
    return run
  }

  /** Attaches (or replaces) the event log sample of an existing run. */
  async saveSample(runId: string, sample: unknown): Promise<void> {
    const db = this.db
    await db.transaction('rw', db.runs, db.run_samples, async () => {
      const run = await db.runs.get(runId)
      if (!run) throw new Error(`Run ${runId} not found`)
      const ref = run.sampleRef ?? runId
      await db.run_samples.put({ id: ref, runId, teamId: run.teamId, sample })
      if (!run.sampleRef) await db.runs.update(runId, { sampleRef: ref })
    })
  }

  /**
   * Keeps the full result of the newest `keep` runs of a team per group;
   * older runs lose their result/sample rows and get `resultDeleted`.
   * Returns how many runs were trimmed.
   */
  async applyRetention(teamId: string, keep: number): Promise<number> {
    const db = this.db
    const limit = Math.max(1, Math.floor(keep))
    return db.transaction('rw', db.runs, db.run_results, db.run_samples, async () => {
      const runs = await this.byTeam(teamId)
      const seen = { user: 0, optimizer: 0 }
      const trim: StoredRun[] = []
      for (const r of runs) {
        const g = retentionGroup(r.origin)
        seen[g]++
        if (seen[g] > limit && !r.resultDeleted) trim.push(r)
      }
      for (const r of trim) {
        await db.run_results.delete(r.resultRef)
        if (r.sampleRef) await db.run_samples.delete(r.sampleRef)
        const { sampleRef: _s, ...rest } = r
        await db.runs.put({ ...rest, resultDeleted: true })
      }
      return trim.length
    })
  }

  async delete(id: string): Promise<void> {
    const db = this.db
    await db.transaction('rw', db.runs, db.run_results, db.run_samples, async () => {
      const run = await db.runs.get(id)
      if (!run) return
      await db.runs.delete(id)
      await db.run_results.delete(run.resultRef)
      if (run.sampleRef) await db.run_samples.delete(run.sampleRef)
    })
  }
}
