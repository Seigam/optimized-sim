// React glue for the Workshop members' stats on the team Overview (workshopStatsModel.ts): the team script's latest
// version (where the stats come from), the generated config (the Script tab's line numbers) and the latest run's
// full result (start stats), each loaded only when a Workshop member needs it.
import type { MemberKey, Team, WorkshopItem } from '@osim/core'
import { getInventory } from '@osim/inventory'
import { resultMembers, type StartStats } from '@osim/results'
import type { StoredRun } from '@osim/storage'
import { useMemo } from 'react'
import { useRunResult, useTeamScript } from '../../../data'
import type { TeamStaleness } from '../../../sim'
import type { MemberInfo } from '../../teams/members'
import { type MemberStatSource, memberStatSource } from '../memberStats'
import { resultContextFor } from '../results/members'
import { useTeamConfig } from '../script/useTeamConfig'
import {
  editorLine,
  type RunStatsView,
  runStatsView,
  type StatSourceView,
  startStatsByMember,
  statSourceView,
} from './workshopStatsModel'

export interface WorkshopMemberStats {
  /** undefined while the script loads (or it could not be read) */
  source: StatSourceView | undefined
  run: RunStatsView
}

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn()
  } catch {
    return undefined
  }
}

/** Stats line and run chips of every Workshop member (`custom:<id>` with its item) of the team. */
export function useWorkshopMemberStats(args: {
  team: Team | null | undefined
  members: readonly MemberInfo[]
  items: readonly WorkshopItem[] | undefined
  run: StoredRun | null | undefined
  staleness: TeamStaleness
}): Map<MemberKey, WorkshopMemberStats> {
  const { team, members, items, run, staleness } = args
  const workshopMembers = useMemo(() => members.filter((m) => m.kind === 'custom' && m.custom), [members])
  const any = workshopMembers.length > 0

  // where the stats come from: the latest script version
  const script = useTeamScript(any ? team?.id : undefined)
  const current = script?.versions.at(-1)
  const sources = useMemo(() => {
    const out = new Map<MemberKey, MemberStatSource>()
    if (!team || !items || script === undefined) return out
    const rotation = current?.rotation ?? ''
    for (const m of workshopMembers) {
      const s = safe(() => memberStatSource({ team, member: m.member, rotation, items, gender: getInventory().gender }))
      if (s) out.set(m.member, s)
    }
    return out
  }, [team, items, script, current, workshopMembers])

  // the Script tab numbers the whole config (generated lines first): generate it only when a line is named
  const needsLines = [...sources.values()].some((s) => s.script !== undefined && 'line' in s.script)
  const config = useTeamConfig(
    needsLines ? team : null,
    current ? { n: current.n, rotation: current.rotation } : undefined,
    current?.options,
  )
  // the line waits for the config (no number first, then one); a config that cannot be generated → no number
  const linesPending = needsLines && config.loading
  const rotationFrom = config.config?.regions.rotation.from

  // start stats of the latest run
  const result = useRunResult(any && run && !run.resultDeleted ? run.resultRef : undefined)
  const starts = useMemo((): Map<MemberKey, StartStats> | undefined => {
    if (!any || !run) return undefined
    if (run.resultDeleted || result === null) return new Map()
    if (result === undefined) return undefined
    return startStatsByMember(resultMembers(result, resultContextFor(team, items)))
  }, [any, run, result, team, items])

  return useMemo(() => {
    const out = new Map<MemberKey, WorkshopMemberStats>()
    const runState =
      run === undefined ? undefined : run === null ? null : { stale: staleness.stale, summary: staleness.summary }
    for (const m of workshopMembers) {
      const s = linesPending ? undefined : sources.get(m.member)
      const line = s?.script !== undefined && 'line' in s.script ? s.script.lineNumber : undefined
      out.set(m.member, {
        source: s
          ? statSourceView({
              source: s,
              item: m.custom,
              name: m.name,
              scriptLine: line !== undefined ? editorLine(line, rotationFrom) : undefined,
            })
          : undefined,
        run: runStatsView({ run: runState, starts, member: m.member }),
      })
    }
    return out
  }, [workshopMembers, sources, linesPending, rotationFrom, run, staleness.stale, staleness.summary, starts])
}
