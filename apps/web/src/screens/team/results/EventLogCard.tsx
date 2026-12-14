// Event log (EN-Results, bottom right): the debug iteration's events with filter chips, plus a
// full-log dialog. Rows are virtualized (a sample has a few thousand lines). Hits (damage rows) open the hit
// breakdown (HitDialog) when the hits of the sample are known.
import {
  type BuffSourceResolver,
  type EventFilter,
  filterEvents,
  type Hit,
  type LogEvent,
  type ResultMember,
} from '@osim/results'
import { Button, Card, Chip, cn, Dialog, DialogContent, elementColor, IconExternal, Spinner, Switch } from '@osim/ui'
import { useVirtualizer } from '@tanstack/react-virtual'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { fmt2, fmtInt } from './format'
import { HitDialog } from './HitDialog'
import type { SampleState } from './useSample'

/** The hits of the debug iteration by log line (LogEvent.id) and how to name their buffs. */
export interface HitBreakdown {
  byId: ReadonlyMap<number, Hit>
  sources: BuffSourceResolver
}

const ROW_H = 28

const KIND_COLOR: Record<LogEvent['kind'], string> = {
  damage: 'var(--color-text-2)',
  reaction: 'var(--color-r3)',
  energy: 'var(--color-jade)',
  buff: 'var(--color-r5)',
  action: 'var(--color-faint)',
  other: 'var(--color-line-strong)',
}

const CHIPS: { id: EventFilter; label: string; dot?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'damage', label: 'Damage', dot: KIND_COLOR.damage },
  { id: 'reaction', label: 'Reactions', dot: KIND_COLOR.reaction },
  { id: 'energy', label: 'Energy', dot: KIND_COLOR.energy },
  { id: 'buff', label: 'Buffs', dot: KIND_COLOR.buff },
]

function FilterChips({ value, onChange }: { value: EventFilter; onChange: (f: EventFilter) => void }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
      <legend className="sr-only">Filter events</legend>
      {CHIPS.map((c) => (
        <Chip key={c.id} shape="square" size="sm" selected={value === c.id} dot={c.dot} onClick={() => onChange(c.id)}>
          {c.label}
        </Chip>
      ))}
    </fieldset>
  )
}

interface ListProps {
  events: LogEvent[]
  members: ResultMember[]
  height: number
  /** event id to highlight and scroll to */
  focusId: number | undefined
  label: string
  /** damage rows with a hit breakdown become buttons that call this */
  hitIds?: ReadonlyMap<number, Hit> | undefined
  onOpenHit?: ((id: number) => void) | undefined
}

