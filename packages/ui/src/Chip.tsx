import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from 'react'
import { cn } from './cn'
import { STATUS_COLOR, type StatusKind } from './colors'
import { IconClose } from './icons'

// ---------------------------------------------------------------------------
// Dot
// ---------------------------------------------------------------------------

export interface DotProps extends HTMLAttributes<HTMLSpanElement> {
  /** Any CSS color, e.g. `elementColor('pyro')` or `var(--color-jade)`. */
  color: string
  /** px, default 8 */
  size?: number | undefined
  /** circle (default) · square (rarity marks, 2 px radius) */
  shape?: 'circle' | 'square' | undefined
}

/** A small decorative color dot (element, set, rarity, status). */
export function Dot({ color, size = 8, shape = 'circle', className, style, ...rest }: DotProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block shrink-0', shape === 'circle' ? 'rounded-full' : 'rounded-[2px]', className)}
      style={{ width: size, height: size, background: color, ...style }}
      {...rest}
    />
  )
}

// ---------------------------------------------------------------------------
// StatusDot
// ---------------------------------------------------------------------------

export type StatusDotStatus = StatusKind | 'ready' | 'needs-extension' | 'unsupported'

const STATUS_ALIAS: Record<StatusDotStatus, StatusKind> = {
  ok: 'ok',
  ready: 'ok',
  warn: 'warn',
  'needs-extension': 'warn',
  error: 'error',
  unsupported: 'error',
  idle: 'idle',
}
const STATUS_DEFAULT_LABEL: Partial<Record<StatusDotStatus, string>> = {
  ready: 'Ready',
  'needs-extension': 'Needs optimized-sim extension',
  unsupported: 'Not supported',
}
const STATUS_TEXT: Record<StatusKind, string> = {
  ok: 'text-jade',
  warn: 'text-warn',
  error: 'text-danger',
  idle: 'text-muted',
}

export interface StatusDotProps {
  /** ok/ready = green · warn/needs-extension = yellow · error/unsupported = red · idle = grey */
  status: StatusDotStatus
  /** Text after the dot. Defaults to a label for ready / needs-extension / unsupported. Pass `null` for a bare dot. */
  label?: ReactNode
  /** Color the label like the dot (default) or keep it neutral. */
  tone?: 'colored' | 'neutral' | undefined
  size?: number | undefined
  className?: string | undefined
}

/** Colored dot with an optional label: engine support, freshness, validation state. */
export function StatusDot({ status, label, tone = 'colored', size = 8, className }: StatusDotProps) {
  const kind = STATUS_ALIAS[status]
  const text = label === undefined ? STATUS_DEFAULT_LABEL[status] : label
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-13 font-semibold',
        tone === 'colored' ? STATUS_TEXT[kind] : 'text-text-2',
        className,
      )}
    >
      <Dot color={STATUS_COLOR[kind]} size={size} />
      {text != null && text !== false && <span className="min-w-0">{text}</span>}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Badge — static label
// ---------------------------------------------------------------------------

export type BadgeTone = 'neutral' | 'jade' | 'solid' | 'warn' | 'danger' | 'outline' | 'dark'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  /**
   * neutral: raised bg, light text ("Script v12", "+20") · jade: jade tint ("New", "buff defined") ·
   * solid: solid jade ("Active") · warn: amber tint ("unverified", "Missing") · danger: red tint ·
   * outline: line border · dark: translucent black (on portraits / colored areas)
   */
  tone?: BadgeTone | undefined
  /** sm 22 px · md 24 px (default) · lg 26 px */
  size?: 'sm' | 'md' | 'lg' | undefined
  /** rounded 7 px (default) · pill */
  shape?: 'rounded' | 'pill' | undefined
  /** Color of a leading dot. */
  dot?: string | undefined
  /** Bold label (800) instead of 600. */
  strong?: boolean | undefined
  mono?: boolean | undefined
}

const BADGE_TONE: Record<BadgeTone, string> = {
  neutral: 'bg-raised text-text-2',
  jade: 'bg-jade-tint text-jade-soft',
  solid: 'bg-jade text-on-jade',
  warn: 'bg-warn-tint text-warn',
  danger: 'bg-danger-tint text-danger',
  outline: 'border border-line text-text-2',
  dark: 'bg-black/40 text-text',
}
const BADGE_SIZE = {
  sm: 'h-[22px] px-2 text-12 gap-1.5',
  md: 'h-6 px-2 text-12 gap-1.5',
  lg: 'h-[26px] px-2.5 text-12 gap-1.5',
}

