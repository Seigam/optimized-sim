// Right column of EN-Optimize: progress, the results table (rank, set chips,
// main stats, target value + rank, simulated DPS + rank, vs. current), notes.
import type { OptimizeCandidate, OptimizeJob } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { buildKey, confidenceInterval, indistinguishable } from '@osim/optimizer'
import {
  Button,
  Card,
  cn,
  Dot,
  EmptyState,
  Notice,
  ProgressBar,
  Table,
  TBody,
  Td,
  TFoot,
  THead,
  Th,
  Tr,
} from '@osim/ui'
import type { ReactNode } from 'react'
import { fmtDelta, fmtInt, nf0, nf1, ordinal, rowMainStats, rowSetChips } from './display'

function SetChips({ inv, c }: { inv: Inventory; c: OptimizeCandidate }) {
  return (
    <span className="flex flex-col items-start gap-1">
      {rowSetChips(inv, c).map((s) => (
        <span
          key={s.label}
          className="inline-flex h-6 items-center gap-1.5 rounded-chip-sm bg-raised px-2 text-12 font-semibold whitespace-nowrap"
        >
          <Dot color={s.color} />
          {s.label}
        </span>
      ))}
    </span>
  )
}

export interface ResultsPanelProps {
  inv: Inventory
  job: OptimizeJob | undefined
  running: boolean
  /** "Burst damage" — header of the target column */
  targetLabel: string
  /** "Team DPS" / "Raiden DPS" */
  simLabel: string
  selectedKey: string | undefined
  onSelect: (key: string) => void
  showAll: boolean
  onShowAll: () => void
  /** header of the set column ("Pieces' sets" when the member has a set override: the bonus is the override's) */
  setColumnLabel?: string | undefined
  children?: ReactNode
}

function progressText(job: OptimizeJob): string {
  const p = job.progress
  if (job.status === 'error') return ''
  if (job.mode === 'simulation' && job.status === 'running' && p.phase.startsWith('Verifying')) {
    const sims = job.results.filter((r) => r.sim).length
    return `${sims} / ${job.counts?.candidates ?? job.results.length} candidates · ${nf0.format(p.done)} / ${nf0.format(p.total)} iterations`
  }
  if (job.mode === 'simulation' && job.status !== 'running' && job.counts?.candidates)
    return `${nf0.format(job.counts.candidates)} candidates · ${nf0.format(p.done)} iterations`
  if (p.total) return `${nf0.format(p.done)} / ${nf0.format(p.total)} builds`
  return ''
}

function headline(job: OptimizeJob, running: boolean): string {
  if (running) return job.progress.phase || 'Working'
  if (job.status === 'done') return job.mode === 'simulation' ? 'Verified by simulation' : 'Best builds by formula'
  if (job.status === 'cancelled') return job.progress.phase === 'Interrupted' ? 'Interrupted' : 'Cancelled'
  if (job.status === 'error') return 'Failed'
  return 'Results'
}

