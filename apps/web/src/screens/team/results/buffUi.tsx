// Shared pieces of the hit breakdown, stint dialog and Buff impact card: buff name + raw key, source label (character
// names in their element color), number formats.
import type { BuffKind, BuffSourceInfo, BuffSourceResolver, ResultMember } from '@osim/results'
import { elementColor } from '@osim/ui'
import { buffName } from './buffNames'

const INT = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const PCT1 = new Intl.NumberFormat('en', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const MULT = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 3 })

/** +5,234 / −1,200 (true minus sign) */
export const fmtSignedInt = (n: number) => `${n < 0 ? '−' : '+'}${INT.format(Math.abs(n))}`
/** 12.3% (true minus sign) */
export const fmtPct1 = (f: number) => PCT1.format(f).replace('-', '−')
/** 1.075 / 0.61 (multipliers) */
export const fmtMult = (n: number) => MULT.format(n)

export interface ResolvedBuff {
  name: string
  source: BuffSourceInfo | undefined
}

/** Name and source of a buff key, with a per-render cache (the same keys repeat on every hit). */
export function buffResolver(sources: BuffSourceResolver) {
  const cache = new Map<string, ResolvedBuff>()
  return (key: string, kind: BuffKind): ResolvedBuff => {
    const id = `${kind}\u0000${key}`
    let r = cache.get(id)
    if (!r) {
      const source = sources(key, kind)
      r = { name: buffName(key, kind, source), source }
      cache.set(id, r)
    }
    return r
  }
}

/** Buff name with the raw key under it (small, muted) when they differ. */
export function BuffNameCell({ name, rawKey }: { name: string; rawKey: string }) {
  return (
    <span className="inline-flex min-w-0 flex-col leading-[1.3]">
      <span className="font-semibold break-words">{name}</span>
      {/* the space separates the two lines for screen readers (no layout effect in a flex column) */}
      {name !== rawKey && (
        <>
          {' '}
          <span className="font-mono text-11 font-normal break-all text-muted">{rawKey}</span>
        </>
      )}
    </span>
  )
}

/** Source label: a character in its element color, weapons / sets with the holder; "—" when unknown. */
export function SourceLabel({
  source,
  members,
}: {
  source: BuffSourceInfo | undefined
  members: readonly ResultMember[]
}) {
  if (!source) return <span className="text-muted">—</span>
  const m = source.charIndex !== undefined ? members[source.charIndex] : undefined
  const color = m ? elementColor(m.element) : undefined
  return (
    <span className="inline-flex min-w-0 flex-col leading-[1.3]">
      <span
        className={source.owner === 'unknown' || source.owner === 'workshop' ? 'text-text-2' : 'font-semibold'}
        style={source.owner === 'character' && color ? { color } : undefined}
      >
        {source.label}
      </span>
      {source.detail && (
        <>
          {' '}
          <span className="text-11 text-muted">{source.detail}</span>
        </>
      )}
    </span>
  )
}

/** First word of a member name ("Raiden Shogun" → "Raiden"), in the element color. */
export function MemberName({ member, full }: { member: ResultMember | undefined; full?: boolean }) {
  if (!member) return <span className="text-muted">—</span>
  return (
    <span className="font-semibold" style={{ color: elementColor(member.element) }}>
      {full ? member.name : member.name.split(' ')[0]}
    </span>
  )
}
