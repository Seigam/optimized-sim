// Team Overview member card of a Workshop character (EN-Team has none): where its artifact stats come from in this
// team (the Workshop item's setting and / or the team script's own `<name> add stats …;` statement, which add up), and
// CR / CD / ER chips from the latest run's start stats (gcsim's snapshot) — GO's formula cannot compute these
// characters. Pure: no React.
import type { CustomCharacter, MemberKey } from '@osim/core'
import type { ResultMember, StartStats } from '@osim/results'
import { type MemberStatSource, workshopAddsStats, workshopStatsMode } from '../memberStats'
import { fmtPct } from '../results/format'
import { critExcess, critExcessTitle } from '../results/startStatsModel'
import type { StatChip } from './memberDetails'

/** A piece of the stats line: plain text, a link to the Workshop item page, or a link to the team's Script tab. */
export type StatSourcePart = { kind: 'text' | 'workshop' | 'script'; text: string }

export interface StatSourceView {
  parts: StatSourcePart[]
  /** warn: the stats add up from two places, or there are none */
  tone: 'muted' | 'warn'
  /** the longer explanation (tooltip) */
  title: string
}

const text = (t: string): StatSourcePart => ({ kind: 'text', text: t })
const workshop = (t: string): StatSourcePart => ({ kind: 'workshop', text: t })
const script = (t: string): StatSourcePart => ({ kind: 'script', text: t })
const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`)

/**
 * The Script tab's line of a statement on rotation line `lineNumber` (1-based, as memberStatSource gives it): the
 * editor shows the whole config, the generated lines before the rotation first. `rotationFrom` = the generated
 * config's `regions.rotation.from`; undefined (config not generated) → undefined.
 */
export function editorLine(lineNumber: number, rotationFrom: number | undefined): number | undefined {
  return rotationFrom === undefined ? undefined : Math.max(1, rotationFrom) + lineNumber - 1
}

/**
 * The stats line of a Workshop member. `item` = its Workshop character (for "custom" stats without values);
 * `scriptLine` = the Script tab's line of the script's statement (editorLine), when known.
 */
export function statSourceView(args: {
  source: MemberStatSource
  item: Pick<CustomCharacter, 'simulation'> | undefined
  name: string
  scriptLine?: number | undefined
}): StatSourceView {
  const { source, item, name } = args
  const key = source.gcsimKey
  const statement = (rest: string) => (key ? `"${key} ${rest}"` : `"${rest}"`)
  const mode = item ? workshopStatsMode(item) : (source.workshop ?? 'none')
  const adds = item ? workshopAddsStats(item) : mode !== 'none'
  const wsLabel = mode === 'custom' ? 'custom' : 'typical'
  const lineText = args.scriptLine !== undefined ? ` (line ${args.scriptLine})` : ''
  const written = source.script

  if (source.scriptBuilt) {
    const stats =
      written && 'line' in written ? ` Its stats are the script's ${statement('add stats')} statement${lineText}.` : ''
    return {
      parts: [script('Built by the script')],
      tone: 'muted',
      title: `The script's own ${statement('char')} line writes ${name}'s build: the Workshop item's setup and stats are not used.${stats}`,
    }
  }

  const addUp = adds ? [workshop('Workshop item'), text(` (${wsLabel}) + `)] : []
  const wholeBuild = "If the statement is the whole build, set the Workshop item's stats to None."

  if (written && 'problem' in written)
    return {
      parts: [text('Stats: '), ...addUp, script("the team's script"), text(' — check its stats statement')],
      tone: 'warn',
      title: adds
        ? `${sentence(written.problem)} gcsim adds the script's stats up with the Workshop item's ${wsLabel} stats. ${wholeBuild}`
        : sentence(written.problem),
    }

  if (written)
    return adds
      ? {
          parts: [text('Stats: '), ...addUp, script(`the team's script${lineText}`), text(' — they add up')],
          tone: 'warn',
          title: `gcsim adds up both: the script's ${statement('add stats …;')} statement${lineText} and the Workshop item's ${wsLabel} stats. ${wholeBuild}`,
        }
      : {
          parts: [text('Stats: '), script(`the team's script${lineText}`)],
          tone: 'muted',
          title: `${name}'s artifact stats are the script's ${statement('add stats …;')} statement${lineText}; the Workshop item adds none.`,
        }

  if (adds)
    return {
      parts: [text('Stats: '), workshop(`Workshop item · ${wsLabel}`)],
      tone: 'muted',
      title:
        wsLabel === 'typical'
          ? `The Workshop item's typical artifact stats (main stats and typical substats). A ${statement('add stats …;')} statement in the team's script would add up with them.`
          : `The Workshop item's own artifact stats (Custom). A ${statement('add stats …;')} statement in the team's script would add up with them.`,
    }

  return {
    parts: [
      text('No artifact stats: the '),
      workshop('Workshop item'),
      text(' has none and the '),
      script('script'),
      text(' adds none'),
    ],
    tone: 'warn',
    title: `${name} is simulated without artifact stats. Choose stats in the Workshop item, or write ${statement('add stats …;')} in the team's script.`,
  }
}

/** Tooltip of the run chips. */
export const START_STATS_TITLE = 'At the start of the latest run (before buffs that start later)'

/** CR / CD / ER at the start of a run (% with the bases: ER 127.5%); CRIT Rate above 100% in the warn tone. */
export function startStatChips(start: StartStats): StatChip[] {
  const over = critExcess(start.cr)
  return [
    {
      key: 'cr',
      label: 'CR',
      value: fmtPct(start.cr),
      ...(over !== undefined ? { tone: 'warn' as const, title: critExcessTitle(over) } : {}),
    },
    { key: 'cd', label: 'CD', value: fmtPct(start.cd) },
    { key: 'er', label: 'ER', value: fmtPct(start.er) },
  ]
}

/** Start stats of the result's characters by team member (members the result could not name are left out). */
export function startStatsByMember(members: readonly ResultMember[]): Map<MemberKey, StartStats> {
  const out = new Map<MemberKey, StartStats>()
  for (const m of members) if (m.member !== undefined && m.start) out.set(m.member as MemberKey, m.start)
  return out
}

export type RunStatsView =
  | { kind: 'loading' }
  | { kind: 'message'; text: string; title?: string }
  | { kind: 'chips'; chips: StatChip[]; stale: boolean; title: string }

/**
 * The run chips of a member. `run`: undefined while loading, null when the team never ran, else whether it is out of
 * date; `starts`: the latest run's start stats by member (undefined while its result loads).
 */
export function runStatsView(args: {
  run: { stale: boolean; summary?: string | undefined } | null | undefined
  starts: ReadonlyMap<MemberKey, StartStats> | undefined
  member: MemberKey
}): RunStatsView {
  const { run, starts } = args
  if (run === undefined) return { kind: 'loading' }
  if (run === null) return { kind: 'message', text: 'Simulate to see stats' }
  if (!starts) return { kind: 'loading' }
  const start = starts.get(args.member)
  if (!start)
    return {
      kind: 'message',
      text: 'Run again to see stats',
      title: 'The latest run has no start stats for this character (an older engine, or it joined the team later)',
    }
  return {
    kind: 'chips',
    chips: startStatChips(start),
    stale: run.stale,
    title: run.stale
      ? `${START_STATS_TITLE}. The run is out of date${run.summary ? `: ${run.summary}` : ''}`
      : START_STATS_TITLE,
  }
}
