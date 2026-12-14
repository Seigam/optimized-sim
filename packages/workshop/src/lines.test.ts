import type { CustomBuff, CustomCharacter, CustomEnemy, MemberKey, Team, WorkshopItem } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  buffNeedsExtension,
  customCharacterLevel,
  customCharacterSetup,
  enemyTargetLines,
  engineSupport,
  newBuff,
  newCustomCharacter,
  newEnemy,
  newEnemyDebuff,
  newPermanentBuff,
  newSingleTarget,
  newTargetFormula,
  teamWorkshopItems,
  usedBy,
  validateWorkshopItem,
  workshopConfigLines,
  workshopCustomContent,
} from './index'

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const enemy = { ...newEnemy(), id: 'wse_twins', ...meta } as CustomEnemy
const resonance = { ...newBuff(), id: 'beta-electro-resonance', status: 'active', ...meta } as CustomBuff
const permanent = { ...newPermanentBuff(), id: 'wsb_set4', appliesTo: { element: 'electro' }, ...meta } as CustomBuff
const debuff = { ...newEnemyDebuff(), id: 'wsb_def30', ...meta } as CustomBuff
const members: MemberKey[] = ['RaidenShogun', 'Xingqiu', 'Bennett', 'Fischl']

describe('enemy target lines', () => {
  test('the design example: base resist + differences, hp on every target', () => {
    expect(enemyTargetLines(enemy)).toEqual([
      'target lvl=100 hp=4000000 resist=0.1 electro=0.1 physical=0.2 pos=0,2.4 radius=1;',
      'target lvl=100 hp=4000000 resist=0.1 electro=0.1 physical=0.2 pos=2,3 radius=1;',
    ])
  })
  test('infinite HP leaves hp= out; freeze resist and particles', () => {
    const e = { ...newSingleTarget(), freezeResist: 0.5, particles: { threshold: 250000, element: 'electro' as const } }
    expect(enemyTargetLines(e)).toEqual([
      'target lvl=100 resist=0.1 pos=0,2.4 radius=1 freeze_resist=0.5 particle_threshold=250000 particle_drop_count=1 particle_element=electro;',
    ])
  })
  test('finite HP without "end when dead" cannot be expressed: hp= is left out', () => {
    expect(enemyTargetLines({ ...enemy, endWhenDead: false })[0]).not.toContain('hp=')
  })
  test('most common value is the base (negative resistances too)', () => {
    const r = { ...enemy.resist, pyro: -0.2, hydro: -0.2, electro: -0.2, cryo: -0.2, anemo: -0.2 }
    expect(enemyTargetLines({ ...enemy, resist: r })[0]).toContain('resist=-0.2 geo=0.3 dendro=0.3 physical=0.5')
  })
})

