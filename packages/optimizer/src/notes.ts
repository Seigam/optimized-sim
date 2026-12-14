// Plain-English notes on a finished (or running) job: where formula and
// simulation disagree, ties inside the confidence intervals, the current build.
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import type { OptimizeCandidate, OptimizeJob } from '@osim/core'
import { characterName, type Inventory, statShortName } from '@osim/inventory'
import { indistinguishable } from './halving'

export function ordinal(n: number): string {
  const s = n % 100
  if (s >= 11 && s <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

const pct = (v: number | undefined) => `${Math.round(v ?? 0)}%`

/** "ATK% sands, Crit Rate circlet": main stats of `a` that differ from `b`. */
export function mainStatDifference(inv: Inventory, a: OptimizeCandidate, b: OptimizeCandidate): string {
  const parts: string[] = []
  for (const slot of ['sands', 'goblet', 'circlet'] as const) {
    const x = inv.artifact(a.artifactIds[slot])
    const y = inv.artifact(b.artifactIds[slot])
    if (x && y && x.mainStatKey !== y.mainStatKey) parts.push(`${statShortName(x.mainStatKey)} ${slot}`)
  }
  return parts.join(', ')
}

const simOf = (c: OptimizeCandidate) => (c.sim ? { mean: c.sim.mean, sd: c.sim.sd, iterations: c.sim.iterations } : undefined)

/** Notes for the results screen (empty when there is nothing to say). */
export function jobNotes(inv: Inventory, job: Pick<OptimizeJob, 'results' | 'current' | 'targetCharacter' | 'mode'>): string[] {
  const notes: string[] = []
  const charKey: CharacterKey = job.targetCharacter
  const name = characterName(charKey, inv.gender)
  const simulated = job.results.filter((c) => c.sim && c.simRank !== undefined)
  if (!simulated.length) return notes
  const simBest = simulated.find((c) => c.simRank === 1)
  const formulaBest = simulated.reduce<OptimizeCandidate | undefined>(
    (best, c) => (c.targetRank !== undefined && (!best || c.targetRank < (best.targetRank ?? Infinity)) ? c : best),
    undefined
  )
  if (simBest && formulaBest && formulaBest !== simBest && formulaBest.simRank !== undefined) {
    const diff = mainStatDifference(inv, formulaBest, simBest)
    const reasons: string[] = []
    const erF = formulaBest.stats['enerRech_']
    const erS = simBest.stats['enerRech_']
    if (erF !== undefined && erS !== undefined && erS - erF >= 5) reasons.push(`ER falls to ${pct(erF)} (the simulation’s best has ${pct(erS)})`)
    const wF = formulaBest.sim?.energyWaitS
    const wS = simBest.sim?.energyWaitS ?? 0
    if (wF !== undefined && wF - wS > 0.05) reasons.push(`${name} waits ${(wF - wS).toFixed(1)} s longer for energy per run`)
    const rankWord = formulaBest.targetRank === 1 ? '1st' : ordinal(formulaBest.targetRank ?? 1)
    notes.push(
      `The build ranked ${rankWord} by formula${diff ? ` (${diff})` : ''} is ${ordinal(formulaBest.simRank)} in simulation` +
        (reasons.length ? `: ${reasons.join(' and ')}` : '') +
        '. The formula can’t see this; the simulation can.'
    )
  }
  const [a, b] = [simulated[0], simulated[1]]
  const sa = a && simOf(a)
  const sb = b && simOf(b)
  if (sa && sb && a.sim?.round === b.sim?.round && indistinguishable(sa, sb))
    notes.push(`#1 and #2 are statistically indistinguishable: their 95% intervals overlap (${sa.iterations.toLocaleString('en')} iterations each).`)
  const cur = job.current?.sim
  if (cur && sa && a) {
    if (cur.mean >= sa.mean) notes.push(`No candidate beats ${name}’s current build in simulation.`)
    else if (indistinguishable(sa, { mean: cur.mean, sd: cur.sd, iterations: cur.iterations }))
      notes.push(`The best build is within the noise of ${name}’s current build.`)
  }
  return notes
}
