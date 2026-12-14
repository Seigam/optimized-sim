// DPS distribution (EN-Results): histogram of iteration DPS with ±1σ emphasis and a mean reference line.
import type { DpsDistribution } from '@osim/results'
import { Card, cn } from '@osim/ui'
import { ChartTooltip, TipValue, useSlotHover, XTicks } from './chart'
import { fmtInt, niceMax } from './format'

const PLOT_H = 230
/** room above the tallest bar for the mean label */
const HEAD = 26

export function DistributionCard({ dist }: { dist: DpsDistribution }) {
  const { bins } = dist
  const maxCount = bins.reduce((m, b) => Math.max(m, b.count), 0)
  const axis = niceMax(maxCount, 3)
  const yTicks: number[] = []
  for (let v = axis.max; v >= 0; v -= axis.step) yTicks.push(v)
  const hover = useSlotHover(bins.length)
  const span = dist.max - dist.min
  const meanAt = span > 0 ? (dist.mean - dist.min) / span : 0.5
  const xTicks =
    span > 0
      ? [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, label: fmtInt(dist.min + at * span) }))
      : [{ at: 0.5, label: fmtInt(dist.mean) }]
  const lo = dist.mean - dist.sd
  const hi = dist.mean + dist.sd
  const peak = dist.peak
  const aria =
    bins.length > 0
      ? `DPS distribution over ${fmtInt(dist.iterations)} iterations in ${bins.length} bins from ${fmtInt(dist.min)} to ${fmtInt(dist.max)}. ` +
        (peak
          ? `The tallest bin holds ${fmtInt(peak.count)} iterations between ${fmtInt(peak.from)} and ${fmtInt(peak.to)}. `
          : '') +
        `Mean ${fmtInt(dist.mean)}, standard deviation ${fmtInt(dist.sd)}. Use the arrow keys to read each bin.`
      : 'No DPS distribution in this result.'
  const active = hover.active !== null ? bins[hover.active] : undefined
  const scale = (n: number) => (axis.max > 0 ? (n / axis.max) * (PLOT_H - HEAD) : 0)

  return (
    <Card aria-labelledby="dist-title" className="min-w-0 flex-[1.6_1_560px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="dist-title" className="m-0 text-16 font-extrabold">
          DPS distribution
        </h2>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-12 text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-jade" />
            Within ±1σ · {fmtInt(lo)}–{fmtInt(hi)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-jade-deep" />
            Outside ±1σ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-0 border-l-[1.5px] border-dashed border-text-2" />
            Mean
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex gap-2">
          <div aria-hidden="true" className="relative flex-[0_0_28px] text-11 text-muted" style={{ height: PLOT_H }}>
            {yTicks.map((t) => (
              <span key={t} className="absolute right-0 tabular-nums" style={{ bottom: scale(t) - 7 }}>
                {fmtInt(t)}
              </span>
            ))}
          </div>
          <div
            {...hover.plotProps}
            role="img"
            aria-label={aria}
            className="relative flex min-w-0 flex-1 items-end gap-[3px] border-b border-line outline-offset-4"
            style={{ height: PLOT_H }}
          >
            {yTicks.slice(0, -1).map((t) => (
              <span
                key={t}
                aria-hidden="true"
                className="absolute inset-x-0 border-t border-line/60"
                style={{ bottom: scale(t) }}
              />
            ))}
            {bins.map((b, i) => (
              <span
                key={i}
                aria-hidden="true"
                className={cn(
                  'relative min-w-0 flex-1 rounded-t-[4px] transition-[filter]',
                  b.withinSd ? 'bg-jade' : 'bg-jade-deep',
                  hover.active === i && 'brightness-125',
                )}
                style={{ height: b.count > 0 ? Math.max(2, scale(b.count)) : 0 }}
              />
            ))}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 border-l-[1.5px] border-dashed border-text-2"
              style={{ left: `${meanAt * 100}%` }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1 ml-2 text-12 font-extrabold whitespace-nowrap"
              style={meanAt > 0.75 ? { right: `${(1 - meanAt) * 100}%`, marginRight: 8 } : { left: `${meanAt * 100}%` }}
            >
              Mean {fmtInt(dist.mean)}
            </span>
            {active && hover.active !== null && (
              <ChartTooltip x={(hover.active + 0.5) / bins.length} top={HEAD}>
                <TipValue value={fmtInt(active.count)} label={active.count === 1 ? 'iteration' : 'iterations'} />
                <div className="text-muted">
                  {fmtInt(active.from)}–{fmtInt(active.to)} DPS
                </div>
              </ChartTooltip>
            )}
          </div>
        </div>
        <XTicks ticks={xTicks} className="ml-9" />
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-13 text-muted">
        <span>
          Median <strong className="font-extrabold text-text">{fmtInt(dist.median)}</strong>
        </span>
        <span>
          25th percentile <strong className="font-extrabold text-text">{fmtInt(dist.q1)}</strong>
        </span>
        <span>
          75th percentile <strong className="font-extrabold text-text">{fmtInt(dist.q3)}</strong>
        </span>
        <span>
          {bins.length} bins of {fmtInt(dist.binWidth)} DPS
        </span>
      </div>
    </Card>
  )
}
