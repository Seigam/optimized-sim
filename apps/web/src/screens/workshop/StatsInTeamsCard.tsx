// Workshop character › "Stats in teams": one row per team with the character — where its stats come from (the
// team script's own line, the Workshop setting, both), the team's weapon / set for it, its stats at the start of the
// team's latest run, previews of a change, and an editor for the script's stats line that saves a new script version.
import type { CustomCharacter, MemberKey, Script, Team, WorkshopItem } from '@osim/core'
import { type StartStats, withAddedStats } from '@osim/results'
import { Badge, Button, cn } from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { saveScriptVersion, useRunResult } from '../../data'
import { useTeamStaleness } from '../../sim'
import type { MemberStatSource } from '../team/memberStats'
import { editorLine } from '../team/overview/workshopStatsModel'
import { resultContextFor } from '../team/results/members'
import { useTeamConfig } from '../team/script/useTeamConfig'
import { StatGrid } from './StatsCard'
import { WsCard } from './shared'
import { readTeamScript } from './statsData'
import {
  editedLineStats,
  gearView,
  memberStartStats,
  type OpenedScriptLine,
  previewView,
  type SourceTone,
  type StatValues,
  scriptStatsNote,
  scriptStatsSave,
  startStatsView,
  statSourceView,
} from './statsModel'

export interface TeamStatsEntry {
  team: Team
  /** undefined while loading, null when the team has no script */
  script: Script | null | undefined
  /** where the member's stats come from (undefined while the script loads) */
  source: MemberStatSource | undefined
}

export interface StatsInTeamsCardProps {
  name: string
  element: string
  member: MemberKey
  /** the saved Workshop character (what the teams' configs use) */
  item: CustomCharacter
  items: readonly WorkshopItem[]
  entries: readonly TeamStatsEntry[]
  /** the Workshop stats saved (before) and in the unsaved draft (after), when they differ */
  workshopChange?: { before: Record<string, number>; after: Record<string, number> } | undefined
}

const TONE: Record<SourceTone, string> = {
  normal: 'text-text-2',
  muted: 'text-muted',
  warn: 'text-warn',
  danger: 'text-danger',
}

export function StatsInTeamsCard(props: StatsInTeamsCardProps) {
  const { name, entries } = props
  return (
    <WsCard title="Stats in teams" meta={`${entries.length} ${entries.length === 1 ? 'team' : 'teams'}`}>
      {entries.length === 0 ? (
        <span className="text-13 text-muted">No team has {name} yet.</span>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {entries.map((e) => (
            <TeamStatsRow key={e.team.id} {...props} entry={e} />
          ))}
        </ul>
      )}
      <span className="text-12 leading-[1.45] text-muted">
        Stats at the start of each team's latest run: weapon, set, artifact stats and the buffs that are on from the
        start. A team's own stats line is edited here and saved into its script.
      </span>
    </WsCard>
  )
}

type Message = { tone: 'ok' | 'error' | 'info'; text: string }

