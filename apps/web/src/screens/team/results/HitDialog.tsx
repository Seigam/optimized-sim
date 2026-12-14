// Hit breakdown dialog (Event log › a damage row): the hit's numbers, its damage formula in one line and every buff
// the engine logged for it, grouped by the part of the formula it changes, with the damage it added.
import {
  type BuffGroup,
  type BuffSourceResolver,
  type BuffStat,
  buffStatText,
  elementName,
  FPS,
  type Hit,
  type HitBuff,
  type HitFormula,
  isReactionKey,
  type ResultMember,
  reactionLabel,
} from '@osim/results'
import { Badge, Button, CellNote, Dialog, DialogContent, Notice, Table, TBody, Td, THead, Th, Tr } from '@osim/ui'
import { Fragment, useMemo, useState } from 'react'
import { BuffNameCell, buffResolver, fmtMult, fmtPct1, fmtSignedInt, MemberName, SourceLabel } from './buffUi'
import { fmt1, fmt2, fmtInt } from './format'

const SCALING_LABEL: Record<HitFormula['scaling'], string> = {
  atk: 'ATK',
  hp: 'HP',
  def: 'DEF',
  em: 'Elemental Mastery',
}

const SECTIONS: { group: BuffGroup; title: string }[] = [
  { group: 'atk', title: 'ATK' },
  { group: 'dmg', title: 'DMG Bonus' },
  { group: 'crit', title: 'CRIT' },
  { group: 'reaction', title: 'Reaction' },
  { group: 'enemyDef', title: 'Enemy DEF' },
  { group: 'enemyRes', title: 'Enemy RES' },
  { group: 'flat', title: 'Flat damage' },
  { group: 'other', title: 'Other' },
]

const PCT_TALENT = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })
const PCT_STAT = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })

/** Reaction of a hit for the header ("Vaporize", "Aggravate", "Overloaded"), or undefined. */
export function hitReaction(hit: Hit): string | undefined {
  if (hit.amp) return reactionLabel(hit.amp)
  if (hit.cata) return reactionLabel(hit.cata)
  if (isReactionKey(hit.abil)) return reactionLabel(hit.abil)
  return undefined
}

const ALL_ELEMENTS = ['pyro%', 'hydro%', 'cryo%', 'electro%', 'anemo%', 'geo%', 'dendro%']

/** Stats of a buff as text; seven equal elemental bonuses become one "All Elemental DMG". */
function statTexts(stats: readonly BuffStat[]): { text: string; applies: boolean }[] {
  const els = stats.filter((s) => ALL_ELEMENTS.includes(s.stat))
  const allSame = els.length === ALL_ELEMENTS.length && els.every((s) => s.value === els[0]?.value)
  const out: { text: string; applies: boolean }[] = []
  let merged = false
  for (const s of stats) {
    if (allSame && ALL_ELEMENTS.includes(s.stat)) {
      if (merged) continue
      merged = true
      const v = els[0]?.value ?? 0
      out.push({
        text: `${v < 0 ? '−' : '+'}${PCT_STAT.format(Math.abs(v))} All Elemental DMG`,
        applies: els.some((e) => e.group !== 'none'),
      })
      continue
    }
    out.push({ text: buffStatText(s), applies: s.group !== 'none' })
  }
  return out
}

function ValueCell({ stats, muteInert }: { stats: readonly BuffStat[]; muteInert: boolean }) {
  const texts = statTexts(stats)
  const shown = muteInert ? texts.filter((t) => t.applies) : texts
  const rest = muteInert ? texts.filter((t) => !t.applies) : []
  return (
    <span className="inline-flex flex-col leading-[1.3]">
      {/* the spaces separate the lines for screen readers (no layout effect in a flex column) */}
      {shown.map((t, i) => (
        <Fragment key={t.text}>
          {i > 0 && ' '}
          <span className="whitespace-nowrap">{t.text}</span>
        </Fragment>
      ))}
      {rest.length > 0 && (
        <>
          {' '}
          <span className="text-11 text-muted">{rest.map((t) => t.text).join(' · ')}</span>
        </>
      )}
    </span>
  )
}

function remainingText(b: HitBuff, frame: number): string {
  if (b.kind === 'flat' || b.kind === 'reactBonus') return 'this hit'
  if (b.expiry === null) return 'permanent'
  const s = (b.expiry - frame) / FPS
  return s > 0 ? `${fmt1(s)} s` : 'ended (snapshot)'
}

