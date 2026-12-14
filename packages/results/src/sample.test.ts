import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { actionNotation, burstWindows, eventLog, fieldTimeline, filterEvents, sampleLines, stintTotals } from './index'

// gcsim's own sample test data (fixtures/gcsim-sample.json, a copy of gcsim's
// ui/packages/components/src/SampleLog/testdata/sample.json): Bennett, Chevreuse, Fischl, Yae Miko; starts on Yae.
const sample: unknown = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../fixtures/gcsim-sample.json'),
    'utf8',
  ),
)

const line = (frame: number, event: string, char_index: number, msg: string, logs: Record<string, unknown> = {}) => ({
  frame,
  event,
  char_index,
  msg,
  logs,
  ended: frame,
})

const small = {
  initial_character: 'raidenshogun',
  character_details: [{ name: 'raidenshogun' }, { name: 'xingqiu' }],
  logs: [
    line(1, 'action', 0, 'executed skill', { action: 'skill' }),
    line(20, 'action', 1, 'executed swap', { action: 'swap', target: 'xingqiu' }),
    line(21, 'action', 1, 'executed skill', { action: 'skill' }),
    line(60, 'action', 1, 'executed burst', { action: 'burst' }),
    line(90, 'action', 0, 'executed swap', { action: 'swap', target: 'raidenshogun' }),
    line(91, 'action', 0, 'executed burst', { action: 'burst' }),
    line(95, 'damage', 0, 'Musou Shinsetsu', { abil: 'Musou Shinsetsu', damage: 52840.4, crit: true, amp: '' }),
    line(96, 'damage', 0, 'electrocharged', { abil: 'electrocharged', damage: 3180 }),
    line(97, 'damage', 1, 'Rain Sword', { abil: 'Rain Sword', damage: 2460, amp: 'vaporize' }),
    line(98, 'energy', 0, 'particle', { amt: 2.4, source: 'raidenshogun', max_energy: 90, post_recovery: 40 }),
    line(99, 'status', 0, 'stat mod added', { key: 'emblem-4pc' }),
    line(100, 'status', 0, 'stat mod expired', { key: 'emblem-4pc' }),
    line(101, 'calc', 0, 'Musou Isshin 0'),
    line(105, 'action', 0, 'executed attack', { action: 'attack' }),
    line(130, 'action', 0, 'executed attack', { action: 'attack' }),
    line(150, 'action', 0, 'executed attack', { action: 'attack' }),
    line(170, 'action', 0, 'executed charge', { action: 'charge' }),
    line(400, 'action', 0, 'executed attack', { action: 'attack' }),
  ],
}

describe('actionNotation', () => {
  it('compresses attack chains like the design', () => {
    expect(
      actionNotation([
        'burst',
        'attack',
        'attack',
        'attack',
        'charge',
        'attack',
        'attack',
        'attack',
        'charge',
        'attack',
        'attack',
      ]),
    ).toBe('Q · N3C ×2 · N2')
    expect(actionNotation(['skill', 'burst', 'attack'])).toBe('E · Q · N1')
    expect(actionNotation(['walk', 'dash', 'dash'])).toBe('D ×2')
    expect(actionNotation([])).toBe('')
  })
})

describe('fieldTimeline', () => {
  it('splits the iteration into on-field stints at swaps', () => {
    const t = fieldTimeline(small)
    expect(t.stints.map((s) => [s.charIndex, s.from, s.to, s.label])).toEqual([
      [0, 0, 20, 'E'],
      [1, 20, 90, 'E · Q'],
      [0, 90, 400, 'Q · N3C · N1'],
    ])
    expect(t.frames).toBe(400)
    const totals = stintTotals(t, 2)
    expect(totals[0]).toBeCloseTo((20 + 310) / 60, 10)
    expect(burstWindows(t, 0)).toEqual([{ charIndex: 0, fromS: 91 / 60, toS: 400 / 60 }])
    // Xingqiu's burst stint is shorter than 2 s after the cast
    expect(burstWindows(t, 1)).toEqual([])
  })

  it('reads gcsim sample data (starts on the initial character, swaps by char_index)', () => {
    const t = fieldTimeline(sample)
    expect(sampleLines(sample)).toHaveLength(195)
    expect(t.stints[0]).toMatchObject({ charIndex: 3, from: 0, to: 107, label: 'E ×3' })
    expect(t.stints[1]).toMatchObject({ charIndex: 0, from: 107, to: 221, label: 'E · Q' })
    expect(t.stints[2]?.charIndex).toBe(1)
  })

  it('accepts logs stored as a JSON string and ignores junk', () => {
    expect(fieldTimeline({ ...small, logs: JSON.stringify(small.logs) }).stints).toHaveLength(3)
    expect(fieldTimeline({ logs: 'not json' }).stints).toEqual([])
    expect(fieldTimeline(null).stints).toEqual([])
  })
})

describe('eventLog', () => {
  const names = (i: number) => ['Raiden', 'Xingqiu'][i] ?? '?'

  it('describes and classifies events', () => {
    const ev = eventLog(small, { names })
    const byFrame = (f: number) => ev.find((e) => e.frame === f)
    expect(byFrame(95)).toMatchObject({
      kind: 'damage',
      text: 'Musou Shinsetsu · crit',
      damage: 52840.4,
      crit: true,
      reaction: false,
    })
    expect(byFrame(96)).toMatchObject({ kind: 'reaction', text: 'Electro-Charged', damage: 3180 })
    expect(byFrame(97)).toMatchObject({ kind: 'damage', reaction: true, text: 'Rain Sword · Vaporize' })
    expect(byFrame(98)).toMatchObject({ kind: 'energy', text: 'Energy +2.4 (particles from raidenshogun)' })
    expect(byFrame(99)).toMatchObject({ kind: 'buff', text: 'emblem-4pc: stat mod added' })
    expect(byFrame(100)?.kind).toBe('other')
    expect(byFrame(101)?.kind).toBe('other')
    expect(byFrame(20)).toMatchObject({ kind: 'action', text: 'Swap to Xingqiu' })
    expect(byFrame(21)?.text).toBe('Executed skill')
    expect(byFrame(95)?.timeS).toBeCloseTo(95 / 60, 10)
  })

  it('filters by chip', () => {
    const ev = eventLog(small, { names })
    expect(filterEvents(ev, 'reaction').map((e) => e.frame)).toEqual([96, 97])
    expect(filterEvents(ev, 'damage').map((e) => e.frame)).toEqual([95, 97])
    expect(filterEvents(ev, 'energy')).toHaveLength(1)
    expect(filterEvents(ev, 'all').some((e) => e.kind === 'other')).toBe(false)
    expect(filterEvents(ev, 'all', { detail: true })).toHaveLength(ev.length)
  })

  it('reads the gcsim sample', () => {
    const ev = eventLog(sample)
    expect(ev).toHaveLength(195)
    expect(ev.filter((e) => e.kind === 'damage' || e.kind === 'reaction')).toHaveLength(10)
    expect(ev.find((e) => e.type === 'damage')?.text).toContain('Sesshou Sakura')
  })
})
