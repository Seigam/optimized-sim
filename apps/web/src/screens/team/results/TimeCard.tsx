// Damage over time + Field time (EN-Results, bottom left). With the debug iteration's hits, every stint opens a
// dialog with the team's damage and the buffs that added damage during it (StintDialog).
import {
  type BuffSourceResolver,
  burstWindows,
  type CharacterTable,
  type DamageOverTime,
  damageShareIn,
  type FieldTimeline,
  FPS,
  type Hit,
  type ResultMember,
  type Stint,
} from '@osim/results'
import { Button, Card, cn, elementColor, Spinner } from '@osim/ui'
import { useEffect, useRef, useState } from 'react'
import { ChartTooltip, TipValue, timeTicks, useSlotHover, XTicks } from './chart'
import { fmt1, fmtCompact, fmtInt, fmtPct0, fmtSec, niceMax } from './format'
import { StintDialog } from './StintDialog'
import type { SampleState } from './useSample'

const PLOT_H = 150
const AXIS_W = 88

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, width }
}

const secRange = (a: number, b: number) => `${fmt1(a)}–${fmt1(b)} s`

export interface TimeCardProps {
  dot: DamageOverTime
  table: CharacterTable
  timeline: FieldTimeline | undefined
  sampleState: SampleState
  onRetrySample: () => void
  swapDelay: number
  /** hit breakdown of the debug iteration: makes the stints open the stint dialog */
  breakdown?: StintBreakdown | undefined
}

export interface StintBreakdown {
  hits: readonly Hit[]
  members: readonly ResultMember[]
  sources: BuffSourceResolver
}

