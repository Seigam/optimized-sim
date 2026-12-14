import { SandboxStorage } from '@genshin-optimizer/common/database'
import { ArtCharDatabase } from '@genshin-optimizer/gi/db'
import { describe, expect, test } from 'vitest'
import type { GoodDiff, GoodDiffResult } from './good'
import { Inventory } from './inventory'
import { fixtureInventory, loadFixtureGood } from './testing'

type Rec = Record<string, any>

function emptyInventory(): Inventory {
  return new Inventory(new ArtCharDatabase(1, new SandboxStorage()))
}
function ok(d: GoodDiffResult): GoodDiff {
  if (!d.ok) throw new Error(d.errors.join('\n'))
  return d
}

/** A modified copy of the fixture with known differences. */
function modifiedFixture() {
  const good = loadFixtureGood() as Rec
  const arts = good['artifacts'] as Rec[]
  const chars = good['characters'] as Rec[]
  const weapons = good['weapons'] as Rec[]

  const leveled = arts.find((a) => a['rarity'] === 5 && a['level'] === 16 && !a['location'])!
  leveled['level'] = 20

  const relocked = arts.find((a) => a['lock'] && !a['location'] && a['id'] !== leveled['id'])!
  relocked['lock'] = false

  const moved = arts.find((a) => a['location'])!
  const movedFrom = moved['location']
  moved['location'] = ''

  const touched = [leveled['id'], relocked['id'], moved['id']]
  const removed = arts.filter((a) => !a['location'] && !touched.includes(a['id'])).slice(-3)
  good['artifacts'] = arts.filter((a) => !removed.includes(a))

  const template = arts.find((a) => !a['location'] && a['slotKey'] === 'flower' && a['setKey'] !== 'GladiatorsFinale')!
  const added = structuredClone(template)
  delete added['id']
  added['setKey'] = 'GladiatorsFinale'
  ;(good['artifacts'] as Rec[]).push(added)
  // rejected by GO's validation (level above the rarity's maximum)
  const invalid = structuredClone(template)
  delete invalid['id']
  invalid['level'] = 99
  ;(good['artifacts'] as Rec[]).push(invalid)

  const constellated = chars.find((c) => c['constellation'] < 6)!
  constellated['constellation'] += 1

  const refined = weapons.find((w) => w['refinement'] < 5 && w['level'] > 1)!
  refined['refinement'] += 1

  return { good, leveled, moved, movedFrom, relocked, removed, constellated, refined }
}

describe('diffGood', () => {
  test('fixture into an empty inventory: everything is new', () => {
    const inv = emptyInventory()
    const d = ok(inv.diffGood(loadFixtureGood()))
    expect(d.isGoDatabase).toBe(true)
    expect(d.source).toBe('Genshin Optimizer')
    expect(d.counts.character).toMatchObject({ inFile: 86, new: 86, changed: 0, unchanged: 0, missing: 0, invalid: 0 })
    expect(d.counts.artifact).toMatchObject({ inFile: 672, new: 672, changed: 0, missing: 0 })
    expect(d.counts.weapon.inFile).toBe(182)
    expect(d.counts.weapon.new).toBeGreaterThanOrEqual(182) // + GO's default weapons for weaponless characters
    expect(d.changes).toEqual([])
    // preview only: nothing changed
    expect(inv.isEmpty).toBe(true)
  })

  test('the same file again: everything unchanged', () => {
    const inv = fixtureInventory()
    const d = ok(inv.diffGood(loadFixtureGood()))
    expect(d.counts.character).toMatchObject({ new: 0, changed: 0, unchanged: 86, missing: 0 })
    expect(d.counts.artifact).toMatchObject({ new: 0, changed: 0, unchanged: 672, missing: 0 })
    expect(d.counts.weapon).toMatchObject({ new: 0, changed: 0, missing: 0 })
    expect(d.counts.weapon.unchanged).toBe(inv.weapons().length)
  })

  test('a modified copy: new / changed / missing / invalid with a change list', () => {
    const inv = fixtureInventory()
    const m = modifiedFixture()
    const d = ok(inv.diffGood(m.good, { deleteMissing: true }))
    expect(d.counts.character).toMatchObject({ changed: 1, new: 0, missing: 0, unchanged: 85 })
    expect(d.counts.weapon).toMatchObject({ changed: 1, new: 0, missing: 0 })
    expect(d.counts.artifact).toMatchObject({ inFile: 671, new: 1, missing: 3, changed: 3, invalid: 1 })
    expect(d.missingIds.artifact.sort()).toEqual(m.removed.map((a) => a['id']).sort())

    const byId = new Map(d.changes.map((c) => [c.id, c]))
    expect(byId.get(m.leveled['id'])?.changes).toEqual([expect.objectContaining({ field: 'level', from: 16, to: 20, text: 'Level +16 → +20' })])
    expect(byId.get(m.moved['id'])?.changes).toEqual([expect.objectContaining({ field: 'location', from: m.movedFrom, to: '' })])
    expect(byId.get(m.moved['id'])?.changes[0]?.text).toMatch(/^Equipped by .+ → \(not equipped\)$/)
    expect(byId.get(m.relocked['id'])?.changes).toEqual([expect.objectContaining({ field: 'lock', text: 'Lock locked → unlocked' })])
    expect(byId.get(m.constellated['key'])?.changes[0]).toMatchObject({ field: 'constellation', to: m.constellated['constellation'] })
    expect(byId.get(m.refined['id'])?.changes[0]).toMatchObject({ field: 'refinement', to: m.refined['refinement'] })
    expect(byId.get(m.refined['id'])?.name).toBeTruthy()
    expect(byId.get(m.leveled['id'])?.name).toContain(' · ')

    // Without deletion, missing items are still reported; GO keeps the old
    // version of an artifact it could not match (level raised without a roll)
    // under a new id, which shows up as new.
    const keep = ok(inv.diffGood(m.good))
    expect(keep.counts.artifact).toMatchObject({ new: 2, missing: 3, changed: 3 })
  })

  test('keepLocks / keepLocations hide those changes', () => {
    const inv = fixtureInventory()
    const m = modifiedFixture()
    const d = ok(inv.diffGood(m.good, { keepLocks: true, keepLocations: true }))
    const ids = d.changes.map((c) => c.id)
    expect(ids).not.toContain(m.moved['id'])
    expect(ids).not.toContain(m.relocked['id'])
    expect(ids).toContain(m.leveled['id'])
    expect(d.counts.artifact.changed).toBe(1)
  })

  test('rejects non-GOOD input', () => {
    const inv = emptyInventory()
    expect(inv.diffGood({ format: 'osim-backup' })).toMatchObject({ ok: false })
    expect(inv.diffGood('nope')).toMatchObject({ ok: false })
    expect(inv.diffGood({ format: 'GOOD', version: 9 })).toMatchObject({ ok: false })
  })
})

