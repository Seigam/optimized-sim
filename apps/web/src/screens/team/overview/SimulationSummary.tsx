// Simulation summary (EN-Team): team DPS of the latest run with spread, Suggest build /
// Simulate, the out-of-date line, the damage share bar with legend, and run warnings.

import type { StoredRun } from '@osim/storage'
import { Button, IconPlay, Notice, ShareBar, type ShareSegment, Spinner } from '@osim/ui'
import { Link } from '@tanstack/react-router'
import type { TeamSimulation, TeamStaleness } from '../../../sim'
import { fmtInt } from '../../teams/teamsModel'
import { SimRunningPill } from '../TeamLayout'

export interface SimulationSummaryProps {
  teamId: string
  run: StoredRun | null | undefined
  sim: TeamSimulation
  staleness: TeamStaleness
  segments: ShareSegment[]
  canSimulate: boolean
}

export function SimulationSummary({ teamId, run, sim, staleness, segments, canSimulate }: SimulationSummaryProps) {
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button size="lg" asChild>
        <Link to="/teams/$teamId/optimize" params={{ teamId }}>
          Suggest build
        </Link>
      </Button>
      {sim.running ? (
        <SimRunningPill sim={sim} />
      ) : (
        <Button
          variant="primary"
          size="lg"
          disabled={!canSimulate}
          icon={run ? undefined : <IconPlay size={12} />}
          onClick={() => void sim.simulate()}
        >
          Simulate
        </Button>
      )}
    </div>
  )

  return (
    <section
      aria-label="Simulation"
      className="flex min-w-0 flex-[1_1_380px] flex-col gap-3.5 rounded-card bg-card p-[18px]"
    >
      {run === undefined ? (
        <div className="flex flex-1 items-center justify-center py-10">
          <Spinner size={22} label="Loading the latest run" />
        </div>
      ) : run === null ? (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-13 text-muted">Team DPS</div>
              <div className="text-display font-extrabold tracking-[-0.02em] text-muted">—</div>
              <div className="text-13 text-muted">Not simulated yet</div>
            </div>
            {actions}
          </div>
          <ShareBar segments={[]} height={14} label="Damage share" />
          <p className="m-0 text-13 leading-[1.5] text-muted">
            {canSimulate
              ? 'Simulate the team to see its DPS, each member’s share of the damage and the rotation timeline.'
              : 'Add at least one member to simulate the team.'}
          </p>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-13 text-muted">
                Team DPS · {fmtInt(run.summary.iterations || run.iterations)} iterations
              </div>
              <div className="text-display font-extrabold tracking-[-0.02em]">{fmtInt(run.summary.teamDps.mean)}</div>
              <div className="text-13 text-muted">
                <span className="sr-only">Standard deviation </span>±{fmtInt(run.summary.teamDps.sd)} ·{' '}
                <span className="sr-only">range </span>
                {fmtInt(run.summary.teamDps.min)} – {fmtInt(run.summary.teamDps.max)}
              </div>
            </div>
            {actions}
          </div>
          {staleness.stale && !sim.running && (
            <Notice shape="inline">
              {staleness.summary
                ? `${staleness.summary} — result is out of date`
                : 'The inputs changed — result is out of date'}
            </Notice>
          )}
          <ShareBar segments={segments} height={14} label="Damage share" legend />
          {run.summary.warnings.length > 0 && (
            <ul
              aria-label="Run notes"
              className="m-0 flex list-none flex-col gap-1 p-0 text-13 leading-[1.45] text-muted"
            >
              {run.summary.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
