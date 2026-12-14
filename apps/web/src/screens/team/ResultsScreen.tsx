// Team › Results (EN-Results): the full report of one run — summary cards, DPS distribution, element and
// reaction shares, per-character table, stats at the start, buff impact, damage over time with field time, and the
// debug iteration's event log (hits and stints open their buff breakdown). Route /teams/$teamId/results shows the
// latest run; /results/$runId a chosen one.
import {
  characterTable,
  damageOverTime,
  dpsDistribution,
  elementShares,
  engineBuffSource,
  eventLog,
  fieldTimeline,
  reactionCounts,
  resultMembers,
  resultOverview,
  sampleHits,
} from '@osim/results'
import type { StoredRun } from '@osim/storage'
import {
  Button,
  Card,
  EmptyState,
  IconCopy,
  IconInfo,
  IconLink,
  IconPlay,
  IconRefresh,
  Notice,
  Select,
  Spinner,
} from '@osim/ui'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import {
  useAllWorkshopItems,
  useLatestRun,
  useRun,
  useRunResult,
  useRuns,
  useTeam,
  useTeamScript,
  useWorkshopItemsById,
} from '../../data'
import { useSimulateTeam } from '../../sim'
import { BuffImpactCard } from './results/BuffImpactCard'
import { resultBuffSources } from './results/buffNames'
import { CharacterTableCard } from './results/CharacterTableCard'
import { DistributionCard } from './results/DistributionCard'
import { EventLogCard } from './results/EventLogCard'
import { fmt1, fmtDate, fmtInt } from './results/format'
import { resultContextFor } from './results/members'
import { ElementCard, ReactionsCard } from './results/SharesCards'
import { StartStatsCard } from './results/StartStatsCard'
import { SummaryCards } from './results/SummaryCards'
import { TimeCard } from './results/TimeCard'
import { useSampleFor } from './results/useSample'
import { useTeamConfig } from './script/useTeamConfig'
import { SimRunningPill, TeamHeaderActions } from './TeamLayout'

const USES_EXTENSION = /\bosim_buff\b|\bosimcustom[1-4]\b/

function useInView<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true)
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => io.disconnect()
  })
  return [ref, seen]
}

function copy(text: string): Promise<void> {
  return navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('Clipboard is not available'))
}

export function ResultsScreen() {
  const { teamId } = useParams({ from: '/teams/$teamId' })
  const { runId } = useParams({ strict: false }) as { runId?: string }
  const navigate = useNavigate()
  const team = useTeam(teamId)
  const latest = useLatestRun(teamId)
  const chosen = useRun(runId)
  const run = runId ? chosen : latest
  const runs = useRuns(teamId, { origin: ['manual', 'compare'], limit: 30 })
  const sim = useSimulateTeam(teamId)
  const [copied, setCopied] = useState<'config' | 'link' | null>(null)

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 1600)
    return () => clearTimeout(t)
  }, [copied])

  const runAgain = async () => {
    const id = await sim.simulate()
    if (id) void navigate({ to: '/teams/$teamId/results/$runId', params: { teamId, runId: id } })
  }

  const actions = (
    <TeamHeaderActions>
      <Button
        size="lg"
        icon={<IconCopy size={16} />}
        disabled={!run}
        onClick={() =>
          run &&
          copy(run.config).then(
            () => setCopied('config'),
            () => {},
          )
        }
      >
        {copied === 'config' ? 'Copied' : 'Copy config'}
      </Button>
      <Button
        size="lg"
        icon={<IconLink size={16} />}
        disabled={!run}
        onClick={() => {
          if (!run) return
          const url = new URL(
            `/teams/${encodeURIComponent(teamId)}/results/${encodeURIComponent(run.id)}`,
            window.location.origin,
          )
          copy(url.toString()).then(
            () => setCopied('link'),
            () => {},
          )
        }}
      >
        {copied === 'link' ? 'Link copied' : 'Share link'}
      </Button>
      {sim.running ? (
        <SimRunningPill sim={sim} />
      ) : (
        <Button
          size="lg"
          variant="primary"
          icon={<IconRefresh size={16} strokeWidth={2.6} />}
          disabled={!team}
          onClick={() => void runAgain()}
        >
          Run again
        </Button>
      )}
    </TeamHeaderActions>
  )

  if (team === undefined || run === undefined) {
    return (
      <>
        {actions}
        <div className="flex min-h-[240px] items-center justify-center">
          <Spinner size={24} label="Loading results" />
        </div>
      </>
    )
  }

  if (run === null) {
    return (
      <>
        {actions}
        <NoRun
          teamId={teamId}
          teamExists={!!team}
          notFound={!!runId}
          onSimulate={() => void runAgain()}
          running={sim.running}
        />
      </>
    )
  }

  return (
    <>
      {actions}
      <RunReport key={run.id} run={run} runs={runs} latestId={latest?.id} teamId={teamId} />
    </>
  )
}

