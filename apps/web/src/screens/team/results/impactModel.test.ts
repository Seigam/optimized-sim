import type { BuffImpactRow, BuffSourceInfo } from '@osim/results'
import { describe, expect, test } from 'vitest'
import {
  buffPartLabel,
  groupMember,
  groupParts,
  hasImpact,
  OTHER_GROUP,
  receiversText,
  shortSource,
  sourceGroupId,
  TOP_BUFFS,
  topRows,
} from './impactModel'

const kit: BuffSourceInfo = { label: 'Pingmo', owner: 'character', charIndex: 0, detail: 'C6' }
const weapon: BuffSourceInfo = {
  label: "Pingmo's polearm (beta, unnamed) · Pingmo",
  owner: 'workshop',
  charIndex: 0,
  detail: 'Workshop',
}
const set: BuffSourceInfo = { label: 'Celestial Gift · Nicole', owner: 'set', charIndex: 3, detail: '4pc' }
const resonance: BuffSourceInfo = { label: 'Pyro resonance', owner: 'resonance' }

describe('impactModel', () => {
  test('groups by the member a buff comes from', () => {
    expect(sourceGroupId(kit)).toBe('m0')
    expect(sourceGroupId(weapon)).toBe('m0')
    expect(sourceGroupId(set)).toBe('m3')
    expect(sourceGroupId(resonance)).toBe(OTHER_GROUP)
    expect(sourceGroupId(undefined)).toBe(OTHER_GROUP)
    expect(groupMember('m3')).toBe(3)
    expect(groupMember(OTHER_GROUP)).toBeUndefined()
  })

  test('parts and short sources', () => {
    expect(buffPartLabel(kit)).toBe('kit')
    expect(buffPartLabel(weapon)).toBe("Pingmo's polearm (beta, unnamed)")
    expect(buffPartLabel(set)).toBe('Celestial Gift')
    expect(buffPartLabel(undefined)).toBe('unknown source')
    const sources: Record<string, BuffSourceInfo> = { a: kit, b: weapon, c: kit, d: set }
    expect(
      groupParts(
        ['a', 'b', 'c', 'd'],
        () => 'stat',
        (k) => ({ name: k, source: sources[k] }),
      ),
    ).toEqual(['kit', "Pingmo's polearm (beta, unnamed)", 'Celestial Gift'])
    expect(shortSource(kit, true)).toBe('C6')
    expect(shortSource(kit, false)).toBe('Pingmo · C6')
    expect(shortSource(weapon, true)).toBe("Pingmo's polearm (beta, unnamed)")
    expect(shortSource(set, true)).toBe('Celestial Gift · 4pc')
    expect(
      shortSource({ label: 'Empyrean Sojourn · Pingmo', owner: 'workshop', charIndex: 0, detail: '4pc · Workshop' }, true),
    ).toBe('Empyrean Sojourn · 4pc')
    expect(shortSource(undefined, false)).toBe('—')
  })

  test('top rows and receivers', () => {
    const rows = Array.from({ length: 14 }, (_, i) => i)
    expect(topRows(rows, false)).toEqual({ shown: rows.slice(0, TOP_BUFFS), hidden: 4 })
    expect(topRows(rows, true)).toEqual({ shown: rows, hidden: 0 })
    expect(topRows(rows.slice(0, 3), false)).toEqual({ shown: [0, 1, 2], hidden: 0 })
    expect(receiversText([0, 1, 2, 3], [0, 1, 2, 3])).toBe('everyone')
    expect(receiversText([1], [1])).toEqual([1])
    expect(receiversText([0, 2], [0, 1, 2])).toEqual([0, 2])
    expect(receiversText([], [0])).toBe('none')
    const row = (hits: number, unknown: number) => ({ hits, unknown }) as BuffImpactRow
    expect(hasImpact(row(1, 0))).toBe(true)
    expect(hasImpact(row(0, 2))).toBe(true)
    expect(hasImpact(row(0, 0))).toBe(false)
  })
})
