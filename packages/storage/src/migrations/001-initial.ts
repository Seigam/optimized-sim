import type { SlotMigration } from './index'

/** First schema (docs/analysis/03-data-model.md §2). */
export const m001Initial: SlotMigration = {
  version: 1,
  stores: {
    go_db: 'key',
    teams: 'id, updatedAt, name',
    builds: 'id, characterKey, createdAt',
    scripts: 'id, teamId',
    workshop: 'id, kind, updatedAt',
    runs: 'id, teamId, [teamId+createdAt], createdAt',
    run_results: 'id, runId, teamId',
    run_samples: 'id, runId, teamId',
    optimize_jobs: 'id, teamId, [teamId+createdAt], status',
    settings: 'key',
  },
}
