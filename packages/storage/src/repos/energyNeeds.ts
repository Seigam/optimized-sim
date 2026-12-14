import type { EnergyNeeds } from '@osim/core'
import type { SlotDB } from '../schema'

/**
 * The latest energy run of each team (the ER its rotation needs; @osim/optimizer energy.ts). Derived data: one record
 * per team, replaced by every new calculation, deleted with the team, cleared by a backup restore, not in backups.
 */
export class EnergyNeedsRepo {
  constructor(private readonly db: SlotDB) {}

  get(teamId: string): Promise<EnergyNeeds | undefined> {
    return this.db.energy_needs.get(teamId)
  }

  /** Stores the team's record, replacing the previous one. */
  async save(record: EnergyNeeds): Promise<EnergyNeeds> {
    await this.db.energy_needs.put(record)
    return record
  }

  async delete(teamId: string): Promise<void> {
    await this.db.energy_needs.delete(teamId)
  }
}