describe('workshopConfigLines', () => {
  test('enemy, add stats for a plain permanent buff, osim_buff for triggered / enemy buffs', () => {
    const lines = workshopConfigLines([enemy, permanent, resonance, debuff], { members, engineHasOsim: true })
    expect(lines.map((l) => l.text)).toEqual([
      'target lvl=100 hp=4000000 resist=0.1 electro=0.1 physical=0.2 pos=0,2.4 radius=1;',
      'target lvl=100 hp=4000000 resist=0.1 electro=0.1 physical=0.2 pos=2,3 radius=1;',
      'raidenshogun add stats atk%=0.2 cr=0.1;',
      'fischl add stats atk%=0.2 cr=0.1;',
      'osim_buff("beta-electro-resonance", "team");',
      'osim_buff("wsb_def30", "enemy");',
    ])
    expect(lines[0]?.source).toBe('Enemy: Abyss 12-3 twins')
    expect(lines[4]?.source).toBe('Buff: Beta · Electro resonance ×2')
  })
  test('config keys from config-gen are used when given', () => {
    const lines = workshopConfigLines([permanent], {
      members,
      engineHasOsim: true,
      gcsimKeys: { RaidenShogun: 'raiden' },
    })
    expect(lines.map((l) => l.text)).toEqual(['raiden add stats atk%=0.2 cr=0.1;', 'fischl add stats atk%=0.2 cr=0.1;'])
  })
  test('without the extension: comments, and permanent enemy RES shred folds into the target lines', () => {
    const shred = { ...debuff, id: 'wsb_shred', effects: [{ stat: 'electro_res_shred_', value: 20 }] } as CustomBuff
    const lines = workshopConfigLines([enemy, resonance, shred], { members, engineHasOsim: false }).map((l) => l.text)
    expect(lines[0]).toBe('target lvl=100 hp=4000000 resist=0.1 electro=-0.1 physical=0.2 pos=0,2.4 radius=1;')
    expect(lines).toContain('# Buff: Beta · Electro resonance ×2 needs the optimized-sim engine extension')
    expect(lines.some((l) => l.includes('written into the target lines'))).toBe(true)
  })
  test('off and invalid items become comments', () => {
    const off = { ...permanent, status: 'off' } as CustomBuff
    const bad = { ...permanent, id: 'x', effects: [{ stat: 'atk%', value: 1 }] } as CustomBuff
    const lines = workshopConfigLines([off, bad], { members, engineHasOsim: true }).map((l) => l.text)
    expect(lines).toEqual([
      '# Buff: Beta · new set 4-piece is off',
      '# Buff: Beta · new set 4-piece is invalid and was left out',
    ])
  })
  test('custom members get osimcustom keys; passive buffs are not called again', () => {
    const hero = { ...newCustomCharacter('Keqing'), id: 'wsc_hero', ...meta } as CustomCharacter
    const a4 = {
      ...newPermanentBuff(),
      id: 'wsb_a4',
      appliesTo: { character: 'self' },
      ...meta,
    } as unknown as CustomBuff
    hero.passives = [{ key: 'A4', text: 'x', buffId: a4.id }]
    const all = { ...permanent, appliesTo: 'all' } as CustomBuff
    const lines = workshopConfigLines([hero, a4, all], {
      members: ['custom:wsc_hero', 'Xingqiu'],
      engineHasOsim: true,
    }).map((l) => l.text)
    expect(lines).toEqual([
      '# Buff: Beta · new set 4-piece is attached by Beta character A (A4)',
      'osimcustom1 add stats atk%=0.2 cr=0.1;',
      'xingqiu add stats atk%=0.2 cr=0.1;',
    ])
  })
})

