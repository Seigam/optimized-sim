import { describe, expect, it } from 'vitest'
import {
  calendarDaysBetween,
  changeVsPrevious,
  defaultTeamName,
  fmtChange,
  fmtCompact,
  fmtShare,
  formatAgo,
  formatWhen,
  matchesTeam,
  progressFraction,
  recentRuns,
  shortCharacterName,
  shortSetName,
  sortTeams,
  toggleSelection,
} from './teamsModel'

// Local times, so the tests do not depend on the machine's time zone.
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(12, 15, 20)

describe('names', () => {
  it('shortens family-name-first and override names', () => {
    expect(shortCharacterName('Raiden Shogun')).toBe('Raiden')
    expect(shortCharacterName('Kamisato Ayaka')).toBe('Ayaka')
    expect(shortCharacterName('Kaedehara Kazuha')).toBe('Kazuha')
    expect(shortCharacterName('Xiangling')).toBe('Xiangling')
    expect(shortCharacterName('Hu Tao')).toBe('Hu Tao')
    expect(shortCharacterName('Lumine (Anemo)')).toBe('Lumine (Anemo)')
  })

  it('builds the default team name from the first member', () => {
    expect(defaultTeamName(['Raiden Shogun', 'Bennett'])).toBe('Raiden Shogun team')
    expect(defaultTeamName([])).toBe('New team')
  })

  it('shortens artifact set names', () => {
    expect(shortSetName('Emblem of Severed Fate')).toBe('Emblem')
    expect(shortSetName('Noblesse Oblige')).toBe('Noblesse')
    expect(shortSetName("Gladiator's Finale")).toBe('Gladiator')
    expect(shortSetName('The Exile')).toBe('Exile')
    expect(shortSetName('Heart of Depth')).toBe('Heart')
    expect(shortSetName('Vourukasha’s Glow')).toBe('Vourukasha')
  })
})

describe('numbers', () => {
  it('formats shares, compact numbers and changes', () => {
    expect(fmtShare(0.46)).toBe('46%')
    expect(fmtShare(0.034)).toBe('3.4%')
    expect(fmtShare(0)).toBe('0%')
    expect(fmtCompact(24130)).toBe('24.1k')
    expect(fmtCompact(9876)).toBe('9,876')
    expect(fmtChange(0.018)).toBe('+1.8%')
    expect(fmtChange(-0.023)).toBe('−2.3%')
    expect(fmtChange(0.0001)).toBe('0.0%')
  })

  it('computes progress fractions', () => {
    expect(progressFraction(undefined)).toBe(0)
    expect(progressFraction({ done: 250, total: 1000 })).toBe(0.25)
    expect(progressFraction({ done: 5, total: 0 })).toBe(0)
    expect(progressFraction({ done: 1200, total: 1000 })).toBe(1)
  })
})

describe('time', () => {
  it('counts calendar days', () => {
    expect(calendarDaysBetween(at(12, 0, 1), NOW)).toBe(0)
    expect(calendarDaysBetween(at(11, 23, 59), NOW)).toBe(1)
    expect(calendarDaysBetween(at(9, 18, 30), NOW)).toBe(3)
  })

  it('formats relative times for status lines', () => {
    expect(formatAgo(NOW - 20_000, NOW)).toBe('just now')
    expect(formatAgo(NOW - 12 * 60_000, NOW)).toBe('12 min ago')
    expect(formatAgo(at(12, 13, 10), NOW)).toBe('2 h ago')
    expect(formatAgo(at(11, 21, 15), NOW)).toBe('yesterday')
    expect(formatAgo(at(9, 18, 30), NOW)).toBe('3 days ago')
    expect(formatAgo(at(1, 10, 0), NOW)).toBe('on 1 Dec')
    expect(formatAgo(new Date(2025, 10, 3).getTime(), NOW)).toBe('on 3 Nov 2025')
    // late last night, a few hours ago: hours read better than "yesterday"
    expect(formatAgo(at(12, 1, 0), at(12, 4, 0))).toBe('3 h ago')
    expect(formatAgo(at(11, 23, 0), at(12, 2, 0))).toBe('3 h ago')
  })

  it('formats table times', () => {
    expect(formatWhen(at(12, 13, 20), NOW)).toBe('Today, 13:20')
    expect(formatWhen(at(11, 21, 15), NOW)).toBe('Yesterday, 21:15')
    expect(formatWhen(at(9, 18, 30), NOW)).toBe('9 Dec, 18:30')
    expect(formatWhen(new Date(2025, 0, 2, 8, 5).getTime(), NOW)).toBe('2 Jan 2025, 08:05')
  })
})

