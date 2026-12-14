// Pure helpers for the Teams list (EN-Teams) and the team pages: names, time labels,
// sorting / filtering, comparison selection, and "change vs previous run".
// No React, no storage.

const INT = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const ONE = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const PCT0 = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 })
const PCT1 = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })
const SIGNED_PCT = new Intl.NumberFormat('en', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

/** 41280.4 → "41,280" */
export function fmtInt(n: number): string {
  return INT.format(n)
}

/** 21 → "21.0" */
export function fmtOne(n: number): string {
  return ONE.format(n)
}

/** Share fraction → "46%" (one decimal below 10%, as the share bars). */
export function fmtShare(fraction: number): string {
  return fraction > 0 && fraction < 0.1 ? PCT1.format(fraction) : PCT0.format(fraction)
}

/** 24130 → "24.1k"; below 10,000 the plain number. */
export function fmtCompact(n: number): string {
  if (Math.abs(n) < 10_000) return INT.format(n)
  return `${ONE.format(n / 1000)}k`
}

/** 0.018 → "+1.8%", −0.023 → "−2.3%" (typographic minus), 0 → "0.0%". */
export function fmtChange(fraction: number): string {
  const abs = SIGNED_PCT.format(Math.abs(fraction))
  if (abs === SIGNED_PCT.format(0)) return abs
  return fraction > 0 ? `+${abs}` : `−${abs}`
}

/** "1 team" / "4 teams" */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${fmtInt(n)} ${n === 1 ? one : many}`
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** Family names written first; the short name is the given name after them. */
const FAMILY_FIRST = new Set([
  'Kamisato',
  'Kaedehara',
  'Kujou',
  'Sangonomiya',
  'Arataki',
  'Shikanoin',
  'Kuki',
  'Yumemizuki',
])
const SHORT_OVERRIDES: Record<string, string> = {
  'Raiden Shogun': 'Raiden',
}

/** "Raiden Shogun" → "Raiden", "Kamisato Ayaka" → "Ayaka"; other names stay as they are. */
export function shortCharacterName(name: string): string {
  const override = SHORT_OVERRIDES[name]
  if (override) return override
  const words = name.trim().split(/\s+/)
  const first = words[0]
  if (words.length >= 2 && first && FAMILY_FIRST.has(first)) return words.slice(1).join(' ')
  return name.trim()
}

/** Default name of a new team: "Raiden Shogun team" (first member), else "New team". */
export function defaultTeamName(memberNames: readonly string[]): string {
  const first = memberNames[0]?.trim()
  return first ? `${first} team` : 'New team'
}

/** "Emblem of Severed Fate" → "Emblem", "Noblesse Oblige" → "Noblesse", "The Exile" → "Exile". */
export function shortSetName(fullName: string): string {
  const name = fullName.replace(/^(The|A|An)\s+/i, '').trim()
  const words = name.split(/\s+/)
  const first = (words[0] ?? name).replace(/['’]s$/, '')
  if (words.length === 1) return first
  return first.length <= 4 && words[1] ? `${first} ${words[1]}` : first
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

const MIN = 60_000
const HOUR = 60 * MIN

function startOfDay(t: number): number {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Calendar days between two times (0 = same local day, 1 = yesterday …). */
export function calendarDaysBetween(then: number, now: number): number {
  return Math.round((startOfDay(now) - startOfDay(then)) / (24 * HOUR))
}

function dayMonth(t: number, now: number): string {
  return new Date(t).getFullYear() === new Date(now).getFullYear() ? DAY_MONTH.format(t) : DAY_MONTH_YEAR.format(t)
}

/**
 * Relative time for status lines: "just now", "12 min ago", "2 h ago", "yesterday",
 * "3 days ago", "on 9 Dec" (with the year when it is not this year).
 */
export function formatAgo(t: number, now: number): string {
  const diff = Math.max(0, now - t)
  if (diff < MIN) return 'just now'
  if (diff < HOUR) return `${Math.floor(diff / MIN)} min ago`
  const days = calendarDaysBetween(t, now)
  if (days === 0 || diff < 12 * HOUR) return `${Math.floor(diff / HOUR)} h ago`
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return `on ${dayMonth(t, now)}`
}

/** Table time: "Today, 13:20", "Yesterday, 21:15", "9 Dec, 18:30", "9 Dec 2025, 18:30". */
export function formatWhen(t: number, now: number): string {
  const days = calendarDaysBetween(t, now)
  const time = TIME.format(t)
  if (days === 0) return `Today, ${time}`
  if (days === 1) return `Yesterday, ${time}`
  return `${dayMonth(t, now)}, ${time}`
}

// ---------------------------------------------------------------------------
// Sort / filter / selection
// ---------------------------------------------------------------------------

export type TeamSort = 'simulated' | 'name' | 'dps'

export const TEAM_SORTS: readonly { value: TeamSort; label: string }[] = [
  { value: 'simulated', label: 'last simulated' },
  { value: 'name', label: 'name' },
  { value: 'dps', label: 'DPS' },
]

export function isTeamSort(v: string): v is TeamSort {
  return v === 'simulated' || v === 'name' || v === 'dps'
}

export interface SortableTeam {
  name: string
  /** most recently changed (tie-breaker; teams come newest-changed first from storage) */
  updatedAt: number
  /** latest run time, undefined when never simulated */
  lastRunAt: number | undefined
  /** latest team DPS, undefined when never simulated */
  dps: number | undefined
}

const byName = (a: SortableTeam, b: SortableTeam) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true })

/**
 * Sorts teams: last simulated (newest run first; never simulated last, by last change),
 * name (A–Z), DPS (highest first; no result last). Returns a new array.
 */
export function sortTeams<T extends SortableTeam>(teams: readonly T[], sort: TeamSort): T[] {
  const out = [...teams]
  switch (sort) {
    case 'name':
      return out.sort(byName)
    case 'dps':
      return out.sort((a, b) => {
        if (a.dps === undefined || b.dps === undefined) {
          if (a.dps !== b.dps) return a.dps === undefined ? 1 : -1
          return byName(a, b)
        }
        return b.dps - a.dps || byName(a, b)
      })
    case 'simulated':
      return out.sort((a, b) => {
        if (a.lastRunAt === undefined || b.lastRunAt === undefined) {
          if (a.lastRunAt !== b.lastRunAt) return a.lastRunAt === undefined ? 1 : -1
          return b.updatedAt - a.updatedAt
        }
        return b.lastRunAt - a.lastRunAt
      })
  }
}

/** Case-insensitive match of every word of `query` against the team name and member names. */
export function matchesTeam(query: string, teamName: string, memberNames: readonly string[]): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = [teamName, ...memberNames].join(' ').toLowerCase()
  return words.every((w) => hay.includes(w))
}

/** Toggles `id` in a comparison selection of at most `max` teams (the oldest pick drops out). */
export function toggleSelection(selected: readonly string[], id: string, max = 2): string[] {
  if (selected.includes(id)) return selected.filter((s) => s !== id)
  const next = [...selected, id]
  return next.length > max ? next.slice(next.length - max) : next
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export interface RunLike {
  id: string
  teamId: string
  createdAt: number
  summary: { teamDps: { mean: number } }
}

/**
 * Change of team DPS against the previous run of the same team, per run id
 * (fraction, e.g. 0.018 = +1.8%). `null` = the team's oldest stored run ("First run").
 */
export function changeVsPrevious(runs: readonly RunLike[]): Map<string, number | null> {
  const byTeam = new Map<string, RunLike[]>()
  for (const r of runs) {
    const list = byTeam.get(r.teamId)
    if (list) list.push(r)
    else byTeam.set(r.teamId, [r])
  }
  const out = new Map<string, number | null>()
  for (const list of byTeam.values()) {
    const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt)
    sorted.forEach((r, i) => {
      const prev = sorted[i - 1]
      const base = prev?.summary.teamDps.mean
      out.set(r.id, prev && base && base > 0 ? r.summary.teamDps.mean / base - 1 : null)
    })
  }
  return out
}

/** The newest `limit` runs across teams (newest first). */
export function recentRuns<T extends RunLike>(runs: readonly T[], limit = 6): T[] {
  return [...runs].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit)
}

/** Progress of a running simulation as a 0–1 fraction (0 without progress). */
export function progressFraction(progress: { done: number; total: number } | undefined): number {
  if (!progress || progress.total <= 0) return 0
  return Math.min(1, Math.max(0, progress.done / progress.total))
}