function NoRun({
  teamId,
  teamExists,
  notFound,
  onSimulate,
  running,
}: {
  teamId: string
  teamExists: boolean
  notFound: boolean
  onSimulate: () => void
  running: boolean
}) {
  const navigate = useNavigate()
  const [seeding, setSeeding] = useState(false)
  const seed = async () => {
    setSeeding(true)
    try {
      const { seedSampleRun } = await import('./results/devSeed')
      const out = await seedSampleRun(teamExists ? teamId : undefined)
      await navigate({ to: '/teams/$teamId/results/$runId', params: { teamId: out.teamId, runId: out.run.id } })
    } finally {
      setSeeding(false)
    }
  }
  return (
    <Card padding="lg">
      <EmptyState
        icon={<IconPlay size={20} />}
        title={notFound ? 'This run no longer exists' : 'No simulation yet'}
        description={
          notFound
            ? 'It was deleted, or its team was. The latest run of the team is still available.'
            : 'Simulate the team to see its DPS distribution, damage shares, field time and the event log here.'
        }
        action={
          <>
            {notFound ? (
              <Button variant="primary" asChild>
                <Link to="/teams/$teamId/results" params={{ teamId }}>
                  Show the latest run
                </Link>
              </Button>
            ) : (
              <Button
                variant="primary"
                icon={running ? <Spinner size={14} /> : <IconPlay size={14} />}
                disabled={!teamExists || running}
                onClick={onSimulate}
              >
                Simulate
              </Button>
            )}
            <Button asChild>
              <Link to="/teams/$teamId/script" params={{ teamId }}>
                Open the script
              </Link>
            </Button>
            {import.meta.env.DEV && (
              <Button variant="dashed" disabled={seeding} onClick={() => void seed()}>
                {seeding ? 'Loading…' : 'Load sample run (dev)'}
              </Button>
            )}
          </>
        }
      />
    </Card>
  )
}

function RunPicker({
  runs,
  run,
  latestId,
  teamId,
}: {
  runs: StoredRun[] | undefined
  run: StoredRun
  latestId: string | undefined
  teamId: string
}) {
  const navigate = useNavigate()
  const list = runs ?? [run]
  const options = (list.some((r) => r.id === run.id) ? list : [run, ...list]).map((r) => ({
    value: r.id,
    label: `${r.id === latestId ? 'Latest · ' : ''}${fmtDate(r.createdAt)} · ${fmtInt(r.summary.teamDps.mean)} DPS`,
    textValue: fmtDate(r.createdAt),
    hint: `v${r.scriptVersion}`,
  }))
  return (
    <Select
      aria-label="Run"
      variant="ghost"
      size="sm"
      prefix="Run:"
      value={run.id}
      options={options}
      onValueChange={(id) =>
        void (id === latestId
          ? navigate({ to: '/teams/$teamId/results', params: { teamId } })
          : navigate({ to: '/teams/$teamId/results/$runId', params: { teamId, runId: id } }))
      }
    />
  )
}

