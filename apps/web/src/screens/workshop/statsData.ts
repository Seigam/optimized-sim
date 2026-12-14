// Live scripts of the teams a Workshop character is in (one query for all teams instead of a hook per team), and a
// fresh read of one team's script before saving an edit to it.
import type { Script } from '@osim/core'
import { getStorage } from '@osim/storage'
import { useLiveQuery } from 'dexie-react-hooks'

/** team id → its script (null: none). Undefined while loading. */
export function useTeamScripts(teamIds: readonly string[]): Record<string, Script | null> | undefined {
  const key = teamIds.join('|')
  return useLiveQuery(async () => {
    const st = getStorage()
    const scripts = await Promise.all(teamIds.map((id) => st.scripts.byTeam(id)))
    return Object.fromEntries(teamIds.map((id, i) => [id, scripts[i] ?? null]))
  }, [key])
}

/** The team's script as stored right now (not the live query's last value). */
export async function readTeamScript(teamId: string): Promise<Script | null> {
  return (await getStorage().scripts.byTeam(teamId)) ?? null
}
