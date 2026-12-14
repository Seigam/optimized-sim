import type { Script, ScriptOptions, ScriptVersion } from '@osim/core'
import type { SlotDB } from '../schema'
import { monotonicNow, stripUndefined } from '../util'

/** The version in use (the last one). */
export function currentVersion(script: Script): ScriptVersion {
  const v = script.versions[script.versions.length - 1]
  if (!v) throw new Error(`Script ${script.id} has no versions`)
  return v
}

export interface SaveScriptVersionInput {
  rotation: string
  /** merged into the current version's options */
  options?: Partial<ScriptOptions>
  note?: string
}

function sameOptions(a: ScriptOptions, b: ScriptOptions): boolean {
  return (
    a.iterations === b.iterations &&
    a.swapDelay === b.swapDelay &&
    (a.extraOptions ?? '') === (b.extraOptions ?? '') &&
    (a.startEnergy ?? 'full') === (b.startEnergy ?? 'full')
  )
}

/**
 * Options as stored: `startEnergy` only when it is `'empty'` (absent = `'full'`, gcsim's default), so a version
 * saved with "Full" is the same as one from before the option existed. Pass `'full'` explicitly to switch an
 * `'empty'` version back: the input options are merged over the current version's.
 */
export function normalizeScriptOptions(o: ScriptOptions): ScriptOptions {
  if (o.startEnergy === 'empty') return o
  const { startEnergy: _full, ...rest } = o
  return rest
}

export class ScriptsRepo {
  constructor(private readonly db: SlotDB) {}

  get(id: string): Promise<Script | undefined> {
    return this.db.scripts.get(id)
  }

  byTeam(teamId: string): Promise<Script | undefined> {
    return this.db.scripts.where('teamId').equals(teamId).first()
  }

  /**
   * Appends a new version (n + 1). When nothing changed (same rotation and
   * options, no note) the current version is returned and nothing is written.
   */
  async saveVersion(
    scriptId: string,
    input: SaveScriptVersionInput
  ): Promise<{ script: Script; version: ScriptVersion; created: boolean }> {
    const db = this.db
    return db.transaction('rw', db.scripts, db.teams, async () => {
      const script = await db.scripts.get(scriptId)
      if (!script) throw new Error(`Script ${scriptId} not found`)
      const cur = currentVersion(script)
      const options = normalizeScriptOptions({ ...cur.options, ...stripUndefined(input.options ?? {}) })
      if (input.rotation === cur.rotation && sameOptions(options, cur.options) && !input.note)
        return { script, version: cur, created: false }
      const version: ScriptVersion = {
        n: cur.n + 1,
        rotation: input.rotation,
        options,
        createdAt: Date.now(),
        ...(input.note ? { note: input.note } : {}),
      }
      const next: Script = { ...script, versions: [...script.versions, version] }
      await db.scripts.put(next)
      await db.teams.update(script.teamId, { updatedAt: monotonicNow() })
      return { script: next, version, created: true }
    })
  }

  /** Sets or clears the note of an existing version. */
  async setNote(scriptId: string, n: number, note: string): Promise<Script> {
    const db = this.db
    return db.transaction('rw', db.scripts, async () => {
      const script = await db.scripts.get(scriptId)
      if (!script) throw new Error(`Script ${scriptId} not found`)
      const versions = script.versions.map((v) => {
        if (v.n !== n) return v
        const { note: _old, ...rest } = v
        return note ? { ...rest, note } : rest
      })
      const next = { ...script, versions }
      await db.scripts.put(next)
      return next
    })
  }
}