describe('custom characters', () => {
  test('setup lines', () => {
    const hero = { ...newCustomCharacter('Keqing'), id: 'wsc_hero', ...meta } as CustomCharacter
    expect(customCharacterSetup(hero, 2)).toEqual({
      gcsimKey: 'osimcustom2',
      lines: [
        'osimcustom2 char lvl=90/90 cons=0 talent=9,9,9;',
        'osimcustom2 add weapon="favoniussword" refine=3 lvl=90/90;',
        'osimcustom2 add stats hp=4780 atk=311 atk%=0.466 electro%=0.466 cr=0.311;',
        'osimcustom2 add stats atk%=0.2 cr=0.3 cd=0.8 er=0.2 em=40;',
      ],
    })
    expect(() => customCharacterSetup(hero, 5)).toThrow()
  })
  test('setup level: lvl=<level>/<ascension cap>, default 90, validated 1–100', () => {
    const base = { ...newCustomCharacter('Keqing'), id: 'wsc_hero', ...meta } as CustomCharacter
    const withLevel = (level: number | undefined) =>
      ({
        ...base,
        simulation: { ...base.simulation, setup: { ...(level === undefined ? {} : { level }) } },
      }) as CustomCharacter
    const charLine = (level: number | undefined) => customCharacterSetup(withLevel(level), 1).lines[0]
    expect(charLine(undefined)).toBe('osimcustom1 char lvl=90/90 cons=0 talent=9,9,9;')
    expect(charLine(100)).toBe('osimcustom1 char lvl=100/100 cons=0 talent=9,9,9;')
    expect(charLine(95)).toBe('osimcustom1 char lvl=95/95 cons=0 talent=9,9,9;')
    expect(charLine(93)).toBe('osimcustom1 char lvl=93/95 cons=0 talent=9,9,9;')
    expect(charLine(85)).toBe('osimcustom1 char lvl=85/90 cons=0 talent=9,9,9;')
    expect(charLine(1)).toBe('osimcustom1 char lvl=1/20 cons=0 talent=9,9,9;')
    expect(customCharacterLevel({ level: 140 })).toEqual({ level: 100, max: 100 })
    // the weapon stays Lv 90/90
    expect(customCharacterSetup(withLevel(100), 1).lines[1]).toContain('lvl=90/90')
    expect(validateWorkshopItem(withLevel(100)).ok).toBe(true)
    expect(validateWorkshopItem(withLevel(101)).ok).toBe(false)
    expect(validateWorkshopItem(withLevel(0)).ok).toBe(false)
  })
  test('template prefill uses the real level 90 data', () => {
    const k = newCustomCharacter('Keqing')
    expect(k.base).toMatchObject({ element: 'electro', weapon: 'sword', rarity: 5, template: 'Keqing' })
    expect(k.stats.hp).toBeCloseTo(13103, 0)
    expect(k.stats.ascensionStat).toEqual({ key: 'critDMG_', value: 38.4 })
    expect(k.simulation.burstCost).toBe(40)
    expect(k.simulation.burstCooldownS).toBe(12)
    expect(k.simulation.skillCooldownS).toBe(7.5)
    // Keqing's 6 normal hit tables, 2 charged, 3 plunging, straight from GO's data
    expect(k.talents.normal).toHaveLength(6)
    expect(k.talents.normal[0]?.scaling[0]?.values[0]).toBeCloseTo(0.4102, 4)
    expect(k.talents.charged).toHaveLength(2)
    expect(k.talents.plunge.map((h) => h.name)).toEqual(['Plunge DMG', 'Low Plunge DMG', 'High Plunge DMG'])
    expect(validateWorkshopItem(k).ok).toBe(true)
    const n = newCustomCharacter('Nahida')
    expect(n.base).toMatchObject({ element: 'dendro', weapon: 'catalyst' })
    expect(n.stats.ascensionStat.key).toBe('eleMas')
    expect(n.simulation.burstCost).toBe(50)
  })
  test('content JSON: slotted characters + buffs, references kept consistent', () => {
    const hero = { ...newCustomCharacter('Keqing'), id: 'wsc_hero', ...meta } as CustomCharacter
    const other = { ...newCustomCharacter(), id: 'wsc_other', ...meta } as CustomCharacter
    const a4 = {
      ...newPermanentBuff(),
      id: 'wsb_a4',
      appliesTo: { character: 'self' },
      ...meta,
    } as unknown as CustomBuff
    const forOther = {
      ...newPermanentBuff(),
      id: 'wsb_other',
      appliesTo: { character: 'wsc_other' },
      ...meta,
    } as unknown as CustomBuff
    hero.passives = [
      { key: 'A4', text: 'x', buffId: a4.id },
      { key: 'C1', text: 'y', buffId: 'missing' },
    ]
    const json = workshopCustomContent([hero, other, a4, forOther, resonance, enemy], { customSlots: { wsc_hero: 1 } })
    const doc = JSON.parse(json!)
    expect(doc.version).toBe(1)
    expect(doc.characters.map((c: { id: string; slot: number }) => [c.id, c.slot])).toEqual([['wsc_hero', 1]])
    expect(doc.characters[0].passives).toEqual([
      { key: 'A4', text: 'x', buffId: 'wsb_a4' },
      { key: 'C1', text: 'y' },
    ])
    expect(doc.buffs.map((b: { id: string }) => b.id)).toEqual(['wsb_a4', 'beta-electro-resonance'])
    expect(doc.buffs[1]).not.toHaveProperty('notes')
    expect(workshopCustomContent([enemy], { customSlots: {} })).toBeNull()
  })
})

