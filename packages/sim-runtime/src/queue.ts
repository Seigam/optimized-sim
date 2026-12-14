// Priority job queue: manual runs before optimizer runs, first come first served within a
// priority. A preempted job goes back with its original sequence number, so it is the next
// job of its priority again.

export type JobPriority = 'manual' | 'optimizer'

const RANK: Record<JobPriority, number> = { manual: 0, optimizer: 1 }

export interface QueuedJob {
  priority: JobPriority
  /** assigned by the queue on first push; kept when the job is pushed again */
  seq?: number
}

export class JobQueue<T extends QueuedJob> {
  private items: T[] = []
  private nextSeq = 0

  get size(): number {
    return this.items.length
  }

  /** Adds a job (a job pushed again keeps its place in line). */
  push(job: T): void {
    job.seq ??= this.nextSeq++
    this.items.push(job)
    this.items.sort(compare)
  }

  /** Removes and returns the next job to run. */
  shift(): T | undefined {
    return this.items.shift()
  }

  peek(): T | undefined {
    return this.items[0]
  }

  remove(job: T): boolean {
    const i = this.items.indexOf(job)
    if (i < 0) return false
    this.items.splice(i, 1)
    return true
  }

  /** Whether `incoming` should interrupt `running` (a manual job never waits for an optimizer job). */
  static preempts(incoming: QueuedJob, running: QueuedJob): boolean {
    return RANK[incoming.priority] < RANK[running.priority]
  }

  toArray(): readonly T[] {
    return this.items
  }
}

function compare(a: QueuedJob, b: QueuedJob): number {
  return RANK[a.priority] - RANK[b.priority] || (a.seq ?? 0) - (b.seq ?? 0)
}
