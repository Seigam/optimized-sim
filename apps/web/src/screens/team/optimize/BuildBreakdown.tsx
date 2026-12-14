// "Selected build · #n": set summary bar with the 5-color strip, weapon + 5 slot
// tiles with source chips, stat differences, warnings and the actions.
import type { ArtifactSlotKey, CharacterKey } from '@genshin-optimizer/gi/consts'
import type { OptimizeCandidate, Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { Button, cn, Dot } from '@osim/ui'
import { useMemo } from 'react'
import {
  type Breakdown,
  candidateBreakdown,
  fmtDelta,
  type SlotTile,
  setColor,
  setShortName,
  shortCharName,
  slotLabel,
  useSetEffects,
} from './display'

const SRC_TONE: Record<SlotTile['source']['tone'], string> = {
  own: 'bg-raised text-text-2',
  idle: 'bg-jade-tint text-jade',
  other: 'bg-warn-tint text-warn',
  missing: 'bg-danger-tint text-danger',
}

function Tile({ t }: { t: SlotTile }) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-[5px] rounded-tile-sm border bg-bg p-2.5',
        t.changes ? 'border-jade' : 'border-line',
      )}
    >
      <div className="flex items-center justify-between text-12">
        <span className="text-muted">{t.label}</span>
        {t.changes && <span className="font-extrabold text-jade">changes</span>}
      </div>
      <div className="flex min-w-0 items-start gap-1.5 text-12 font-semibold">
        <Dot color={t.color} className="mt-[5px]" />
        <span className="min-w-0 break-words">{t.name}</span>
      </div>
      <div className="text-16 font-extrabold">{t.main}</div>
      {t.subs && <div className="text-12 text-muted">{t.subs}</div>}
      <span
        className={cn(
          'inline-flex h-[22px] items-center self-start rounded-chip-sm px-2 text-11 font-bold whitespace-nowrap',
          SRC_TONE[t.source.tone],
        )}
      >
        {t.source.label}
      </span>
    </div>
  )
}

function SetSummary({ b }: { b: Breakdown }) {
  const main = b.bonuses[0]?.set
  const second = b.bonuses[1]?.set
  const fxMain = useSetEffects(main)
  const fxSecond = useSetEffects(second)
  const lines: { label: string; text: string }[] = []
  for (const [bonus, fx] of [
    [b.bonuses[0], fxMain],
    [b.bonuses[1], fxSecond],
  ] as const) {
    if (!bonus || !fx) continue
    if (bonus.pieces === 4 && fx['2']) lines.push({ label: '2-piece', text: fx['2'] })
    if (bonus.pieces === 4 && fx['4']) lines.push({ label: '4-piece', text: fx['4'] })
    if (bonus.pieces === 2 && fx['2'])
      lines.push({ label: `${b.bonuses.length > 1 ? `${setShortName(bonus.set)} ` : ''}2-piece`, text: fx['2'] })
  }
  const stripLabel = b.strip.map((s) => `${slotLabel(s.slot)} ${s.set ? setShortName(s.set) : 'empty'}`).join(', ')
  return (
    <div className="flex flex-wrap items-center gap-3.5 rounded-tile-sm bg-raised px-3.5 py-3">
      <div className="flex flex-none flex-col gap-1.5">
        <span className="flex items-center gap-2 font-extrabold">
          <Dot color={b.headlineColor} size={10} />
          {b.headline}
        </span>
        <span role="img" aria-label={stripLabel} className="flex gap-1">
          {b.strip.map((s) => (
            <span key={s.slot} className="h-2 w-[26px] rounded-[3px]" style={{ background: setColor(s.set) }} />
          ))}
        </span>
      </div>
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-[3px] text-13 text-text-2">
        {lines.map((l) => (
          <span key={l.label}>
            <strong className="text-text">{l.label}:</strong> {l.text}
          </span>
        ))}
        {b.offSet && <span className="text-muted">{b.offSet}</span>}
      </div>
    </div>
  )
}

