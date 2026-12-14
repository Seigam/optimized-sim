// Workshop character corrections in the app: keeps the formula engine (GO's data, @osim/inventory) in step with the
// active corrections, loads the engine's talent tables (/engine/talents.json) and exposes both to screens.
// The simulation side needs nothing here: config-gen reads the corrections from storage on every run.
import type { CharacterCorrection, TalentsManifest } from '@osim/core'
import { applyFormulaCorrections, type CharacterKey, type FormulaCorrectionReport } from '@osim/inventory'
import { loadEngineInfo, loadTalentsManifest } from '@osim/sim-runtime'
import { getStorage } from '@osim/storage'
import { activeCorrection, hasFormulaEffect, toFormulaCorrection, validateWorkshopItem } from '@osim/workshop'
import { liveQuery } from 'dexie'
import { useEffect, useState, useSyncExternalStore } from 'react'

// ---------- talents.json ----------

export type ManifestState =
  | { state: 'loading' }
  | { state: 'ready'; manifest: TalentsManifest }
  /** this engine build has no talents.json (older than 0.2.0) */
  | { state: 'missing' }
  | { state: 'error'; message: string }

let manifestState: ManifestState = { state: 'loading' }
let manifestPromise: Promise<TalentsManifest | null> | undefined
const manifestListeners = new Set<() => void>()

function loadManifest(): Promise<TalentsManifest | null> {
  manifestPromise ??= loadTalentsManifest().then(
    (m) => {
      manifestState = m ? { state: 'ready', manifest: m } : { state: 'missing' }
      for (const l of manifestListeners) l()
      return m
    },
    (e: unknown) => {
      manifestPromise = undefined
      manifestState = { state: 'error', message: e instanceof Error ? e.message : String(e) }
      for (const l of manifestListeners) l()
      return null
    },
  )
  return manifestPromise
}

/** The engine's talent tables, loaded on first use. */
export function useTalentsManifest(): ManifestState {
  useEffect(() => {
    void loadManifest()
  }, [])
  return useSyncExternalStore(
    (cb) => {
      manifestListeners.add(cb)
      return () => manifestListeners.delete(cb)
    },
    () => manifestState,
  )
}

// ---------- formula sync ----------

export interface FormulaCorrectionsState {
  /** character → what the formula applied (talent tables row by row) */
  reports: ReadonlyMap<CharacterKey, FormulaCorrectionReport>
  /** corrections with talent tables could not be matched because talents.json is missing */
  manifestMissing: boolean
  /** id@version of every correction applied, for change detection */
  key: string
}

let formulaState: FormulaCorrectionsState = { reports: new Map(), manifestMissing: false, key: '' }
const formulaListeners = new Set<() => void>()
let started: Promise<void> | undefined
let queue: Promise<void> = Promise.resolve()

/** The corrections the formula should apply now: one active, valid correction per character. */
function formulaList(items: CharacterCorrection[]): CharacterCorrection[] {
  const chars = [...new Set(items.map((c) => c.character))]
  return chars
    .map((k) => activeCorrection(k, items))
    .filter((c): c is CharacterCorrection => !!c && validateWorkshopItem(c).ok && hasFormulaEffect(c))
}

async function sync(items: CharacterCorrection[]): Promise<void> {
  const list = formulaList(items)
  const key = list.map((c) => `${c.id}@${c.version}`).join('|')
  if (key === formulaState.key) return
  const needsTables = list.some((c) => Object.keys(c.talents ?? {}).length > 0)
  const manifest = needsTables ? await loadManifest() : null
  const reports = applyFormulaCorrections(list.map((c) => toFormulaCorrection(c, manifest)))
  formulaState = { reports: new Map(reports.map((r) => [r.character, r])), manifestMissing: needsTables && !manifest, key }
  for (const l of formulaListeners) l()
}

/**
 * Applies the active corrections to the formula now and whenever they change (Dexie live query). Resolves after the
 * first application, so formulas are corrected from the first render. Safe to call more than once.
 */
export function startFormulaCorrections(): Promise<void> {
  started ??= new Promise<void>((resolve) => {
    let first = true
    // never hold the app back for long (e.g. a slow talents.json); formulas update when it arrives
    setTimeout(resolve, 3000)
    liveQuery(() => getStorage().workshop.byKind('correction')).subscribe({
      next: (items) => {
        queue = queue
          .then(() => sync(items))
          .catch((e: unknown) => console.error('Applying Workshop fixes to the formula failed', e))
          .finally(() => {
            if (first) {
              first = false
              resolve()
            }
          })
      },
      error: (e: unknown) => {
        console.error('Watching Workshop fixes failed', e)
        resolve()
      },
    })
  })
  return started
}

/** What the formula applies of the corrections (per character), updated after every change. */
export function useFormulaCorrections(): FormulaCorrectionsState {
  return useSyncExternalStore(
    (cb) => {
      formulaListeners.add(cb)
      return () => formulaListeners.delete(cb)
    },
    () => formulaState,
  )
}

// ---------- engine info for screens ----------

/** The engine's version.json `osim` (null: plain gcsim; undefined while loading). */
export function useEngineOsim(): string | null | undefined {
  const [v, setV] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    loadEngineInfo()
      .then((info) => alive && setV(info.osim))
      .catch(() => alive && setV(null))
    return () => {
      alive = false
    }
  }, [])
  return v
}
