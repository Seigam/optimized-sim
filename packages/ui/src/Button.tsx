import { Slot } from 'radix-ui'
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { cn } from './cn'

export type ButtonVariant =
  /** solid jade, dark text — the one main action of a view */
  | 'primary'
  /** outlined, transparent — the default secondary action */
  | 'secondary'
  /** jade tint with jade text — "Simulate" on cards */
  | 'soft'
  /** no border; muted text that lights up on hover */
  | 'ghost'
  /** jade text, no box — "Reset all", "Edit in Workshop" */
  | 'link'
  /** dashed outline, muted — "+ add row", "+ constraint" */
  | 'dashed'
  /** red outline on red tint — destructive */
  | 'danger'
  /** red outline, transparent — destructive but quieter ("Clear…") */
  | 'danger-outline'
  /** jade outline, jade text — secondary action on a jade-tinted card (Character "Compare") */
  | 'jade-outline'
  /** soft jade outline — quiet action on a jade-tint bar (Teams compare bar "Clear") */
  | 'tint-outline'

export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant | undefined
  /** xs 30 px · sm 36 px · md 40 px (default) · lg 44 px (page header actions) */
  size?: ButtonSize | undefined
  /** Icon before the label (e.g. `<IconPlus />`). */
  icon?: ReactNode
  /** Icon after the label (e.g. a chevron). */
  iconAfter?: ReactNode
  /** Stretch to the container width. */
  block?: boolean | undefined
  /** Render the single child element (e.g. a router `<Link>`) with the button styles. */
  asChild?: boolean | undefined
  ref?: Ref<HTMLButtonElement> | undefined
}

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-jade text-on-jade font-extrabold hover:brightness-110 active:brightness-95',
  secondary: 'border border-line bg-transparent text-text font-semibold hover:bg-raised',
  soft: 'bg-jade-tint text-jade font-extrabold hover:brightness-125',
  ghost: 'bg-transparent text-muted font-semibold hover:text-text hover:bg-raised',
  link: 'bg-transparent text-jade font-semibold hover:underline underline-offset-2 px-1!',
  dashed:
    'border border-dashed border-line-strong bg-transparent text-muted font-semibold hover:text-text hover:border-faint',
  danger: 'border border-danger bg-danger-tint text-danger font-extrabold hover:brightness-125',
  'danger-outline': 'border border-danger bg-transparent text-danger font-semibold hover:bg-danger-tint',
  'jade-outline': 'border border-jade bg-transparent text-jade font-extrabold hover:bg-jade/10',
  'tint-outline': 'border border-jade-line bg-transparent text-jade-soft font-semibold hover:bg-jade/10',
}

const SIZE: Record<ButtonSize, string> = {
  xs: 'h-[30px] px-2.5 rounded-chip text-13 gap-1.5',
  sm: 'h-9 px-3 rounded-tile-sm text-13 gap-1.5',
  md: 'h-10 px-3.5 rounded-tile-sm text-13 gap-2',
  lg: 'h-11 px-4 rounded-tile text-14 gap-2',
}

/** Classes of a Button, for elements that cannot use the component. */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', block = false) {
  return cn(
    'inline-flex items-center justify-center whitespace-nowrap select-none',
    'transition-[background-color,color,filter,border-color] duration-100',
    'disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45',
    VARIANT[variant],
    SIZE[size],
    block ? 'w-full min-w-0 flex-1' : 'shrink-0',
  )
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconAfter,
  block,
  asChild,
  className,
  children,
  type,
  ...rest
}: ButtonProps) {
  const cls = cn(buttonClass(variant, size, block), className)
  if (asChild) {
    // The child element (e.g. <Link>) becomes the button; icons go around its content.
    return (
      <Slot.Root className={cls} {...rest}>
        {icon}
        <Slot.Slottable>{children}</Slot.Slottable>
        {iconAfter}
      </Slot.Root>
    )
  }
  return (
    <button type={type ?? 'button'} className={cls} {...rest}>
      {icon}
      {children}
      {iconAfter}
    </button>
  )
}

export type IconButtonVariant = 'ghost' | 'secondary' | 'soft' | 'danger'
export type IconButtonSize = 'sm' | 'md' | 'lg' | 'xl'

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Accessible name, also shown as the native tooltip. Required: the button has no text. */
  label: string
  icon: ReactNode
  variant?: IconButtonVariant | undefined
  /** sm 32 · md 36 · lg 40 (default) · xl 44 */
  size?: IconButtonSize | undefined
  /** Toggle state — sets aria-pressed and the "on" look. */
  pressed?: boolean | undefined
  ref?: Ref<HTMLButtonElement> | undefined
}

const ICON_SIZE: Record<IconButtonSize, string> = {
  sm: 'size-8 rounded-chip',
  md: 'size-9 rounded-chip',
  lg: 'size-10 rounded-tile-sm',
  xl: 'size-11 rounded-tile',
}
const ICON_VARIANT: Record<IconButtonVariant, string> = {
  ghost: 'text-muted hover:text-text hover:bg-raised',
  secondary: 'border border-line text-muted hover:text-text hover:bg-raised',
  soft: 'bg-jade-tint text-jade hover:brightness-125',
  danger: 'border border-danger bg-danger-tint text-danger hover:brightness-125',
}

/** Classes of an IconButton, for links that should look like one. */
export function iconButtonClass(variant: IconButtonVariant = 'ghost', size: IconButtonSize = 'lg', pressed = false) {
  return cn(
    'inline-flex shrink-0 items-center justify-center transition-colors duration-100',
    'disabled:cursor-not-allowed disabled:opacity-45',
    ICON_SIZE[size],
    pressed ? 'bg-raised text-text' : ICON_VARIANT[variant],
  )
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'lg',
  pressed,
  className,
  type,
  title,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      title={title ?? label}
      aria-pressed={pressed}
      className={cn(iconButtonClass(variant, size, pressed), className)}
      {...rest}
    >
      {icon}
    </button>
  )
}