/** Why a buff did not change this hit (for the "No effect" list). */
function noEffectReason(b: HitBuff, hit: Hit): string {
  const f = hit.formula
  if (b.group === 'enemyDef' && f && f.ignoreDef >= 1) return 'this hit ignores DEF'
  const s = b.stats[0]
  if (!s) return ''
  if (/%$/.test(s.stat) && s.stat !== 'dmg%' && !/^(atk|hp|def|atkspd)%$/.test(s.stat))
    return hit.formula?.path === 'transformative'
      ? 'reaction damage takes no DMG Bonus'
      : `the hit is ${elementName(hit.element)}`
  if (s.stat === 'dmg%') return 'this damage takes no DMG Bonus'
  if (s.stat === 'er' || s.stat === 'heal' || s.stat === 'atkspd%') return 'does not change damage'
  if (s.stat === 'em') return 'no reaction on this hit'
  if (/^(atk|hp|def)%?$|^base_/.test(s.stat))
    return f && f.talent === 0 ? 'reaction damage does not use it' : `scales with ${SCALING_LABEL[f?.scaling ?? 'atk']}`
  return ''
}

function EffectCell({ b, expected, reason }: { b: HitBuff; expected: number | null; reason: boolean }) {
  if (b.effect === null)
    return (
      <span className="inline-flex flex-col items-end leading-[1.3]">
        <span className="text-muted">
          —<span className="sr-only">unknown</span>
        </span>
        {reason && b.unknown && (
          <>
            {' '}
            <span className="max-w-[180px] text-11 whitespace-normal text-muted">{b.unknown}</span>
          </>
        )}
      </span>
    )
  return (
    <span className="whitespace-nowrap">
      <strong className="font-extrabold">{fmtSignedInt(b.effect)}</strong>
      {expected ? <CellNote>{fmtPct1(b.effect / expected)}</CellNote> : null}
    </span>
  )
}

/** talent × ATK (+ flat) · × DMG · CRIT · DEF · RES · reaction = damage */
function FormulaStrip({ hit }: { hit: Hit }) {
  const f = hit.formula
  if (!f) return null
  const parts: { key: string; text: string; hint: string }[] = []
  const stat = SCALING_LABEL[f.scaling]
  if (f.path === 'transformative') {
    parts.push({ key: 'base', text: `${fmtInt(f.flatDmg)} reaction base`, hint: 'from level, EM and reaction bonuses' })
  } else if (f.path === 'direct') {
    parts.push({ key: 'base', text: `${fmtInt(f.baseDmg)} base`, hint: `talent × ${stat} × reaction multiplier` })
    parts.push({ key: 'em', text: `× ${fmtMult(1 + f.emBonus + f.reactBonus)} EM`, hint: 'EM bonus + reaction bonus' })
    if (f.flatDmg) parts.push({ key: 'flat', text: `+ ${fmtInt(f.flatDmg)} flat`, hint: 'flat damage' })
  } else {
    let base = `${PCT_TALENT.format(f.talent)} × ${fmtInt(f.total)} ${stat}`
    if (f.baseDmgBonus) base += ` × ${fmtMult(1 + f.baseDmgBonus)}`
    if (f.flatDmg) base = `(${base} + ${fmtInt(f.flatDmg)} flat)`
    parts.push({ key: 'base', text: base, hint: `talent multiplier × total ${stat}, plus flat damage` })
    parts.push({ key: 'dmg', text: `× ${fmtMult(1 + f.bonusDmg)} DMG`, hint: `1 + ${fmtPct1(f.bonusDmg)} DMG Bonus` })
  }
  if (hit.crit || f.cr > 0)
    parts.push(
      hit.crit
        ? { key: 'crit', text: `× ${fmtMult(1 + f.cd)} CRIT`, hint: `crit: 1 + ${fmtPct1(f.cd)} CRIT DMG` }
        : { key: 'crit', text: '× 1 no crit', hint: 'this hit did not crit' },
    )
  parts.push({ key: 'def', text: `× ${fmtMult(f.defMod)} DEF`, hint: 'enemy DEF multiplier' })
  parts.push({ key: 'res', text: `× ${fmtMult(f.resMod)} RES`, hint: `enemy RES ${fmtPct1(f.res)}` })
  if (f.amped)
    parts.push({
      key: 'amp',
      text: `× ${fmtMult(f.ampTotal)} ${reactionLabel(hit.amp || 'vaporize')}`,
      hint: `${fmtMult(f.reactMult)} × (1 + EM bonus ${fmtPct1(f.emBonus)} + reaction bonus ${fmtPct1(f.reactBonus)})`,
    })
  if (f.groupMult !== 1)
    parts.push({ key: 'grp', text: `× ${fmtMult(f.groupMult)} group`, hint: 'damage group multiplier' })
  if (f.elevation !== 0)
    parts.push({ key: 'elev', text: `× ${fmtMult(1 + f.elevation)} special`, hint: 'special multiplier (elevation)' })
  return (
    <div className="flex flex-col gap-1.5 rounded-tile-sm bg-rail px-3.5 py-3 font-mono text-12 leading-[1.6] text-code">
      <p className="m-0">
        {parts.map((p, i) => (
          <span key={p.key} title={p.hint}>
            {i > 0 && <span className="text-code-comment"> · </span>}
            {p.text}
          </span>
        ))}
        <span className="text-code-comment"> = </span>
        <strong className="font-bold text-text">{fmtInt(hit.damage)}</strong>
      </p>
      {f.cr > 0 && hit.expected !== null && (
        <p className="m-0 text-code-note">
          expected: CRIT × {fmtMult(1 + Math.min(1, f.cr) * f.cd)} on average (CRIT Rate {fmtPct1(f.cr)}, CRIT DMG{' '}
          {fmtPct1(f.cd)}) = <span className="text-text">{fmtInt(hit.expected)}</span>
        </p>
      )}
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-tile bg-raised px-3.5 py-3">
      <span className="text-12 font-semibold text-muted">{label}</span>
      <span className="text-22 leading-none font-extrabold tracking-[-0.01em]">{value}</span>
      <span className="text-12 text-muted">{sub}</span>
    </div>
  )
}