describe('applyGood', () => {
  test('applies what the diff showed; missing kept unless deleteMissing', async () => {
    const inv = fixtureInventory()
    const m = modifiedFixture()
    const preview = ok(inv.diffGood(m.good))
    const res = await inv.applyGood(m.good)
    expect(res.ok).toBe(true)
    expect(res.counts.artifact).toMatchObject({ new: preview.counts.artifact.new, changed: preview.counts.artifact.changed, missing: 0 })
    expect(inv.artifacts()).toHaveLength(672 + preview.counts.artifact.new) // missing kept
    expect(inv.artifact(m.leveled['id'])?.level).toBe(20)
    expect(inv.artifact(m.moved['id'])?.location).toBe('')
    expect(inv.character(m.constellated['key'])?.constellation).toBe(m.constellated['constellation'])

    // 3 removed from the file + the old version GO kept on the first import
    const again = await inv.applyGood(m.good, { deleteMissing: true })
    expect(again.counts.artifact.missing).toBe(4)
    expect(inv.artifacts()).toHaveLength(672 - 3 + 1)
  })

  test('keepLocations / keepLocks restore the previous state', async () => {
    const inv = fixtureInventory()
    const m = modifiedFixture()
    await inv.applyGood(m.good, { keepLocks: true, keepLocations: true })
    expect(inv.artifact(m.moved['id'])?.location).toBe(m.movedFrom)
    expect(inv.artifact(m.relocked['id'])?.lock).toBe(true)
    expect(inv.artifact(m.leveled['id'])?.level).toBe(20)
    // equipment stays consistent with locations
    for (const c of inv.characters())
      for (const id of Object.values(c.equippedArtifacts)) if (id) expect(inv.artifact(id)?.location).toBeTruthy()
  })

  test('a scanner file without ids matches existing items (ids kept)', async () => {
    const inv = fixtureInventory()
    const exported = inv.exportGood()
    const scan = {
      format: 'GOOD',
      version: 2,
      source: 'Some Scanner',
      characters: exported.characters.map(({ id: _id, ...c }) => c),
      weapons: exported.weapons.map(({ id: _id, ...w }) => w),
      artifacts: exported.artifacts.map(({ id: _id, ...a }) => a),
    }
    const d = ok(inv.diffGood(scan))
    expect(d.counts.artifact).toMatchObject({ new: 0, missing: 0, changed: 0, unchanged: 672 })
    expect(d.counts.weapon).toMatchObject({ new: 0, missing: 0, changed: 0 })
    const raidenArts = inv.character('RaidenShogun')!.equippedArtifacts
    await inv.applyGood(scan)
    expect(inv.character('RaidenShogun')!.equippedArtifacts).toEqual(raidenArts)
  })
})

describe('exportGood', () => {
  test('GOOD v3, inventory only, round-trips with ids and equipment', async () => {
    const inv = fixtureInventory()
    const out = inv.exportGood()
    expect(Object.keys(out).sort()).toEqual(['artifacts', 'characters', 'dbVersion', 'format', 'source', 'version', 'weapons'])
    expect(out).toMatchObject({ format: 'GOOD', version: 3, source: 'optimized-sim' })
    expect(out.artifacts).toHaveLength(672)
    const copy = emptyInventory()
    await copy.applyGood(JSON.parse(JSON.stringify(out)))
    expect(copy.artifacts().map((a) => a.id).sort()).toEqual(inv.artifacts().map((a) => a.id).sort())
    expect(copy.character('Furina')?.equippedArtifacts).toEqual(inv.character('Furina')?.equippedArtifacts)
    expect(copy.character('Furina')?.equippedWeapon).toBe(inv.character('Furina')?.equippedWeapon)
  })
})
