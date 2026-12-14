import { createContext, useContext, useId, type ReactNode } from 'react'
import { cn } from './cn'

interface FieldContextValue {
  id: string
  describedBy: string | undefined
  invalid: boolean
}

const FieldContext = createContext<FieldContextValue | null>(null)

/** Inside a <Field>: the id / aria-describedby / invalid state the control should use. */
export function useFieldControl(props: {
  id?: string | undefined
  'aria-describedby'?: string | undefined
  invalid?: boolean | undefined
}) {
  const ctx = useContext(FieldContext)
  return {
    id: props.id ?? ctx?.id,
    'aria-describedby': props['aria-describedby'] ?? ctx?.describedBy,
    invalid: props.invalid ?? ctx?.invalid ?? false,
  }
}

export interface FieldProps {
  label: ReactNode
  /** Helper text under the control (12 px muted). */
  hint?: ReactNode
  /** Error text; also marks the control invalid. */
  error?: ReactNode
  /** stack: label above (default) · inline: label left, control right (compact settings rows) */
  layout?: 'stack' | 'inline' | undefined
  /** Right-aligned text on the label row (e.g. "+20 · max", "4 of 31 selected"). */
  aside?: ReactNode
  /** Use when the control is not one of ours and needs a known id. */
  id?: string | undefined
  className?: string | undefined
  children: ReactNode
}

/**
 * Label + control + hint. Our controls (Input, NumberInput, Textarea, Select) pick up the id
 * and aria-describedby automatically; for other controls pass `id` and set it yourself.
 */
export function Field({ label, hint, error, layout = 'stack', aside, id, className, children }: FieldProps) {
  const auto = useId()
  const controlId = id ?? `f${auto}`
  const hintId = hint != null || error != null ? `${controlId}-hint` : undefined
  const ctx: FieldContextValue = { id: controlId, describedBy: hintId, invalid: error != null }
  const labelEl = (
    <label
      htmlFor={controlId}
      className={cn(
        layout === 'inline' ? 'text-13 text-text-2' : 'text-12 font-semibold text-muted',
        'min-w-0',
      )}
    >
      {label}
    </label>
  )
  return (
    <FieldContext.Provider value={ctx}>
      <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
        {layout === 'inline' ? (
          <div className="flex items-center justify-between gap-2.5">
            {labelEl}
            {children}
          </div>
        ) : (
          <>
            {aside != null ? (
              <div className="flex items-baseline justify-between gap-2">
                {labelEl}
                <span className="text-12 font-semibold text-text">{aside}</span>
              </div>
            ) : (
              labelEl
            )}
            {children}
          </>
        )}
        {(error != null || hint != null) && (
          <span id={hintId} className={cn('text-12 leading-[1.45]', error != null ? 'text-danger' : 'text-muted')}>
            {error ?? hint}
          </span>
        )}
      </div>
    </FieldContext.Provider>
  )
}

/** Small uppercase-free label used above groups of controls that are not a single input. */
export function FieldLabel({ id, children, className }: { id?: string | undefined; children: ReactNode; className?: string | undefined }) {
  return (
    <span id={id} className={cn('px-1 text-12 font-semibold text-muted', className)}>
      {children}
    </span>
  )
}
