import 'fake-indexeddb/auto'
import { allCharacterKeys, type CharacterKey } from '@genshin-optimizer/gi/consts'
import { gcsimRegionsOf } from '@osim/keymap'
import { closeStorage, getStorage } from '@osim/storage'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { artifactRollValue, artifactSubstats, checkArtifact, filterArtifacts } from './artifacts'
import {
  artifactSetName,
  artifactSlotName,
  characterElement,
  characterName,
  characterRarity,
  characterRegion,
  characterRegions,
  characterWeaponType,
  weaponName,
  weaponRarity,
  weaponType,
} from './display'
import { getInventory, hasInventory, initInventory, setInventory } from './index'
import type { Inventory } from './inventory'
import { isGameCharacterKey, isGameWeaponKey } from './nonGame'
import { formatStat, statName, statShortName } from './stats'
import { fixtureInventory, loadFixtureGood } from './testing'
import { weaponStats } from './weaponStats'

let inv: Inventory
beforeEach(() => {
  inv = fixtureInventory()
})

describe('reads and snapshots', () => {
  test('lists are stable until something changes', () => {
    const chars = inv.characters()
    expect(chars).toHaveLength(85) // 86 in the file; GO's made-up Somnia is hidden
    expect(inv.characters()).toBe(chars)
    expect(inv.weapons()).toBe(inv.weapons())
    expect(inv.artifacts()).toBe(inv.artifacts())
    const eq = inv.equipment('RaidenShogun')!
    expect(inv.equipment('RaidenShogun')).toBe(eq)
    expect(eq.weapon?.key).toBe('EngulfingLightning')
    expect(Object.values(eq.artifacts).every((a) => a)).toBe(true)
    // unrelated change keeps the equipment object
    const furinaArt = inv.character('Furina')!.equippedArtifacts.flower
    inv.setArtifactLock(furinaArt, !inv.artifact(furinaArt)!.lock)
    expect(inv.equipment('RaidenShogun')).toBe(eq)
    expect(inv.characters()).not.toBe(chars) // GO re-caches characters on any update
  })

  test('Genshin Optimizer test content is hidden', () => {
    expect(inv.allCharacters().some((c) => c.key === 'Somnia')).toBe(true)
    expect(inv.characters().some((c) => c.key === 'Somnia')).toBe(false)
    expect(isGameCharacterKey('Somnia')).toBe(false)
    expect(isGameCharacterKey('Vesna')).toBe(true)
    expect(isGameWeaponKey('QuantumCatalyst')).toBe(false)
    expect(isGameWeaponKey('EngulfingLightning')).toBe(true)
  })

  test('subscriptions fire on changes and stop after unsubscribe', () => {
    let any = 0
    let arts = 0
    let raiden = 0
    let raidenEq = 0
    const offs = [
      inv.subscribe(() => any++),
      inv.subscribeArtifacts(() => arts++),
      inv.subscribeCharacter('RaidenShogun', () => raiden++),
      inv.subscribeEquipment('RaidenShogun', () => raidenEq++),
    ]
    const v = inv.version
    const sands = inv.character('RaidenShogun')!.equippedArtifacts.sands
    inv.updateArtifact(sands, { lock: false })
    expect(any).toBeGreaterThan(0)
    expect(arts).toBeGreaterThan(0)
    expect(raidenEq).toBeGreaterThan(0)
    expect(inv.version).toBeGreaterThan(v)
    // an edited equipped artifact gives a new equipment snapshot
    expect(inv.equipment('RaidenShogun')!.artifacts.sands?.lock).toBe(false)
    for (const off of offs) off()
    const counts = [any, arts, raiden, raidenEq]
    inv.updateArtifact(sands, { lock: true })
    expect([any, arts, raiden, raidenEq]).toEqual(counts)
  })
})