function TeamStatsRow({
  entry,
  name,
  element,
  member,
  item,
  items,
  workshopChange,
}: StatsInTeamsCardProps & { entry: TeamStatsEntry }) {
  const { team, script, source } = entry
  // the Script tab numbers the whole config (generated lines first): generate it only when the script has the line
  const current = script?.versions.at(-1)
  const rotationLine = source?.script && 'line' in source.script ? source.script.lineNumber : undefined
  const config = useTeamConfig(
    rotationLine !== undefined ? team : null,
    current ? { n: current.n, rotation: current.rotation } : undefined,
    current?.options,
  )
  const scriptLine =
    rotationLine !== undefined && !config.loading
      ? editorLine(rotationLine, config.config?.regions.rotation.from)
      : undefined
  const view = statSourceView(source, item, scriptLine)
  const gear = gearView({ team, member, item, items, scriptBuilt: source?.scriptBuilt ?? false })
  const staleness = useTeamStaleness(team.id)
  const run = staleness.run
  const result = useRunResult(run && !run.resultDeleted ? run.resultRef : undefined)
  const start = useMemo(
    () =>
      result
        ? memberStartStats(result, { ctx: resultContextFor(team, items), member, gcsimKey: source?.gcsimKey })
        : undefined,
    [result, team, member, source?.gcsimKey, items],
  )
  const upToDate = !!run && !staleness.stale
  const [editor, setEditor] = useState<{ opened: OpenedScriptLine; values: StatValues } | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)

  const openEditor = () => {
    const version = script?.versions.at(-1)
    if (!view.line || !version) return
    setEditor({
      opened: { version: version.n, rotation: version.rotation, line: view.line.line },
      values: { ...view.line.line.stats },
    })
    setMessage(null)
  }

  const onSave = async () => {
    if (!editor) return
    setSaving(true)
    try {
      const latest = await readTeamScript(team.id)
      const plan = scriptStatsSave({ opened: editor.opened, latest: latest?.versions.at(-1), edited: editor.values })
      if (plan.kind === 'changed') {
        setMessage({ tone: 'error', text: plan.message })
        return
      }
      if (plan.kind === 'same' || !latest) {
        setMessage({ tone: 'info', text: 'Nothing to save: these are the stats the script already writes.' })
        return
      }
      const { version, created } = await saveScriptVersion(latest.id, { rotation: plan.rotation, note: scriptStatsNote(name) })
      setEditor(null)
      setMessage({
        tone: 'ok',
        text: created
          ? `Saved as script v${version.n} of ${team.name}. Simulate the team again to see the new stats.`
          : `Script v${version.n} already has these stats.`,
      })
    } catch (e) {
      setMessage({ tone: 'error', text: `Saving the script failed: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setSaving(false)
    }
  }

  const noPreview = !run
    ? 'No preview: the team has not been simulated yet.'
    : staleness.stale
      ? 'No preview: the latest run is out of date (simulate the team again).'
      : 'No preview: the latest run has no start stats for this character.'

  return (
    <li className="flex flex-col gap-2 rounded-tile-sm bg-raised px-3 py-2.5" aria-label={team.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/teams/$teamId"
          params={{ teamId: team.id }}
          className="text-14 font-bold text-text no-underline hover:text-jade"
        >
          {team.name}
        </Link>
        {view.line && !editor && (
          <Button size="xs" onClick={openEditor}>
            Edit
          </Button>
        )}
      </div>
      <dl className="m-0 grid gap-x-3 gap-y-1 text-13" style={{ gridTemplateColumns: 'auto 1fr' }}>
        <dt className="text-muted">Stats</dt>
        <dd className={cn('m-0', TONE[view.tone])}>{view.text}</dd>
        <dt className="text-muted">Weapon</dt>
        <dd className="m-0 text-text-2">
          {gear.weaponFrom === 'script' ? `From ${gear.weapon}` : gear.weapon}
          {gear.weaponFrom !== 'script' && <FromNote from={gear.weaponFrom} />}
        </dd>
        <dt className="text-muted">Set</dt>
        <dd className="m-0 text-text-2">
          {gear.setFrom === 'script' ? `From ${gear.set}` : gear.set}
          {gear.setFrom !== 'script' && <FromNote from={gear.setFrom} />}
        </dd>
      </dl>
      <RunStats
        run={run}
        stale={staleness.stale}
        staleSummary={staleness.summary}
        result={result}
        start={start}
        element={element}
      />
      {workshopChange && view.usesWorkshop && source?.gcsimKey !== undefined && (
        <Preview
          title="After saving the Workshop stats · estimate from the latest run"
          start={upToDate ? start : undefined}
          after={upToDate && start ? withAddedStats(start, workshopChange.before, workshopChange.after) : undefined}
          element={element}
          missing={noPreview}
        />
      )}
      {editor && view.line && (
        <div className="flex flex-col gap-2.5 rounded-tile-sm border border-line bg-card p-3">
          <span className="text-13 font-semibold text-text">
            {name}'s stats in {team.name}'s script{scriptLine !== undefined ? ` (line ${scriptLine})` : ''}
          </span>
          <StatGrid
            element={element}
            values={editor.values}
            onChange={(values) => setEditor({ ...editor, values })}
            label={`${name}'s stats in ${team.name}'s script`}
          />
          <Preview
            title="After the edit · estimate from the latest run"
            start={upToDate ? start : undefined}
            after={
              upToDate && start
                ? withAddedStats(start, editor.opened.line.stats, editedLineStats(editor.opened.line, editor.values))
                : undefined
            }
            element={element}
            missing={noPreview}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" disabled={saving} onClick={() => void onSave()}>
              {saving ? 'Saving…' : "Save to the team's script"}
            </Button>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => setEditor(null)}>
              Cancel
            </Button>
            <span className="text-12 leading-[1.45] text-muted">
              Saves a new version of {team.name}'s script right away, separate from this item's Save.
            </span>
          </div>
        </div>
      )}
      {message && (
        <span
          role="status"
          className={cn(
            'text-12',
            message.tone === 'ok' ? 'text-jade' : message.tone === 'error' ? 'text-danger' : 'text-muted',
          )}
        >
          {message.text}
        </span>
      )}
    </li>
  )
}

function FromNote({ from }: { from: 'team' | 'workshop' }) {
  return <span className="text-muted">{from === 'team' ? ' · team override' : ' · Workshop default'}</span>
}

/** The member's stats at the start of the latest run (or why there are none). */
function RunStats({
  run,
  stale,
  staleSummary,
  result,
  start,
  element,
}: {
  run: ReturnType<typeof useTeamStaleness>['run']
  stale: boolean
  staleSummary: string | undefined
  result: unknown
  start: StartStats | undefined
  element: string
}) {
  let missing: string | undefined
  if (run === undefined) missing = 'Loading the latest run…'
  else if (run === null) missing = 'Not simulated yet'
  else if (run.resultDeleted || result === null) missing = "The latest run's result is no longer stored"
  else if (result === undefined) missing = 'Loading the latest run…'
  else if (!start) missing = 'The latest run has no start stats for this character (simulated with an older engine)'
  if (missing || !start) return <span className="text-13 text-muted">{missing}</span>
  return (
    <div className="flex flex-col gap-1">
      <span className="inline-flex flex-wrap items-center gap-1.5 text-12 text-muted">
        At the start of the latest run
        {stale && (
          <Badge tone="warn" size="sm" title={staleSummary}>
            from an older run
          </Badge>
        )}
      </span>
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1">
        {startStatsView(start, element).map((s) => (
          <div key={s.key} className="flex flex-col">
            <dt className="text-11 text-muted">{s.label}</dt>
            <dd className={cn('m-0 text-13 font-semibold', s.warn ? 'text-warn' : 'text-text')}>
              {s.value}
              {s.warn && <span className="ml-1 text-11 font-normal">({s.warn})</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Start stats now → after a change (only from an up-to-date run). */
function Preview({
  title,
  start,
  after,
  element,
  missing,
}: {
  title: string
  start: StartStats | undefined
  after: StartStats | undefined
  element: string
  missing: string
}) {
  if (!start || !after) return <span className="text-12 text-muted">{missing}</span>
  return (
    <div className="flex flex-col gap-1" role="group" aria-label={title}>
      <span className="text-12 text-muted">{title}</span>
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1">
        {previewView(start, after, element).map((s) => (
          <div key={s.key} className="flex flex-col">
            <dt className="text-11 text-muted">{s.label}</dt>
            <dd className={cn('m-0 text-13 font-semibold', s.warn ? 'text-warn' : s.changed ? 'text-jade' : 'text-text')}>
              {s.changed ? `${s.before} → ${s.value}` : s.value}
              {s.warn && <span className="ml-1 text-11 font-normal">({s.warn})</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
