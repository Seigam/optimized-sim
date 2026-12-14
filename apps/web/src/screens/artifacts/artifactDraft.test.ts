import { artifactSubstats, type IArtifact } from '@osim/inventory'
import { describe, expect, test } from 'vitest'
import { fixtureInventory } from '../../../../../packages/inventory/src/testing'
import {
  artifactSimilarity,
  checkDraft,
  draftFromArtifact,
  draftToArtifact,
  findDuplicate,
  mainStatValue,
  newDraft,
  normalizeDraft,
  substatOptions,
} from './artifactDraft'

describe('draft', () => {
  test('new draft: max level of the rarity, slot main stat', () => {
    const d = newDraft('GladiatorsFinale', 'plume')
    expect(d).toMatchObject({ rarity: 5, level: 20, mainStatKey: 'atk', slotKey: 'plume', location: '', lock: false })
    expect(d.lines).toHaveLength(4)
  })
  test('normalize: level capped by rarity, main stat valid for the slot, substat ≠ main stat', () => {
    const d = newDraft('GladiatorsFinale', 'circlet')
    const n = normalizeDraft({ ...d, rarity: 4, level: 20, mainStatKey: 'critRate_', lines: [{ key: 'critRate_', value: 3.5 }, ...d.lines.slice(1)] })
    expect(n.level).toBe(16)
    expect(n.lines[0]).toEqual({ key: '', value: null })
    const sands = normalizeDraft({ ...n, slotKey: 'sands' })
    expect(sands.mainStatKey).toBe('hp_') // CRIT Rate is not a sands main stat
  })
  test('substat options leave out the main stat and the other lines', () => {
    const d = normalizeDraft({ ...newDraft('GladiatorsFinale', 'circlet'), mainStatKey: 'critRate_', lines: [{ key: 'critDMG_', value: 7 }, { key: '', value: null }, { key: '', value: null }, { key: '', value: null }] })
    const opts = substatOptions(d, 1)
    expect(opts).not.toContain('critRate_')
    expect(opts).not.toContain('critDMG_')
    expect(substatOptions(d, 0)).toContain('critDMG_')
  })
  test('main stat value from GO', () => {
    expect(mainStatValue('critRate_', 5, 20)).toBeCloseTo(31.1, 1)
    expect(mainStatValue('hp', 5, 20)).toBe(4780)
  })
  test('missing values block saving', () => {
    const d = newDraft('GladiatorsFinale', 'flower')
    const c = checkDraft({ ...d, lines: [{ key: 'critRate_', value: null }, ...d.lines.slice(1)] })
    expect(c.errors[0]).toMatch(/CRIT Rate/)
  })
})

describe('with the user fixture', () => {
  const inv = fixtureInventory()
  const art = inv.artifacts().find((a) => a.level === 20 && a.rarity === 5 && a.substats.every((s) => s.key))
  if (!art) throw new Error('fixture has no +20 5★ artifact')

  test('draft round trip and roll counts match GO', () => {
    const d = draftFromArtifact(art)
    const back = draftToArtifact(d)
    expect(back.substats.map((s) => [s.key, s.value])).toEqual(art.substats.map((s) => [s.key, s.value]))
    const c = checkDraft(d, art.id)
    expect(c.errors).toEqual([])
    expect(c.preview?.mainStatVal).toBe(art.mainStatVal)
    const goRolls = artifactSubstats(art).map((s) => s.rolls)
    expect(c.preview?.substats.map((s) => s.rolls.length)).toEqual(goRolls)
    expect(c.rolls.total).toBe(goRolls.reduce((a, b) => a + b, 0))
    expect([3, 4]).toContain(c.rolls.startLines)
  })

  test('the same artifact is a 100% duplicate; itself is excluded', () => {
    const raw = draftToArtifact(draftFromArtifact(art))
    const m = findDuplicate(raw, inv.artifacts(), inv.findDuplicates(raw))
    expect(m?.kind).toBe('duplicate')
    expect(m?.score).toBe(1)
    const self = findDuplicate(raw, inv.artifacts(), inv.findDuplicates(raw, art.id), art.id)
    expect(self?.artifact.id).not.toBe(art.id)
  })

  test('a slightly different value is still a close match', () => {
    const raw: IArtifact = draftToArtifact(draftFromArtifact(art))
    const changed = { ...raw, substats: raw.substats.map((s, i) => (i === 0 ? { ...s, value: s.value * 0.97 } : s)) }
    const m = findDuplicate(changed, inv.artifacts(), inv.findDuplicates(changed))
    expect(m?.artifact.id).toBe(art.id)
    expect(m?.score).toBeGreaterThan(0.95)
    expect(m?.score).toBeLessThan(1)
  })
})

describe('similarity', () => {
  const base = {
    setKey: 'GladiatorsFinale',
    slotKey: 'plume',
    rarity: 5,
    level: 20,
    mainStatKey: 'atk',
    location: '',
    lock: false,
    substats: [
      { key: 'critRate_', value: 10 },
      { key: 'critDMG_', value: 20 },
    ],
  } as IArtifact
  test('different set or main stat → 0', () => {
    expect(artifactSimilarity(base, { ...base, setKey: 'NoblesseOblige' })).toBe(0)
    expect(artifactSimilarity(base, { ...base, slotKey: 'flower' })).toBe(0)
  })
  test('identical → 1; a missing line lowers it', () => {
    expect(artifactSimilarity(base, base)).toBe(1)
    expect(artifactSimilarity(base, { ...base, substats: [{ key: 'critRate_', value: 10 }] } as IArtifact)).toBeCloseTo(0.5)
  })
})
