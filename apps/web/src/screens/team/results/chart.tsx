// Shared pieces of the Results charts: index hover (pointer + keyboard), the tooltip, axis ticks.
import { cn } from '@osim/ui'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

/**
 * Hover / keyboard focus over a row of `count` equal-width slots (bars). The plot element gets these handlers;
 * the active slot follows the pointer, and arrow keys move it when the plot has focus.
 */
export function useSlotHover(count: number) {
  const [active, setActive] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement | null>(null)
  const clamp = useCallback((i: number) => Math.max(0, Math.min(count - 1, i)), [count])

  useEffect(() => {
    setActive((a) => (a !== null && a >= count ? null : a))
  }, [count])

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current
    if (!el || count === 0) return
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / Math.max(1, r.width)
    setActive(clamp(Math.floor(x * count)))
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return
    let next: number | null = null
    if (e.key === 'ArrowRight') next = (active ?? -1) + 1
    else if (e.key === 'ArrowLeft') next = (active ?? count) - 1
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = count - 1
    else if (e.key === 'PageUp') next = (active ?? 0) - 10
    else if (e.key === 'PageDown') next = (active ?? 0) + 10
    else if (e.key === 'Escape') {
      setActive(null)
      return
    }
    if (next !== null) {
      e.preventDefault()
      setActive(clamp(next))
    }
  }
  return {
    active,
    setActive,
    plotProps: {
      ref,
      tabIndex: count > 0 ? 0 : -1,
      onPointerMove,
      onPointerLeave: () => setActive(null),
      onKeyDown,
      onBlur: () => setActive(null),
    },
  }
}

/** Floating readout above a plot position (x as a fraction 0–1 of the plot width). */
export function ChartTooltip({ x, children, top = 4 }: { x: number; children: ReactNode; top?: number }) {
  const right = x > 0.6
  return (
    <div
      role="status"
      className={cn(
        'pointer-events-none absolute z-10 w-max max-w-[260px] rounded-chip border border-line-strong bg-raised px-2.5 py-1.5 text-12 leading-[1.4] shadow-pop',
      )}
      style={{ top, left: `${x * 100}%`, transform: right ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)' }}
    >
      {children}
    </div>
  )
}

/** Value first, label after (tooltip hierarchy). */
export function TipValue({ value, label }: { value: ReactNode; label: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5 whitespace-nowrap">
      <strong className="font-extrabold text-text">{value}</strong>
      <span className="text-muted">{label}</span>
    </div>
  )
}

export interface Tick {
  /** 0–1 along the axis */
  at: number
  label: string
}

/** Horizontal axis labels under a plot (first label left-aligned, last right-aligned). */
export function XTicks({ ticks, className }: { ticks: Tick[]; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('relative h-4 text-11 text-muted', className)}>
      {ticks.map((t, i) => (
        <span
          key={`${t.at}-${t.label}`}
          className="absolute whitespace-nowrap tabular-nums"
          style={{
            left: `${t.at * 100}%`,
            transform: i === 0 && t.at <= 0.01 ? 'none' : t.at >= 0.99 ? 'translateX(-100%)' : 'translateX(-50%)',
          }}
        >
          {t.label}
        </span>
      ))}
    </div>
  )
}

/** Seconds ticks over [0, totalS] with a round step (3, 5, 10, 15, 30 s …), at most ~8 labels. */
export function timeTicks(totalS: number): Tick[] {
  if (!(totalS > 0)) return []
  const steps = [1, 2, 3, 5, 10, 15, 20, 30, 60, 120, 300]
  const step = steps.find((s) => totalS / s <= 7) ?? 600
  const out: Tick[] = []
  for (let s = 0; s <= totalS + 1e-9; s += step) out.push({ at: s / totalS, label: `${s} s` })
  return out
}
