// Buff impact (Results, after Per character): the damage buffs added over the debug iteration, from the hit
// breakdown (@osim/results) — by source (everything a member brings removed together, buffGroupImpact) or by buff
// (each removed alone, buffImpact), on expected crits. The table is shared with the stint dialog (Field time).
import {
  type BuffImpactFilter,
  type BuffImpactRow,
  type BuffKind,
  type BuffSourceResolver,
  buffGroupImpact,
  buffImpact,
  type Hit,
  type ResultMember,
} from '@osim/results'
import {
  Button,
  Card,
  Chip,
  cn,
  elementColor,
  IconChevronDown,
  IconChevronRight,
  Segmented,
  Spinner,
  Table,
  TBody,
  Td,
  THead,
  Th,
  Tr,
} from '@osim/ui'
import { Fragment, useMemo, useState } from 'react'
import { buffResolver, fmtPct1, MemberName, type ResolvedBuff } from './buffUi'
import { fmtInt } from './format'
import {
  groupMember,
  groupParts,
  hasImpact,
  type ImpactView,
  receiversText,
  shortSource,
  sourceGroupId,
  TOP_BUFFS,
  topRows,
} from './impactModel'
import type { SampleState } from './useSample'

/** "All" + one chip per damage dealer (team index) of `dealers`. */
export function DealerChips({
  dealers,
  members,
  value,
  onChange,
  label,
}: {
  dealers: readonly number[]
  members: readonly ResultMember[]
  value: number | null
  onChange: (charIndex: number | null) => void
  label: string
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
      <legend className="sr-only">{label}</legend>
      <Chip shape="square" size="sm" selected={value === null} onClick={() => onChange(null)}>
        All
      </Chip>
      {dealers.map((i) => (
        <Chip
          key={i}
          shape="square"
          size="sm"
          selected={value === i}
          dot={elementColor(members[i]?.element)}
          onClick={() => onChange(i)}
        >
          {members[i]?.name.split(' ')[0] ?? `#${i + 1}`}
        </Chip>
      ))}
    </fieldset>
  )
}

/** Share bar + percentage; the bar is relative to the largest row shown. */
function ShareCell({ share, max }: { share: number; max: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="inline-block h-1.5 w-[56px] overflow-hidden rounded-[3px] bg-raised">
        <span
          className="block h-1.5 rounded-[3px] bg-jade"
          style={{ width: `${max > 0 ? Math.max(0, (share / max) * 100) : 0}%` }}
        />
      </span>
      {fmtPct1(share)}
    </span>
  )
}

/** "Everyone", or the members' first names. */
function Receivers({
  receivers,
  dealers,
  members,
}: {
  receivers: readonly number[]
  dealers: readonly number[]
  members: readonly ResultMember[]
}) {
  const r = receiversText(receivers, dealers)
  if (r === 'none') return <span className="text-muted">—</span>
  if (r === 'everyone') return <span className="text-text-2">Everyone</span>
  return (
    <span className="block truncate">
      {r.map((i, n) => (
        <span key={i}>
          {n > 0 && ', '}
          <MemberName member={members[i]} />
        </span>
      ))}
    </span>
  )
}

/** Hits it changed "of" the hits it was on; rejected / unknown counts in the tooltip and for screen readers. */
function HitsCell({ hits, present, rejected, unknown }: { hits: number; present: number; rejected: number; unknown: number }) {
  const notes = [
    rejected > 0 ? `${fmtInt(rejected)} rejected` : '',
    unknown > 0 ? `${fmtInt(unknown)} unknown` : '',
  ].filter(Boolean)
  return (
    <span title={notes.length ? notes.join(' · ') : undefined}>
      {fmtInt(hits)}
      {present > hits && <span className="text-muted"> / {fmtInt(present)}</span>}
      {unknown > 0 && (
        <span aria-hidden="true" className="ml-1 text-warn">
          ?
        </span>
      )}
      {notes.length > 0 && <span className="sr-only"> ({notes.join(', ')})</span>}
    </span>
  )
}