export function ResultsPanel({
  inv,
  job,
  running,
  targetLabel,
  simLabel,
  selectedKey,
  onSelect,
  showAll,
  onShowAll,
  setColumnLabel,
  children,
}: ResultsPanelProps) {
  if (!job) {
    return (
      <Card as="section" aria-label="Results" className="flex-[999_1_620px]" gap={14}>
        <EmptyState
          className="min-h-[360px]"
          title="No results yet"
          description="Pick the settings on the left and press Optimize. By target scores thousands of builds instantly; by simulation verifies the best of them with the team's rotation."
        />
      </Card>
    )
  }
  const sim = job.mode === 'simulation'
  const showTarget = !sim || !!job.prefilter?.enabled
  const results = job.results
  const current = job.current
  const rows = showAll ? results : results.slice(0, 10)
  const best = results[0]
  const frac = job.progress.total ? job.progress.done / job.progress.total : running ? 0 : 1
  const vsCurrent = (c: OptimizeCandidate): number | undefined => {
    if (sim) return c.sim && current?.sim?.mean ? c.sim.mean / current.sim.mean - 1 : undefined
    return c.targetValue !== undefined && current?.targetValue ? c.targetValue / current.targetValue - 1 : undefined
  }
  const bestSim = best?.sim
  const tie = (c: OptimizeCandidate) =>
    !!(bestSim && c.sim && c !== best && c.sim.round === bestSim.round && indistinguishable(c.sim, bestSim))

  return (
    <Card as="section" aria-label="Results" className="flex-[999_1_620px]" gap={14}>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap justify-between gap-2 text-13">
          <span className="font-semibold">{headline(job, running)}</span>
          <span className="text-muted">
            {progressText(job)}
            {job.counts?.ms !== undefined && !running
              ? `${progressText(job) ? ' · ' : ''}${nf1.format(job.counts.ms / 1000)} s`
              : ''}
          </span>
        </div>
        <ProgressBar
          value={frac}
          height={6}
          track="bg"
          label="Optimizer progress"
          valueText={progressText(job) || undefined}
        />
      </div>

      {job.status === 'error' && (
        <Notice tone="error" urgent>
          {job.error ?? 'The optimizer failed.'}
        </Notice>
      )}
      {job.status === 'cancelled' && !results.length && (
        <Notice tone="neutral">
          {job.progress.phase === 'Interrupted'
            ? 'This run was interrupted (the page was closed or reloaded).'
            : 'Cancelled before any result.'}
        </Notice>
      )}

      {results.length > 0 && (
        <Table minWidth={760} aria-label="Optimizer results">
          <THead>
            <Tr>
              <Th style={{ width: '5%' }}>#</Th>
              <Th
                style={{ width: '20%' }}
                title={
                  setColumnLabel
                    ? 'The set bonus is the set override of the team page; these are the sets of the pieces'
                    : undefined
                }
              >
                {setColumnLabel ?? 'Set'}
              </Th>
              <Th style={{ width: '22%' }}>Sands / Goblet / Circlet</Th>
              {showTarget && (
                <Th align="right" style={{ width: '12%' }}>
                  {targetLabel}
                </Th>
              )}
              {sim && showTarget && (
                <Th align="right" style={{ width: '10%' }}>
                  Target rank
                </Th>
              )}
              {!sim && <Th align="right">ER · CR · CD</Th>}
              {sim && (
                <Th align="right" style={{ width: '16%' }}>
                  {simLabel}
                </Th>
              )}
              <Th align="right" style={{ width: '11%' }}>
                vs. current
              </Th>
            </Tr>
          </THead>
          <TBody>
            {rows.map((c, i) => {
              const key = buildKey(c.artifactIds)
              const selected = key === selectedKey
              const delta = vsCurrent(c)
              const top = i === 0
              const ci = c.sim ? confidenceInterval(c.sim.mean, c.sim.sd, c.sim.iterations) : undefined
              return (
                <Tr key={key} selected={selected} interactive onClick={() => onSelect(key)}>
                  <Td className={cn(top && 'font-extrabold', selected && 'text-jade')}>
                    <button
                      type="button"
                      className="font-[inherit] text-inherit"
                      aria-label={`Show build ${i + 1}`}
                      aria-pressed={selected}
                      onClick={() => onSelect(key)}
                    >
                      {sim ? (c.simRank ?? '·') : i + 1}
                    </button>
                  </Td>
                  <Th scope="row">
                    <SetChips inv={inv} c={c} />
                  </Th>
                  <Td>{rowMainStats(inv, c)}</Td>
                  {showTarget && <Td align="right">{fmtInt(c.targetValue)}</Td>}
                  {sim && showTarget && (
                    <Td
                      align="right"
                      className={cn(
                        c.targetRank === 1 ? 'text-jade' : top && c.sim && (c.targetRank ?? 1) > 1 ? 'text-warn' : '',
                      )}
                    >
                      {c.targetRank ? ordinal(c.targetRank) : '—'}
                    </Td>
                  )}
                  {!sim && (
                    <Td align="right" muted nowrap>
                      {nf0.format(c.stats['enerRech_'] ?? 0)}% · {nf1.format(c.stats['critRate_'] ?? 0)} ·{' '}
                      {nf1.format(c.stats['critDMG_'] ?? 0)}
                    </Td>
                  )}
                  {sim && (
                    <Td align="right" strong={top && !!c.sim} nowrap>
                      {c.sim ? (
                        <span
                          title={`95% interval ±${nf0.format(ci!.half)} · ${nf0.format(c.sim.iterations)} iterations`}
                        >
                          {tie(c) && <span className="mr-1 text-11 font-semibold text-muted">≈</span>}
                          {fmtInt(c.sim.mean)}
                          <span className="ml-1 text-11 font-medium text-muted">±{nf0.format(ci!.half)}</span>
                        </span>
                      ) : (
                        <span className="text-muted">{running ? 'queued' : '—'}</span>
                      )}
                    </Td>
                  )}
                  <Td
                    align="right"
                    className={cn(
                      delta !== undefined && (delta >= 0 ? 'text-jade' : 'text-danger'),
                      top && 'font-extrabold',
                    )}
                  >
                    {delta !== undefined ? fmtDelta(delta) : ''}
                  </Td>
                </Tr>
              )
            })}
          </TBody>
          {current && (
            <TFoot className="[&>tr>*]:font-semibold! [&>tr>*]:text-muted">
              <Tr>
                <Td>—</Td>
                <Th scope="row">
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <SetChips inv={inv} c={current} />
                    <span className="font-extrabold text-text-2">· current</span>
                  </span>
                </Th>
                <Td>{rowMainStats(inv, current)}</Td>
                {showTarget && <Td align="right">{fmtInt(current.targetValue)}</Td>}
                {sim && showTarget && (
                  <Td align="right">
                    {current.targetRank
                      ? ordinal(current.targetRank)
                      : current.targetValue !== undefined
                        ? `> ${job.prefilter?.size ?? ''}`
                        : '—'}
                  </Td>
                )}
                {!sim && (
                  <Td align="right" nowrap>
                    {nf0.format(current.stats['enerRech_'] ?? 0)}% · {nf1.format(current.stats['critRate_'] ?? 0)} ·{' '}
                    {nf1.format(current.stats['critDMG_'] ?? 0)}
                  </Td>
                )}
                {sim && <Td align="right">{current.sim ? fmtInt(current.sim.mean) : '—'}</Td>}
                <Td />
              </Tr>
            </TFoot>
          )}
        </Table>
      )}
      {results.length > 10 && !showAll && (
        <Button variant="ghost" size="xs" className="self-start" onClick={onShowAll}>
          Show all {results.length}
        </Button>
      )}

      {(job.notes?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-1 rounded-tile-sm bg-raised px-3.5 py-3 text-13 leading-[1.5] text-text-2">
          {job.notes!.map((n) => (
            <p key={n} className="m-0">
              {n}
            </p>
          ))}
        </div>
      )}
      {children}
    </Card>
  )
}
