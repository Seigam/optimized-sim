// GO's `DBStorage` over IndexedDB.
//
// GO reads and writes its database synchronously (it was written for
// localStorage). We keep every record in memory — loaded once at startup — and
// write changes to the `go_db` table in the background (debounced, batched in
// one transaction). `flush()` forces the pending writes out (call it before a
// reload, after an import, in tests …).
import type { DBStorage, DbIndexKey, DbVersionKey } from '@genshin-optimizer/common/database'
import type { Table } from 'dexie'
import type { GoRow } from './schema'

export interface GoStorageOptions {
  /** Quiet period before pending writes go out. Default 300 ms. */
  debounceMs?: number
  /** Upper bound on how long a write may wait while changes keep coming. Default 2000 ms. */
  maxWaitMs?: number
  /** Called when a background write fails. The failed batch stays pending. */
  onError?: (error: unknown) => void
}

export type GoWriteState = 'idle' | 'pending' | 'writing' | 'error'

export class IdbGoStorage implements DBStorage {
  readonly dbVersionKey: DbVersionKey = 'db_ver'
  readonly dbIndexKey: DbIndexKey = 'dbIndex'

  private readonly data: Map<string, string>
  /** key → new value, or null for a delete */
  private pending = new Map<string, string | null>()
  private clearPending = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private firstPendingAt = 0
  private chain: Promise<void> = Promise.resolve()
  private inFlight = 0
  private lastError: unknown = undefined
  private readonly stateListeners = new Set<(state: GoWriteState) => void>()
  private readonly debounceMs: number
  private readonly maxWaitMs: number
  private readonly onError: ((error: unknown) => void) | undefined
  private closed = false

  constructor(
    private readonly table: Table<GoRow, string>,
    initial: Iterable<readonly [string, string]> = [],
    opts: GoStorageOptions = {}
  ) {
    this.data = new Map(initial)
    this.debounceMs = opts.debounceMs ?? 300
    this.maxWaitMs = opts.maxWaitMs ?? 2000
    this.onError = opts.onError
  }

  /** Loads every record of `table` into memory. */
  static async load(table: Table<GoRow, string>, opts: GoStorageOptions = {}): Promise<IdbGoStorage> {
    const rows = await table.toArray()
    return new IdbGoStorage(
      table,
      rows.map((r) => [r.key, r.value] as const),
      opts
    )
  }

  // ---------- DBStorage (synchronous, in-memory) ----------

  get keys(): string[] {
    return [...this.data.keys()]
  }
  get entries(): [key: string, value: string][] {
    return [...this.data.entries()]
  }

  get(key: string): any | undefined {
    const str = this.data.get(key)
    if (!str) return undefined
    try {
      return JSON.parse(str)
    } catch {
      // Same as GO's storages: drop unreadable records.
      this.remove(key)
      return undefined
    }
  }
  set(key: string, value: any): void {
    const str = JSON.stringify(value)
    if (str === undefined) this.remove(key)
    else this.setString(key, str)
  }
  getString(key: string): string | undefined {
    return this.data.get(key)
  }
  setString(key: string, value: string): void {
    if (this.data.get(key) === value) return
    this.data.set(key, value)
    this.pending.set(key, value)
    this.schedule()
  }
  remove(key: string): void {
    if (!this.data.has(key)) return
    this.data.delete(key)
    this.pending.set(key, null)
    this.schedule()
  }
  removeForKeys(shouldRemove: (key: string) => boolean): void {
    for (const key of [...this.data.keys()]) if (shouldRemove(key)) this.remove(key)
  }
  copyFrom(other: DBStorage): void {
    for (const [key, value] of other.entries) this.setString(key, value)
  }
  clear(): void {
    this.data.clear()
    this.pending.clear()
    this.clearPending = true
    this.schedule()
  }
  getDBVersion(): number {
    return Number.parseInt(this.getString(this.dbVersionKey) ?? '0', 10)
  }
  setDBVersion(version: number): void {
    this.setString(this.dbVersionKey, version.toString())
  }
  getDBIndex(): 1 | 2 | 3 | 4 {
    return Number.parseInt(this.getString(this.dbIndexKey) ?? '1', 10) as 1 | 2 | 3 | 4
  }
  setDBIndex(ind: 1 | 2 | 3 | 4): void {
    this.setString(this.dbIndexKey, ind.toString())
  }

  // ---------- write-behind ----------

  get size(): number {
    return this.data.size
  }
  get hasPendingWrites(): boolean {
    return this.pending.size > 0 || this.clearPending || this.inFlight > 0
  }
  get writeState(): GoWriteState {
    if (this.lastError !== undefined) return 'error'
    if (this.inFlight > 0) return 'writing'
    if (this.pending.size > 0 || this.clearPending) return 'pending'
    return 'idle'
  }
  /** Subscribe to write state changes (for a "saving…" indicator). */
  onWriteState(listener: (state: GoWriteState) => void): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  /**
   * Writes all pending changes now. Resolves when they are in IndexedDB;
   * rejects if that write failed (the changes stay pending for the next try).
   */
  flush(): Promise<void> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    if (!this.pending.size && !this.clearPending) return this.chain
    const batch = this.pending
    const clear = this.clearPending
    this.pending = new Map()
    this.clearPending = false
    this.firstPendingAt = 0
    this.inFlight++
    this.emitState()
    const run = this.chain.then(() => this.write(batch, clear))
    this.chain = run.then(
      () => {
        this.inFlight--
        this.lastError = undefined
        this.emitState()
      },
      (error: unknown) => {
        this.inFlight--
        // Put the batch back unless newer values were written meanwhile.
        for (const [k, v] of batch) if (!this.pending.has(k)) this.pending.set(k, v)
        if (clear) this.clearPending = true
        this.lastError = error
        this.emitState()
        this.onError?.(error)
      }
    )
    return run
  }

  /** Flushes and stops scheduling further writes. */
  async close(): Promise<void> {
    await this.flush()
    this.closed = true
  }

  private schedule(): void {
    if (this.closed) return
    const now = Date.now()
    if (!this.firstPendingAt) this.firstPendingAt = now
    if (this.timer !== undefined) clearTimeout(this.timer)
    const waited = now - this.firstPendingAt
    const delay = Math.max(0, Math.min(this.debounceMs, this.maxWaitMs - waited))
    this.timer = setTimeout(() => {
      this.timer = undefined
      // Errors are reported through onError / writeState.
      this.flush().catch(() => {})
    }, delay)
    if (this.stateListeners.size) this.emitState()
  }

  private emitState(): void {
    const state = this.writeState
    for (const l of this.stateListeners) l(state)
  }

  private async write(batch: Map<string, string | null>, clear: boolean): Promise<void> {
    const puts: GoRow[] = []
    const dels: string[] = []
    for (const [key, value] of batch) {
      if (value === null) dels.push(key)
      else puts.push({ key, value })
    }
    await this.table.db.transaction('rw', this.table, async () => {
      if (clear) await this.table.clear()
      if (dels.length) await this.table.bulkDelete(dels)
      if (puts.length) await this.table.bulkPut(puts)
    })
  }
}
