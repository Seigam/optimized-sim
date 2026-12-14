import { Slot, Tabs as TabsPrimitive } from 'radix-ui'
import { createContext, useContext, useRef, type AnchorHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from './cn'

// Segmented controls and tabs share one look: a dark track with a raised "active" segment.
//   surface "card": track on a card → track is the page color (#111317)
//   surface "page": track on the page → track is the card color (#181B21) — team sub-tabs

export type SegmentSize = 'sm' | 'md' | 'lg' | 'xl'
export type SegmentSurface = 'card' | 'page'

const TRACK = {
  card: 'bg-bg rounded-tile-sm',
  page: 'bg-card rounded-tile',
}
const ITEM_SIZE: Record<SegmentSize, string> = {
  sm: 'h-8 px-3 text-13 rounded-chip',
  md: 'h-[34px] px-3 text-13 rounded-chip',
  lg: 'h-9 px-3.5 text-13 rounded-chip',
  xl: 'h-[38px] px-3.5 text-14 rounded-tile-sm',
}
const ITEM_BASE =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-semibold transition-colors duration-100 outline-offset-0 disabled:cursor-not-allowed disabled:opacity-45'
const ITEM_OFF = 'text-muted hover:text-text'
const ITEM_ON = 'bg-raised text-text'

export function segmentTrackClass(surface: SegmentSurface = 'card', fullWidth = false) {
  return cn('flex p-[3px]', TRACK[surface], fullWidth ? 'w-full' : 'w-fit max-w-full flex-wrap')
}

// ---------------------------------------------------------------------------
// Segmented — single choice (radiogroup)
// ---------------------------------------------------------------------------

export interface SegmentedOption<T extends string = string> {
  value: T
  label: ReactNode
  disabled?: boolean | undefined
  /** Accessible name when the label is an icon. */
  'aria-label'?: string | undefined
  /** Relative width when `fullWidth` (default 1). */
  grow?: number | undefined
}

export interface SegmentedProps<T extends string = string> {
  value: T
  onValueChange: (value: T) => void
  options: ReadonlyArray<SegmentedOption<T>>
  /** Accessible name of the group (required unless `aria-labelledby`). */
  'aria-label'?: string | undefined
  'aria-labelledby'?: string | undefined
  /** sm 32 · md 34 (default) · lg 36 · xl 38 */
  size?: SegmentSize | undefined
  surface?: SegmentSurface | undefined
  /** Items share the full width (sidebar filters, form rows). */
  fullWidth?: boolean | undefined
  disabled?: boolean | undefined
  className?: string | undefined
}

/**
 * Single-choice segmented control (e.g. Timeline / Script, All / Equipped / Unequipped).
 * Keyboard: Tab focuses the selected segment, arrow keys move and select.
 */
export function Segmented<T extends string = string>({
  value,
  onValueChange,
  options,
  size = 'md',
  surface = 'card',
  fullWidth,
  disabled,
  className,
  ...aria
}: SegmentedProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const enabled = options.map((o, i) => (!o.disabled && !disabled ? i : -1)).filter((i) => i >= 0)
  const current = options.findIndex((o) => o.value === value)
  const focusIndex = current >= 0 ? current : (enabled[0] ?? 0)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
    let target: number | undefined
    const pos = enabled.indexOf(focusIndex)
    if (e.key in keys) target = enabled[(pos + (keys[e.key] ?? 0) + enabled.length) % enabled.length]
    else if (e.key === 'Home') target = enabled[0]
    else if (e.key === 'End') target = enabled[enabled.length - 1]
    if (target === undefined) return
    e.preventDefault()
    const opt = options[target]
    if (opt) {
      onValueChange(opt.value)
      refs.current[target]?.focus()
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={aria['aria-label']}
      aria-labelledby={aria['aria-labelledby']}
      onKeyDown={onKeyDown}
      className={cn(segmentTrackClass(surface, fullWidth), className)}
    >
      {options.map((o, i) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o['aria-label']}
            tabIndex={i === focusIndex ? 0 : -1}
            disabled={disabled || o.disabled}
            onClick={() => onValueChange(o.value)}
            className={cn(ITEM_BASE, ITEM_SIZE[size], on ? ITEM_ON : ITEM_OFF)}
            style={fullWidth ? { flex: `${o.grow ?? 1} 1 0` } : undefined}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}


// ---------------------------------------------------------------------------
// Tabs — in-page panels (Radix) and TabNav — route links. Same look as Segmented
// ("segment", the team sub-tabs) or an "underline" style.
// ---------------------------------------------------------------------------

export type TabsVariant = 'segment' | 'underline'

interface TabLook {
  variant: TabsVariant
  size: SegmentSize
}
const TabLookContext = createContext<TabLook>({ variant: 'segment', size: 'md' })

const UNDERLINE_ITEM =
  'inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-0.5 -mb-px border-b-2 border-transparent text-14 font-semibold transition-colors'

function listClass(variant: TabsVariant, surface: SegmentSurface, fullWidth: boolean) {
  return variant === 'segment' ? segmentTrackClass(surface, fullWidth) : 'flex flex-wrap gap-5 border-b border-line'
}

export interface TabsProps {
  value: string
  onValueChange: (value: string) => void
  children: ReactNode
  className?: string | undefined
}

/** Tabs root. Children: <TabsList> with <TabsTrigger>s, then <TabsContent>s. */
export function Tabs({ value, onValueChange, children, className }: TabsProps) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={onValueChange} className={className}>
      {children}
    </TabsPrimitive.Root>
  )
}

export interface TabsListProps {
  'aria-label': string
  /** segment (default) · underline */
  variant?: TabsVariant | undefined
  /** sm 32 · md 34 (default) · lg 36 · xl 38 */
  size?: SegmentSize | undefined
  surface?: SegmentSurface | undefined
  fullWidth?: boolean | undefined
  className?: string | undefined
  children: ReactNode
}

export function TabsList({
  variant = 'segment',
  size = 'md',
  surface = 'card',
  fullWidth = false,
  className,
  children,
  ...aria
}: TabsListProps) {
  return (
    <TabLookContext.Provider value={{ variant, size }}>
      <TabsPrimitive.List aria-label={aria['aria-label']} className={cn(listClass(variant, surface, fullWidth), className)}>
        {children}
      </TabsPrimitive.List>
    </TabLookContext.Provider>
  )
}

export interface TabsTriggerProps {
  value: string
  disabled?: boolean | undefined
  className?: string | undefined
  children: ReactNode
}

export function TabsTrigger({ value, disabled, className, children }: TabsTriggerProps) {
  const { variant, size } = useContext(TabLookContext)
  return (
    <TabsPrimitive.Trigger
      value={value}
      disabled={disabled}
      className={cn(
        variant === 'segment'
          ? cn(ITEM_BASE, ITEM_SIZE[size], ITEM_OFF, 'data-[state=active]:bg-raised data-[state=active]:text-text')
          : cn(UNDERLINE_ITEM, 'text-muted hover:text-text data-[state=active]:border-jade data-[state=active]:text-text'),
        className,
      )}
    >
      {children}
    </TabsPrimitive.Trigger>
  )
}

export function TabsContent({ value, className, children }: { value: string; className?: string | undefined; children: ReactNode }) {
  return (
    <TabsPrimitive.Content value={value} className={cn('outline-none', className)}>
      {children}
    </TabsPrimitive.Content>
  )
}

export interface TabNavProps {
  /** Accessible name of the navigation, e.g. "Team sections". */
  'aria-label': string
  variant?: TabsVariant | undefined
  /** Default xl (38 px), as the team header. */
  size?: SegmentSize | undefined
  /** Default page (track in card color), as the team header. */
  surface?: SegmentSurface | undefined
  className?: string | undefined
  children: ReactNode
}

/**
 * Tabs that are links (route sections, e.g. Team › Overview / Script / Optimize / Results).
 * Items are `<TabNavLink asChild><Link …/></TabNavLink>`; the active one is the link with
 * aria-current="page" (TanStack Router's <Link> sets it when active), or pass `active`.
 */
export function TabNav({ variant = 'segment', size = 'xl', surface = 'page', className, children, ...aria }: TabNavProps) {
  return (
    <TabLookContext.Provider value={{ variant, size }}>
      <nav aria-label={aria['aria-label']} className={className}>
        <ul className={cn('m-0 list-none p-0', listClass(variant, surface, false))}>{children}</ul>
      </nav>
    </TabLookContext.Provider>
  )
}

export interface TabNavLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  /** Force the active look (otherwise taken from aria-current="page"). */
  active?: boolean | undefined
  /** Render the child element (router <Link>) instead of an <a>. */
  asChild?: boolean | undefined
}

export function TabNavLink({ active, asChild, className, ...rest }: TabNavLinkProps) {
  const { variant, size } = useContext(TabLookContext)
  const Comp = asChild ? Slot.Root : 'a'
  const cls =
    variant === 'segment'
      ? cn(ITEM_BASE, ITEM_SIZE[size], active ? ITEM_ON : ITEM_OFF, 'aria-[current=page]:bg-raised aria-[current=page]:text-text')
      : cn(
          UNDERLINE_ITEM,
          active ? 'border-jade text-text' : 'text-muted hover:text-text',
          'aria-[current=page]:border-jade aria-[current=page]:text-text',
        )
  return (
    <li className="flex">
      <Comp {...(active ? { 'aria-current': 'page' as const } : {})} className={cn(cls, className)} {...rest} />
    </li>
  )
}
