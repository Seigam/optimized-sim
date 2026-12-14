// Key figures row (EN-Results): Team DPS, Min, Max, Energy, Failed actions.
import { type CharacterTable, type FailureReason, failureReasonLabel, type ResultOverview } from '@osim/results'
import type { ReactNode } from 'react'
import { ENERGY_WAIT_MIN_S } from './CharacterTableCard'
import { fmtInt, fmtSec, fmtSignedPct } from './format'

function Kpi({
  label,
  value,
  sub,
  tone = 'big',
}: {
  label: string
  value: ReactNode
  sub: ReactNode
  tone?: 'big' | 'ok' | 'warn'
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-card bg-card px-4 py-3.5">
      <span className="text-12 font-semibold text-muted">{label}</span>
      <span
        className={
          tone === 'big'
            ? 'flex h-9 items-end text-[30px] leading-none font-extrabold tracking-[-0.01em] whitespace-nowrap'
            : `flex h-9 items-end text-20 leading-none font-extrabold tracking-[-0.01em] ${tone === 'ok' ? 'text-jade' : 'text-warn'}`
        }
      >
        {value}
      </span>
      <span className="text-12 text-muted">{sub}</span>
    </div>
  )
}

export function SummaryCards({ overview, table }: { overview: ResultOverview; table: CharacterTable }) {
  const d = overview.dps
  const waits = table.rows.filter((r) => r.energyWaitS >= ENERGY_WAIT_MIN_S)
  const longest = waits.reduce<(typeof waits)[number] | undefined>(
    (a, b) => (!a || b.energyWaitS > a.energyWaitS ? b : a),
    undefined,
  )
  const iterations = fmtInt(overview.iterations)
  return (
    <section
      aria-label="Key figures"
      className="grid gap-3.5"
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}
    >
      <Kpi label="Team DPS" value={fmtInt(d.mean)} sub={`±${fmtInt(d.sd)} standard deviation`} />
      <Kpi label="Min" value={fmtInt(d.min)} sub={`worst iteration · ${fmtSignedPct(overview.minVsMean)} vs mean`} />
      <Kpi label="Max" value={fmtInt(d.max)} sub={`best iteration · ${fmtSignedPct(overview.maxVsMean)} vs mean`} />
      {longest ? (
        <Kpi
          label="Energy"
          tone="warn"
          value={waits.length === 1 ? '1 burst waits' : `${waits.length} bursts wait`}
          sub={`longest: ${longest.name}, ${fmtSec(longest.energyWaitS)} per iteration`}
        />
      ) : (
        <Kpi
          label="Energy"
          tone="ok"
          value="All bursts ready"
          sub={`no burst waits for energy (${iterations} iterations)`}
        />
      )}
      <Kpi
        label="Failed actions"
        value={fmtSec(overview.failedS)}
        sub={
          overview.failedMain
            ? `per iteration · mostly ${failureReasonLabel(overview.failedMain as FailureReason)}`
            : 'per iteration · none'
        }
      />
    </section>
  )
}
