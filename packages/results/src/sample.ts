// The sample iteration (gcsim "sample": one iteration with its full event log): event log rows,
// on-field stints with the actions done in them, and burst windows.
import { isReactionKey, reactionLabel } from './labels'
import { isRecord, num } from './read'
import type { SampleLogLine, SimulationSample } from './types'

export const FPS = 60

/** Log lines of a sample (accepts the array or the older JSON-string form). */
export function sampleLines(sample: unknown): SampleLogLine[] {
  if (!isRecord(sample)) return []
  let logs: unknown = (sample as SimulationSample).logs
  if (typeof logs === 'string') {
    try {
      logs = JSON.parse(logs)
    } catch {
      return []
    }
  }
  if (!Array.isArray(logs)) return []
  return logs.filter(
    (l): l is SampleLogLine => isRecord(l) && typeof l['event'] === 'string' && typeof l['frame'] === 'number',
  )
}

/** Team keys of the sample, in team order. */
export function sampleTeam(sample: unknown): string[] {
  if (!isRecord(sample)) return []
  return ((sample as SimulationSample).character_details ?? []).map((c) => (c.name ?? '').toLowerCase())
}

// ---------------------------------------------------------------------------
// Event log
// ---------------------------------------------------------------------------

/** Filter groups of the Results event log. */
export type EventKind = 'damage' | 'reaction' | 'energy' | 'buff' | 'action' | 'other'

export interface LogEvent {
  /** position in the log (stable key) */
  id: number
  frame: number
  timeS: number
  /** -1: not from a character */
  charIndex: number
  kind: EventKind
  /** also counts as a reaction (amplified / catalyzed hits) */
  reaction: boolean
  /** readable one-liner */
  text: string
  damage?: number
  crit?: boolean
  /** gcsim log type ("damage", "status" …) */
  type: string
}

const BUFF_TYPES = new Set(['status', 'artifact', 'weapon', 'user'])
const HIDDEN_STATUS = /expired|removed|deleted/i

const str = (x: unknown) => (typeof x === 'string' ? x : '')

function classify(line: SampleLogLine): { kind: EventKind; reaction: boolean } {
  const logs = line.logs ?? {}
  switch (line.event) {
    case 'damage': {
      const abil = str(logs['abil']) || line.msg
      if (isReactionKey(abil)) return { kind: 'reaction', reaction: true }
      return { kind: 'damage', reaction: str(logs['amp']) !== '' || str(logs['cata']) !== '' }
    }
    case 'energy':
      return { kind: 'energy', reaction: false }
    case 'action':
      return { kind: 'action', reaction: false }
    case 'status':
      return { kind: HIDDEN_STATUS.test(line.msg) ? 'other' : 'buff', reaction: false }
    default:
      return { kind: BUFF_TYPES.has(line.event) ? 'buff' : 'other', reaction: false }
  }
}

const AMOUNT = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })

function describe(line: SampleLogLine, team: readonly string[], names: (index: number) => string): string {
  const d = line.logs ?? {}
  switch (line.event) {
    case 'damage': {
      const abil = str(d['abil']) || line.msg
      const parts = [isReactionKey(abil) ? reactionLabel(abil) : abil]
      const amp = str(d['amp']) || str(d['cata'])
      if (amp) parts.push(reactionLabel(amp))
      if (d['crit'] === true) parts.push('crit')
      return parts.join(' · ')
    }
    case 'action': {
      const action = str(d['action'])
      if (action === 'swap') {
        const target = str(d['target'])
        const idx = target ? team.indexOf(target.toLowerCase()) : line.char_index
        return `Swap to ${idx >= 0 ? names(idx) : target || '?'}`
      }
      return line.msg.replace(/^executed /, 'Executed ')
    }
    case 'energy': {
      const amt = num(d['amt'], num(d["rec'd"], Number.NaN))
      const source = str(d['source'])
      const max = num(d['max_energy'])
      const post = num(d['post_recovery'], Number.NaN)
      const full = max > 0 && post === max ? ' (full)' : ''
      if (Number.isFinite(amt)) {
        const what = line.msg.includes('particle') ? 'particles' : line.msg
        return `Energy +${AMOUNT.format(amt)} (${what}${source ? ` from ${source}` : ''})${full}`
      }
      return `${line.msg}${source ? ` (${source})` : ''}`
    }
    case 'status': {
      const key = str(d['key'])
      return key ? `${key}: ${line.msg}` : line.msg
    }
    default:
      return line.msg
  }
}

export interface EventLogOptions {
  /** display name of a team index (default: the gcsim key) */
  names?: ((index: number) => string) | undefined
}

/** Readable event log of a sample, in log order. `kind: 'other'` rows are engine detail (calc, icd, hitlag …). */
export function eventLog(sample: unknown, opts: EventLogOptions = {}): LogEvent[] {
  const team = sampleTeam(sample)
  const names = opts.names ?? ((i: number) => team[i] ?? `#${i + 1}`)
  return sampleLines(sample).map((line, id) => {
    const { kind, reaction } = classify(line)
    const damage = line.event === 'damage' ? num(line.logs?.['damage'], Number.NaN) : Number.NaN
    return {
      id,
      frame: line.frame,
      timeS: line.frame / FPS,
      charIndex: num(line.char_index, -1),
      kind,
      reaction,
      text: describe(line, team, names),
      ...(Number.isFinite(damage) ? { damage } : {}),
      ...(line.event === 'damage' && line.logs?.['crit'] === true ? { crit: true } : {}),
      type: line.event,
    }
  })
}

