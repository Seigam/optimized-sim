import { m001Initial } from './001-initial'
import type { SlotMigration } from './index'

/**
 * `energy_needs`: the latest energy run of each team (EnergyNeeds, the ER the rotation needs), keyed by teamId.
 * A new, empty table: nothing to move, so no upgrade function (the other tables are unchanged).
 */
export const m002EnergyNeeds: SlotMigration = {
  version: 2,
  stores: {
    ...m001Initial.stores,
    energy_needs: 'teamId, createdAt',
  },
}
