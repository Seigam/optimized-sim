import type { SlotDB } from '../schema'

/** Slot-scoped values (kept in the slot database's `settings` table). */
export interface SlotMeta {
  /** user-given name, e.g. "Main account" (UI falls back to "Database N") */
  name?: string
  lastImport?: {
    at: number
    source: string
    characters: number
    weapons: number
    artifacts: number
  }
}

export class SlotMetaRepo {
  constructor(private readonly db: SlotDB) {}

  async get<K extends keyof SlotMeta>(key: K): Promise<SlotMeta[K] | undefined> {
    return (await this.db.settings.get(key))?.value as SlotMeta[K] | undefined
  }

  async set<K extends keyof SlotMeta>(key: K, value: SlotMeta[K] | undefined): Promise<void> {
    if (value === undefined) await this.db.settings.delete(key)
    else await this.db.settings.put({ key, value })
  }

  async all(): Promise<SlotMeta> {
    const rows = await this.db.settings.toArray()
    const out: Record<string, unknown> = {}
    for (const r of rows) out[r.key] = r.value
    return out as SlotMeta
  }
}