/** Small static label / tag. Not interactive — use Chip for toggles. */
export function Badge({
  tone = 'neutral',
  size = 'md',
  shape = 'rounded',
  dot,
  strong,
  mono,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap',
        strong ? 'font-extrabold' : 'font-semibold',
        mono && 'font-mono font-medium',
        shape === 'pill' ? 'rounded-full' : 'rounded-chip-sm',
        BADGE_TONE[tone],
        BADGE_SIZE[size],
        className,
      )}
      {...rest}
    >
      {dot && <Dot color={dot} size={7} />}
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Chip — selectable filter / toggle
// ---------------------------------------------------------------------------

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  /** Toggle state (aria-pressed). Selected chips get a jade border on jade tint. */
  selected?: boolean | undefined
  /** pill: fully rounded filter (element / rarity filters) · square: 8 px radius (slots, event filters) */
  shape?: 'pill' | 'square' | undefined
  /** sm 32 px · md 36 px (default) */
  size?: 'sm' | 'md' | undefined
  /** Color of a leading dot (element, set, rarity). */
  dot?: string | undefined
  dotShape?: DotProps['shape']
  /** Trailing count, e.g. number of items. */
  count?: ReactNode
  /** Shows a × that calls this; the chip then becomes a removable token. */
  onRemove?: (() => void) | undefined
  removeLabel?: string | undefined
  ref?: Ref<HTMLButtonElement> | undefined
}

const CHIP_SIZE = {
  sm: 'h-8 px-2.5 text-12 gap-1.5',
  md: 'h-9 px-3 text-13 gap-1.5',
}

/**
 * Selectable chip. Without `selected` it is a plain button; with it, a toggle (aria-pressed).
 * Group several in a `role="group"` element with an aria-label (see ToolbarGroup).
 */
export function Chip({
  selected,
  shape = 'pill',
  size = 'md',
  dot,
  dotShape,
  count,
  onRemove,
  removeLabel,
  className,
  children,
  type,
  ...rest
}: ChipProps) {
  const chipCls = cn(
    'inline-flex shrink-0 items-center whitespace-nowrap border font-semibold transition-colors duration-100',
    'disabled:cursor-not-allowed disabled:opacity-45',
    shape === 'pill' ? 'rounded-full' : 'rounded-chip',
    CHIP_SIZE[size],
    selected ? 'border-jade bg-jade-tint text-text' : 'border-line bg-transparent text-text-2 hover:bg-raised hover:text-text',
  )
  if (onRemove) {
    // A removable token: the label is static, the × is the button.
    return (
      <span className={cn(chipCls, 'pr-1', className)}>
        {dot && <Dot color={dot} shape={dotShape} />}
        {children}
        {count != null && <span className="font-medium text-muted">{count}</span>}
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? `Remove ${typeof children === 'string' ? children : 'item'}`}
          className="inline-flex size-6 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-text"
        >
          <IconClose size={12} />
        </button>
      </span>
    )
  }
  return (
    <button type={type ?? 'button'} aria-pressed={selected} className={cn(chipCls, className)} {...rest}>
      {dot && <Dot color={dot} shape={dotShape} />}
      {children}
      {count != null && <span className="font-medium text-muted">{count}</span>}
    </button>
  )
}

export interface TokenProps extends HTMLAttributes<HTMLSpanElement> {
  /** Shows a × button that calls this. */
  onRemove?: (() => void) | undefined
  removeLabel?: string | undefined
  dot?: string | undefined
}

/** Raised token with an optional ×, as the optimizer constraints ("ER ≥ 200% ×"). */
export function Token({ onRemove, removeLabel, dot, className, children, ...rest }: TokenProps) {
  return (
    <span
      className={cn(
        'inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-chip bg-raised text-13 whitespace-nowrap',
        onRemove ? 'pr-1 pl-2.5' : 'px-2.5',
        className,
      )}
      {...rest}
    >
      {dot && <Dot color={dot} />}
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? `Remove ${typeof children === 'string' ? children : 'item'}`}
          className="inline-flex size-6 items-center justify-center rounded-chip-sm text-muted hover:bg-line hover:text-text"
        >
          <IconClose size={11} />
        </button>
      )}
    </span>
  )
}