describe('sort / filter / selection', () => {
  const teams = [
    { name: 'Ayaka Freeze', updatedAt: 5, lastRunAt: 100, dps: 38_900 },
    { name: 'Nahida Hyperbloom', updatedAt: 9, lastRunAt: undefined, dps: undefined },
    { name: 'Raiden National', updatedAt: 1, lastRunAt: 300, dps: 41_280 },
    { name: 'Eula Physical', updatedAt: 7, lastRunAt: undefined, dps: undefined },
    { name: 'Raiden Hypercarry', updatedAt: 3, lastRunAt: 200, dps: 36_120 },
  ]
  const names = (list: { name: string }[]) => list.map((t) => t.name)

  it('sorts by last simulated, never-simulated last by last change', () => {
    expect(names(sortTeams(teams, 'simulated'))).toEqual([
      'Raiden National',
      'Raiden Hypercarry',
      'Ayaka Freeze',
      'Nahida Hyperbloom',
      'Eula Physical',
    ])
  })

  it('sorts by name and by DPS', () => {
    expect(names(sortTeams(teams, 'name'))).toEqual([
      'Ayaka Freeze',
      'Eula Physical',
      'Nahida Hyperbloom',
      'Raiden Hypercarry',
      'Raiden National',
    ])
    expect(names(sortTeams(teams, 'dps'))).toEqual([
      'Raiden National',
      'Ayaka Freeze',
      'Raiden Hypercarry',
      'Eula Physical',
      'Nahida Hyperbloom',
    ])
  })

  it('does not mutate the input', () => {
    const copy = [...teams]
    sortTeams(teams, 'name')
    expect(teams).toEqual(copy)
  })

  it('matches team and member names, every word', () => {
    expect(matchesTeam('', 'Raiden National', [])).toBe(true)
    expect(matchesTeam('nation', 'Raiden National', ['Raiden Shogun'])).toBe(true)
    expect(matchesTeam('bennett', 'Raiden National', ['Raiden Shogun', 'Bennett'])).toBe(true)
    expect(matchesTeam('raiden ayaka', 'Raiden National', ['Raiden Shogun', 'Bennett'])).toBe(false)
  })

  it('keeps at most two selected teams', () => {
    expect(toggleSelection([], 'a')).toEqual(['a'])
    expect(toggleSelection(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleSelection(['a', 'b'], 'c')).toEqual(['b', 'c'])
    expect(toggleSelection(['a', 'b'], 'a')).toEqual(['b'])
  })
})

describe('runs', () => {
  const run = (id: string, teamId: string, createdAt: number, mean: number) => ({
    id,
    teamId,
    createdAt,
    summary: { teamDps: { mean } },
  })
  const runs = [
    run('r1', 'A', 1, 38_670),
    run('r2', 'B', 2, 34_660),
    run('r3', 'A', 3, 38_900),
    run('r4', 'B', 4, 36_120),
    run('r5', 'C', 5, 40_550),
    run('r6', 'C', 6, 41_280),
  ]

  it('computes the change against the previous run of the same team', () => {
    const change = changeVsPrevious(runs)
    expect(change.get('r1')).toBeNull()
    expect(change.get('r2')).toBeNull()
    expect(change.get('r3')).toBeCloseTo(38_900 / 38_670 - 1)
    expect(change.get('r6')).toBeCloseTo(41_280 / 40_550 - 1)
    expect(fmtChange(change.get('r6') ?? 0)).toBe('+1.8%')
  })

  it('takes the newest runs across teams', () => {
    expect(recentRuns(runs, 3).map((r) => r.id)).toEqual(['r6', 'r5', 'r4'])
  })
})