describe('equip, lock, edit', () => {
  test('equipping an artifact swaps with its previous owner (GO semantics)', () => {
    const raidenSands = inv.character('RaidenShogun')!.equippedArtifacts.sands
    const furinaSands = inv.character('Furina')!.equippedArtifacts.sands
    expect(inv.equipArtifact('Furina', raidenSands)).toBe(true)
    expect(inv.character('Furina')!.equippedArtifacts.sands).toBe(raidenSands)
    expect(inv.character('RaidenShogun')!.equippedArtifacts.sands).toBe(furinaSands)
    expect(inv.artifact(furinaSands)?.location).toBe('RaidenShogun')

    inv.unequipAllArtifacts('Furina')
    expect(Object.values(inv.character('Furina')!.equippedArtifacts).every((id) => !id)).toBe(true)
    expect(inv.artifact(raidenSands)?.location).toBe('')
  })

  test('weapons: equip swaps, type mismatch fails, equipped weapons cannot be deleted', () => {
    const navia = inv.character('Navia')!.equippedWeapon // claymore
    const raiden = inv.character('RaidenShogun')!.equippedWeapon // polearm
    expect(inv.equipWeapon('RaidenShogun', navia)).toBe(false)
    expect(inv.character('RaidenShogun')!.equippedWeapon).toBe(raiden)
    const spare = inv.weapons().find((w) => !w.location && weaponType(w.key) === 'polearm')
    expect(spare).toBeDefined()
    expect(inv.equipWeapon('RaidenShogun', spare!.id)).toBe(true)
    expect(inv.character('RaidenShogun')!.equippedWeapon).toBe(spare!.id)
    expect(inv.weapon(raiden)?.location).toBe('')
    // the other way round: equipping a weapon owned by someone swaps
    const xiangling = inv.character('Xiangling')!.equippedWeapon
    expect(inv.equipWeapon('RaidenShogun', xiangling)).toBe(true)
    expect(inv.character('Xiangling')!.equippedWeapon).toBe(spare!.id)
    expect(inv.deleteWeapon(inv.character('Navia')!.equippedWeapon)).toBe(false)
  })

  test('equipBuild applies weapon and artifacts, null empties a slot', () => {
    const furina = inv.character('Furina')!
    const raidenEq = inv.character('RaidenShogun')!.equippedArtifacts
    expect(inv.equipBuild('Furina', { artifactIds: { flower: raidenEq.flower, circlet: null } })).toBe(true)
    expect(inv.character('Furina')!.equippedArtifacts.flower).toBe(raidenEq.flower)
    expect(inv.character('Furina')!.equippedArtifacts.circlet).toBe('')
    expect(inv.character('RaidenShogun')!.equippedArtifacts.flower).toBe(furina.equippedArtifacts.flower)
    // wrong slot is rejected
    expect(inv.equipBuild('Furina', { artifactIds: { plume: raidenEq.sands } })).toBe(false)
  })

  test('locks', () => {
    const art = inv.artifacts()[0]!
    inv.setArtifactLock(art.id, !art.lock)
    expect(inv.artifact(art.id)?.lock).toBe(!art.lock)
    const w = inv.weapons()[0]!
    inv.setWeaponLock(w.id, !w.lock)
    expect(inv.weapon(w.id)?.lock).toBe(!w.lock)
  })

  test('add / update / delete artifact with GO validation and duplicate detection', () => {
    const src = inv.artifact(inv.character('RaidenShogun')!.equippedArtifacts.sands)!
    const raw = {
      setKey: src.setKey,
      slotKey: src.slotKey,
      rarity: src.rarity,
      level: src.level,
      mainStatKey: src.mainStatKey,
      substats: src.substats.map((s) => ({ key: s.key, value: s.value })),
      location: '',
      lock: false,
    }
    const dups = inv.findDuplicates(raw as never)
    expect(dups.duplicated.map((a) => a.id)).toContain(src.id)
    expect(inv.findDuplicates(raw as never, src.id).duplicated.map((a) => a.id)).not.toContain(src.id)

    const added = inv.addArtifact(raw)
    expect(added.ok).toBe(true)
    if (!added.ok) return
    expect(inv.artifact(added.id)?.mainStatVal).toBeCloseTo(46.6, 1)
    expect(inv.updateArtifact(added.id, { level: 16 })).toBe(true)
    expect(inv.artifact(added.id)?.level).toBe(16)
    expect(inv.updateArtifact(added.id, { mainStatKey: 'critRate_' })).toBe(false) // not a sands main stat
    expect(inv.deleteArtifact(added.id)).toBe(true)
    expect(inv.artifact(added.id)).toBeUndefined()

    expect(inv.addArtifact({ ...raw, level: 25 })).toMatchObject({ ok: false })
    expect(checkArtifact({ ...raw, substats: [{ key: 'critRate_', value: 3.9 }] })).toMatchObject({ ok: true })
    const warned = checkArtifact({ ...raw, level: 20, substats: [{ key: 'critRate_', value: 3.9 }] })
    expect(warned.ok && warned.warnings.length).toBeTruthy()
  })

  test('characters: update and add', () => {
    expect(inv.updateCharacter('RaidenShogun', { constellation: 4 })).toBe(true)
    expect(inv.character('RaidenShogun')?.constellation).toBe(4)
    expect(inv.character('Albedo')).toBeUndefined()
    const albedo = inv.addCharacter('Albedo')
    expect(inv.character('Albedo')).toBe(albedo)
    expect(inv.weapon(albedo.equippedWeapon)?.key).toBe('DullBlade') // GO's default sword
  })
})

