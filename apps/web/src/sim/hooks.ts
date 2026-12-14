// React hooks over the run glue: simulation state per team, staleness of the latest run,
// rotation timeline of a run, engine info.
import { memberLabel, staleReasons, staleSummary, teamFingerprint } from '@osim/config-gen'
import type { MemberKey } from '@osim/core'
import { getInventory } from '@osim/inventory'
import { type EngineInfo, engineInfo, loadEngineInfo } from '@osim/sim-runtime'
import type { StoredRun } from '@osim/storage'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  useAllWorkshopItems,
  useBuilds,
  useInventoryVersion,
  useLatestRun,
  useRunSample,
  useTeam,
  useTeamScript,
} from '../data'
import { cancelTeamSimulation, simulateTeam, simulationState, subscribeSimulations } from './simulate'
import { buildTimeline } from './timeline'
import type { RunTimeline, SimulateOptions, TeamSimulation, TeamStaleness } from './types'

/** Simulation state of a team + simulate / cancel. Global per team. */
export function useSimulateTeam(teamId: string | undefined): TeamSimulation {
  const state = useSyncExternalStore(subscribeSimulations, () => simulationState(teamId))
  const simulate = useCallback(
    (opts?: SimulateOptions) => (teamId ? simulateTeam(teamId, opts) : Promise.resolve(undefined)),
    [teamId],
  )
  const cancel = useCallback(() => {
    if (teamId) cancelTeamSimulation(teamId)
  }, [teamId])
  const running = state.phase === 'preparing' || state.phase === 'running' || state.phase === 'saving'
  return useMemo(() => ({ ...state, running, simulate, cancel }), [state, running, simulate, cancel])
}

/** /engine/version.json (undefined while loading or when it failed). */
export function useEngineInfo(): EngineInfo | undefined {
  const [info, setInfo] = useState<EngineInfo | undefined>(engineInfo())
  useEffect(() => {
    if (info) return
    let live = true
    loadEngineInfo().then(
      (v) => live && setInfo(v),
      () => {},
    )
    return () => {
      live = false
    }
  }, [info])
  return info
}

/** Whether the team's latest run still matches its inputs, and if not, why. */
export function useTeamStaleness(teamId: string | undefined): TeamStaleness {
  const team = useTeam(teamId)
  const script = useTeamScript(teamId)
  const run = useLatestRun(teamId)
  const workshop = useAllWorkshopItems()
  const needsBuilds = !!team && Object.values(team.loadouts).some((l) => l?.kind === 'saved')
  const builds = useBuilds()
  const invVersion = useInventoryVersion()
  const engine = useEngineInfo()

  return useMemo((): TeamStaleness => {
    if (
      run === undefined ||
      team === undefined ||
      script === undefined ||
      workshop === undefined ||
      (needsBuilds && builds === undefined)
    )
      return { run: run === undefined ? undefined : run, stale: false, reasons: [], summary: undefined }
    if (!run || !team || !script) return { run: run ?? null, stale: false, reasons: [], summary: undefined }
    const version = script.versions.at(-1)
    if (!version) return { run, stale: false, reasons: [], summary: undefined }
    const current = teamFingerprint({
      team,
      version,
      inventory: getInventory(),
      workshop,
      builds: builds ?? [],
      // until version.json is loaded, assume the run's engine (no false "engine updated")
      engineVersion: engine?.hash ?? run.fingerprint.engineVersion,
    })
    const reasons = staleReasons(run, current, {
      member: (m: MemberKey) => memberLabel(m, workshop),
      workshop: (id) => {
        const it = workshop.find((w) => w.id === id)
        return it
          ? `Workshop ${it.kind === 'correction' ? 'fix' : it.kind === 'artifactSet' ? 'artifact set' : it.kind} "${it.name}"`
          : undefined
      },
      currentScriptVersion: version.n,
    })
    return { run, stale: reasons.length > 0, reasons, summary: staleSummary(reasons) }
    // invVersion stands for the inventory content
  }, [run, team, script, workshop, builds, needsBuilds, engine, invVersion])
}

/**
 * Rotation timeline of a run from its event-log sample: undefined while loading, null when the
 * run has no (readable) sample.
 */
export function useRunTimeline(run: StoredRun | null | undefined): RunTimeline | null | undefined {
  const sample = useRunSample(run?.sampleRef)
  return useMemo(() => {
    if (run === undefined) return undefined
    if (!run?.sampleRef) return null
    if (sample === undefined) return undefined
    if (sample === null) return null
    const members = run.summary.characters.map((c) => c.member)
    const keys = run.summary.characters.map((c) => c.key)
    return buildTimeline(sample, members, keys)
  }, [run, sample])
}
