// Run glue: team → config (config-gen) → validate → run (sim-runtime) → summary (results) →
// saveRun, plus staleness and the rotation timeline. Screens import from '../../sim'.
import { defaultRotation, memberGcsimKeys } from '@osim/config-gen'
import type { MemberKey, WorkshopItem } from '@osim/core'
import { getInventory } from '@osim/inventory'

export { useEngineInfo, useRunTimeline, useSimulateTeam, useTeamStaleness } from './hooks'
export { attachMembers, cancelTeamSimulation, isSimulating, simulateTeam, simulationState } from './simulate'
export { buildTimeline, rotationPeriod } from './timeline'
export type * from './types'

/**
 * Starter rotation (gcsl) for a new team: every member uses skill and burst in a loop. Members in slot order. Pass the
 * Workshop items so members bound to an engine character get its key (`pingmo`, not `osimcustom1`).
 */
export function defaultRotationFor(members: readonly MemberKey[], workshop?: readonly WorkshopItem[]): string {
  const keys = memberGcsimKeys(members, getInventory(), workshop)
  return defaultRotation(members.map((m) => keys[m] ?? '').filter(Boolean))
}
