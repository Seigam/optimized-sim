import { type MemberKey, newId, type Team, type WorkshopItem, type WorkshopKind, workshopIdPrefix } from '@osim/core'
import type { SlotDB } from '../schema'
import { monotonicNow } from '../util'
import { setOverridesWithout, weaponOverridesWithout } from './teams'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/**
 * A Workshop item as the editor hands it over: `version` and timestamps are
 * managed here; without `id` a new item is created.
 */
export type WorkshopDraft = DistributiveOmit<WorkshopItem, 'id' | 'version' | 'createdAt' | 'updatedAt'> & {
  id?: string
}

export type WorkshopItemOf<K extends WorkshopKind> = Extract<WorkshopItem, { kind: K }>

export class WorkshopRepo {
  constructor(private readonly db: SlotDB) {}

  /** All items, most recently changed first. */
  list(): Promise<WorkshopItem[]> {
    return this.db.workshop.orderBy('updatedAt').reverse().toArray()
  }

  /** Items of one kind, most recently changed first. */
  async byKind<K extends WorkshopKind>(kind: K): Promise<WorkshopItemOf<K>[]> {
    const items = await this.db.workshop.where('kind').equals(kind).toArray()
    return (items as WorkshopItemOf<K>[]).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  get(id: string): Promise<WorkshopItem | undefined> {
    return this.db.workshop.get(id)
  }

  /** Items by id (missing ids are skipped), in the given order. */
  async many(ids: readonly string[]): Promise<WorkshopItem[]> {
    const rows = await this.db.workshop.bulkGet([...ids])
    return rows.filter((r): r is WorkshopItem => !!r)
  }

  /**
   * Saves an item. New items start at version 1; every save of an existing
   * item increments `version` (runs keep it in their fingerprint).
   */
  async save(draft: WorkshopDraft): Promise<WorkshopItem> {
    const db = this.db
    return db.transaction('rw', db.workshop, async () => {
      const now = monotonicNow()
      const existing = draft.id ? await db.workshop.get(draft.id) : undefined
      if (existing && existing.kind !== draft.kind) throw new Error(`Workshop item ${draft.id} is a ${existing.kind}, not a ${draft.kind}`)
      const item = {
        ...draft,
        // corrections get "wsx_" ("wsc_" is a custom character's prefix, which buffs use as a reference)
        id: draft.id ?? newId(workshopIdPrefix(draft.kind)),
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? now,
        updatedAt: existing ? Math.max(now, existing.updatedAt + 1) : now,
      } as WorkshopItem
      await db.workshop.put(item)
      return item
    })
  }

  /**
   * Deletes an item. A beta artifact set is also taken out of the teams' set overrides (those members go back to
   * their equipped set bonus), a beta weapon out of the teams' weapon overrides (back to the equipped weapon), so no
   * override points at a missing item; returns the teams changed that way.
   */
  async delete(id: string): Promise<{ clearedOverrides: { teamId: string; members: MemberKey[] }[] }> {
    const db = this.db
    return db.transaction('rw', db.workshop, db.teams, async () => {
      const item = await db.workshop.get(id)
      await db.workshop.delete(id)
      const clearedOverrides: { teamId: string; members: MemberKey[] }[] = []
      if (item?.kind !== 'artifactSet' && item?.kind !== 'weapon') return { clearedOverrides }
      for (const team of await db.teams.toArray()) {
        const next: Team = { ...team, updatedAt: Math.max(monotonicNow(), team.updatedAt + 1) }
        let cleared: MemberKey[]
        if (item.kind === 'artifactSet') {
          const r = setOverridesWithout(team, id)
          if (!r) continue
          if (r.setOverrides) next.setOverrides = r.setOverrides
          else delete next.setOverrides
          cleared = r.cleared
        } else {
          const r = weaponOverridesWithout(team, id)
          if (!r) continue
          if (r.weaponOverrides) next.weaponOverrides = r.weaponOverrides
          else delete next.weaponOverrides
          cleared = r.cleared
        }
        await db.teams.put(next)
        clearedOverrides.push({ teamId: team.id, members: cleared })
      }
      return { clearedOverrides }
    })
  }

  /** Copies an item as a new draft-status item (version 1, no history). */
  async duplicate(id: string, name?: string): Promise<WorkshopItem> {
    const item = await this.db.workshop.get(id)
    if (!item) throw new Error(`Workshop item ${id} not found`)
    const { id: _id, version: _v, createdAt: _c, updatedAt: _u, history: _h, ...rest } = item
    return this.save({ ...rest, name: name ?? `${item.name} (copy)`, status: 'draft' } as WorkshopDraft)
  }
}