/** One buff on one line: name (raw key in the tooltip), its source short, receivers, hits, damage, share. */
function BuffRow({
  r,
  resolve,
  members,
  dealers,
  max,
  inGroup,
}: {
  r: BuffImpactRow
  resolve: (key: string, kind: BuffKind) => ResolvedBuff
  members: readonly ResultMember[]
  dealers: readonly number[]
  max: number
  inGroup: boolean
}) {
  const b = resolve(r.key, r.kind)
  const holder = b.source?.charIndex !== undefined ? members[b.source.charIndex] : undefined
  const color = !inGroup && b.source?.owner === 'character' && holder ? elementColor(holder.element) : undefined
  return (
    <Tr>
      <Th scope="row" title={b.name !== r.key ? r.key : undefined}>
        <span className={cn('flex min-w-0 items-baseline gap-2', inGroup && 'pl-6')}>
          <span className="min-w-0 truncate">{b.name}</span>{' '}
          <span
            className="max-w-[55%] shrink-0 truncate text-11 font-medium text-muted"
            style={color ? { color } : undefined}
          >
            {shortSource(b.source, inGroup)}
          </span>
        </span>
      </Th>
      <Td>
        <Receivers receivers={r.receivers} dealers={dealers} members={members} />
      </Td>
      <Td align="right" nowrap>
        <HitsCell hits={r.hits} present={r.present} rejected={r.rejected} unknown={r.unknown} />
      </Td>
      <Td align="right" strong={!inGroup} nowrap>
        {r.hits === 0 && r.unknown > 0 ? <span className="font-normal text-muted">—</span> : fmtInt(r.damage)}
      </Td>
      <Td>
        <ShareCell share={r.share} max={max} />
      </Td>
    </Tr>
  )
}

/**
 * Buff impact over a range of hits. "By source" (default): one row per team member with everything it brings (kit,
 * weapon, set) removed together, expandable to its buffs; "By buff": the top buffs, each removed alone.
 */
export function BuffImpactTable({
  hits,
  filter,
  members,
  sources,
  label,
}: {
  hits: readonly Hit[]
  filter: BuffImpactFilter
  members: readonly ResultMember[]
  sources: BuffSourceResolver
  /** accessible name of the table */
  label: string
}) {
  const [view, setView] = useState<ImpactView>('source')
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const [showAll, setShowAll] = useState(false)
  const [showNone, setShowNone] = useState(false)
  const resolve = useMemo(() => buffResolver(sources), [sources])
  const impact = useMemo(() => buffImpact(hits, filter), [hits, filter])
  const groups = useMemo(
    () => buffGroupImpact(hits, (b) => sourceGroupId(resolve(b.key, b.kind).source), filter),
    [hits, filter, resolve],
  )
  const dealers = useMemo(() => impact.byCharacter.map((t) => t.charIndex), [impact])
  const byKey = useMemo(() => new Map(impact.rows.map((r) => [r.key, r])), [impact])
  if (impact.hits === 0) return <div className="text-13 text-muted">No hits in this range.</div>

  const main = impact.rows.filter(hasImpact)
  const none = impact.rows.filter((r) => !hasImpact(r))
  const top = topRows(main, showAll)
  const allShown = top.hidden === 0
  const groupRows = groups.rows.filter((g) => g.hits > 0 || g.unknown > 0)
  const kindOf = (k: string) => byKey.get(k)?.kind ?? 'stat'
  const maxBuff = main.reduce((m, r) => Math.max(m, r.share), 0)
  const maxGroup = groupRows.reduce((m, g) => Math.max(m, g.share), 0)
  const toggle = (g: string) =>
    setOpen((s) => {
      const next = new Set(s)
      if (next.has(g)) next.delete(g)
      else next.add(g)
      return next
    })

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented<ImpactView>
          aria-label="Group buffs"
          size="sm"
          value={view}
          onValueChange={setView}
          options={[
            { value: 'source', label: 'By source' },
            { value: 'buff', label: 'By buff' },
          ]}
        />
        {view === 'source' && groupRows.length > 0 && (
          <Button
            variant="link"
            size="xs"
            onClick={() => setOpen(open.size === groupRows.length ? new Set() : new Set(groupRows.map((g) => g.group)))}
          >
            {open.size === groupRows.length ? 'Collapse all' : 'Expand all'}
          </Button>
        )}
      </div>
      <Table aria-label={label} density="sm" minWidth={760} className="table-fixed">
        <THead>
          <Tr>
            <Th style={{ width: '40%' }}>{view === 'source' ? 'Source' : 'Buff'}</Th>
            <Th style={{ width: '18%' }}>Received by</Th>
            <Th align="right" style={{ width: '11%' }}>
              Hits
            </Th>
            <Th align="right" style={{ width: '13%' }}>
              Damage added
            </Th>
            <Th style={{ width: '18%' }}>Share</Th>
          </Tr>
        </THead>
        <TBody>
          {view === 'source'
            ? groupRows.map((g) => {
                const i = groupMember(g.group)
                const m = i !== undefined ? members[i] : undefined
                const isOpen = open.has(g.group)
                const buffs = g.keys.map((k) => byKey.get(k)).filter((r): r is BuffImpactRow => !!r && hasImpact(r))
                const parts = groupParts(g.keys, kindOf, resolve)
                return (
                  <Fragment key={g.group}>
                    <Tr>
                      <Th scope="row">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggle(g.group)}
                          className="flex w-full min-w-0 cursor-pointer items-baseline gap-2 border-0 bg-transparent p-0 text-left text-inherit"
                        >
                          <span aria-hidden="true" className="self-center text-muted">
                            {isOpen ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
                          </span>
                          {m ? <MemberName member={m} full /> : <span className="font-semibold">Team &amp; other</span>}{' '}
                          <span className="min-w-0 truncate text-11 font-medium text-muted">
                            {fmtInt(buffs.length)} {buffs.length === 1 ? 'buff' : 'buffs'} · {parts.join(' · ')}
                          </span>
                        </button>
                      </Th>
                      <Td>
                        <Receivers receivers={g.receivers} dealers={dealers} members={members} />
                      </Td>
                      <Td align="right" nowrap>
                        <HitsCell hits={g.hits} present={g.present} rejected={0} unknown={g.unknown} />
                      </Td>
                      <Td align="right" strong nowrap>
                        {fmtInt(g.damage)}
                      </Td>
                      <Td>
                        <ShareCell share={g.share} max={maxGroup} />
                      </Td>
                    </Tr>
                    {isOpen &&
                      buffs.map((r) => (
                        <BuffRow
                          key={`${r.kind}:${r.key}`}
                          r={r}
                          resolve={resolve}
                          members={members}
                          dealers={dealers}
                          max={maxBuff}
                          inGroup
                        />
                      ))}
                  </Fragment>
                )
              })
            : [...top.shown, ...(allShown && showNone ? none : [])].map((r) => (
                <BuffRow
                  key={`${r.kind}:${r.key}`}
                  r={r}
                  resolve={resolve}
                  members={members}
                  dealers={dealers}
                  max={maxBuff}
                  inGroup={false}
                />
              ))}
        </TBody>
      </Table>
      {view === 'buff' && (main.length > TOP_BUFFS || none.length > 0) && (
        <div className="flex flex-wrap gap-x-4">
          {main.length > TOP_BUFFS && (
            <Button variant="link" size="xs" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
              {showAll ? `Show the top ${TOP_BUFFS}` : `Show all ${fmtInt(main.length)} buffs`}
            </Button>
          )}
          {allShown && none.length > 0 && (
            <Button variant="link" size="xs" aria-expanded={showNone} onClick={() => setShowNone((v) => !v)}>
              {showNone ? 'Hide' : 'Show'} {fmtInt(none.length)} {none.length === 1 ? 'buff' : 'buffs'} without effect
            </Button>
          )}
        </div>
      )}
      {impact.approximate > 0 && (
        <div className="text-12 text-warn">
          {fmtInt(impact.approximate)} {impact.approximate === 1 ? 'hit' : 'hits'} could not be recomputed; their buffs
          count as unknown.
        </div>
      )}
    </div>
  )
}