describe('artifact helpers', () => {
  test('filters and sorts with GO configs', () => {
    const all = inv.artifacts()
    expect(filterArtifacts(all)).toHaveLength(all.length)
    const emblem = filterArtifacts(all, { artSetKeys: ['EmblemOfSeveredFate'] })
    expect(emblem.length).toBeGreaterThan(0)
    expect(emblem.every((a) => a.setKey === 'EmblemOfSeveredFate')).toBe(true)
    const sands = filterArtifacts(all, { slotKeys: ['sands'], mainStatKeys: ['enerRech_'] })
    expect(sands.every((a) => a.slotKey === 'sands' && a.mainStatKey === 'enerRech_')).toBe(true)
    const raidens = filterArtifacts(all, { locations: ['RaidenShogun'], showInventory: false })
    expect(raidens).toHaveLength(5)
    const cr = filterArtifacts(all, { substats: ['critRate_', 'critDMG_'] })
    expect(
      cr.every((a) => a.substats.some((s) => s.key === 'critRate_') && a.substats.some((s) => s.key === 'critDMG_')),
    ).toBe(true)
    const byLevel = filterArtifacts(all, { sortBy: 'level' })
    expect(byLevel[0]!.level).toBeGreaterThanOrEqual(byLevel[byLevel.length - 1]!.level)
    const byRv = filterArtifacts(all, { sortBy: 'efficiency', rvSubstats: ['critRate_', 'critDMG_'] })
    const rv = (i: number) => artifactRollValue(byRv[i]!, ['critRate_', 'critDMG_']).current
    expect(rv(0)).toBeGreaterThanOrEqual(rv(byRv.length - 1))
    const locked = filterArtifacts(all, { locked: ['locked'] })
    expect(locked.every((a) => a.lock)).toBe(true)
  })

  test('substat rolls and roll value (Raiden sands: ER 5.8, CD 14.8, CR 14.0, HP 209)', () => {
    const sands = inv.artifact(inv.character('RaidenShogun')!.equippedArtifacts.sands)!
    const subs = artifactSubstats(sands)
    expect(subs.map((s) => s.key)).toEqual(['enerRech_', 'critDMG_', 'critRate_', 'hp'])
    // a +20 5★ artifact has 8 or 9 rolls in total
    const total = subs.reduce((n, s) => n + s.rolls, 0)
    expect(total).toBeGreaterThanOrEqual(8)
    expect(total).toBeLessThanOrEqual(9)
    expect(subs.find((s) => s.key === 'critRate_')?.rolls).toBe(4) // 14.0 = 4 rolls
    const rv = artifactRollValue(sands, ['critRate_', 'critDMG_'])
    // CR 14.0 / 3.89 max roll + CD 14.8 / 7.77 max roll ≈ 5.5 max rolls
    expect(rv.current).toBeGreaterThan(540)
    expect(rv.current).toBeLessThan(560)
    expect(rv.max).toBeCloseTo(rv.current, 6) // fully leveled
  })
})