describe('validation', () => {
  test('templates are valid', () => {
    for (const d of [
      newEnemy(),
      newSingleTarget(),
      newBuff(),
      newPermanentBuff(),
      newEnemyDebuff(),
      newCustomCharacter(),
      newTargetFormula('RaidenShogun'),
    ])
      expect(validateWorkshopItem(d), d.name).toEqual({ ok: true, issues: [] })
  })
  test('readable messages with field paths', () => {
    const bad = { ...enemy, level: 0, resist: { ...enemy.resist, electro: 12 }, targets: [] }
    const r = validateWorkshopItem(bad)
    expect(r.ok).toBe(false)
    expect(r.issues).toEqual(
      expect.arrayContaining([
        { path: 'level', message: 'Level must be at least 1' },
        { path: 'resist.electro', message: 'Electro resistance must be at most 1000%' },
        { path: 'targets', message: 'An enemy needs at least one target' },
      ]),
    )
    const buff = {
      ...resonance,
      effects: [{ stat: 'atk%', value: 1 }],
      timing: { ...resonance.timing, durationS: 0, maxStacks: 0 },
    }
    expect(validateWorkshopItem(buff).issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(['effects.0.stat', 'timing.durationS', 'timing.maxStacks']),
    )
    const enemyChar = { ...debuff, effects: [{ stat: 'atk_', value: 10 }] }
    expect(validateWorkshopItem(enemyChar).issues[0]?.message).toContain('enemy debuff can only lower enemy DEF or RES')
    const ch = {
      ...newCustomCharacter(),
      talents: { ...newCustomCharacter().talents, normal: [], skill: [], burst: [] },
    }
    expect(validateWorkshopItem(ch).issues.map((i) => i.message)).toEqual(
      expect.arrayContaining(['Add at least one normal attack hit']),
    )
  })
  test('references: passive buffs, assumed buffs and enemy', () => {
    const t = {
      ...newTargetFormula('RaidenShogun'),
      id: 't',
      ...meta,
      assumptions: { buffIds: ['gone'], conditionals: {}, enemyId: 'gone2', targetCount: 1 },
    }
    expect(validateWorkshopItem(t, { items: [] }).issues.map((i) => i.path)).toEqual([
      'assumptions.buffIds.0',
      'assumptions.enemyId',
    ])
  })
})

describe('support and usage', () => {
  test('buffNeedsExtension / engineSupport', () => {
    expect(buffNeedsExtension(permanent)).toBe(false)
    expect(buffNeedsExtension(resonance)).toBe(true)
    expect(buffNeedsExtension(debuff)).toBe(true)
    expect(buffNeedsExtension({ ...permanent, appliesTo: 'active' })).toBe(true)
    expect(buffNeedsExtension({ ...permanent, effects: [{ stat: 'burst_dmg_', value: 10 }] })).toBe(true)
    expect(engineSupport(enemy).status).toBe('ready')
    expect(engineSupport(permanent)).toMatchObject({ status: 'ready', simulation: { status: 'ready' } })
    expect(engineSupport(resonance)).toMatchObject({
      status: 'needs-extension',
      formula: { status: 'ready' },
      simulation: { status: 'needs-extension' },
    })
    expect(
      engineSupport({ ...resonance, effects: [{ stat: 'skillCDRed_', value: 10 }] } as CustomBuff).formula.status,
    ).toBe('unsupported')
    const hero = { ...newCustomCharacter(), id: 'wsc_hero', ...meta } as CustomCharacter
    expect(engineSupport(hero).status).toBe('needs-extension')
  })
  test('usedBy and teamWorkshopItems', () => {
    const hero = {
      ...newCustomCharacter(),
      id: 'wsc_hero',
      ...meta,
      passives: [{ key: 'A1', text: '', buffId: 'wsb_a1' }],
    } as CustomCharacter
    const a1 = { ...newPermanentBuff(), id: 'wsb_a1', ...meta } as CustomBuff
    const team = (id: string, w: Partial<Team['workshop']>, m: MemberKey[] = members): Team => ({
      id,
      name: id,
      members: m,
      loadouts: {},
      scriptId: 's',
      workshop: { buffIds: [], customCharacterIds: [], ...w },
      tags: [],
      createdAt: 0,
      updatedAt: 0,
    })
    const teams = [
      team('a', { enemyId: enemy.id, buffIds: [resonance.id] }),
      team('b', {}, ['custom:wsc_hero', 'Bennett']),
      team('c', {}),
    ]
    const items: WorkshopItem[] = [enemy, resonance, hero, a1]
    expect(usedBy(enemy, teams, { items }).teams.map((t) => t.id)).toEqual(['a'])
    expect(usedBy(resonance, teams, { items }).teams.map((t) => t.id)).toEqual(['a'])
    expect(usedBy(a1, teams, { items })).toMatchObject({ characters: [{ id: 'wsc_hero' }] })
    expect(usedBy(a1, teams, { items }).teams.map((t) => t.id)).toEqual(['b'])
    expect(usedBy(hero, teams, { items }).teams.map((t) => t.id)).toEqual(['b'])
    expect(teamWorkshopItems(teams[1]!, items).map((i) => i.id)).toEqual(['wsc_hero', 'wsb_a1'])
    expect(teamWorkshopItems(teams[0]!, items).map((i) => i.id)).toEqual(['wse_twins', 'beta-electro-resonance'])
  })
})