export function TimeCard({ dot, table, timeline, sampleState, onRetrySample, swapDelay, breakdown }: TimeCardProps) {
  const { buckets, bucketS } = dot
  const totalS = Math.max(buckets.length * bucketS, table.durationS)
  const hover = useSlotHover(buckets.length)
  const axis = niceMax(dot.peak?.mean ?? 0, 3)
  const yTicks: number[] = []
  for (let v = axis.max; v >= 0; v -= axis.step) yTicks.push(v)
  const scale = (v: number) => (axis.max > 0 ? (v / axis.max) * (PLOT_H - 6) : 0)

  // The burst windows of the top damage dealer (from the sample iteration) explain most spikes.
  const top = table.rows.reduce<(typeof table.rows)[number] | undefined>(
    (a, b) => (!a || b.share > a.share ? b : a),
    undefined,
  )
  const windows = timeline && top ? burstWindows(timeline, top.index) : []
  const topColor = top ? elementColor(top.element) : 'var(--color-faint)'
  const inWindow = (fromS: number, toS: number) =>
    windows.some((w) => (fromS + toS) / 2 >= w.fromS && (fromS + toS) / 2 < w.toS)
  const windowShare = windows.length > 0 ? damageShareIn(dot, windows) : 0
  const ticks = timeTicks(totalS)
  const peak = dot.peak
  const first = windows[0]

  const aria =
    buckets.length > 0
      ? `Mean team damage per ${fmt1(bucketS)} s across the ${fmtSec(totalS)} iteration, ${buckets.length} bars. ` +
        (peak ? `Peak ${fmtCompact(peak.mean)} at ${fmt1(peak.fromS)} s. ` : '') +
        (windows.length > 0 && top ? `${top.name}'s burst windows deal ${fmtPct0(windowShare)} of the damage. ` : '') +
        'Use the arrow keys to read each bar.'
      : 'No damage-over-time data in this result.'
  const active = hover.active !== null ? buckets[hover.active] : undefined
  const swaps = table.rows.reduce((s, r) => s + (r.actionsBy['swap'] ?? 0), 0)

  return (
    <Card aria-labelledby="dot-title" className="min-w-0 flex-[1.6_1_560px] overflow-x-auto">
      <div className="flex min-w-[520px] flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h2 id="dot-title" className="m-0 text-16 font-extrabold">
          Damage over time
        </h2>
        <span className="text-12 text-muted">mean damage per {fmt1(bucketS)} s</span>
      </div>
      <div className="flex min-w-[520px] flex-col gap-1.5">
        <div className="flex">
          <div
            aria-hidden="true"
            className="relative text-11 text-muted"
            style={{ flex: `0 0 ${AXIS_W}px`, height: PLOT_H }}
          >
            {yTicks.map((t) => (
              <span key={t} className="absolute right-2.5 tabular-nums" style={{ bottom: scale(t) - 7 }}>
                {t === 0 ? '0' : fmtCompact(t)}
              </span>
            ))}
          </div>
          <div
            {...hover.plotProps}
            role="img"
            aria-label={aria}
            className={cn(
              'relative flex min-w-0 flex-1 items-end border-b border-line outline-offset-4',
              buckets.length > 60 ? 'gap-px' : 'gap-0.5',
            )}
            style={{ height: PLOT_H }}
          >
            {windows.map((w) => (
              <span
                key={w.fromS}
                aria-hidden="true"
                className="absolute top-0 bottom-0 rounded-t-[6px]"
                style={{
                  left: `${(w.fromS / totalS) * 100}%`,
                  width: `${((w.toS - w.fromS) / totalS) * 100}%`,
                  background: `color-mix(in srgb, ${topColor} 10%, transparent)`,
                }}
              />
            ))}
            {yTicks.slice(0, -1).map((t) => (
              <span
                key={t}
                aria-hidden="true"
                className="absolute inset-x-0 border-t border-line/60"
                style={{ bottom: scale(t) }}
              />
            ))}
            {buckets.map((b, i) => (
              <span
                key={b.index}
                aria-hidden="true"
                className={cn('relative min-w-0 flex-1 rounded-t-[2px]', hover.active === i && 'brightness-125')}
                style={{
                  height: b.mean > 0 ? Math.max(1, scale(b.mean)) : 0,
                  background: inWindow(b.fromS, b.toS) ? topColor : 'var(--color-faint)',
                }}
              />
            ))}
            {first && top && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1.5 ml-1.5 text-11 font-extrabold whitespace-nowrap text-text-2"
                style={{ left: `${(first.fromS / totalS) * 100}%` }}
              >
                {top.name.split(' ')[0]} burst · {fmt1(first.fromS)}–{fmt1(first.toS)} s
              </span>
            )}
            {active && hover.active !== null && (
              <ChartTooltip x={(hover.active + 0.5) / buckets.length} top={8}>
                <TipValue value={fmtInt(active.mean)} label="damage (mean)" />
                <div className="text-muted">
                  {secRange(active.fromS, active.toS)} · range {fmtInt(active.min)}–{fmtInt(active.max)}
                </div>
              </ChartTooltip>
            )}
          </div>
        </div>
        <div className="flex">
          <span style={{ flex: `0 0 ${AXIS_W}px` }} />
          <XTicks ticks={ticks} className="flex-1" />
        </div>
      </div>
      <div className="min-w-[520px] text-12 text-muted">
        {peak ? `Peak ${fmtCompact(peak.mean)} at ${fmt1(peak.fromS)} s` : 'No damage recorded'}
        {windows.length > 0 && top ? ` · ${top.name}'s burst windows deal ${fmtPct0(windowShare)} of the damage` : ''}
      </div>
      <FieldTime
        table={table}
        timeline={timeline}
        totalS={totalS}
        sampleState={sampleState}
        onRetrySample={onRetrySample}
        windows={windows}
        windowColor={topColor}
        meta={`${fmt1(swaps)} swaps per iteration · swap delay ${swapDelay} frames`}
        ticks={ticks}
        breakdown={breakdown}
      />
    </Card>
  )
}