describe('display helpers', () => {
  test('names', () => {
    expect(characterName('RaidenShogun')).toBe('Raiden Shogun')
    expect(characterName('TravelerAnemo')).toBe('Lumine (Anemo)')
    expect(characterName('TravelerAnemo', 'M')).toBe('Aether (Anemo)')
    expect(characterName('Traveler')).toBe('Lumine')
    expect(weaponName('EngulfingLightning')).toBe('Engulfing Lightning')
    expect(artifactSetName('EmblemOfSeveredFate')).toBe('Emblem of Severed Fate')
    expect(artifactSlotName('goblet')).toBe('Goblet of Eonothem')
  })

  test('facts', () => {
    expect(characterElement('RaidenShogun')).toBe('electro')
    expect(characterElement('TravelerDendro')).toBe('dendro')
    expect(characterWeaponType('Navia')).toBe('claymore')
    expect(characterRarity('Bennett')).toBe(4)
    expect(characterRarity('Furina')).toBe(5)
    expect(weaponRarity('EngulfingLightning')).toBe(5)
  })

  test('regions (team conditions): the engine zone (Zibai = Liyue + Nod-Krai, Fatui = none), GO region as fallback', () => {
    expect(characterRegions('Xiangling')).toEqual(['liyue'])
    expect(characterRegions('Bennett')).toEqual(['mondstadt'])
    expect(characterRegions('RaidenShogun')).toEqual(['inazuma'])
    expect(characterRegions('Ineffa')).toEqual(['nodkrai'])
    expect(characterRegions('Zibai')).toEqual(['liyue', 'nodkrai'])
    // engine zones where GO differs: Fatui → none (GO: Snezhnaya); Snezhnaya where GO has none
    expect(characterRegions('Arlecchino')).toEqual([])
    expect(characterRegions('Tartaglia')).toEqual([])
    expect(characterRegions('Sandrone')).toEqual(['snezhnaya'])
    expect(characterRegions('Odette')).toEqual(['snezhnaya'])
    expect(characterRegions('Skirk')).toEqual([])
    expect(characterRegions('TravelerAnemo')).toEqual([])
    expect(characterRegions('Aloy')).toEqual([])
    expect(characterRegions('NotACharacter' as CharacterKey)).toEqual([])
    // a GO character the engine lacks gets GO's region
    for (const k of allCharacterKeys) {
      if (gcsimRegionsOf(k) !== undefined) continue
      const go = characterRegion(k)?.toLowerCase()
      expect(characterRegions(k), k).toEqual(go ? [go] : [])
    }
  })

  test('stat names and formatting', () => {
    expect(statName('critRate_')).toBe('CRIT Rate')
    expect(statName('atk_')).toBe('ATK%')
    expect(statName('electro_dmg_')).toBe('Electro DMG Bonus')
    expect(statShortName('enerRech_')).toBe('ER')
    expect(formatStat('critRate_', 62.2)).toBe('62.2%')
    expect(formatStat('atk', 2858.77)).toBe('2,859')
    expect(formatStat('enerRech_', 236.278, { percentDecimals: 0 })).toBe('236%')
  })

  test('weapon stats from GO formula', () => {
    const el = inv.weapon(inv.character('RaidenShogun')!.equippedWeapon)!
    const s = weaponStats(el)
    expect(s.main).toEqual({ key: 'atk', value: expect.closeTo(608.07, 1) })
    expect(s.sub?.key).toBe('enerRech_')
    expect(s.sub?.value).toBeCloseTo(55.1, 1)
  })
})

describe('initInventory over IndexedDB', () => {
  afterAll(async () => {
    setInventory(undefined)
    await closeStorage()
  })

  test('import, flush, reopen: same data from go_db', async () => {
    const dbName = `test-inv-${Date.now()}`
    const a = await initInventory(1, { dbName, debounceMs: 10_000 })
    expect(hasInventory()).toBe(true)
    expect(getInventory()).toBe(a)
    expect(a.isEmpty).toBe(true)
    const res = await a.applyGood(loadFixtureGood()) // flushes
    expect(res.ok).toBe(true)
    expect(getStorage().go.hasPendingWrites).toBe(false)
    const raiden = a.character('RaidenShogun')!

    const b = await initInventory(1, { dbName })
    expect(b).not.toBe(a)
    expect(b.characters()).toHaveLength(85)
    expect(b.allCharacters()).toHaveLength(86)
    expect(b.artifacts()).toHaveLength(672)
    expect(b.character('RaidenShogun')!.equippedArtifacts).toEqual(raiden.equippedArtifacts)
    expect(b.formula.computeCharacterStats('RaidenShogun')['atk']).toBeCloseTo(2858.8, 0)
  })
})
