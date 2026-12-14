// Rotation timeline from a gcsim sample (one iteration with the event log): one row per member
// with its actions (E, Q, N3, N3C …) and the time its burst stays on the field. Covers the whole
// iteration (the Overview card scrolls sideways); `loopFrames` is one loop when the actions repeat.
import type { MemberKey } from '@osim/core'
import type { RunTimeline, TimelineAction, TimelineActionKind, TimelineRow } from './types'

interface SampleLog {
  event?: string
  frame?: number
  char_index?: number
  msg?: string
  logs?: Record<string, unknown>
}
interface Sample {
  character_details?: { name?: string }[]
  logs?: SampleLog[]
}

/** longest timeline drawn; samples beyond it are cut (a 15 min fight is already 28,800 px wide) */
const MAX_FRAMES = 15 * 60 * 60

const KIND: Record<string, TimelineActionKind> = {
  skill: 'skill',
  burst: 'burst',
  attack: 'attack',
  charge: 'charge',
  aim: 'charge',
  high_plunge: 'plunge',
  low_plunge: 'plunge',
  dash: 'dash',
  jump: 'jump',
  walk: 'walk',
  swap: 'swap',
}

interface RawAction {
  frame: number
  char: number
  action: string
}

/** Smallest p such that the first p actions repeat right after (the while-loop body), or 0. */
export function rotationPeriod(tokens: readonly string[]): number {
  for (let p = 2; p * 2 <= tokens.length; p++) {
    let ok = true
    for (let i = 0; i < p; i++) {
      if (tokens[i] !== tokens[i + p]) {
        ok = false
        break
      }
    }
    if (ok) return p
  }
  return 0
}

/**
 * Builds the timeline. `members[i]` / `gcsimKeys[i]` are the team's members in config order
 * (character_details order); keys default to the sample's character names.
 */
export function buildTimeline(
  sample: unknown,
  members: readonly (MemberKey | undefined)[] = [],
  gcsimKeys: readonly string[] = [],
): RunTimeline | null {
  const s = sample as Sample | null
  if (!s || !Array.isArray(s.logs)) return null
  const names = (s.character_details ?? []).map((c, i) => gcsimKeys[i] ?? c.name ?? `char${i + 1}`)
  if (names.length === 0) return null

  const raw: RawAction[] = []
  let lastFrame = 0
  for (const l of s.logs) {
    if (typeof l.frame === 'number' && l.frame > lastFrame) lastFrame = l.frame
    if (l.event !== 'action') continue
    const action = l.logs?.['action']
    if (typeof action !== 'string' || typeof l.frame !== 'number' || typeof l.char_index !== 'number') continue
    if (!(l.msg ?? '').startsWith('executed')) continue
    raw.push({ frame: l.frame, char: l.char_index, action })
  }
  if (raw.length === 0) return null

  const visible = raw.filter((a) => a.action !== 'swap' && a.action !== 'wait' && a.action !== 'delay')
  const tokens = visible.map((a) => `${a.char}:${a.action}`)
  const p = rotationPeriod(tokens)
  const start = visible[0]?.frame ?? 0
  const frames = Math.max(60, Math.min(lastFrame - start, MAX_FRAMES))
  const loop = p > 0 ? (visible[p]?.frame ?? start) - start : 0
  const loopFrames = loop > 0 && loop < frames ? loop : null

  const rows: TimelineRow[] = names.map((gcsimKey, i) => ({ member: members[i], gcsimKey, actions: [], effects: [] }))

  // actions: consecutive normal attacks of one member become one chip (N3), a charge right after joins it (N3C)
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i]
    if (!a || a.frame >= frames + start) break
    const kind = KIND[a.action] ?? 'other'
    if (kind === 'swap' || kind === 'walk' || a.action === 'wait' || a.action === 'delay') continue
    const row = rows[a.char]
    if (!row) continue
    if (kind === 'attack') {
      let n = 1
      let j = i
      while (raw[j + 1]?.char === a.char && raw[j + 1]?.action === 'attack') {
        n++
        j++
      }
      let label = `N${n}`
      if (raw[j + 1]?.char === a.char && (raw[j + 1]?.action === 'charge' || raw[j + 1]?.action === 'aim')) {
        j++
        label += 'C'
      }
      row.actions.push(chip(a.frame, endOf(raw, j, lastFrame), 'attack', label))
      i = j
      continue
    }
    row.actions.push(chip(a.frame, endOf(raw, i, lastFrame), kind, LABEL[kind] ?? a.action.slice(0, 1).toUpperCase()))
  }

  // burst effects: status mods whose key names a burst (xingqiuburst, bennettburst …)
  for (const l of s.logs) {
    if (l.event !== 'status' || typeof l.frame !== 'number') continue
    if (l.msg !== 'status added' && l.msg !== 'status mod added') continue
    const key = l.logs?.['key']
    const expiry = l.logs?.['expiry']
    if (typeof key !== 'string' || typeof expiry !== 'number') continue
    if (!/burst/i.test(key) || /icd|cd$|-cd/i.test(key)) continue
    if (l.frame > frames + start) continue
    const idx =
      typeof l.char_index === 'number' && l.char_index >= 0
        ? l.char_index
        : names.findIndex((n) => key.toLowerCase().startsWith(n.slice(0, 5)))
    const row = rows[idx]
    if (!row) continue
    const from = l.frame - start
    const to = Math.min(expiry - start, frames)
    const last = row.effects.at(-1)
    if (last && from <= last.to) last.to = Math.max(last.to, to)
    else if (to > from) row.effects.push({ from, to, kind: 'burst' })
  }

  for (const r of rows)
    for (const a of r.actions) {
      a.frame -= start
      a.end = Math.min(a.end - start, frames)
    }
  return { rows, frames, loopFrames }
}

const LABEL: Partial<Record<TimelineActionKind, string>> = {
  skill: 'E',
  burst: 'Q',
  charge: 'C',
  plunge: 'P',
  dash: 'D',
  jump: 'J',
}

function chip(frame: number, end: number, kind: TimelineActionKind, label: string): TimelineAction {
  return { frame, end: Math.max(end, frame + 6), kind, label }
}

/** Frame the next action of the team starts after raw[i]. */
function endOf(raw: readonly RawAction[], i: number, lastFrame: number): number {
  return raw[i + 1]?.frame ?? lastFrame
}
