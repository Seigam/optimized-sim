import {
  useEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
} from 'react'
import { cn } from './cn'
import { useFieldControl } from './Field'
import { IconMinus, IconPlus, IconSearch } from './icons'

export type InputSize = 'sm' | 'md' | 'lg'

const BOX_SIZE: Record<InputSize, string> = {
  sm: 'h-9 rounded-chip px-2.5 text-13',
  md: 'h-10 rounded-tile-sm px-2.5 text-14',
  lg: 'h-11 rounded-tile px-3 text-14',
}

/** Classes of the input box, for custom controls that should look like an input. */
export function inputBoxClass(size: InputSize = 'md', invalid = false) {
  return cn(
    'flex min-w-0 items-center gap-2 border bg-bg text-text transition-colors',
    'focus-within:border-jade has-[input:disabled]:opacity-50',
    invalid ? 'border-danger' : 'border-line hover:border-line-strong',
    BOX_SIZE[size],
  )
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'> {
  /** sm 36 px · md 40 px (default) · lg 44 px (page toolbar search) */
  size?: InputSize | undefined
  /** Icon or text inside the box, before the value. */
  leading?: ReactNode
  /** Unit or text inside the box, after the value (e.g. "frames", "%"). */
  trailing?: ReactNode
  invalid?: boolean | undefined
  align?: 'left' | 'right' | undefined
  mono?: boolean | undefined
  /** Value weight: 600 (default, form values) or 400 (search). */
  weight?: 'normal' | 'semibold' | undefined
  /** Class for the <input> itself; `className` styles the box. */
  inputClassName?: string | undefined
  ref?: Ref<HTMLInputElement> | undefined
}

/** Text input in a box. The box carries the border so icons and units can sit inside. */
export function Input({
  size = 'md',
  leading,
  trailing,
  invalid,
  align = 'left',
  mono,
  weight = 'semibold',
  className,
  inputClassName,
  id,
  'aria-describedby': describedBy,
  ...rest
}: InputProps) {
  const f = useFieldControl({ id, 'aria-describedby': describedBy, invalid })
  return (
    <div className={cn(inputBoxClass(size, f.invalid), className)}>
      {leading != null && <span className="flex shrink-0 items-center text-muted">{leading}</span>}
      <input
        id={f.id}
        aria-describedby={f['aria-describedby']}
        aria-invalid={f.invalid || undefined}
        className={cn(
          'h-full w-full min-w-0 flex-1 bg-transparent p-0 text-inherit outline-none',
          weight === 'semibold' ? 'font-semibold' : 'font-normal',
          align === 'right' && 'text-right',
          mono && 'font-mono font-normal',
          inputClassName,
        )}
        {...rest}
      />
      {trailing != null && <span className="shrink-0 text-13 text-muted">{trailing}</span>}
    </div>
  )
}

export interface SearchInputProps extends Omit<InputProps, 'type' | 'leading'> {
  /** Accessible name when there is no visible label. */
  'aria-label'?: string | undefined
}

/** Search box with the magnifier icon (44 px by default, as in page toolbars). */
export function SearchInput({ size = 'lg', weight = 'normal', ...rest }: SearchInputProps) {
  return <Input type="search" size={size} weight={weight} leading={<IconSearch size={16} />} {...rest} />
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean | undefined
  mono?: boolean | undefined
  ref?: Ref<HTMLTextAreaElement> | undefined
}

export function Textarea({ invalid, mono, className, id, 'aria-describedby': describedBy, ...rest }: TextareaProps) {
  const f = useFieldControl({ id, 'aria-describedby': describedBy, invalid })
  return (
    <textarea
      id={f.id}
      aria-describedby={f['aria-describedby']}
      aria-invalid={f.invalid || undefined}
      className={cn(
        'min-h-20 w-full rounded-tile-sm border bg-bg px-2.5 py-2 text-14 leading-[1.4] text-text outline-none transition-colors',
        'focus:border-jade disabled:opacity-50',
        f.invalid ? 'border-danger' : 'border-line hover:border-line-strong',
        mono && 'font-mono text-13',
        className,
      )}
      {...rest}
    />
  )
}

// ---------------------------------------------------------------------------
// NumberInput
// ---------------------------------------------------------------------------

const GROUPED = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })
const PLAIN = new Intl.NumberFormat('en', { maximumFractionDigits: 6, useGrouping: false })

