// Pure helpers for the member cards (EN-Team): set bonus line, key stat chips, and per-member
// results from a run summary.
import type { CharacterRunSummary, MemberKey } from '@osim/core'
import { fmtCompact, fmtInt, fmtOne, shortSetName } from '../../teams/teamsModel'

/**
 * Active set bonuses of the equipped artifacts: "Emblem ×4", "Gladiator ×2 + Shimenawa ×2";
 * undefined when no set has two pieces. `nameOf` gives the full set name.
 */
export function setBonusLine(
  setKeys: readonly (string | undefined)[],
  nameOf: (setKey: string) => string,
): string | undefined {
  const counts = new Map<string, number>()
  for (const k of setKeys) if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
  const parts = [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${shortSetName(nameOf(k))} ×${n >= 4 ? 4 : 2}`)
  return parts.length ? parts.join(' + ') : undefined
}

export type MemberRole = 'dps' | 'support'

/** Support when the member did less than 10% of the team's damage in the last run; DPS otherwise. */
export function memberRole(share: number | undefined): MemberRole {
  return share !== undefined && share < 0.1 ? 'support' : 'dps'
}

export interface StatChip {
  key: string
  label: string
  value: string
  /** warn: e.g. CRIT Rate above 100% (Workshop members' run chips, workshopStatsModel.ts) */
  tone?: 'warn' | undefined
  /** chip tooltip */
  title?: string | undefined
}

/**
 * Three key stats in GO units (25 = 25%): CR / CD / ER for damage dealers;
 * HP / ER / Heal (or EM when the member does not heal) for supports.
 */
export function keyStatChips(stats: Readonly<Record<string, number>>, role: MemberRole): StatChip[] {
  const v = (k: string) => stats[k] ?? 0
  if (role === 'support') {
    const heal = v('heal_')
    return [
      { key: 'hp', label: 'HP', value: fmtCompact(v('hp')) },
      { key: 'enerRech_', label: 'ER', value: fmtInt(v('enerRech_')) },
      heal > 0
        ? { key: 'heal_', label: 'Heal', value: `${fmtOne(heal)}%` }
        : { key: 'eleMas', label: 'EM', value: fmtInt(v('eleMas')) },
    ]
  }
  return [
    { key: 'critRate_', label: 'CR', value: fmtOne(v('critRate_')) },
    { key: 'critDMG_', label: 'CD', value: fmtOne(v('critDMG_')) },
    { key: 'enerRech_', label: 'ER', value: fmtInt(v('enerRech_')) },
  ]
}

export interface MemberResult {
  /** 0–1 share of team DPS */
  share: number
  dps: number
}

/**
 * Per-member results of a run. Characters are matched by `member`; when the summary has no
 * member keys but the same number of characters as the team, by position (team order).
 */
export function memberResults(
  members: readonly MemberKey[],
  characters: readonly CharacterRunSummary[] | undefined,
): Map<MemberKey, MemberResult> {
  const out = new Map<MemberKey, MemberResult>()
  if (!characters) return out
  const byPosition = characters.length === members.length && characters.every((c) => c.member === undefined)
  members.forEach((m, i) => {
    const c = characters.find((x) => x.member === m) ?? (byPosition ? characters[i] : undefined)
    if (c) out.set(m, { share: c.share, dps: c.dps.mean })
  })
  return out
}

/** The member with the highest share (undefined without results). */
export function topMember(results: ReadonlyMap<MemberKey, MemberResult>): MemberKey | undefined {
  let best: MemberKey | undefined
  let bestShare = -1
  for (const [m, r] of results) {
    if (r.share > bestShare) {
      best = m
      bestShare = r.share
    }
  }
  return best
}
