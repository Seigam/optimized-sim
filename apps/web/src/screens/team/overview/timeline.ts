// Geometry and text for the rotation timeline (EN-Team › Rotation). Pure.
import type { TimelineRow } from '../../../sim'

export const FPS = 60

export interface TimeTick {
  seconds: number
  /** 0–100, position on the track */
  pct: number
  label: string
  /** how the label sits on its position (first tick starts there, last one ends there) */
  align: 'start' | 'center' | 'end'
}

const STEPS = [1, 2, 3, 5, 10, 15, 20, 30, 60, 120]

/** Timeline scale: about 25 s fit the card at 1440 px; longer timelines scroll sideways. */
export const PX_PER_SECOND = 32
/** Minimum distance between two time labels on the axis. */
const MIN_TICK_GAP_PX = 110

/** Natural width of the track for `frames` at PX_PER_SECOND (the track still stretches to fill the card). */
export function trackWidthPx(frames: number): number {
  return Math.max(0, Math.round((frames / FPS) * PX_PER_SECOND))
}

/** Seconds axis for a track `widthPx` wide: labels at least MIN_TICK_GAP_PX apart. */
export function timeTicksForWidth(frames: number, widthPx: number): TimeTick[] {
  return timeTicks(frames, Math.max(2, Math.floor(widthPx / MIN_TICK_GAP_PX) + 1))
}

const DURATION = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })

/** "48.2 s", "2:00.4" (minutes from 60 s on). */
export function formatDuration(frames: number): string {
  const tenths = Math.round((frames / FPS) * 10)
  if (tenths < 600) return `${DURATION.format(tenths / 10)} s`
  const m = Math.floor(tenths / 600)
  const rest = (tenths - m * 600) / 10
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`
}

/** Seconds axis: a round step that gives at most `maxTicks` ticks, from 0 to the end. */
export function timeTicks(frames: number, maxTicks = 8): TimeTick[] {
  if (!(frames > 0)) return []
  const total = frames / FPS
  const step = STEPS.find((s) => total / s <= maxTicks - 1) ?? Math.ceil(total / (maxTicks - 1))
  const ticks: TimeTick[] = []
  for (let s = 0; s <= total + 1e-9; s += step) {
    const pct = (s / total) * 100
    ticks.push({ seconds: s, pct, label: `${s}s`, align: s === 0 ? 'start' : pct >= 97 ? 'end' : 'center' })
  }
  return ticks
}

/** Left / width in percent of the track for a frame span, clamped to the track. */
export function spanStyle(from: number, to: number, frames: number): { left: string; width: string } {
  if (!(frames > 0)) return { left: '0%', width: '0%' }
  const a = Math.min(frames, Math.max(0, from))
  const b = Math.min(frames, Math.max(a, to))
  return { left: `${((a / frames) * 100).toFixed(3)}%`, width: `${(((b - a) / frames) * 100).toFixed(3)}%` }
}

const SEC = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Accessible summary: "Rotation timeline over 21.0 s. Raiden: E at 0.0 s, Q at 12.6 s. Xiangling: …" */
export function timelineSummary(
  rows: readonly TimelineRow[],
  frames: number,
  nameOf: (row: TimelineRow) => string,
  maxPerRow = 8,
): string {
  const parts = rows.map((row) => {
    const acts = row.actions.filter((a) => a.frame <= frames)
    if (acts.length === 0) return `${nameOf(row)}: no actions`
    const shown = acts.slice(0, maxPerRow).map((a) => `${a.label} at ${SEC.format(a.frame / FPS)} s`)
    const more = acts.length > maxPerRow ? `, and ${acts.length - maxPerRow} more` : ''
    return `${nameOf(row)}: ${shown.join(', ')}${more}`
  })
  return `Rotation timeline over ${SEC.format(frames / FPS)} s. ${parts.join('. ')}.`
}