function parseNumber(text: string): number | null {
  const t = text.replace(/[,\s_]/g, '').replace(/−/g, '-')
  if (t === '' || t === '-' || t === '.') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export interface NumberInputProps
  extends Omit<InputProps, 'value' | 'defaultValue' | 'onChange' | 'type' | 'min' | 'max' | 'step'> {
  /** null = empty. */
  value: number | null
  /** Called on blur / Enter / arrow keys / steppers with the parsed, clamped value. */
  onValueChange: (value: number | null) => void
  min?: number | undefined
  max?: number | undefined
  /** Arrow-key and stepper increment. Default 1. */
  step?: number | undefined
  /** Allow clearing to null. Default false: an empty box reverts to the last value. */
  nullable?: boolean | undefined
  /** Display format when not editing. Default: en grouping ("4,000,000"). */
  format?: ((value: number) => string) | undefined
  /** Show − / + buttons beside the box. */
  steppers?: boolean | undefined
  /** Accessible names for the stepper buttons. */
  decrementLabel?: string | undefined
  incrementLabel?: string | undefined
}

/**
 * Numeric input that keeps a text draft while editing and commits a number on blur / Enter.
 * Right-aligned by default, like the designs.
 */
export function NumberInput({
  value,
  onValueChange,
  min,
  max,
  step = 1,
  nullable = false,
  format,
  steppers,
  decrementLabel = 'Decrease',
  incrementLabel = 'Increase',
  align = 'right',
  size = 'md',
  disabled,
  onFocus,
  onBlur,
  onKeyDown,
  className,
  ...rest
}: NumberInputProps) {
  const display = (v: number | null) => (v == null ? '' : format ? format(v) : GROUPED.format(v))
  const [draft, setDraft] = useState(() => display(value))
  const editing = useRef(false)

  // Follow outside changes while the user is not typing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the value should resync the draft
  useEffect(() => {
    if (!editing.current) setDraft(display(value))
  }, [value])

  const clamp = (n: number) => Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min ?? Number.NEGATIVE_INFINITY, n))

  const commit = (text: string) => {
    const parsed = parseNumber(text)
    const next = parsed == null ? (nullable ? null : value) : clamp(parsed)
    setDraft(editing.current ? (next == null ? '' : PLAIN.format(next)) : display(next))
    if (next !== value) onValueChange(next)
  }

  const nudge = (dir: 1 | -1) => {
    const base = parseNumber(draft) ?? value ?? min ?? 0
    // Avoid float drift (0.1 + 0.2) by rounding to the step's precision.
    const decimals = (String(step).split('.')[1] ?? '').length
    const next = clamp(Number((base + dir * step).toFixed(decimals)))
    setDraft(editing.current ? PLAIN.format(next) : display(next))
    if (next !== value) onValueChange(next)
  }

  const handleKey = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e)
    if (e.defaultPrevented) return
    if (e.key === 'Enter') commit(draft)
    else if (e.key === 'ArrowUp') {
      e.preventDefault()
      nudge(1)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      nudge(-1)
    }
  }

  const input = (
    <Input
      {...rest}
      size={size}
      align={align}
      disabled={disabled}
      inputMode="decimal"
      autoComplete="off"
      value={draft}
      className={steppers ? cn('flex-1', className) : className}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => {
        editing.current = true
        setDraft(value == null ? '' : PLAIN.format(value))
        onFocus?.(e)
      }}
      onBlur={(e) => {
        editing.current = false
        commit(draft)
        onBlur?.(e)
      }}
      onKeyDown={handleKey}
    />
  )
  if (!steppers) return input
  const stepBtn = cn(
    'inline-flex shrink-0 items-center justify-center border border-line text-text-2 hover:bg-raised hover:text-text',
    'disabled:cursor-not-allowed disabled:border-line-soft disabled:text-dim disabled:hover:bg-transparent',
    size === 'sm' ? 'size-9 rounded-chip' : size === 'md' ? 'size-10 rounded-tile-sm' : 'size-11 rounded-tile',
  )
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        aria-label={decrementLabel}
        className={stepBtn}
        disabled={disabled || (min != null && value != null && value <= min)}
        onClick={() => nudge(-1)}
      >
        <IconMinus size={14} />
      </button>
      {input}
      <button
        type="button"
        aria-label={incrementLabel}
        className={stepBtn}
        disabled={disabled || (max != null && value != null && value >= max)}
        onClick={() => nudge(1)}
      >
        <IconPlus size={14} />
      </button>
    </div>
  )
}
