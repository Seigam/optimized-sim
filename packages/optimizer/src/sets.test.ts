import { allArtifactSlotKeys, type ArtifactSetKey } from '@genshin-optimizer/gi/consts'
import type { SetCombo } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  activeSetBonuses,
  matchesSetCombo,
  matchesSetCombos,
  setComboKey,
  setComboLabel,
  setCountsOf,
  setFilterGroups,
  slotChoiceAllows,
} from './sets'

const E = 'EmblemOfSeveredFate' as ArtifactSetKey
const G = 'GladiatorsFinale' as ArtifactSetKey
const N = 'NoblesseOblige' as ArtifactSetKey
const X = 'ThunderingFury' as ArtifactSetKey
const Y = 'WanderersTroupe' as ArtifactSetKey

describe('set combos', () => {
  test('matching', () => {
    const e4x = setCountsOf([E, E, E, E, X])
    const e2g2 = setCountsOf([E, E, G, G, X])
    const e5 = setCountsOf([E, E, E, E, E])
    const rainbow = setCountsOf([E, G, N, X, Y])
    expect(matchesSetCombo(e4x, { kind: 'four', set: E })).toBe(true)
    expect(matchesSetCombo(e5, { kind: 'four', set: E })).toBe(true)
    expect(matchesSetCombo(e2g2, { kind: 'four', set: E })).toBe(false)
    expect(matchesSetCombo(e2g2, { kind: 'twoTwo', a: E, b: G })).toBe(true)
    expect(matchesSetCombo(e2g2, { kind: 'twoTwo', a: G, b: E })).toBe(true)
    expect(matchesSetCombo(e4x, { kind: 'twoTwo', a: E, b: G })).toBe(false)
    expect(matchesSetCombo(e4x, { kind: 'twoTwo', a: E, b: E })).toBe(true) // 2+2 of one set = 4
    expect(matchesSetCombo(e2g2, { kind: 'two', set: G })).toBe(true)
    expect(matchesSetCombo(rainbow, { kind: 'two', set: G })).toBe(false)
    expect(matchesSetCombo(rainbow, { kind: 'rainbow' })).toBe(true)
    expect(matchesSetCombos(rainbow, [])).toBe(true)
    expect(matchesSetCombos(rainbow, [{ kind: 'four', set: E }])).toBe(false)
    expect(matchesSetCombos(e2g2, [{ kind: 'four', set: E }, { kind: 'twoTwo', a: E, b: G }])).toBe(true)
  })

  test('keys and labels', () => {
    expect(setComboKey({ kind: 'twoTwo', a: G, b: E })).toBe(setComboKey({ kind: 'twoTwo', a: E, b: G }))
    const short = (s: ArtifactSetKey) => ({ [E]: 'Emblem', [G]: 'Gladiator' })[s as string] ?? s
    expect(setComboLabel({ kind: 'four', set: E }, short)).toBe('Emblem 4')
    expect(setComboLabel({ kind: 'twoTwo', a: E, b: G }, short)).toBe('Emblem 2 + Gladiator 2')
    expect(setComboLabel({ kind: 'rainbow' }, short)).toBe('Rainbow')
  })

  test('active set bonuses', () => {
    expect(activeSetBonuses(setCountsOf([E, E, E, E, G]))).toEqual([{ set: E, pieces: 4 }])
    expect(activeSetBonuses(setCountsOf([E, E, G, G, X]))).toEqual([
      { set: E, pieces: 2 },
      { set: G, pieces: 2 },
    ])
  })
})

describe('set filter groups (solver filter)', () => {
  const universe = [E, G, N, X, Y]
  /** every assignment of sets to the 5 slots */
  function* assignments(): Generator<ArtifactSetKey[]> {
    const n = universe.length
    for (let i = 0; i < n ** 5; i++) {
      const out: ArtifactSetKey[] = []
      let k = i
      for (let s = 0; s < 5; s++) {
        out.push(universe[k % n]!)
        k = Math.floor(k / n)
      }
      yield out
    }
  }
  const cases: SetCombo[][] = [
    [{ kind: 'four', set: E }],
    [{ kind: 'twoTwo', a: E, b: G }],
    [{ kind: 'four', set: E }, { kind: 'twoTwo', a: E, b: G }, { kind: 'twoTwo', a: E, b: N }],
    [{ kind: 'two', set: X }, { kind: 'four', set: E }],
    [{ kind: 'twoTwo', a: E, b: E }],
    [{ kind: 'rainbow' }, { kind: 'four', set: E }],
    [],
  ]
  for (const combos of cases)
    test(`exact disjoint cover: ${combos.map(setComboKey).join(', ') || 'none'}`, () => {
      const { named, groups } = setFilterGroups(combos)
      for (const a of assignments()) {
        const inGroups = groups.filter((g) => allArtifactSlotKeys.every((slot, i) => slotChoiceAllows(g[slot], a[i]!, named))).length
        const matches = matchesSetCombos(setCountsOf(a), combos)
        expect(inGroups).toBe(matches ? 1 : 0)
      }
    })

  test('groups are few (merged like a decision diagram)', () => {
    expect(setFilterGroups([{ kind: 'four', set: E }]).groups.length).toBeLessThanOrEqual(6)
    expect(setFilterGroups([{ kind: 'rainbow' }]).groups.length).toBe(1)
    const big = setFilterGroups([
      { kind: 'four', set: E },
      { kind: 'twoTwo', a: E, b: G },
      { kind: 'twoTwo', a: E, b: N },
      { kind: 'two', set: X },
    ])
    expect(big.groups.length).toBeLessThan(300)
    expect(setFilterGroups([{ kind: 'four', set: E }, { kind: 'twoTwo', a: E, b: G }, { kind: 'twoTwo', a: E, b: N }]).groups.length).toBeLessThan(120)
  })
})
