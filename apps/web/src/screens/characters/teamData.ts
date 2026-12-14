// Live team / run / optimizer data for the character screens (one query for all teams,
// instead of a hook per team).
import type { MemberKey, OptimizeJob } from '@osim/core'
import { getStorage } from '@osim/storage'
import { useLiveQuery } from 'dexie-react-hooks'
import type { TeamWithRun } from './characterModel'

/** Every team with its newest manual/compare run. Undefined while loading. */
export function useTeamsWithRuns(): TeamWithRun[] | undefined {
  return useLiveQuery(async () => {
    const st = getStorage()
    const teams = await st.teams.list()
    return Promise.all(teams.map(async (team) => ({ team, latest: await st.runs.latest(team.id) })))
  }, [])
}

/** Finished optimizer jobs for a member, across the teams it is in (newest first). */
export function useMemberOptimizeJobs(member: MemberKey | undefined, teamIds: readonly string[]): OptimizeJob[] | undefined {
  const key = teamIds.join('|')
  return useLiveQuery(async () => {
    if (!member || teamIds.length === 0) return []
    const st = getStorage()
    const jobs = (await Promise.all(teamIds.map((id) => st.optimizeJobs.byTeam(id)))).flat()
    return jobs
      .filter((j) => j.targetCharacter === member && j.status === 'done' && j.results.length > 0)
      .sort((a, b) => b.createdAt - a.createdAt)
  }, [member, key])
}