export interface BuildBreakdownProps {
  inv: Inventory
  team: Team
  charKey: CharacterKey
  candidate: OptimizeCandidate
  /** row number shown in the title */
  rank: number
  current: OptimizeCandidate | undefined
  /** the character's pieces now (loadout), for the "changes" markers */
  liveIds?: Partial<Record<ArtifactSlotKey, string>> | undefined
  busy: boolean
  onEquip: () => void
  onSave: () => void
  onSideBySide: () => void
  /** last action's outcome */
  message?: { tone: 'ok' | 'warn' | 'error'; text: string } | undefined
}

export function BuildBreakdown({
  inv,
  team,
  charKey,
  candidate,
  rank,
  current,
  liveIds,
  busy,
  onEquip,
  onSave,
  onSideBySide,
  message,
}: BuildBreakdownProps) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: inventory version is read inside (pieces move on Equip)
  const b = useMemo(
    () => candidateBreakdown(inv, charKey, candidate, current, liveIds),
    [inv, inv.version, charKey, candidate, current, liveIds],
  )
  const gender = inv.gender
  const name = shortCharName(charKey, gender)
  const warnings = b.taken.map((t) => {
    const who = shortCharName(t.from, gender)
    const slot = slotLabel(t.slot)
    const inTeam = team.members.includes(t.from)
    if (!inTeam)
      return `${slot} is taken from ${who}, who is not in this team; Equip gives ${who} ${name}'s current ${slot.toLowerCase()}.`
    const cur = current?.sim?.members?.[t.from]
    const now = candidate.sim?.members?.[t.from]
    const team0 = current?.sim?.mean
    const team1 = candidate.sim?.mean
    if (cur && now !== undefined) {
      const total = team0 && team1 ? ` Team total is still ${fmtDelta(team1 / team0 - 1)}.` : ''
      return `${slot} is taken from ${who}; ${who}'s DPS ${now < cur ? 'drops' : 'changes'} ${fmtDelta(now / cur - 1).replace('−', '')} in simulation.${now < cur ? total : ''}`
    }
    return `${slot} is taken from ${who}; Equip gives ${who} ${name}'s current ${slot.toLowerCase()}. Simulate to see what it costs ${who}.`
  })
  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2.5">
        <h2 className="m-0 text-15 font-extrabold">Selected build · #{rank}</h2>
        <span className="text-12 text-muted">
          Click a row to see its breakdown here ·{' '}
          {b.changedCount === 0
            ? 'same pieces as now'
            : `${b.changedCount} piece${b.changedCount === 1 ? '' : 's'} change`}
        </span>
      </div>
      <SetSummary b={b} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(138px,1fr))] gap-2">
        {b.tiles.map((t) => (
          <Tile key={t.slot} t={t} />
        ))}
      </div>
      {b.diffs.length > 0 && (
        <ul aria-label="Changes from the current build" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {b.diffs.map((d) => (
            <li
              key={d.label}
              className="inline-flex h-[30px] items-center gap-1.5 rounded-chip bg-raised px-2.5 text-13"
            >
              <span className="text-muted">{d.label}</span>
              {d.from} → <strong className={d.better ? 'text-jade' : 'text-text'}>{d.to}</strong>
            </li>
          ))}
        </ul>
      )}
      {warnings.map((w) => (
        <div key={w} className="flex items-center gap-2 text-13 font-semibold text-warn">
          <Dot color="var(--color-warn)" />
          {w}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="lg" onClick={onEquip} disabled={busy || b.changedCount === 0}>
          Equip
        </Button>
        <Button variant="secondary" size="lg" onClick={onSave} disabled={busy}>
          Save as build
        </Button>
        <Button variant="secondary" size="lg" onClick={onSideBySide} disabled={busy}>
          Simulate side by side
        </Button>
        {message && (
          <span
            role="status"
            className={cn(
              'text-13 font-semibold',
              message.tone === 'ok' ? 'text-jade' : message.tone === 'warn' ? 'text-warn' : 'text-danger',
            )}
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  )
}
