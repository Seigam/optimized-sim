import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { addedStatsOf, resultMembers, startStatsOf, withAddedStats } from './index'
import type { ResultCharacter } from './types'

// gcsim's own sample test data (fixtures/gcsim-sample.json): Bennett, Chevreuse, Fischl, Yae Miko, each with the
// engine's `snapshot` (start stats) and `stats` (the add stats lines summed).
const sample = JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/gcsim-sample.json'), 'utf8')) as {
  character_details: ResultCharacter[]
}
const bennett = sample.character_details[0]

describe('start stats', () => {
  test('reads the snapshot in gcsim stat order (totals, bases, fractions with the bases included)', () => {
    const s = startStatsOf(bennett)
    expect(s).toBeDefined()
    expect(s?.hp).toBeCloseTo(18915.106, 2)
    expect(s?.atk).toBeCloseTo(1816.553, 2)
    expect(s?.def).toBeCloseTo(906.244, 2)
    expect(s?.baseHp).toBeCloseTo(12397.404, 2)
    expect(s?.baseAtk).toBeCloseTo(811.19, 2)
    expect(s?.er).toBeCloseTo(1.3769, 4)
    expect(s?.cr).toBeCloseTo(0.692, 3)
    expect(s?.cd).toBeCloseTo(1.2944, 4)
    expect(s?.em).toBeCloseTo(134.408, 2)
    expect(s?.dmg.pyro).toBeCloseTo(0.466, 3)
    expect(s?.dmg.physical).toBe(0)
    expect(s?.allDmg).toBeCloseTo(0.12, 3)
  })

  test('no snapshot (older result) → undefined; the member has no start', () => {
    expect(startStatsOf({ name: 'bennett' })).toBeUndefined()
    expect(startStatsOf({ name: 'bennett', snapshot: [0, 1, 2] })).toBeUndefined()
    const [m] = resultMembers({ character_details: [{ name: 'bennett' }] })
    expect(m?.start).toBeUndefined()
    expect(m?.addedStats).toBeUndefined()
  })

  test('added stats: the add stats lines summed, zeros left out', () => {
    expect(addedStatsOf(bennett)).toEqual({
      'def%': expect.closeTo(0.124, 3),
      def: expect.closeTo(39.36, 2),
      hp: expect.closeTo(5287.88, 2),
      'hp%': expect.closeTo(0.0992, 4),
      atk: expect.closeTo(344.08, 2),
      'atk%': expect.closeTo(0.5652, 4),
      er: expect.closeTo(0.1102, 4),
      em: expect.closeTo(79.28, 2),
      cr: expect.closeTo(0.642, 3),
      cd: expect.closeTo(0.7944, 4),
      'pyro%': expect.closeTo(0.466, 3),
    })
  })

  test('the snapshot totals follow base × (1 + %) + flat from the added stats', () => {
    const s = startStatsOf(bennett)!
    const a = addedStatsOf(bennett)!
    expect(s.hp).toBeCloseTo(s.baseHp * (1 + (a['hp%'] ?? 0)) + (a['hp'] ?? 0), 2)
  })

  test('resultMembers carries start and added stats', () => {
    const members = resultMembers(sample)
    expect(members.map((m) => m.start?.cr.toFixed(3))).toEqual(['0.692', '0.815', '0.723', '0.884'])
    expect(members[0]?.addedStats?.['cr']).toBeCloseTo(0.642, 3)
  })

  test('withAddedStats: % of the base for HP / ATK / DEF, everything else adds up', () => {
    const s = startStatsOf(bennett)!
    const before = { cr: 0.3, 'atk%': 0.2, atk: 100, 'pyro%': 0.466 }
    const after = { cr: 0.4, 'atk%': 0.1, 'hp%': 0.1, er: 0.055, 'phys%': 0.2 }
    const n = withAddedStats(s, before, after)
    expect(n.cr).toBeCloseTo(s.cr + 0.1, 6)
    expect(n.atk).toBeCloseTo(s.atk - s.baseAtk * 0.1 - 100, 6)
    expect(n.hp).toBeCloseTo(s.hp + s.baseHp * 0.1, 6)
    expect(n.er).toBeCloseTo(s.er + 0.055, 6)
    expect(n.dmg.pyro).toBeCloseTo(s.dmg.pyro - 0.466, 6)
    expect(n.dmg.physical).toBeCloseTo(0.2, 6)
    expect(n.def).toBe(s.def)
    // the same values → the same stats
    expect(withAddedStats(s, before, before)).toEqual(s)
  })
})
