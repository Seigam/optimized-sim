// Text for a running simulation, shared by the team card, the team header and the overview.
import type { SimPhase, SimProgress } from '../../sim'
import { fmtInt, progressFraction } from './teamsModel'

/** "Preparing…", "Simulating 42% · 38,120 DPS so far", "Saving the result…". */
export function simRunningText(
  sim: { phase: SimPhase; progress?: SimProgress | undefined },
  opts: { short?: boolean } = {},
): string {
  switch (sim.phase) {
    case 'preparing':
      return opts.short ? 'Preparing…' : 'Preparing the simulation…'
    case 'saving':
      return opts.short ? 'Saving…' : 'Saving the result…'
    default: {
      const pct = `${Math.round(progressFraction(sim.progress) * 100)}%`
      const mean = sim.progress?.dpsMean
      const dps = mean !== undefined && mean > 0 ? ` · ${fmtInt(mean)} DPS${opts.short ? '' : ' so far'}` : ''
      return `Simulating ${pct}${dps}`
    }
  }
}