function EventList({ events, members, height, focusId, label, hitIds, onOpenHit }: ListProps) {
  const scrollRef = useRef<HTMLElement | null>(null)
  const v = useVirtualizer({
    count: events.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: 12,
  })
  const focusIndex = focusId === undefined ? -1 : events.findIndex((e) => e.id === focusId)
  useEffect(() => {
    if (focusIndex >= 0) v.scrollToIndex(focusIndex, { align: 'center' })
    else scrollRef.current?.scrollTo({ top: 0 })
  }, [events, focusIndex])

  return (
    <div className="overflow-hidden rounded-tile-sm bg-rail font-mono text-12">
      <div className="overflow-x-auto">
        <div className="min-w-[460px]">
          <div aria-hidden="true" className="flex gap-3 py-2 pr-3 pl-[15px] text-11 whitespace-nowrap text-muted">
            <span className="flex-[0_0_5ch] text-right">frame</span>
            <span className="flex-[0_0_7ch]">time</span>
            <span className="flex-[0_0_11ch]">character</span>
            <span className="min-w-0 flex-1">event</span>
            <span className="flex-[0_0_7ch] text-right">damage</span>
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard (WCAG 2.1.1) */}
          <section ref={scrollRef} className="overflow-y-auto pb-2" style={{ height }} tabIndex={0} aria-label={label}>
            <ol className="relative m-0 list-none p-0" style={{ height: v.getTotalSize() }}>
              {v.getVirtualItems().map((item) => {
                const e = events[item.index]
                if (!e) return null
                const m = e.charIndex >= 0 ? members[e.charIndex] : undefined
                const hi = e.id === focusId
                const openable = !!onOpenHit && e.type === 'damage' && !!hitIds?.has(e.id)
                const cells: ReactNode = (
                  <>
                    <span className="flex-[0_0_5ch] text-right text-muted">{e.frame}</span>
                    <span className="flex-[0_0_7ch] text-muted">{fmt2(e.timeS)} s</span>
                    <span
                      className="flex-[0_0_11ch] truncate"
                      style={{ color: m ? elementColor(m.element) : 'var(--color-muted)' }}
                    >
                      {m ? m.name.split(' ')[0] : '—'}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-text" title={e.text}>
                      {e.text}
                    </span>
                    <span
                      className={cn(
                        'flex-[0_0_7ch] text-right font-medium',
                        e.damage !== undefined ? 'text-text' : 'text-muted',
                        openable && 'underline decoration-line-strong decoration-dotted underline-offset-[3px]',
                      )}
                    >
                      {e.damage !== undefined ? fmtInt(e.damage) : '—'}
                    </span>
                  </>
                )
                const rowCls = 'flex min-w-0 flex-1 items-center gap-3 px-3'
                return (
                  <li
                    key={e.id}
                    className="absolute inset-x-0 flex border-l-[3px] whitespace-nowrap"
                    style={{
                      top: item.start,
                      height: ROW_H,
                      borderLeftColor: KIND_COLOR[e.kind],
                      background: hi ? `color-mix(in srgb, ${elementColor(m?.element)} 14%, transparent)` : undefined,
                    }}
                  >
                    {openable ? (
                      <button
                        type="button"
                        className={cn(rowCls, 'text-left hover:bg-raised focus-visible:-outline-offset-2')}
                        aria-label={`${m ? `${m.name}: ` : ''}${e.text}, ${fmtInt(e.damage ?? 0)} damage at ${fmt2(e.timeS)} s — show the buffs of this hit`}
                        onClick={() => onOpenHit?.(e.id)}
                      >
                        {cells}
                      </button>
                    ) : (
                      <div className={rowCls}>{cells}</div>
                    )}
                  </li>
                )
              })}
            </ol>
            {events.length === 0 && (
              <div className="px-4 py-3 font-sans text-13 text-muted">No events for this filter.</div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

/** The biggest damage hit (the row the log opens at). */
function peakHit(events: readonly LogEvent[]): number | undefined {
  let best: LogEvent | undefined
  for (const e of events) if (e.damage !== undefined && (!best || e.damage > (best.damage ?? 0))) best = e
  return best?.id
}

export function EventLogCard({
  events,
  members,
  state,
  onRetry,
  breakdown,
}: {
  events: LogEvent[] | undefined
  members: ResultMember[]
  state: SampleState
  onRetry: () => void
  /** hits of the sample: damage rows open their breakdown */
  breakdown?: HitBreakdown | undefined
}) {
  const [filter, setFilter] = useState<EventFilter>('all')
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState(false)
  // hit breakdown opened from the card list / from the full-log dialog (nested there)
  const [hitId, setHitId] = useState<number | null>(null)
  const [fullHitId, setFullHitId] = useState<number | null>(null)
  const all = events ?? []
  const shown = useMemo(() => filterEvents(all, filter), [all, filter])
  const full = useMemo(() => filterEvents(all, filter, { detail }), [all, filter, detail])
  const peak = useMemo(() => peakHit(shown), [shown])
  const seed = state.status === 'ready' ? state.seed : undefined
  const hitOf = (id: number | null) => (id === null ? undefined : breakdown?.byId.get(id))

  return (
    <Card aria-labelledby="log-title" className="min-w-0 flex-[1_1_400px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h2 id="log-title" className="m-0 text-16 font-extrabold">
          Event log
        </h2>
        <Button
          variant="link"
          size="xs"
          iconAfter={<IconExternal size={14} />}
          onClick={() => setOpen(true)}
          disabled={!events}
        >
          Open full log
        </Button>
      </div>
      <FilterChips value={filter} onChange={setFilter} />
      {state.status === 'ready' && events ? (
        <EventList
          events={shown}
          members={members}
          height={ROW_H * 10}
          focusId={peak}
          label="Event log of the debug iteration"
          hitIds={breakdown?.byId}
          onOpenHit={breakdown ? setHitId : undefined}
        />
      ) : (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-2.5 rounded-tile-sm bg-rail p-4 text-center text-13 text-muted">
          {state.status === 'error' ? (
            <>
              <span>The event log could not be simulated.</span>
              <span className="max-w-[360px] font-mono text-12 break-words text-text-2">{state.message}</span>
              <Button size="sm" onClick={onRetry}>
                Try again
              </Button>
            </>
          ) : (
            <>
              <Spinner size={20} />
              <span>Simulating the debug iteration…</span>
            </>
          )}
        </div>
      )}
      <div className="text-12 text-muted">
        {seed
          ? `From the debug iteration (seed ${seed}) · ${fmtInt(all.length)} events in total`
          : 'From the debug iteration of this run'}
        {breakdown && breakdown.byId.size > 0 ? ' · select a hit for the buffs behind its damage' : ''}
      </div>
      {breakdown && (
        <HitDialog
          hit={hitOf(hitId)}
          open={hitId !== null}
          onOpenChange={(o) => {
            if (!o) setHitId(null)
          }}
          members={members}
          sources={breakdown.sources}
        />
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Event log"
          description={
            seed ? `Debug iteration, seed ${seed} · ${fmtInt(full.length)} of ${fmtInt(all.length)} events` : undefined
          }
          width={1040}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <FilterChips value={filter} onChange={setFilter} />
              <Switch
                checked={detail}
                onCheckedChange={setDetail}
                label="Engine detail"
                description="calculations, ICD, hitlag …"
              />
            </div>
            <EventList
              events={full}
              members={members}
              height={560}
              focusId={undefined}
              label="Full event log"
              hitIds={breakdown?.byId}
              onOpenHit={breakdown ? setFullHitId : undefined}
            />
          </div>
          {breakdown && (
            <HitDialog
              hit={hitOf(fullHitId)}
              open={fullHitId !== null}
              onOpenChange={(o) => {
                if (!o) setFullHitId(null)
              }}
              members={members}
              sources={breakdown.sources}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
