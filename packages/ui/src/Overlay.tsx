// Dialog, Tooltip and Popover — Radix primitives in the Jade style.
import { Dialog as DialogPrimitive, Popover as PopoverPrimitive, Slot, Tooltip as TooltipPrimitive } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from './cn'
import { IconClose } from './icons'

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

/**
 * Dialog root (controlled or not). Usage:
 *
 *   <Dialog open={open} onOpenChange={setOpen}>
 *     <DialogTrigger asChild><Button>Edit</Button></DialogTrigger>
 *     <DialogContent title="Edit artifact" description="From a screenshot scan"
 *       footer={<><Button onClick={…}>Cancel</Button><Button variant="primary">Save</Button></>}>
 *       …form…
 *     </DialogContent>
 *   </Dialog>
 */
export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

export interface DialogContentProps {
  title: ReactNode
  description?: ReactNode
  /** Footer row (buttons). Right-aligned; put a `<span className="flex-1" />` to push items left. */
  footer?: ReactNode
  /** Content above the footer buttons (e.g. a Notice), full width. */
  footerNotice?: ReactNode
  /** px, default 760 */
  width?: number | undefined
  /** Hide the × button (then make sure there is another way to close). */
  hideClose?: boolean | undefined
  /** Called when focus would move into the dialog; return to keep default behavior. */
  onOpenAutoFocus?: ((e: Event) => void) | undefined
  className?: string | undefined
  children?: ReactNode
}

export function DialogContent({
  title,
  description,
  footer,
  footerNotice,
  width = 760,
  hideClose,
  onOpenAutoFocus,
  className,
  children,
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[rgba(6,7,9,0.74)] motion-safe:data-[state=open]:animate-[osim-fade_120ms_ease-out]" />
      <DialogPrimitive.Content
        {...(onOpenAutoFocus ? { onOpenAutoFocus } : {})}
        {...(description == null ? { 'aria-describedby': undefined } : {})}
        className={cn(
          'fixed top-10 left-1/2 z-50 flex max-h-[calc(100vh-80px)] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col overflow-hidden',
          'rounded-dialog border border-line bg-card text-text shadow-dialog outline-none',
          'motion-safe:data-[state=open]:animate-[osim-pop_140ms_ease-out]',
          className,
        )}
        style={{ width }}
      >
        <header className="flex items-start gap-3 border-b border-line px-5 py-[18px]">
          <div className="min-w-0 flex-1">
            <DialogPrimitive.Title className="m-0 text-20 font-extrabold tracking-[-0.01em]">{title}</DialogPrimitive.Title>
            {description != null && (
              <DialogPrimitive.Description className="mt-0.5 text-13 text-muted">{description}</DialogPrimitive.Description>
            )}
          </div>
          {!hideClose && (
            <DialogPrimitive.Close
              aria-label="Close"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile-sm text-muted hover:bg-raised hover:text-text"
            >
              <IconClose size={18} />
            </DialogPrimitive.Close>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-[18px]">{children}</div>
        {(footer != null || footerNotice != null) && (
          <footer className="flex flex-col gap-3 border-t border-line px-5 pt-3.5 pb-[18px]">
            {footerNotice}
            {footer != null && <div className="flex flex-wrap items-center justify-end gap-2.5">{footer}</div>}
          </footer>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

/** Put once near the root to share the hover delay between tooltips (optional; Tooltip adds its own). */
export const TooltipProvider = TooltipPrimitive.Provider

const popClass = 'z-50 rounded-tile-sm border border-line-strong bg-raised text-text shadow-pop'

export interface TooltipProps {
  /** Tooltip text. Keep it short; it is not reachable on touch devices. */
  content: ReactNode
  /** The trigger: one focusable element (button, link). */
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left' | undefined
  align?: 'start' | 'center' | 'end' | undefined
  delay?: number | undefined
}

/** Hover / focus tooltip on a single focusable child. */
export function Tooltip({ content, children, side = 'top', align = 'center', delay = 300 }: TooltipProps) {
  return (
    <TooltipPrimitive.Provider delayDuration={delay}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            align={align}
            sideOffset={6}
            collisionPadding={8}
            className={cn(popClass, 'max-w-[280px] rounded-chip px-2.5 py-1.5 text-12 leading-[1.4]')}
          >
            {content}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  )
}

// ---------------------------------------------------------------------------
// Popover
// ---------------------------------------------------------------------------

/**
 * Popover root. Usage:
 *   <Popover><PopoverTrigger asChild><Button>…</Button></PopoverTrigger>
 *     <PopoverContent aria-label="…">…</PopoverContent></Popover>
 */
export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverClose = PopoverPrimitive.Close
export const PopoverAnchor = PopoverPrimitive.Anchor

export interface PopoverContentProps {
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left' | undefined
  align?: 'start' | 'center' | 'end' | undefined
  /** Small muted heading row (like the Script autocomplete's "Xiangling actions"). */
  heading?: ReactNode
  /** No inner padding (for menus / lists that pad their own rows). */
  flush?: boolean | undefined
  'aria-label'?: string | undefined
  className?: string | undefined
}

export function PopoverContent({
  children,
  side = 'bottom',
  align = 'start',
  heading,
  flush,
  className,
  ...aria
}: PopoverContentProps) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        side={side}
        align={align}
        sideOffset={6}
        collisionPadding={12}
        aria-label={aria['aria-label']}
        className={cn(popClass, 'min-w-[200px] overflow-hidden outline-none', className)}
      >
        {heading != null && <div className="border-b border-line px-3 py-1.5 text-11 font-semibold text-muted">{heading}</div>}
        <div className={flush ? '' : 'p-3'}>{children}</div>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  )
}

export interface MenuRowProps {
  children: ReactNode
  /** Muted text on the right. */
  hint?: ReactNode
  onSelect?: (() => void) | undefined
  /** Render the child element (e.g. a router <Link>) as the row. */
  asChild?: boolean | undefined
  className?: string | undefined
}

/** A row inside a flush PopoverContent that acts as a menu entry. */
export function MenuRow({ children, hint, onSelect, asChild, className }: MenuRowProps) {
  const cls = cn(
    'flex w-full items-center justify-between gap-2.5 px-3 py-[7px] text-left text-13 text-text',
    'hover:bg-jade-tint focus-visible:bg-jade-tint focus-visible:outline-none',
    className,
  )
  const hintEl = hint != null ? <span className="shrink-0 text-muted">{hint}</span> : null
  if (asChild) {
    return (
      <Slot.Root className={cls} onClick={onSelect}>
        <Slot.Slottable>{children}</Slot.Slottable>
        {hintEl}
      </Slot.Root>
    )
  }
  return (
    <button type="button" onClick={onSelect} className={cls}>
      <span className="min-w-0">{children}</span>
      {hintEl}
    </button>
  )
}
