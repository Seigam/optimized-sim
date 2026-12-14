// RunSummary: the small summary stored with every run (screens list runs from it, not from the full result).
import type { MemberKey, RunSummary } from '@osim/core'
import { type ResultContext, resultMembers } from './characters'
import { failureNotes } from './failures'
import { asResult, durationOf, iterationsOf, num, overview, stat, statsOf } from './read'

export function summarizeResult(result: unknown, ctx?: ResultContext): RunSummary {
  const st = statsOf(result)
  const teamDps = overview(st.dps)
  const members = resultMembers(result, ctx)
  const charTotal = members.reduce((s, m) => s + num(st.character_dps?.[m.index]?.mean), 0)
  const denom = charTotal > 0 ? charTotal : teamDps.mean
  const elements: Record<string, number> = {}
  for (const [k, v] of Object.entries(st.element_dps ?? {})) elements[k] = num(v.mean)
  return {
    teamDps,
    characters: members.map((m) => {
      const dps = stat(st.character_dps?.[m.index])
      return {
        key: m.key,
        ...(m.member !== undefined ? { member: m.member as MemberKey } : {}),
        dps,
        share: denom > 0 ? dps.mean / denom : 0,
      }
    }),
    elements,
    durationS: durationOf(result),
    iterations: iterationsOf(result),
    warnings: resultWarnings(result, ctx),
  }
}

/** Warning lines for a run: actions that waited (energy, cooldowns …), overlapping targets, incomplete characters. */
export function resultWarnings(result: unknown, ctx?: ResultContext): string[] {
  const out = failureNotes(result, ctx)
    .filter((n) => n.severity === 'warning')
    .map((n) => n.message)
  const r = asResult(result)
  if (r.statistics?.warnings?.target_overlap) out.push('Some targets overlap: AoE hits may count more than once')
  for (const key of r.incomplete_characters ?? [])
    out.push(`${key} is not complete in the simulation engine; results may be off`)
  return out
}
