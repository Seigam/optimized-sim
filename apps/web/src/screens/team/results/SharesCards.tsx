// Damage by element + Reactions (EN-Results, right column).
import {
  type ElementShare,
  elementName,
  type ReactionCount,
  type ResultMember,
  reactionElement,
  reactionLabel,
} from '@osim/results'
import { Card, elementColor, ShareBar } from '@osim/ui'
import { fmt1, fmtInt, fmtPct } from './format'

/** Reactions whose damage is its own hit, counted under the element the hit has. */
const TRANSFORMATIVE =
  /^(overload|superconduct|electrocharged|shatter|burning|bloom|hyperbloom|burgeon|swirl-|lunar|stellar)/

function damageElementOf(reaction: string): string | undefined {
  if (reaction.startsWith('swirl-')) return reaction.slice('swirl-'.length)
  return reactionElement(reaction)
}

export function ElementCard({
  elements,
  teamDps,
  reactions,
}: {
  elements: ElementShare[]
  teamDps: number
  reactions: ReactionCount[]
}) {
  const notes = reactions
    .filter((r) => TRANSFORMATIVE.test(r.reaction))
    .map((r) => {
      const el = damageElementOf(r.reaction)
      return el ? `${r.label} counts as ${elementName(el)}` : undefined
    })
    .filter((x): x is string => !!x)
  return (
    <Card aria-labelledby="el-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h2 id="el-title" className="m-0 text-16 font-extrabold">
          Damage by element
        </h2>
        <span className="text-12 text-muted">share of {fmtInt(teamDps)} DPS</span>
      </div>
      <ShareBar
        height={16}
        label="Damage by element"
        legend
        legendLayout="grid"
        formatShare={fmtPct}
        segments={elements.map((e) => ({
          key: e.element,
          label: elementName(e.element),
          value: e.dps,
          color: elementColor(e.element),
        }))}
        legendExtra={(s) => <span className="inline-block w-[52px] text-right tabular-nums">{fmtInt(s.value)}</span>}
      />
      {notes.length > 0 && <div className="text-12 text-muted">{notes.join(', ')}</div>}
    </Card>
  )
}

export function ReactionsCard({ reactions, members }: { reactions: ReactionCount[]; members: ResultMember[] }) {
  const max = reactions.reduce((m, r) => Math.max(m, r.count), 0)
  const total = reactions.reduce((s, r) => s + r.count, 0)
  const top = reactions[0]
  const topBy = top ? members[top.mainIndex] : undefined
  const aria =
    reactions.length > 0
      ? `Reactions per iteration: ${reactions.map((r) => `${r.label} ${fmt1(r.count)}`).join(', ')}`
      : 'No reactions in this run'
  return (
    <Card aria-labelledby="rx-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h2 id="rx-title" className="m-0 text-16 font-extrabold">
          Reactions
        </h2>
        <span className="text-12 text-muted">per iteration · average</span>
      </div>
      {reactions.length === 0 ? (
        <div className="text-13 text-muted">No reactions in this run.</div>
      ) : (
        <div role="img" aria-label={aria} className="flex flex-col gap-2.5">
          {reactions.map((r) => (
            <div
              key={r.reaction}
              className="flex items-center gap-3 text-13"
              title={`${reactionLabel(r.reaction)}: ${fmt1(r.count)} per iteration`}
            >
              <span className="flex-[0_0_120px] truncate font-semibold">{r.label}</span>
              <span aria-hidden="true" className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-[5px] bg-bg">
                <span
                  className="block h-2.5 rounded-[5px]"
                  style={{
                    width: `${max > 0 ? (r.count / max) * 100 : 0}%`,
                    background: elementColor(reactionElement(r.reaction)),
                  }}
                />
              </span>
              <strong className="flex-[0_0_36px] text-right font-extrabold tabular-nums">{fmt1(r.count)}</strong>
            </div>
          ))}
        </div>
      )}
      {top && (
        <div className="text-12 text-muted">
          {fmt1(total)} per iteration{topBy ? ` · ${top.label} mostly from ${topBy.name}` : ''}
        </div>
      )}
    </Card>
  )
}