/** Team indexes that dealt damage in `hits`, team order. */
export function damageDealers(hits: readonly Hit[]): number[] {
  return [...new Set(hits.map((h) => h.charIndex))].sort((a, b) => a - b)
}

export function BuffImpactCard({
  hits,
  members,
  sources,
  state,
  onRetry,
}: {
  hits: Hit[] | undefined
  members: ResultMember[]
  sources: BuffSourceResolver
  state: SampleState
  onRetry: () => void
}) {
  const [dealer, setDealer] = useState<number | null>(null)
  const dealers = useMemo(() => damageDealers(hits ?? []), [hits])
  const filter = useMemo<BuffImpactFilter>(() => (dealer === null ? {} : { charIndex: dealer }), [dealer])
  const impact = useMemo(() => (hits ? buffImpact(hits, filter) : undefined), [hits, filter])
  const seed = state.status === 'ready' ? state.seed : undefined
  return (
    <Card aria-labelledby="impact-title" gap={10}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h2 id="impact-title" className="m-0 text-16 font-extrabold">
          Buff impact
        </h2>
        <span className="text-12 text-muted">
          debug iteration
          {impact ? ` · ${fmtInt(impact.hits)} hits · ${fmtInt(impact.expected)} expected damage` : ''}
        </span>
      </div>
      {state.status === 'ready' && hits && impact ? (
        <>
          <DealerChips dealers={dealers} members={members} value={dealer} onChange={setDealer} label="Whose damage" />
          <BuffImpactTable
            hits={hits}
            filter={filter}
            members={members}
            sources={sources}
            label={
              dealer === null ? 'Buff impact on the team' : `Buff impact on ${members[dealer]?.name ?? 'one character'}`
            }
          />
        </>
      ) : (
        <div className="flex min-h-[120px] flex-col items-center justify-center gap-2.5 rounded-tile-sm bg-rail p-4 text-center text-13 text-muted">
          {state.status === 'error' ? (
            <>
              <span>The debug iteration could not be simulated.</span>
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
        {seed ? `From the debug iteration (seed ${seed})` : 'From the debug iteration of this run'} · by source: all of a
        member's buffs (kit, weapon, set) removed together; by buff: each removed alone; the rest unchanged, on
        expected crits · shares don't add up (buffs multiply) · select a hit in the Event log for one hit's buffs
      </div>
    </Card>
  )
}