function FieldTime({
  table,
  timeline,
  totalS,
  sampleState,
  onRetrySample,
  windows,
  windowColor,
  meta,
  ticks,
  breakdown,
}: {
  table: CharacterTable
  timeline: FieldTimeline | undefined
  totalS: number
  sampleState: SampleState
  onRetrySample: () => void
  windows: { fromS: number; toS: number }[]
  windowColor: string
  meta: string
  ticks: ReturnType<typeof timeTicks>
  breakdown: StintBreakdown | undefined
}) {
  const track = useWidth<HTMLDivElement>()
  const pending = sampleState.status !== 'ready'
  const [open, setOpen] = useState<Stint | null>(null)
  const lastStint = timeline?.stints.at(-1)
  const interactive = !!breakdown && !pending
  return (
    <div className="flex min-w-[520px] flex-col gap-2.5 border-t border-line pt-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h3 className="m-0 text-15 font-extrabold">Field time</h3>
        <span className="text-12 text-muted">{meta}</span>
      </div>
      <div className="relative flex flex-col gap-2">
        {table.rows.map((r, i) => {
          const stints = timeline?.stints.filter((s) => s.charIndex === r.index) ?? []
          const color = elementColor(r.element)
          const aria =
            stints.length > 0
              ? `${r.name} on field ${stints.map((s) => secRange(s.from / FPS, s.to / FPS)).join(', ')} in the debug iteration; ${fmtSec(r.fieldTimeS)} per iteration on average`
              : `${r.name}: ${fmtSec(r.fieldTimeS)} on field per iteration on average`
          return (
            <div key={r.index} className="flex items-center">
              <span className="flex flex-[0_0_88px] flex-col leading-[1.25]">
                <span className="truncate text-13 font-semibold">{r.name.split(' ')[0]}</span>
                <span className="text-11 text-muted">
                  {fmtSec(r.fieldTimeS)} · {fmtPct0(r.fieldShare)}
                </span>
              </span>
              <div
                ref={i === 0 ? track.ref : undefined}
                // stint buttons inside: a labelled group; otherwise a picture of the stints
                {...(interactive && stints.length > 0
                  ? ({ role: 'group', 'aria-label': aria } as const)
                  : ({ role: 'img', 'aria-label': aria } as const))}
                className="relative h-[30px] min-w-0 flex-1 rounded-[8px] bg-bg"
              >
                {stints.map((s) => {
                  const left = s.from / FPS / totalS
                  const width = (s.to - s.from) / FPS / totalS
                  const px = width * track.width
                  const fits = s.label !== '' && px >= s.label.length * 6.8 + 14
                  const what = `${r.name} · ${secRange(s.from / FPS, s.to / FPS)}${s.label ? ` · ${s.label}` : ''}`
                  const cls =
                    'absolute top-[3px] box-border h-6 rounded-[6px] border-r-2 border-bg px-1.5 py-[5px] text-left text-11 leading-[14px] font-extrabold whitespace-nowrap text-bg'
                  const style = { left: `${left * 100}%`, width: `${width * 100}%`, background: color }
                  return interactive ? (
                    <button
                      key={s.from}
                      type="button"
                      className={cn(cls, 'overflow-hidden hover:brightness-110 focus-visible:z-10')}
                      style={style}
                      title={`${what} — damage and buffs`}
                      aria-label={`${what}: show the damage and buffs of this stint`}
                      onClick={() => setOpen(s)}
                    >
                      {fits ? s.label : null}
                    </button>
                  ) : (
                    <span key={s.from} className={cls} style={style} title={what}>
                      {fits ? s.label : null}
                    </span>
                  )
                })}
                {pending && i === 0 && (
                  <span className="absolute inset-0 flex items-center gap-2 px-3 text-12 text-muted">
                    {sampleState.status === 'error' ? (
                      <>
                        <span className="truncate">Stints need the debug iteration: {sampleState.message}</span>
                        <Button size="xs" variant="ghost" onClick={onRetrySample}>
                          Retry
                        </Button>
                      </>
                    ) : sampleState.status === 'loading' ? (
                      <>
                        <Spinner size={14} /> Simulating the debug iteration…
                      </>
                    ) : (
                      'Stints appear when the debug iteration is loaded'
                    )}
                  </span>
                )}
              </div>
            </div>
          )
        })}
        {windows
          .flatMap((w) => [w.fromS, w.toS])
          .map((s, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="pointer-events-none absolute -top-1 -bottom-1 border-l border-dashed"
              style={{ left: `calc(88px + (100% - 88px) * ${s / totalS})`, borderColor: windowColor }}
            />
          ))}
      </div>
      <div className="flex">
        <span className="flex-[0_0_88px]" />
        <XTicks ticks={ticks} className="flex-1" />
      </div>
      {timeline && sampleState.status === 'ready' && (
        <div className="text-12 text-muted">
          Bars show the stints of the debug iteration; totals are averages of all iterations
          {interactive ? ' · select a stint for its damage and buffs' : ''}
        </div>
      )}
      {breakdown && (
        <StintDialog
          stint={open ?? undefined}
          last={open !== null && open === lastStint}
          open={open !== null}
          onOpenChange={(o) => {
            if (!o) setOpen(null)
          }}
          hits={breakdown.hits}
          members={breakdown.members}
          sources={breakdown.sources}
        />
      )}
    </div>
  )
}
