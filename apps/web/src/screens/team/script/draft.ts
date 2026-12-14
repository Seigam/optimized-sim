// Unsaved edits of a team's script (rotation + options). Kept per team in memory and in sessionStorage, so
// switching team tabs or reloading the page does not lose them; saving writes a new script version.
import type { Script, ScriptOptions, ScriptVersion } from '@osim/core'
import { useCallback, useSyncExternalStore } from 'react'

export interface ScriptDraft {
  /** version the draft started from */
  baseN: number
  rotation: string
  options: ScriptOptions
}

const drafts = new Map<string, ScriptDraft | null>()
const listeners = new Set<() => void>()
const storageKey = (teamId: string) => `osim.scriptDraft.${teamId}`

function emit() {
  for (const l of listeners) l()
}

function isDraft(x: unknown): x is ScriptDraft {
  if (typeof x !== 'object' || x === null) return false
  const d = x as Partial<ScriptDraft>
  return typeof d.baseN === 'number' && typeof d.rotation === 'string' && typeof d.options?.iterations === 'number'
}

/** The draft of a team (memory first, then sessionStorage). */
function readDraft(teamId: string): ScriptDraft | undefined {
  const cached = drafts.get(teamId)
  if (cached !== undefined) return cached ?? undefined
  let found: ScriptDraft | null = null
  try {
    const raw = globalThis.sessionStorage?.getItem(storageKey(teamId))
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (isDraft(parsed)) found = parsed
  } catch {
    // storage unavailable or corrupt: no draft
  }
  drafts.set(teamId, found)
  return found ?? undefined
}

function writeDraft(teamId: string, draft: ScriptDraft | null) {
  drafts.set(teamId, draft)
  try {
    if (draft) globalThis.sessionStorage?.setItem(storageKey(teamId), JSON.stringify(draft))
    else globalThis.sessionStorage?.removeItem(storageKey(teamId))
  } catch {
    // quota / private mode: the in-memory draft still works
  }
  emit()
}

export function sameOptions(a: ScriptOptions, b: ScriptOptions): boolean {
  return (
    a.iterations === b.iterations &&
    a.swapDelay === b.swapDelay &&
    (a.extraOptions ?? '') === (b.extraOptions ?? '') &&
    (a.startEnergy ?? 'full') === (b.startEnergy ?? 'full')
  )
}

/**
 * Options with the starting energy written out (absent = 'full'). Options are merged over others when a version is
 * restored into the draft and when it is saved, so an absent value would keep an 'empty' it does not have.
 */
export function explicitOptions(o: ScriptOptions): ScriptOptions {
  return { ...o, startEnergy: o.startEnergy ?? 'full' }
}

export function isDirty(draft: ScriptDraft | undefined, current: ScriptVersion | undefined): boolean {
  if (!draft || !current) return false
  return draft.rotation !== current.rotation || !sameOptions(draft.options, current.options)
}

/**
 * The draft of a team's script: the stored draft when there is one, else the current version.
 * `update` patches it; `reset` drops it (after saving, or to discard).
 */
export function useScriptDraft(teamId: string, script: Script | null | undefined) {
  const subscribe = useCallback((cb: () => void) => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }, [])
  const stored = useSyncExternalStore(subscribe, () => readDraft(teamId))
  const current = script?.versions.at(-1)
  const draft: ScriptDraft | undefined =
    stored ?? (current ? { baseN: current.n, rotation: current.rotation, options: current.options } : undefined)

  const update = useCallback(
    (patch: Partial<Omit<ScriptDraft, 'baseN'>>) => {
      const base =
        readDraft(teamId) ??
        (current ? { baseN: current.n, rotation: current.rotation, options: current.options } : undefined)
      if (!base) return
      writeDraft(teamId, { ...base, ...patch, options: { ...base.options, ...(patch.options ?? {}) } })
    },
    [teamId, current],
  )
  const reset = useCallback(() => {
    if (readDraft(teamId)) writeDraft(teamId, null)
  }, [teamId])

  return { draft, current, dirty: isDirty(draft, current), update, reset }
}
