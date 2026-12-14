import { Select as SelectPrimitive } from 'radix-ui'
import type { ReactNode } from 'react'
import { Dot } from './Chip'
import { cn } from './cn'
import { useFieldControl } from './Field'
import { IconCheck, IconChevronDown } from './icons'

export interface SelectOption {
  value: string
  label: ReactNode
  /** Plain text for type-ahead when `label` is not a string. */
  textValue?: string | undefined
  /** Leading color dot (set, element, character). */
  dot?: string | undefined
  /** Muted text on the right of the option row. */
  hint?: ReactNode
  disabled?: boolean | undefined
}

export interface SelectProps {
  value: string | undefined
  onValueChange: (value: string) => void
  options: SelectOption[]
  placeholder?: ReactNode
  /** Muted text before the value inside the trigger, e.g. "Sort:". */
  prefix?: ReactNode
  /** field: input-like box on bg (default) · ghost: outlined, transparent (page toolbar "Sort: …") */
  variant?: 'field' | 'ghost' | undefined
  /** sm 36 px · md 40 px (default) · lg 44 px */
  size?: 'sm' | 'md' | 'lg' | undefined
  /** Accessible name when there is no <Field> label. */
  'aria-label'?: string | undefined
  id?: string | undefined
  disabled?: boolean | undefined
  invalid?: boolean | undefined
  /** Stretch the trigger to the container. Default true for `field`, false for `ghost`. */
  block?: boolean | undefined
  className?: string | undefined
}

const TRIGGER_SIZE = {
  sm: 'h-9 rounded-chip px-2.5 text-13',
  md: 'h-10 rounded-tile-sm px-3 text-14',
  lg: 'h-11 rounded-tile px-3.5 text-14',
}

/** Dropdown select (Radix). Keyboard: type-ahead, arrows, Enter / Space, Escape. */
export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  prefix,
  variant = 'field',
  size = 'md',
  id,
  disabled,
  invalid,
  block,
  className,
  ...aria
}: SelectProps) {
  const f = useFieldControl({ id, invalid })
  const isBlock = block ?? variant === 'field'
  const selected = options.find((o) => o.value === value)
  return (
    <SelectPrimitive.Root value={value ?? ''} onValueChange={onValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger
        id={f.id}
        aria-label={aria['aria-label']}
        aria-describedby={f['aria-describedby']}
        aria-invalid={f.invalid || undefined}
        className={cn(
          'group inline-flex min-w-0 items-center gap-2 border text-left font-semibold text-text transition-colors outline-none',
          'focus-visible:border-jade data-[state=open]:border-jade disabled:cursor-not-allowed disabled:opacity-45',
          variant === 'field' ? 'bg-bg' : 'bg-transparent hover:bg-raised',
          f.invalid ? 'border-danger' : 'border-line',
          TRIGGER_SIZE[size],
          isBlock && 'w-full',
          className,
        )}
      >
        {prefix != null && <span className="shrink-0 text-muted">{prefix}</span>}
        {selected?.dot && <Dot color={selected.dot} size={10} />}
        <span className="min-w-0 flex-1 truncate">
          <SelectPrimitive.Value placeholder={<span className="font-normal text-muted">{placeholder}</span>}>
            {selected?.label}
          </SelectPrimitive.Value>
        </span>
        <SelectPrimitive.Icon className="ml-0.5 shrink-0 text-muted">
          <IconChevronDown size={12} />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          collisionPadding={12}
          className={cn(
            'z-50 max-h-[min(360px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden',
            'rounded-tile-sm border border-line-strong bg-raised text-text shadow-pop',
          )}
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                textValue={o.textValue ?? (typeof o.label === 'string' ? o.label : o.value)}
                className={cn(
                  'relative flex min-h-9 cursor-pointer items-center gap-2 rounded-chip-sm py-1.5 pr-8 pl-2.5 text-13 font-semibold outline-none select-none',
                  'data-[highlighted]:bg-jade-tint data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45',
                )}
              >
                {o.dot && <Dot color={o.dot} />}
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                {o.hint != null && <span className="ml-auto pl-3 text-12 font-medium text-muted">{o.hint}</span>}
                <SelectPrimitive.ItemIndicator className="absolute right-2.5 flex text-jade">
                  <IconCheck size={12} />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
