// React hooks over our entities in IndexedDB (dexie-react-hooks useLiveQuery:
// they re-render when the data changes, from any part of the app).
//
// Convention: lists are `undefined` while loading; single items are
// `undefined` while loading and `null` when not found.
import type { CharacterKey } from '@osim/inventory'
import {
  type Build,
  defaultSettings,
  type EnergyNeeds,
  type OptimizeJob,
  type Script,
  type Settings,
  type Team,
  type WorkshopItem,
  type WorkshopKind,
} from '@osim/core'
import { getSettings, getStorage, type RunQuery, type SlotMeta, type StoredRun, type WorkshopItemOf } from '@osim/storage'
import { useLiveQuery } from 'dexie-react-hooks'
import { getBootInfo } from './bootstrap'

const orNull = <T>(v: T | undefined): T | null => v ?? null

// ---------- teams & scripts ----------

/** All teams, most recently changed first. */
export function useTeams(): Team[] | undefined {
  return useLiveQuery(() => getStorage().teams.list(), [])
}

export function useTeam(id: string | undefined): Team | null | undefined {
  return useLiveQuery(async () => (id ? orNull(await getStorage().teams.get(id)) : null), [id])
}

export function useScript(id: string | undefined): Script | null | undefined {
  return useLiveQuery(async () => (id ? orNull(await getStorage().scripts.get(id)) : null), [id])
}

/** The script of a team. */
export function useTeamScript(teamId: string | undefined): Script | null | undefined {
  return useLiveQuery(async () => (teamId ? orNull(await getStorage().scripts.byTeam(teamId)) : null), [teamId])
}

// ---------- runs ----------

/** Runs of a team, newest first (filter by origin / limit). */
export function useRuns(teamId: string | undefined, query: RunQuery = {}): StoredRun[] | undefined {
  const key = JSON.stringify(query)
  return useLiveQuery(async () => (teamId ? getStorage().runs.byTeam(teamId, query) : []), [teamId, key])
}

/** Newest manual/compare run of a team. */
export function useLatestRun(teamId: string | undefined): StoredRun | null | undefined {
  return useLiveQuery(async () => (teamId ? orNull(await getStorage().runs.latest(teamId)) : null), [teamId])
}

export function useRun(id: string | undefined): StoredRun | null | undefined {
  return useLiveQuery(async () => (id ? orNull(await getStorage().runs.get(id)) : null), [id])
}

/** Full SimulationResult JSON of a run (null when removed by retention or missing). */
export function useRunResult(resultRef: string | undefined): unknown | null | undefined {
  return useLiveQuery(async () => (resultRef ? orNull(await getStorage().runs.result(resultRef)) : null), [resultRef])
}

/** Event log sample of a run (null when there is none). */
export function useRunSample(sampleRef: string | undefined): unknown | null | undefined {
  return useLiveQuery(async () => (sampleRef ? orNull(await getStorage().runs.sample(sampleRef)) : null), [sampleRef])
}

// ---------- builds ----------

/** Saved builds (all, or one character's), newest first. */
export function useBuilds(characterKey?: CharacterKey): Build[] | undefined {
  return useLiveQuery(
    () => (characterKey ? getStorage().builds.byCharacter(characterKey) : getStorage().builds.list()),
    [characterKey]
  )
}

export function useBuild(id: string | undefined): Build | null | undefined {
  return useLiveQuery(async () => (id ? orNull(await getStorage().builds.get(id)) : null), [id])
}

// ---------- workshop ----------

/** Workshop items of one kind, most recently changed first. */
export function useWorkshopItems<K extends WorkshopKind>(kind: K): WorkshopItemOf<K>[] | undefined {
  return useLiveQuery(() => getStorage().workshop.byKind(kind), [kind])
}

/** All Workshop items, most recently changed first. */
export function useAllWorkshopItems(): WorkshopItem[] | undefined {
  return useLiveQuery(() => getStorage().workshop.list(), [])
}

export function useWorkshopItem(id: string | undefined): WorkshopItem | null | undefined {
  return useLiveQuery(async () => (id ? orNull(await getStorage().workshop.get(id)) : null), [id])
}

/** Several Workshop items by id (e.g. a team's buffs), in the given order. */
export function useWorkshopItemsById(ids: readonly string[] | undefined): WorkshopItem[] | undefined {
  const key = ids?.join('|') ?? ''
  return useLiveQuery(async () => (ids?.length ? getStorage().workshop.many(ids) : []), [key])
}

// ---------- optimizer ----------

export function useOptimizeJobs(teamId: string | undefined): OptimizeJob[] | undefined {
  return useLiveQuery(async () => (teamId ? getStorage().optimizeJobs.byTeam(teamId) : []), [teamId])
}

export function useOptimizeJob(id: string | undefined): OptimizeJob | null | undefined {
  return useLiveQuery(async () => (id ? orNull(await getStorage().optimizeJobs.get(id)) : null), [id])
}

/** The team's latest energy run (the ER its rotation needs); null when it has none. */
export function useEnergyNeeds(teamId: string | undefined): EnergyNeeds | null | undefined {
  return useLiveQuery(async () => (teamId ? orNull(await getStorage().energyNeeds.get(teamId)) : null), [teamId])
}

// ---------- settings ----------

/** App settings (the values read at startup until the live query has run). */
export function useSettings(): Settings {
  return useLiveQuery(() => getSettings(), [], getBootInfo()?.settings ?? defaultSettings)
}

/** Slot-scoped values (slot name, last import). */
export function useSlotMeta(): SlotMeta | undefined {
  return useLiveQuery(() => getStorage().meta.all(), [])
}