function RunReport({
  run,
  runs,
  latestId,
  teamId,
}: {
  run: StoredRun
  runs: StoredRun[] | undefined
  latestId: string | undefined
  teamId: string
}) {
  const team = useTeam(teamId)
  const script = useTeamScript(teamId)
  // Workshop characters of the team: its members (`custom:<id>`, e.g. Pingmo bound to the engine) and the selection list,
  // so their gcsim keys ("pingmo", "osimcustom1") map back to the right member
  const customIds = useMemo(() => {
    const ids = new Set(team?.workshop.customCharacterIds ?? [])
    for (const m of team?.members ?? []) if (m.startsWith('custom:')) ids.add(m.slice('custom:'.length))
    return [...ids]
  }, [team])
  const customItems = useWorkshopItemsById(customIds)
  const result = useRunResult(run.resultDeleted ? undefined : run.resultRef)
  const ctx = useMemo(() => resultContextFor(team, customItems), [team, customItems])

  const data = useMemo(() => {
    if (!result) return null
    return {
      overview: resultOverview(result),
      dist: dpsDistribution(result),
      elements: elementShares(result),
      reactions: reactionCounts(result),
      table: characterTable(result, ctx),
      dot: damageOverTime(result),
      members: resultMembers(result, ctx),
    }
  }, [result, ctx])

  // Sample (event log, buff impact): only when the cards that need it come into view.
  const [bottomRef, bottomSeen] = useInView<HTMLDivElement>()
  const [impactRef, impactSeen] = useInView<HTMLDivElement>()
  const needsContent = USES_EXTENSION.test(run.config)
  const current = script?.versions.at(-1)
  const teamConfig = useTeamConfig(needsContent ? team : null, current, current?.options)
  const { state: sampleState, retry } = useSampleFor(
    run,
    result,
    (bottomSeen || impactSeen) && !!data && (!needsContent || !teamConfig.loading),
    teamConfig.config?.customContent ?? null,
  )
  const sample = sampleState.status === 'ready' ? sampleState.sample : undefined
  const members = data?.members
  const events = useMemo(
    () => (sample && members ? eventLog(sample, { names: (i) => members[i]?.name ?? `#${i + 1}` }) : undefined),
    [sample, members],
  )
  const timeline = useMemo(() => (sample ? fieldTimeline(sample) : undefined), [sample])

  // Hit breakdown: every hit of the sample with its buffs and the damage each added.
  const workshopItems = useAllWorkshopItems()
  const hits = useMemo(() => (sample ? sampleHits(sample) : undefined), [sample])
  const buffSources = useMemo(
    () =>
      resultBuffSources({ sample, members: members ?? [], team, items: workshopItems, engineSource: engineBuffSource }),
    [sample, members, team, workshopItems],
  )
  const hitBreakdown = useMemo(
    () => (hits ? { byId: new Map(hits.map((h) => [h.id, h])), sources: buffSources } : undefined),
    [hits, buffSources],
  )
  const stintBreakdown = useMemo(
    () => (hits && members ? { hits, members, sources: buffSources } : undefined),
    [hits, members, buffSources],
  )

  const isLatest = run.id === latestId
  // the script version the run used started its generated characters with 0 energy (ScriptOptions.startEnergy)
  const startEmpty = script?.versions.find((v) => v.n === run.scriptVersion)?.options.startEnergy === 'empty'

  const meta = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-13">
      <span className="text-muted">
        {fmtInt(run.iterations)} iterations · seed {run.seed} · {fmt1(run.summary.durationS)} s per iteration
        {startEmpty ? ' · starting energy 0' : ''} · engine {run.engine.version} · {fmtDate(run.createdAt)}
      </span>
      <RunPicker runs={runs} run={run} latestId={latestId} teamId={teamId} />
      {!isLatest && latestId && (
        <Notice
          shape="pill"
          tone="neutral"
          action={
            <Link to="/teams/$teamId/results" params={{ teamId }}>
              Show latest
            </Link>
          }
        >
          Older run
        </Notice>
      )}
    </div>
  )

  if (run.resultDeleted || result === null) {
    return (
      <>
        {meta}
        <Card padding="lg">
          <EmptyState
            icon={<IconInfo size={20} />}
            title="The full result of this run was removed"
            description={`Only the summary is kept for older runs (Team DPS ${fmtInt(run.summary.teamDps.mean)}). Change how many runs are kept in Settings.`}
          />
        </Card>
      </>
    )
  }

  if (!data) {
    return (
      <>
        {meta}
        <div className="flex min-h-[240px] items-center justify-center">
          <Spinner size={24} label="Loading the result" />
        </div>
      </>
    )
  }

  return (
    <>
      {meta}
      <SummaryCards overview={data.overview} table={data.table} />
      <div className="flex flex-wrap items-stretch gap-3.5">
        <DistributionCard dist={data.dist} />
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-3.5">
          <ElementCard elements={data.elements} teamDps={data.overview.dps.mean} reactions={data.reactions} />
          <ReactionsCard reactions={data.reactions} members={data.members} />
        </div>
      </div>
      <CharacterTableCard table={data.table} />
      <StartStatsCard members={data.members} />
      <div ref={impactRef} className="flex min-w-0 flex-col">
        <BuffImpactCard hits={hits} members={data.members} sources={buffSources} state={sampleState} onRetry={retry} />
      </div>
      <div ref={bottomRef} className="flex flex-wrap items-stretch gap-3.5">
        <TimeCard
          dot={data.dot}
          table={data.table}
          timeline={timeline}
          sampleState={sampleState}
          onRetrySample={retry}
          swapDelay={data.overview.swapDelay}
          breakdown={stintBreakdown}
        />
        <EventLogCard
          events={events}
          members={data.members}
          state={sampleState}
          onRetry={retry}
          breakdown={hitBreakdown}
        />
      </div>
    </>
  )
}
