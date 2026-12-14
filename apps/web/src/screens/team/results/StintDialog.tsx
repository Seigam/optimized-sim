// Stint dialog (Field time › a stint): who was on field when, the team's damage during the stint by character and the
// buffs that added damage to the hits inside it (filter by damage dealer).
import {
  type BuffImpactFilter,
  type BuffSourceResolver,
  buffImpact,
  FPS,
  type Hit,
  type ResultMember,
  type Stint,
} from '@osim/results'
import { Dialog, DialogContent, elementColor } from '@osim/ui'
import { useMemo, useState } from 'react'
import { BuffImpactTable, DealerChips, damageDealers } from './BuffImpactCard'
import { fmtPct1, MemberName } from './buffUi'
import { fmt1, fmtInt } from './format'

function StintBody({
  stint,
  last,
  hits,
  members,
  sources,
}: {
  stint: Stint
  last: boolean
  hits: readonly Hit[]
  members: readonly ResultMember[]
  sources: BuffSourceResolver
}) {
  const [dealer, setDealer] = useState<number | null>(null)
  // the last stint ends on the last log frame: keep hits on that frame
  const range = useMemo<BuffImpactFilter & { fromFrame: number }>(
    () => ({ fromFrame: stint.from, ...(last ? {} : { toFrame: stint.to }) }),
    [stint, last],
  )
  const all = useMemo(() => buffImpact(hits, range), [hits, range])
  const inStint = useMemo(
    () => hits.filter((h) => h.frame >= range.fromFrame && (range.toFrame === undefined || h.frame < range.toFrame)),
    [hits, range],
  )
  const dealers = useMemo(() => damageDealers(inStint), [inStint])
  const filter = useMemo<BuffImpactFilter>(
    () => (dealer === null ? range : { ...range, charIndex: dealer }),
    [range, dealer],
  )
  const max = all.byCharacter.reduce((m, t) => Math.max(m, t.damage), 0)

  if (all.hits === 0) return <div className="text-13 text-muted">No damage was dealt during this stint.</div>
  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="stint-damage" className="flex flex-col gap-2">
        <h3 id="stint-damage" className="m-0 text-14 font-extrabold">
          Team damage during the stint{' '}
          <span className="text-12 font-semibold text-muted">
            {fmtInt(all.damage)} in {fmtInt(all.hits)} {all.hits === 1 ? 'hit' : 'hits'}
          </span>
        </h3>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {all.byCharacter.map((t) => {
            const m = members[t.charIndex]
            return (
              <li key={t.charIndex} className="flex items-center gap-3 text-13">
                <span className="flex-[0_0_110px] truncate">
                  <MemberName member={m} />
                </span>
                <span aria-hidden="true" className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-[5px] bg-bg">
                  <span
                    className="block h-2.5 rounded-[5px]"
                    style={{ width: `${max > 0 ? (t.damage / max) * 100 : 0}%`, background: elementColor(m?.element) }}
                  />
                </span>
                <strong className="flex-[0_0_84px] text-right font-extrabold tabular-nums">{fmtInt(t.damage)}</strong>
                <span className="flex-[0_0_120px] text-right text-12 text-muted">
                  {fmtPct1(all.damage > 0 ? t.damage / all.damage : 0)} · {fmtInt(t.hits)}{' '}
                  {t.hits === 1 ? 'hit' : 'hits'}
                </span>
              </li>
            )
          })}
        </ul>
      </section>
      <section aria-labelledby="stint-buffs" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="stint-buffs" className="m-0 text-14 font-extrabold">
            Buff impact
          </h3>
          <DealerChips dealers={dealers} members={members} value={dealer} onChange={setDealer} label="Whose damage" />
        </div>
        <BuffImpactTable
          hits={hits}
          filter={filter}
          members={members}
          sources={sources}
          label={`Buff impact during the stint${dealer !== null ? ` on ${members[dealer]?.name ?? ''}` : ''}`}
        />
      </section>
      <div className="text-12 text-muted">
        Damage of the debug iteration's hits that landed during the stint (by anyone) · damage added: by source, all of
        a member's buffs removed together; by buff, each removed alone; the rest unchanged, on expected crits; shares
        are of the expected damage and don't add up
      </div>
    </div>
  )
}

export function StintDialog({
  stint,
  last,
  open,
  onOpenChange,
  hits,
  members,
  sources,
}: {
  stint: Stint | undefined
  /** the iteration's last stint */
  last: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  hits: readonly Hit[]
  members: readonly ResultMember[]
  sources: BuffSourceResolver
}) {
  const m = stint ? members[stint.charIndex] : undefined
  return (
    <Dialog open={open && !!stint} onOpenChange={onOpenChange}>
      {stint && (
        <DialogContent
          title={
            <>
              <MemberName member={m} full /> on field
            </>
          }
          description={`${fmt1(stint.from / FPS)}–${fmt1(stint.to / FPS)} s${stint.label ? ` · ${stint.label}` : ''}`}
          width={940}
        >
          <StintBody
            key={`${stint.charIndex}:${stint.from}`}
            stint={stint}
            last={last}
            hits={hits}
            members={members}
            sources={sources}
          />
        </DialogContent>
      )}
    </Dialog>
  )
}