type Resolve = ReturnType<typeof buffResolver>

function BuffSection({
  title,
  buffs,
  hit,
  members,
  resolve,
  kind,
}: {
  title: string
  buffs: HitBuff[]
  hit: Hit
  members: readonly ResultMember[]
  resolve: Resolve
  kind: 'active' | 'rejected' | 'none'
}) {
  const id = `hit-${hit.id}-${title.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3 id={id} className="m-0 text-14 font-extrabold">
        {title} <span className="text-12 font-semibold text-muted">{buffs.length}</span>
      </h3>
      <Table aria-labelledby={id} density="sm" minWidth={720} className="table-fixed">
        <THead>
          <Tr>
            <Th style={{ width: '31%' }}>Buff</Th>
            <Th style={{ width: '22%' }}>Source</Th>
            <Th style={{ width: kind === 'active' ? '19%' : kind === 'none' ? '31%' : '47%' }}>
              {kind === 'rejected' ? 'Reason' : 'Value'}
            </Th>
            {kind === 'active' && <Th style={{ width: '11%' }}>Remaining</Th>}
            {kind === 'active' && (
              <Th align="right" style={{ width: '17%' }}>
                Damage added
              </Th>
            )}
            {kind === 'none' && <Th style={{ width: '16%' }}>Why</Th>}
          </Tr>
        </THead>
        <TBody>
          {buffs.map((b, i) => {
            const r = resolve(b.key, b.kind)
            return (
              <Tr key={`${b.kind}:${b.key}:${i}`}>
                <Th scope="row" className="align-top">
                  <BuffNameCell name={r.name} rawKey={b.key} />
                </Th>
                <Td className="align-top">
                  <SourceLabel source={r.source} members={members} />
                </Td>
                <Td className="align-top">
                  {kind === 'rejected' ? (
                    <span className="text-muted">{b.rejected}</span>
                  ) : (
                    <ValueCell stats={b.stats} muteInert={kind === 'active'} />
                  )}
                </Td>
                {kind === 'active' && (
                  <Td nowrap className="align-top text-text-2">
                    {remainingText(b, hit.frame)}
                  </Td>
                )}
                {kind === 'active' && (
                  <Td align="right" className="align-top">
                    <EffectCell b={b} expected={hit.expected} reason={!hit.approximate} />
                  </Td>
                )}
                {kind === 'none' && <Td className="align-top text-12 text-muted">{noEffectReason(b, hit)}</Td>}
              </Tr>
            )
          })}
        </TBody>
      </Table>
    </section>
  )
}

const byEffect = (a: HitBuff, b: HitBuff) =>
  (b.effect ?? Number.NEGATIVE_INFINITY) - (a.effect ?? Number.NEGATIVE_INFINITY)

function HitBody({
  hit,
  members,
  sources,
}: {
  hit: Hit
  members: readonly ResultMember[]
  sources: BuffSourceResolver
}) {
  const [showInactive, setShowInactive] = useState(false)
  const resolve = useMemo(() => buffResolver(sources), [sources])
  const f = hit.formula
  const rejected = hit.buffs.filter((b) => b.rejected !== undefined)
  const inert = hit.buffs.filter((b) => b.rejected === undefined && (b.group === 'none' || b.effect === 0))
  const active = hit.buffs.filter((b) => b.rejected === undefined && b.group !== 'none' && b.effect !== 0)
  const reaction = hitReaction(hit)
  const sections = SECTIONS.map((s) => ({
    ...s,
    title: s.group === 'atk' && f ? SCALING_LABEL[f.scaling] : s.title,
    buffs: active.filter((b) => b.group === s.group).sort(byEffect),
  })).filter((s) => s.buffs.length > 0)
  const hidden = rejected.length + inert.length

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <Tile
          label="Damage"
          value={fmtInt(hit.damage)}
          sub={[hit.crit ? 'crit' : 'no crit', reaction].filter(Boolean).join(' · ')}
        />
        <Tile
          label="Expected damage"
          value={hit.expected !== null ? fmtInt(hit.expected) : '—'}
          sub={hit.expected !== null ? 'average over crits' : 'no calculation in the log'}
        />
        <Tile
          label="Buffs"
          value={fmtInt(active.length)}
          sub={hidden > 0 ? `active · ${hidden} more without effect` : 'active on this hit'}
        />
      </div>
      <FormulaStrip hit={hit} />
      {!f && (
        <Notice tone="neutral">
          The log has no calculation for this hit, so the buffs are listed without the damage they added.
        </Notice>
      )}
      {hit.approximate && (
        <Notice tone="warn">
          The engine's numbers for this hit could not be reproduced, so the damage each buff added is not shown.
        </Notice>
      )}
      {sections.length === 0 && <div className="text-13 text-muted">No buff changed this hit.</div>}
      {sections.map((s) => (
        <BuffSection
          key={s.group}
          title={s.title}
          buffs={s.buffs}
          hit={hit}
          members={members}
          resolve={resolve}
          kind="active"
        />
      ))}
      {hidden > 0 && (
        <div>
          <Button variant="link" size="xs" aria-expanded={showInactive} onClick={() => setShowInactive((v) => !v)}>
            {showInactive ? 'Hide' : 'Show'} {hidden} {hidden === 1 ? 'buff' : 'buffs'} without effect on this hit
          </Button>
        </div>
      )}
      {showInactive && rejected.length > 0 && (
        <BuffSection
          title="Not active on this hit (conditions not met)"
          buffs={rejected}
          hit={hit}
          members={members}
          resolve={resolve}
          kind="rejected"
        />
      )}
      {showInactive && inert.length > 0 && (
        <BuffSection
          title="No effect on this hit"
          buffs={inert}
          hit={hit}
          members={members}
          resolve={resolve}
          kind="none"
        />
      )}
      <div className="text-12 text-muted">
        Damage added: this hit's expected damage minus the same hit with only that buff removed, everything else
        unchanged. Buffs multiply each other, so the rows do not add up to the hit.
      </div>
    </div>
  )
}

export function HitDialog({
  hit,
  open,
  onOpenChange,
  members,
  sources,
}: {
  hit: Hit | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  members: readonly ResultMember[]
  sources: BuffSourceResolver
}) {
  const m = hit ? members[hit.charIndex] : undefined
  return (
    <Dialog open={open && !!hit} onOpenChange={onOpenChange}>
      {hit && (
        <DialogContent
          title={
            <span className="inline-flex flex-wrap items-center gap-2">
              {hit.abil}
              {hit.crit && <Badge tone="warn">crit</Badge>}
              {hitReaction(hit) && <Badge>{hitReaction(hit)}</Badge>}
            </span>
          }
          description={
            <>
              <MemberName member={m} full /> · {fmt2(hit.timeS)} s (frame {hit.frame}) · {elementName(hit.element)}
            </>
          }
          width={940}
        >
          <HitBody key={hit.id} hit={hit} members={members} sources={sources} />
        </DialogContent>
      )}
    </Dialog>
  )
}