export type EventFilter = 'all' | 'damage' | 'reaction' | 'energy' | 'buff'

/** Rows shown for a filter chip. 'all' shows everything except engine detail ('other'). */
export function filterEvents(
  events: readonly LogEvent[],
  filter: EventFilter,
  opts: { detail?: boolean } = {},
): LogEvent[] {
  return events.filter((e) => {
    if (filter === 'all') return opts.detail ? true : e.kind !== 'other'
    if (filter === 'reaction') return e.kind === 'reaction' || e.reaction
    return e.kind === filter
  })
}

// ---------------------------------------------------------------------------
// On-field stints and actions
// ---------------------------------------------------------------------------

export interface SampleAction {
  frame: number
  action: string
}

export interface Stint {
  charIndex: number
  /** frames */
  from: number
  to: number
  /** actions executed during the stint (swaps excluded) */
  actions: SampleAction[]
  /** compact label, e.g. "Q · N3C ×2 · N2" */
  label: string
}

export interface FieldTimeline {
  /** frames covered (end of the last stint) */
  frames: number
  stints: Stint[]
}

function isSwap(line: SampleLogLine): boolean {
  return line.event === 'action' && line.msg.startsWith('executed') && line.logs?.['action'] === 'swap'
}

const SHORT: Record<string, string> = {
  attack: 'N',
  charge: 'C',
  aim: 'A',
  skill: 'E',
  burst: 'Q',
  dash: 'D',
  jump: 'J',
  low_plunge: 'P',
  high_plunge: 'P',
}

/**
 * Compact action notation: runs of normal attacks become "N3", a charged attack right after joins it ("N3C"),
 * equal neighbours collapse ("N3C ×2"). Walks and unknown actions are left out.
 */
export function actionNotation(actions: readonly string[]): string {
  const units: string[] = []
  for (let i = 0; i < actions.length; ) {
    const a = actions[i] ?? ''
    if (a === 'attack') {
      let n = 0
      while (actions[i] === 'attack') {
        n++
        i++
      }
      let unit = `N${n}`
      if (actions[i] === 'charge') {
        unit += 'C'
        i++
      }
      units.push(unit)
      continue
    }
    i++
    const s = SHORT[a]
    if (s) units.push(s)
  }
  const groups: string[] = []
  for (let i = 0; i < units.length; ) {
    let n = 1
    while (units[i + n] === units[i]) n++
    groups.push(n > 1 ? `${units[i]} ×${n}` : (units[i] ?? ''))
    i += n
  }
  return groups.join(' · ')
}

/** Who was on the field when, with the actions done there (from swap and action events of the sample). */
export function fieldTimeline(sample: unknown): FieldTimeline {
  const lines = sampleLines(sample)
  const team = sampleTeam(sample)
  if (lines.length === 0 || team.length === 0) return { frames: 0, stints: [] }
  const initial = isRecord(sample) ? str((sample as SimulationSample).initial_character).toLowerCase() : ''
  const last = lines.reduce((m, l) => Math.max(m, l.frame), 0)
  const stints: Stint[] = []
  let char = team.indexOf(initial)
  let start = 0
  let actions: SampleAction[] = []
  const close = (end: number) => {
    if (char >= 0 && end > start) {
      stints.push({
        charIndex: char,
        from: start,
        to: end,
        actions,
        label: actionNotation(actions.map((a) => a.action)),
      })
    }
  }
  for (const l of lines) {
    if (l.event !== 'action' || !l.msg.startsWith('executed')) continue
    if (isSwap(l)) {
      if (l.char_index !== char) {
        close(l.frame)
        char = l.char_index
        start = l.frame
        actions = []
      }
      continue
    }
    if (char < 0) char = l.char_index
    actions.push({ frame: l.frame, action: str(l.logs?.['action']) })
  }
  close(last)
  return { frames: last, stints }
}

/** Seconds on field per team index, from a timeline. */
export function stintTotals(timeline: FieldTimeline, teamSize: number): number[] {
  const out = Array.from({ length: teamSize }, () => 0)
  for (const s of timeline.stints)
    if (s.charIndex >= 0 && s.charIndex < teamSize) out[s.charIndex] = (out[s.charIndex] ?? 0) + (s.to - s.from) / FPS
  return out
}

export interface BurstWindow {
  charIndex: number
  /** seconds */
  fromS: number
  toS: number
}

/**
 * Windows from each burst of a character to the end of the stint it was cast in (on-field burst states such as
 * Raiden's). Windows shorter than `minS` (off-field bursts that swap out at once) are dropped.
 */
export function burstWindows(timeline: FieldTimeline, charIndex: number, minS = 2): BurstWindow[] {
  const out: BurstWindow[] = []
  for (const s of timeline.stints) {
    if (s.charIndex !== charIndex) continue
    const burst = s.actions.find((a) => a.action === 'burst')
    if (!burst) continue
    const fromS = burst.frame / FPS
    const toS = s.to / FPS
    if (toS - fromS >= minS) out.push({ charIndex, fromS, toS })
  }
  return out
}
