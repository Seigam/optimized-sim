// The stats part of a Workshop member's card on the team Overview: one short line saying where its artifact stats
// come from (links to the Workshop item and the team's Script tab) and CR / CD / ER chips from the latest run's start
// stats. View models: workshopStatsModel.ts.
import { cn, StatLine } from '@osim/ui'
import { Link } from '@tanstack/react-router'
import type { RunStatsView, StatSourceView } from './workshopStatsModel'

const LINK = 'underline decoration-dotted underline-offset-2 hover:text-text'

export interface WorkshopStatsProps {
  teamId: string
  /** the Workshop character's id (item page link) */
  itemId: string
  /** undefined while the script loads */
  source: StatSourceView | undefined
  run: RunStatsView
}

export function WorkshopStats({ teamId, itemId, source, run }: WorkshopStatsProps) {
  return (
    <>
      {source && (
        <div className={cn('text-13', source.tone === 'warn' ? 'text-warn' : 'text-muted')} title={source.title}>
          {/* the parts never reorder: index keys are fine */}
          {source.parts.map((p, i) =>
            p.kind === 'workshop' ? (
              <Link key={i} to="/workshop/$kind/$itemId" params={{ kind: 'character', itemId }} className={LINK}>
                {p.text}
              </Link>
            ) : p.kind === 'script' ? (
              <Link key={i} to="/teams/$teamId/script" params={{ teamId }} className={LINK}>
                {p.text}
              </Link>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </div>
      )}
      <RunStatChips view={run} />
    </>
  )
}

function RunStatChips({ view }: { view: RunStatsView }) {
  if (view.kind === 'loading') return <div className="min-h-[26px]" />
  if (view.kind === 'message')
    return (
      <div className="flex min-h-[26px] items-center text-12 text-muted" title={view.title}>
        {view.text}
      </div>
    )
  return (
    <div className="flex min-h-[26px] flex-wrap items-center gap-1.5" title={view.title}>
      {view.chips.map((c) => (
        <span key={c.key} className="inline-flex" title={c.title}>
          <StatLine
            layout="inline"
            label={c.label}
            value={c.value}
            className={cn(c.tone === 'warn' && 'text-warn', view.stale && 'opacity-60')}
          />
        </span>
      ))}
      {view.stale && <span className="text-12 text-muted">from an older run</span>}
    </div>
  )
}
