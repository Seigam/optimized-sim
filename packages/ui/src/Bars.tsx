// Small data displays: ProgressBar, ShareBar, RollPips, RarityStars.
import type { ReactNode } from 'react'
import { Dot } from './Chip'
import { cn } from './cn'
import { rarityColor } from './colors'

const PCT = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })
const PCT0 = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 })

// ---------------------------------------------------------------------------
// ProgressBar
// ---------------------------------------------------------------------------

export interface ProgressBarProps {
  /** Current value; shown as value / max. */
  value: number
  /** Default 1 (value is a fraction). */
  max?: number | undefined
  /** px, default 4. Designs use 4 (efficiency), 6 (progress), 10 (reaction bars). */
  height?: number | undefined
  /** Fill color; default jade. */
  color?: string | undefined
  /** Track: raised (default, on cards) or bg (darker, inside a card section). */
  track?: 'raised' | 'bg' | 'line' | undefined
  /** Accessible name. Without it the bar is decorative (aria-hidden) — show the number as text nearby. */
  label?: string | undefined
  /** aria-valuetext, e.g. "142 of 200 candidates". */
  valueText?: string | undefined
  className?: string | undefined
}

const TRACK = { raised: 'bg-raised', bg: 'bg-bg', line: 'bg-line' }

export function ProgressBar({ value, max = 1, height = 4, color, track = 'raised', label, valueText, className }: ProgressBarProps) {
  const frac = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  const a11y = label
    ? {
        role: 'progressbar' as const,
        'aria-label': label,
        'aria-valuemin': 0,
        'aria-valuemax': max,
        'aria-valuenow': value,
        ...(valueText ? { 'aria-valuetext': valueText } : {}),
      }
    : { 'aria-hidden': true as const }
  return (
    <div {...a11y} className={cn('w-full overflow-hidden', TRACK[track], className)} style={{ height, borderRadius: height / 2 }}>
      <div
        className="h-full transition-[width] duration-300"
        style={{ width: `${frac * 100}%`, background: color ?? 'var(--color-jade)', borderRadius: height / 2 }}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// ShareBar
// ---------------------------------------------------------------------------

export interface ShareSegment {
  key: string
  /** Short name used in the legend and the accessible label ("Raiden"). */
  label: string
  /** Any non-negative number; shares are value / sum. */
  value: number
  color: string
}

export interface ShareBarProps {
  segments: ShareSegment[]
  /** px, default 14 (team overview). Cards use 6, results 16. */
  height?: number | undefined
  /** Prefix of the accessible label, e.g. "Damage share" → "Damage share: Raiden 46%, …". */
  label?: string | undefined
  /** Show the legend under the bar (dot, name, bold %). */
  legend?: boolean | undefined
  /** Extra legend content per segment (e.g. absolute DPS), shown muted after the %. */
  legendExtra?: ((segment: ShareSegment) => ReactNode) | undefined
  /** Legend layout: inline wrap (default) or a two-column grid. */
  legendLayout?: 'inline' | 'grid' | undefined
  /** Format a share fraction; default "46%" (one decimal under 10%). */
  formatShare?: ((share: number) => string) | undefined
  className?: string | undefined
}

function defaultShare(s: number) {
  return s < 0.1 && s > 0 ? PCT.format(s) : PCT0.format(s)
}

/** Stacked horizontal bar with 2 px gaps, e.g. damage share per character or element. */
export function ShareBar({
  segments,
  height = 14,
  label = 'Share',
  legend,
  legendExtra,
  legendLayout = 'inline',
  formatShare = defaultShare,
  className,
}: ShareBarProps) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0)
  const parts = segments.map((s) => ({ ...s, share: total > 0 ? Math.max(0, s.value) / total : 0 }))
  const aria = total > 0 ? `${label}: ${parts.map((p) => `${p.label} ${formatShare(p.share)}`).join(', ')}` : `${label}: no data yet`
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div
        role="img"
        aria-label={aria}
        className={cn('flex gap-0.5 overflow-hidden', total > 0 ? '' : 'bg-raised')}
        style={{ height, borderRadius: height / 2 }}
      >
        {parts.map((p) =>
          // flex-grow (not width %) so the 2 px gaps do not push the last segment out of the bar
          p.share > 0 ? <span key={p.key} className="block min-w-0.5" style={{ flex: `${p.share} 1 0px`, background: p.color }} /> : null,
        )}
      </div>
      {legend && total > 0 && (
        <div
          aria-hidden="true"
          className={cn('text-13', legendLayout === 'grid' ? 'grid grid-cols-2 gap-x-[18px] gap-y-2' : 'flex flex-wrap gap-x-4 gap-y-1.5')}
        >
          {parts.map((p) => (
            <span key={p.key} className="inline-flex min-w-0 items-center gap-1.5">
              <Dot color={p.color} />
              <span className={cn('min-w-0', legendLayout === 'grid' && 'flex-1')}>{p.label}</span>
              <strong className="font-extrabold">{formatShare(p.share)}</strong>
              {legendExtra && <span className="text-muted">{legendExtra(p)}</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// RollPips
// ---------------------------------------------------------------------------

export interface RollPipsProps {
  /** How many times the substat rolled (filled pips). */
  rolls: number
  /** Total pips, default 6. */
  max?: number | undefined
  /** px, default 5 (cards); the edit dialog uses 6. */
  size?: number | undefined
  className?: string | undefined
}

/** Substat roll dots: filled jade for each roll, the rest empty. */
export function RollPips({ rolls, max = 6, size = 5, className }: RollPipsProps) {
  const n = Math.max(0, Math.min(max, Math.round(rolls)))
  return (
    <span
      role="img"
      aria-label={n === 1 ? '1 roll' : `${n} rolls`}
      className={cn('inline-flex shrink-0', className)}
      style={{ gap: size >= 6 ? 3 : 2 }}
    >
      {Array.from({ length: max }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: positional pips
          key={i}
          className={cn('block rounded-full', i < n ? 'bg-jade' : 'bg-line-strong')}
          style={{ width: size, height: size }}
        />
      ))}
    </span>
  )
}

// ---------------------------------------------------------------------------
// RarityStars
// ---------------------------------------------------------------------------

export interface RarityStarsProps {
  rarity: number
  /** compact: "5★" (default, as in the designs) · full: ★★★★★ */
  variant?: 'compact' | 'full' | undefined
  /** Color the stars with the rarity color. Default: only for the full variant (compact inherits the text color, as in the designs). */
  colored?: boolean | undefined
  className?: string | undefined
}

export function RarityStars({ rarity, variant = 'compact', colored = variant === 'full', className }: RarityStarsProps) {
  const label = `${rarity} star${rarity === 1 ? '' : 's'}`
  return (
    <span role="img" aria-label={label} className={cn('inline-flex items-center whitespace-nowrap', className)}>
      {variant === 'compact' ? (
        <>
          {rarity}
          <span style={colored ? { color: rarityColor(rarity) } : undefined}>★</span>
        </>
      ) : (
        <span className="tracking-[-0.05em]" style={colored ? { color: rarityColor(rarity) } : undefined}>
          {'★'.repeat(Math.max(0, Math.min(5, rarity)))}
        </span>
      )}
    </span>
  )
}

/** The thin colored bar on top of rarity cards (4 px for characters, 3 px for artifacts / weapons). */
export function RarityBar({ rarity, height = 4, className }: { rarity: number; height?: number | undefined; className?: string | undefined }) {
  return <div aria-hidden="true" className={cn('shrink-0', className)} style={{ height, background: rarityColor(rarity) }} />
}
