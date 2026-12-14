// Checkbox, Switch, Radio / RadioCard and Slider — Radix primitives in the Jade style.
import { Checkbox as CheckboxPrimitive, RadioGroup as RadioPrimitive, Slider as SliderPrimitive, Switch as SwitchPrimitive } from 'radix-ui'
import { useId, type ReactNode } from 'react'
import { cn } from './cn'
import { IconCheck, IconMinus } from './icons'

// ---------------------------------------------------------------------------
// Checkbox
// ---------------------------------------------------------------------------

export interface CheckboxProps {
  checked: boolean | 'indeterminate'
  onCheckedChange: (checked: boolean) => void
  /** Visible label after the box. Without it, pass `aria-label`. */
  label?: ReactNode
  'aria-label'?: string | undefined
  /** sm 16 px (lists) · md 18 px (default, cards) · lg 24 px (artifact cards) */
  size?: 'sm' | 'md' | 'lg' | undefined
  disabled?: boolean | undefined
  id?: string | undefined
  className?: string | undefined
}

const BOX = {
  sm: 'size-4 rounded-[4px]',
  md: 'size-[18px] rounded-[5px]',
  lg: 'size-6 rounded-[6px]',
}
const TICK = { sm: 10, md: 12, lg: 12 }

export function Checkbox({ checked, onCheckedChange, label, size = 'md', disabled, id, className, ...aria }: CheckboxProps) {
  const auto = useId()
  const boxId = id ?? `cb${auto}`
  const box = (
    <CheckboxPrimitive.Root
      id={boxId}
      checked={checked}
      disabled={disabled}
      aria-label={aria['aria-label']}
      onCheckedChange={(c) => onCheckedChange(c === true)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center border-2 transition-colors',
        'border-faint bg-transparent hover:border-text-2',
        'data-[state=checked]:border-jade data-[state=checked]:bg-jade data-[state=indeterminate]:border-jade data-[state=indeterminate]:bg-jade',
        'disabled:cursor-not-allowed disabled:opacity-45',
        BOX[size],
        !label && className,
      )}
    >
      <CheckboxPrimitive.Indicator className="flex text-on-jade">
        {checked === 'indeterminate' ? <IconMinus size={TICK[size]} strokeWidth={4} /> : <IconCheck size={TICK[size]} strokeWidth={4} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
  if (!label) return box
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      {box}
      <label htmlFor={boxId} className={cn('text-13 font-semibold text-text', disabled ? 'opacity-45' : 'cursor-pointer')}>
        {label}
      </label>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Switch
// ---------------------------------------------------------------------------

export interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** Visible label. Without it, pass `aria-label`. */
  label?: ReactNode
  /** Second line under the label (12 px muted). */
  description?: ReactNode
  'aria-label'?: string | undefined
  disabled?: boolean | undefined
  id?: string | undefined
  className?: string | undefined
}

/** On/off switch (34 × 20). With a label it becomes a full row: switch, label, description. */
export function Switch({ checked, onCheckedChange, label, description, disabled, id, className, ...aria }: SwitchProps) {
  const auto = useId()
  const swId = id ?? `sw${auto}`
  const descId = description != null ? `${swId}-d` : undefined
  const sw = (
    <SwitchPrimitive.Root
      id={swId}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={aria['aria-label']}
      aria-describedby={descId}
      className={cn(
        'inline-flex h-5 w-[34px] shrink-0 items-center rounded-[10px] px-0.5 transition-colors',
        'bg-line-strong data-[state=checked]:bg-jade',
        'disabled:cursor-not-allowed disabled:opacity-45',
        label == null && className,
      )}
    >
      <SwitchPrimitive.Thumb className="block size-4 rounded-full bg-text shadow-sm transition-transform duration-150 data-[state=checked]:translate-x-[14px]" />
    </SwitchPrimitive.Root>
  )
  if (label == null) return sw
  return (
    <span className={cn('inline-flex min-w-0 gap-2.5', description != null ? 'items-start' : 'items-center', className)}>
      <span className={cn('flex', description != null && 'pt-0.5')}>{sw}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <label
          htmlFor={swId}
          className={cn(
            'font-semibold',
            description != null ? 'text-14 text-text' : 'text-13 text-text-2',
            disabled ? 'opacity-45' : 'cursor-pointer',
          )}
        >
          {label}
        </label>
        {description != null && (
          <span id={descId} className="text-12 leading-[1.45] text-muted">
            {description}
          </span>
        )}
      </span>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Radio
// ---------------------------------------------------------------------------

export interface RadioGroupProps {
  value: string
  onValueChange: (value: string) => void
  'aria-label'?: string | undefined
  'aria-labelledby'?: string | undefined
  orientation?: 'horizontal' | 'vertical' | undefined
  disabled?: boolean | undefined
  className?: string | undefined
  children: ReactNode
}

/** Radio group container. Put <Radio> or <RadioCard> items inside. Arrow keys move the choice. */
export function RadioGroup({ value, onValueChange, orientation = 'vertical', disabled, className, children, ...aria }: RadioGroupProps) {
  return (
    <RadioPrimitive.Root
      value={value}
      onValueChange={onValueChange}
      orientation={orientation}
      disabled={disabled}
      aria-label={aria['aria-label']}
      aria-labelledby={aria['aria-labelledby']}
      className={cn('flex', orientation === 'vertical' ? 'flex-col gap-2' : 'flex-wrap items-center gap-x-4 gap-y-2', className)}
    >
      {children}
    </RadioPrimitive.Root>
  )
}

function RadioMark({ className }: { className?: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-[18px] shrink-0 items-center justify-center rounded-full border-2 border-faint transition-colors',
        'group-data-[state=checked]:border-jade',
        className,
      )}
    >
      <span className="size-2 rounded-full bg-jade opacity-0 group-data-[state=checked]:opacity-100" />
    </span>
  )
}

export interface RadioProps {
  value: string
  label: ReactNode
  disabled?: boolean | undefined
  className?: string | undefined
}

/** Plain radio: circle + label (Workshop buff "When"). */
export function Radio({ value, label, disabled, className }: RadioProps) {
  return (
    <RadioPrimitive.Item
      value={value}
      disabled={disabled}
      className={cn(
        'group inline-flex min-h-7 items-center gap-2 rounded-chip-sm text-13 font-semibold text-text-2',
        'data-[state=checked]:text-text disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
    >
      <RadioMark />
      {label}
    </RadioPrimitive.Item>
  )
}

export interface RadioCardProps {
  value: string
  title: ReactNode
  /** Small text on the right of the title row ("realistic · slow"). */
  meta?: ReactNode
  /** Body text under the title. */
  children?: ReactNode
  disabled?: boolean | undefined
  className?: string | undefined
}

/** A selectable card (Optimize mode, Settings engine). Selected: jade border on jade tint. */
export function RadioCard({ value, title, meta, children, disabled, className }: RadioCardProps) {
  return (
    <RadioPrimitive.Item
      value={value}
      disabled={disabled}
      className={cn(
        'group flex min-w-0 flex-col gap-2 rounded-card border-2 p-4 text-left transition-colors',
        'border-line bg-card hover:border-line-strong',
        'data-[state=checked]:border-jade data-[state=checked]:bg-jade-tint',
        'disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
    >
      <span className="flex w-full flex-wrap items-center gap-2.5">
        <RadioMark />
        <span className="text-17 font-extrabold text-text">{title}</span>
        {meta != null && <span className="ml-auto text-12 font-semibold text-muted group-data-[state=checked]:text-jade-soft">{meta}</span>}
      </span>
      {children != null && <span className="text-13 leading-[1.5] text-text-2">{children}</span>}
    </RadioPrimitive.Item>
  )
}

// ---------------------------------------------------------------------------
// Slider
// ---------------------------------------------------------------------------

export interface SliderProps {
  /** One value, or two for a range. */
  value: number[]
  onValueChange: (value: number[]) => void
  /** Called once when the user lets go (good for expensive updates). */
  onValueCommit?: ((value: number[]) => void) | undefined
  min: number
  max: number
  step?: number | undefined
  /** Accessible name per thumb, e.g. ["Lowest level", "Highest level"]. */
  thumbLabels: string[]
  /** Formats aria-valuetext, e.g. (v) => `+${v}`. */
  formatValue?: ((value: number) => string) | undefined
  /** Tick labels under the track. */
  marks?: Array<{ value: number; label: ReactNode }> | undefined
  disabled?: boolean | undefined
  className?: string | undefined
}

export function Slider({
  value,
  onValueChange,
  onValueCommit,
  min,
  max,
  step = 1,
  thumbLabels,
  formatValue,
  marks,
  disabled,
  className,
}: SliderProps) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <SliderPrimitive.Root
        value={value}
        onValueChange={onValueChange}
        onValueCommit={onValueCommit}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        minStepsBetweenThumbs={0}
        className="relative mx-[9px] flex h-6 touch-none items-center select-none data-[disabled]:opacity-45"
      >
        <SliderPrimitive.Track className="relative h-1 grow rounded-[2px] bg-line">
          <SliderPrimitive.Range className="absolute h-full rounded-[2px] bg-jade" />
        </SliderPrimitive.Track>
        {value.map((v, i) => (
          <SliderPrimitive.Thumb
            // biome-ignore lint/suspicious/noArrayIndexKey: thumbs are positional
            key={i}
            aria-label={thumbLabels[i]}
            aria-valuetext={formatValue ? formatValue(v) : undefined}
            className="block size-[18px] rounded-full border-[3px] border-jade bg-text hover:scale-110 transition-transform"
          />
        ))}
      </SliderPrimitive.Root>
      {marks && (
        <div aria-hidden="true" className="relative mx-[9px] h-4 text-11 text-muted">
          {marks.map((m) => {
            const pct = ((m.value - min) / (max - min)) * 100
            return (
              <span key={m.value} className="absolute top-0 -translate-x-1/2 whitespace-nowrap" style={{ left: `${pct}%` }}>
                {m.label}
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
