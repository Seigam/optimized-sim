import type { CharacterRunSummary } from '@osim/core'
import { describe, expect, it } from 'vitest'
import { keyStatChips, memberResults, memberRole, setBonusLine, topMember } from './memberDetails'
import { formatDuration, spanStyle, timelineSummary, timeTicks, timeTicksForWidth, trackWidthPx } from './timeline'

const stat = (mean: number) => ({ mean, sd: 0, min: mean, max: mean })

describe('member details', () => {
  const names: Record<string, string> = {
    EmblemOfSeveredFate: 'Emblem of Severed Fate',
    GladiatorsFinale: "Gladiator's Finale",
    ShimenawasReminiscence: "Shimenawa's Reminiscence",
  }
  const nameOf = (k: string) => names[k] ?? k

  it('writes the active set bonuses', () => {
    expect(
      setBonusLine(
        ['EmblemOfSeveredFate', 'EmblemOfSeveredFate', 'EmblemOfSeveredFate', 'EmblemOfSeveredFate', undefined],
        nameOf,
      ),
    ).toBe('Emblem ×4')
    expect(setBonusLine(Array(5).fill('EmblemOfSeveredFate'), nameOf)).toBe('Emblem ×4')
    expect(
      setBonusLine(
        [
          'GladiatorsFinale',
          'ShimenawasReminiscence',
          'GladiatorsFinale',
          'ShimenawasReminiscence',
          'EmblemOfSeveredFate',
        ],
        nameOf,
      ),
    ).toBe('Gladiator ×2 + Shimenawa ×2')
    expect(setBonusLine(['GladiatorsFinale', undefined, undefined, undefined, undefined], nameOf)).toBeUndefined()
  })

  it('picks the role from the damage share', () => {
    expect(memberRole(undefined)).toBe('dps')
    expect(memberRole(0.46)).toBe('dps')
    expect(memberRole(0.03)).toBe('support')
  })

  it('formats key stats per role', () => {
    const stats = { critRate_: 68.44, critDMG_: 142.06, enerRech_: 268.3, hp: 24_130, heal_: 35.9, eleMas: 120 }
    expect(keyStatChips(stats, 'dps').map((c) => `${c.label} ${c.value}`)).toEqual(['CR 68.4', 'CD 142.1', 'ER 268'])
    expect(keyStatChips(stats, 'support').map((c) => `${c.label} ${c.value}`)).toEqual([
      'HP 24.1k',
      'ER 268',
      'Heal 35.9%',
    ])
    expect(keyStatChips({ ...stats, heal_: 0 }, 'support').map((c) => c.label)).toEqual(['HP', 'ER', 'EM'])
  })

  it('matches run results to members by key, or by position without keys', () => {
    const chars: CharacterRunSummary[] = [
      { key: 'raiden', member: 'RaidenShogun', dps: stat(18_990), share: 0.46 },
      { key: 'bennett', member: 'Bennett', dps: stat(1_240), share: 0.03 },
    ]
    const r = memberResults(['Bennett', 'RaidenShogun', 'Xingqiu'], chars)
    expect(r.get('RaidenShogun')).toEqual({ share: 0.46, dps: 18_990 })
    expect(r.get('Xingqiu')).toBeUndefined()
    expect(topMember(r)).toBe('RaidenShogun')

    const anon: CharacterRunSummary[] = [
      { key: 'raiden', dps: stat(100), share: 0.7 },
      { key: 'bennett', dps: stat(40), share: 0.3 },
    ]
    expect(memberResults(['RaidenShogun', 'Bennett'], anon).get('Bennett')?.dps).toBe(40)
    expect(memberResults(['RaidenShogun'], undefined).size).toBe(0)
  })
})

describe('timeline', () => {
  it('builds a round seconds axis', () => {
    const ticks = timeTicks(21 * 60)
    expect(ticks.map((t) => t.label)).toEqual(['0s', '3s', '6s', '9s', '12s', '15s', '18s', '21s'])
    expect(ticks[0]?.align).toBe('start')
    expect(ticks.at(-1)?.align).toBe('end')
    expect(ticks[1]?.pct).toBeCloseTo((3 / 21) * 100)
    expect(timeTicks(90 * 60).map((t) => t.seconds)).toEqual([0, 15, 30, 45, 60, 75, 90])
    expect(timeTicks(0)).toEqual([])
  })

  it('sizes long timelines for sideways scrolling', () => {
    expect(trackWidthPx(25 * 60)).toBe(800)
    expect(trackWidthPx(120 * 60)).toBe(3840)
    // labels at least 110 px apart: 5 s steps at 32 px/s
    expect(timeTicksForWidth(120 * 60, 3840).map((t) => t.seconds).slice(0, 4)).toEqual([0, 5, 10, 15])
    expect(timeTicksForWidth(120 * 60, 3840).at(-1)?.seconds).toBe(120)
    expect(formatDuration(48.2 * 60)).toBe('48.2 s')
    expect(formatDuration(120.4 * 60)).toBe('2:00.4')
    expect(formatDuration(119.97 * 60)).toBe('2:00.0')
  })

  it('places spans in percent, clamped to the track', () => {
    expect(spanStyle(0, 42, 1260)).toEqual({ left: '0.000%', width: '3.333%' })
    expect(spanStyle(1200, 1500, 1260)).toEqual({ left: '95.238%', width: '4.762%' })
    expect(spanStyle(-10, 5, 0)).toEqual({ left: '0%', width: '0%' })
  })

  it('summarises the rows for screen readers', () => {
    const rows = [
      {
        member: 'RaidenShogun' as const,
        gcsimKey: 'raiden',
        actions: [
          { frame: 0, end: 42, kind: 'skill' as const, label: 'E' },
          { frame: 756, end: 816, kind: 'burst' as const, label: 'Q' },
        ],
        effects: [],
      },
      { member: undefined, gcsimKey: 'bennett', actions: [], effects: [] },
    ]
    expect(timelineSummary(rows, 1260, (r) => (r.member ? 'Raiden' : r.gcsimKey))).toBe(
      'Rotation timeline over 21.0 s. Raiden: E at 0.0 s, Q at 12.6 s. bennett: no actions.',
    )
  })
})
