import { newId, type OptimizeJob } from '@osim/core'
import Dexie from 'dexie'
import type { SlotDB } from '../schema'
import { monotonicNow } from '../util'

export type OptimizeJobInput = Omit<OptimizeJob, 'id' | 'createdAt'> & { id?: string; createdAt?: number }

export class OptimizeJobsRepo {
  constructor(private readonly db: SlotDB) {}

  /** Jobs of a team, newest first. */
  byTeam(teamId: string): Promise<OptimizeJob[]> {
    return this.db.optimize_jobs
      .where('[teamId+createdAt]')
      .between([teamId, Dexie.minKey], [teamId, Dexie.maxKey])
      .reverse()
      .toArray()
  }

  get(id: string): Promise<OptimizeJob | undefined> {
    return this.db.optimize_jobs.get(id)
  }

  /** Creates (no id) or replaces (with id) a job. */
  async save(input: OptimizeJobInput): Promise<OptimizeJob> {
    const job: OptimizeJob = { ...input, id: input.id ?? newId('opt'), createdAt: input.createdAt ?? monotonicNow() }
    await this.db.optimize_jobs.put(job)
    return job
  }

  /** Shallow patch (status, progress, results …). */
  async update(id: string, patch: Partial<Omit<OptimizeJob, 'id' | 'teamId' | 'createdAt'>>): Promise<OptimizeJob> {
    const db = this.db
    return db.transaction('rw', db.optimize_jobs, async () => {
      const job = await db.optimize_jobs.get(id)
      if (!job) throw new Error(`Optimize job ${id} not found`)
      const next = { ...job, ...patch } as OptimizeJob
      await db.optimize_jobs.put(next)
      return next
    })
  }

  async delete(id: string): Promise<void> {
    await this.db.optimize_jobs.delete(id)
  }
}
