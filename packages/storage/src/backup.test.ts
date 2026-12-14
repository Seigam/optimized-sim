import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest'
import { backupFileName, createBackup, parseBackup, restoreBackup } from './backup'
import { configureAppDb, getSettings, updateSettings } from './settings'
import { openSlotStorage, type SlotStorage } from './slotStorage'

let n = 0
const opened: SlotStorage[] = []
async function fresh(): Promise<SlotStorage> {
  const s = await openSlotStorage(1, { dbName: `test-backup-${n++}-${Date.now()}` })
  opened.push(s)
  return s
}
beforeEach(() => configureAppDb(`test-backup-app-${n++}-${Date.now()}`))
afterEach(async () => {
  for (const s of opened.splice(0)) await s.close()
})
afterAll(() => configureAppDb(undefined))

const inventory = { format: 'GOOD', version: 3, source: 'optimized-sim', characters: [], weapons: [], artifacts: [] }

async function seed(s: SlotStorage) {
  const { team, script } = await s.teams.create({
    name: 'Furina hypercarry',
    members: ['Furina', 'Navia'],
    tags: ['abyss'],
  })
  await s.scripts.saveVersion(script.id, { rotation: 'furina skill, burst;', note: 'v2' })
  await s.builds.save({
    characterKey: 'Furina',
    name: 'HP',
    weaponId: 'weapon_3',
    artifactIds: { flower: 'artifact_1', plume: 'artifact_2', sands: null, goblet: null, circlet: null },
    source: 'optimizer',
  })
  await s.workshop.save({
    kind: 'target',
    name: 'Furina Q + skill',
    source: '',
    verified: true,
    notes: '',
    status: 'active',
    character: 'Furina',
    terms: [{ enabled: true, source: 'Furina', hit: 'Furina.burst.dmg', multiplier: 1, mode: 'avg' }],
    assumptions: { buffIds: [], conditionals: { 'Furina:fanfare': 300 }, targetCount: 1 },
  })
  // a character fix with its version history
  await s.workshop.save({
    kind: 'correction',
    name: 'Furina fixes',
    source: 'beta',
    verified: false,
    notes: '',
    status: 'active',
    character: 'Furina',
    base: { atk: 260 },
    ascensionStat: { key: 'critRate_', value: 19.2 },
    talents: {
      skillSalon: [
        [1, 2],
        [3, 4],
      ],
    },
    cons: { '2': { builtIn: false, buffIds: [] } },
    energyCost: 60,
    history: [{ version: 1, savedAt: 5, snapshot: { kind: 'correction', name: 'Furina fixes', character: 'Furina' } }],
  })
  await s.runs.save(
    {
      run: {
        teamId: team.id,
        scriptVersion: 2,
        fingerprint: { characters: { Furina: 'abc' }, scriptHash: 'h', workshop: {}, engineVersion: 'e' },
        engine: { version: 'e' },
        config: 'x',
        summary: {
          teamDps: { mean: 1, sd: 0, min: 1, max: 1 },
          characters: [],
          elements: {},
          durationS: 1,
          iterations: 1,
          warnings: [],
        },
        seed: '1',
        iterations: 1,
        createdAt: 1,
        origin: 'manual',
      },
      result: { r: 1 },
    },
    { keep: 20 },
  )
  return team
}

describe('backup', () => {
  test('round trip through JSON into another slot', async () => {
    const a = await fresh()
    await seed(a)
    await updateSettings({ engine: { workers: 4 }, runRetentionPerTeam: 7 })
    const backup = await createBackup(a, { inventory, includeRuns: true })
    const text = JSON.stringify(backup)

    const parsed = parseBackup(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))

    await updateSettings({ engine: { workers: 16 }, databaseSlot: 2 })
    const b = await fresh()
    await b.teams.create({ name: 'will be replaced' })
    const summary = await restoreBackup(b, parsed.backup)
    expect(summary).toMatchObject({ teams: 1, scripts: 1, builds: 1, workshop: 2, runs: 1, settings: true })
    expect(await b.teams.list()).toEqual(await a.teams.list())
    expect(await b.db.scripts.toArray()).toEqual(await a.db.scripts.toArray())
    expect(await b.builds.list()).toEqual(await a.builds.list())
    expect(await b.workshop.list()).toEqual(await a.workshop.list())
    const [run] = await b.runs.byTeam((await b.teams.list())[0]!.id)
    expect(await b.runs.result(run!.resultRef)).toEqual({ r: 1 })
    const settings = await getSettings()
    expect(settings.engine.workers).toBe(4)
    expect(settings.runRetentionPerTeam).toBe(7)
    expect(settings.databaseSlot).toBe(2) // the open slot is kept
  })

  test('without runs, runs of the replaced teams are cleared', async () => {
    const a = await fresh()
    await seed(a)
    const backup = await createBackup(a, { inventory })
    expect(backup.runs).toBeUndefined()
    await restoreBackup(a, backup)
    expect(await a.db.runs.count()).toBe(0)
    expect(await a.teams.list()).toHaveLength(1)
  })

  test('rejects files that are not backups or have bad records; drops unknown keys', async () => {
    expect(parseBackup({ format: 'GOOD' })).toMatchObject({ ok: false })
    expect(parseBackup({ format: 'osim-backup', version: 99 })).toMatchObject({ ok: false })
    const a = await fresh()
    await seed(a)
    const backup = JSON.parse(JSON.stringify(await createBackup(a, { inventory })))
    backup.teams[0].members = 'not an array'
    const bad = parseBackup(backup)
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors[0]).toContain('teams.0.members')

    const extra = JSON.parse(JSON.stringify(await createBackup(a, { inventory })))
    extra.teams[0].evil = '<img src=x onerror=alert(1)>'
    const ok = parseBackup(extra)
    expect(ok.ok).toBe(true)
    if (ok.ok) expect('evil' in ok.backup.teams[0]!).toBe(false)
  })

  test('beta artifact sets, set overrides and run fingerprints with overrides survive a round trip', async () => {
    const a = await fresh()
    const set = await a.workshop.save({
      kind: 'artifactSet',
      name: 'Beta · new set',
      source: '6.x beta',
      verified: false,
      notes: '',
      status: 'active',
      rarity: 5,
      goSetKey: 'Adventurer',
      bonuses: {
        2: [
          {
            text: 'ATK +18%',
            scope: 'character',
            appliesTo: 'wearer',
            effects: [{ stat: 'atk_', value: 18 }],
            timing: { kind: 'permanent' },
          },
        ],
        4: [
          {
            text: 'DMG +15% after a skill',
            scope: 'character',
            appliesTo: 'wearer',
            effects: [{ stat: 'dmg_', value: 15 }],
            timing: {
              kind: 'triggered',
              trigger: { event: 'skill', by: 'wearer' },
              durationS: 8,
              cooldownS: 0,
              maxStacks: 2,
              refresh: 'reset',
            },
          },
        ],
      },
    })
    const { team } = await a.teams.create({
      name: 'Keqing',
      members: ['Keqing', 'Bennett'],
      setOverrides: {
        Keqing: { kind: '4pc', set: { kind: 'beta', setId: set.id } },
        Bennett: {
          kind: '2+2',
          sets: [
            { kind: 'game', set: 'GladiatorsFinale' },
            { kind: 'beta', setId: set.id },
          ],
        },
      },
    })
    await a.runs.save(
      {
        run: {
          teamId: team.id,
          scriptVersion: 1,
          fingerprint: {
            characters: {},
            scriptHash: 'h',
            workshop: { [set.id]: 1 },
            engineVersion: 'e',
            setOverrides: { Keqing: 'abc12345' },
          },
          engine: { version: 'e' },
          config: 'x',
          summary: {
            teamDps: { mean: 1, sd: 0, min: 1, max: 1 },
            characters: [],
            elements: {},
            durationS: 1,
            iterations: 1,
            warnings: [],
          },
          seed: '1',
          iterations: 1,
          createdAt: 1,
          origin: 'manual',
        },
        result: {},
      },
      { keep: 20 },
    )
    const text = JSON.stringify(await createBackup(a, { inventory, includeRuns: true }))
    const parsed = parseBackup(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const b = await fresh()
    await restoreBackup(b, parsed.backup)
    expect(await b.teams.list()).toEqual(await a.teams.list())
    expect(await b.workshop.list()).toEqual(await a.workshop.list())
    expect((await b.runs.byTeam(team.id))[0]?.fingerprint.setOverrides).toEqual({ Keqing: 'abc12345' })
    // an unknown game set or override kind is rejected
    const bad = JSON.parse(text)
    bad.teams[0].setOverrides.Keqing = { kind: '4pc', set: { kind: 'game', set: 'NotASet' } }
    expect(parseBackup(bad).ok).toBe(false)
    const bad2 = JSON.parse(text)
    bad2.teams[0].setOverrides.Keqing = { kind: '3pc' }
    expect(parseBackup(bad2).ok).toBe(false)
  })

  test('beta weapons, weapon overrides and run fingerprints with them survive a round trip', async () => {
    const a = await fresh()
    const weapon = await a.workshop.save({
      kind: 'weapon',
      name: 'Beta · new sword',
      source: '6.x beta',
      verified: false,
      notes: '',
      status: 'active',
      weaponType: 'sword',
      rarity: 5,
      baseAtk: 608,
      substat: { key: 'critRate_', value: 33.1 },
      passiveName: 'Beta passive',
      goWeaponKey: 'Absolution',
      passive: [
        {
          text: 'ATK +20%',
          scope: 'character',
          appliesTo: 'wearer',
          effects: [{ stat: 'atk_', values: [20, 25, 30, 35, 40] }],
          timing: { kind: 'permanent' },
        },
      ],
    })
    expect(weapon.id).toMatch(/^wsw_/)
    const { team } = await a.teams.create({
      name: 'Keqing',
      members: ['Keqing', 'Bennett'],
      weaponOverrides: { Keqing: { weaponId: weapon.id, refinement: 5 } },
    })
    expect(team.weaponOverrides).toEqual({ Keqing: { weaponId: weapon.id, refinement: 5 } })
    await a.runs.save(
      {
        run: {
          teamId: team.id,
          scriptVersion: 1,
          fingerprint: {
            characters: {},
            scriptHash: 'h',
            workshop: { [weapon.id]: 1 },
            engineVersion: 'e',
            weaponOverrides: { Keqing: 'abc12345' },
          },
          engine: { version: 'e' },
          config: 'x',
          summary: {
            teamDps: { mean: 1, sd: 0, min: 1, max: 1 },
            characters: [],
            elements: {},
            durationS: 1,
            iterations: 1,
            warnings: [],
          },
          seed: '1',
          iterations: 1,
          createdAt: 1,
          origin: 'manual',
        },
        result: {},
      },
      { keep: 20 },
    )
    const text = JSON.stringify(await createBackup(a, { inventory, includeRuns: true }))
    const parsed = parseBackup(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const b = await fresh()
    await restoreBackup(b, parsed.backup)
    expect(await b.teams.list()).toEqual(await a.teams.list())
    expect(await b.workshop.list()).toEqual(await a.workshop.list())
    expect((await b.runs.byTeam(team.id))[0]?.fingerprint.weaponOverrides).toEqual({ Keqing: 'abc12345' })
    // a refinement outside 1–5, a weapon type or GO weapon that does not exist is rejected
    const bad = JSON.parse(text)
    bad.teams[0].weaponOverrides.Keqing.refinement = 6
    expect(parseBackup(bad).ok).toBe(false)
    const bad2 = JSON.parse(text)
    bad2.workshop.find((w: { kind: string }) => w.kind === 'weapon').weaponType = 'gun'
    expect(parseBackup(bad2).ok).toBe(false)
    const bad3 = JSON.parse(text)
    bad3.workshop.find((w: { kind: string }) => w.kind === 'weapon').goWeaponKey = 'NotAWeapon'
    expect(parseBackup(bad3).ok).toBe(false)
  })

  test('team conditions (region, requirement, stack key, no-stack, extra events, refresh trigger) survive a round trip', async () => {
    const a = await fresh()
    const contract = {
      text: 'Contract ≥ 2: Liyue members +30% DMG for 7s after skill or burst',
      scope: 'team' as const,
      appliesTo: { region: 'liyue' as const },
      effects: [{ stat: 'dmg_', value: 30 }],
      timing: {
        kind: 'triggered' as const,
        trigger: { event: 'skill' as const, alsoOn: ['burst' as const], by: 'wearer' as const },
        durationS: 7,
        cooldownS: 0,
        maxStacks: 1,
        refresh: 'reset' as const,
        refreshOn: { event: 'damage' as const, by: 'wearer' as const, move: 'skill' as const },
      },
      requires: { region: 'liyue' as const, atLeast: 2 },
      noStack: true,
    }
    await a.workshop.save({
      kind: 'artifactSet',
      name: 'Empyrean Sojourn',
      source: 'GI 7.4 beta',
      verified: false,
      notes: '',
      status: 'active',
      rarity: 5,
      bonuses: { 2: [], 4: [contract] },
    })
    await a.workshop.save({
      kind: 'weapon',
      name: 'Beta · catalyst',
      source: '',
      verified: false,
      notes: '',
      status: 'draft',
      weaponType: 'catalyst',
      rarity: 5,
      baseAtk: 608,
      substat: null,
      passiveName: '',
      passive: [{ ...contract, effects: [{ stat: 'dmg_', values: [30, 37.5, 45, 52.5, 60] }] }],
    })
    await a.workshop.save({
      kind: 'buff',
      name: 'Moonsign',
      source: '',
      verified: false,
      notes: '',
      status: 'active',
      scope: 'team',
      appliesTo: { region: 'nodkrai' },
      effects: [{ stat: 'atk_', value: 10 }],
      timing: { kind: 'permanent' },
      requires: { region: 'nodkrai', atLeast: 2 },
      stackKey: 'moonsign',
    })
    const text = JSON.stringify(await createBackup(a, { inventory }))
    const parsed = parseBackup(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const b = await fresh()
    await restoreBackup(b, parsed.backup)
    const items = await b.workshop.list()
    expect(items).toEqual(await a.workshop.list())
    expect(items.find((i) => i.kind === 'artifactSet')).toMatchObject({ bonuses: { 4: [contract] } })
    expect(items.find((i) => i.kind === 'buff')).toMatchObject({
      requires: { region: 'nodkrai', atLeast: 2 },
      stackKey: 'moonsign',
    })
  })

  test('beta kits, energy / All Elemental DMG effects, move lists and "whole team if from" survive a round trip', async () => {
    const a = await fresh()
    await a.workshop.save({
      kind: 'correction',
      name: 'Keqing fixes',
      source: 'GI 7.4 beta (v7.3.50)',
      verified: false,
      notes: '',
      status: 'active',
      character: 'Keqing',
      betaKit: true,
    })
    const cadence = {
      text: 'Adeptal Cadence',
      scope: 'character' as const,
      appliesTo: 'wearer' as const,
      widenIfWearerFrom: 'liyue' as const,
      effects: [{ stat: 'elemental_dmg_', values: [20, 27, 34, 41, 48] as [number, number, number, number, number] }],
      timing: {
        kind: 'triggered' as const,
        trigger: {
          event: 'damage' as const,
          by: 'any' as const,
          move: ['normal' as const, 'charged' as const, 'plunging' as const],
        },
        durationS: 4,
        cooldownS: 2,
        maxStacks: 1,
        refresh: 'reset' as const,
      },
      noStack: true,
    }
    const energy = {
      ...cadence,
      text: 'Energy',
      effects: [{ stat: 'energy', values: [2, 2, 2, 2, 2] as [number, number, number, number, number] }],
    }
    const { widenIfWearerFrom: _w, ...energyGroup } = energy
    await a.workshop.save({
      kind: 'weapon',
      name: "Pingmo's polearm",
      source: 'GI 7.4 beta',
      verified: false,
      notes: '',
      status: 'active',
      weaponType: 'polearm',
      rarity: 5,
      baseAtk: 674.33,
      substat: { key: 'critRate_', value: 22.05 },
      passiveName: 'Adeptal Melody / Adeptal Cadence',
      passive: [cadence, energyGroup],
    })
    const text = JSON.stringify(await createBackup(a, { inventory }))
    const parsed = parseBackup(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const b = await fresh()
    await restoreBackup(b, parsed.backup)
    const items = await b.workshop.list()
    expect(items).toEqual(await a.workshop.list())
    expect(items.find((i) => i.kind === 'correction')).toMatchObject({ character: 'Keqing', betaKit: true })
    expect(items.find((i) => i.kind === 'weapon')).toMatchObject({ passive: [cadence, energyGroup] })
    // a beta kit that is not a boolean is rejected
    const bad = JSON.parse(text)
    bad.workshop.find((w: { kind: string }) => w.kind === 'correction').betaKit = 'yes'
    expect(parseBackup(bad).ok).toBe(false)
  })

  test("a Workshop character's custom stats survive a round trip", async () => {
    const a = await fresh()
    const customStats = { hp: 5079, atk: 329, 'atk%': 0.4659, 'hydro%': 0.466, er: 0.2751, cr: 0.7465, cd: 1.2716 }
    await a.workshop.save({
      kind: 'character',
      name: 'Pingmo',
      source: 'Built into the simulation engine',
      verified: false,
      notes: '',
      status: 'active',
      engineCharacter: 'pingmo',
      base: { element: 'hydro', weapon: 'polearm', rarity: 5 },
      stats: { hp: 1, atk: 1, def: 1, ascensionStat: { key: 'critDMG_', value: 38.4 } },
      talents: { normal: [], charged: [], plunge: [], skill: [], burst: [] },
      passives: [],
      simulation: {
        frames: {},
        particles: { skill: 3, element: 'hydro' },
        burstCost: 55,
        skillCooldownS: 10,
        burstCooldownS: 15,
        setup: { level: 100, cons: 6, talents: [1, 10, 10], stats: 'custom', customStats },
      },
    })
    const parsed = parseBackup(JSON.parse(JSON.stringify(await createBackup(a, { inventory }))))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const b = await fresh()
    await restoreBackup(b, parsed.backup)
    const items = await b.workshop.list()
    expect(items).toEqual(await a.workshop.list())
    expect(items[0]).toMatchObject({ simulation: { setup: { stats: 'custom', customStats } } })
  })

  test("a script version's starting energy survives a round trip; other values are rejected", async () => {
    const a = await fresh()
    const { script } = await a.teams.create({ name: 'Keqing', members: ['Keqing', 'Bennett'] })
    await a.scripts.saveVersion(script.id, { rotation: 'keqing skill;', options: { startEnergy: 'empty' } })
    await a.scripts.saveVersion(script.id, { rotation: 'keqing burst;' })
    const text = JSON.stringify(await createBackup(a, { inventory }))
    const parsed = parseBackup(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const b = await fresh()
    await restoreBackup(b, parsed.backup)
    const restored = await b.scripts.get(script.id)
    expect(restored).toEqual(await a.scripts.get(script.id))
    expect(restored?.versions.map((v) => v.options.startEnergy)).toEqual([undefined, 'empty', 'empty'])
    expect(restored?.versions.map((v) => 'startEnergy' in v.options)).toEqual([false, true, true])
    // 'full' (the default, written out) is accepted; anything else is not
    const full = JSON.parse(text)
    full.scripts[0].versions[0].options.startEnergy = 'full'
    const okFull = parseBackup(full)
    expect(okFull.ok && okFull.backup.scripts[0]?.versions[0]?.options.startEnergy).toBe('full')
    const bad = JSON.parse(text)
    bad.scripts[0].versions[1].options.startEnergy = 0
    expect(parseBackup(bad).ok).toBe(false)
    const bad2 = JSON.parse(text)
    bad2.scripts[0].versions[1].options.startEnergy = 'half'
    expect(parseBackup(bad2).ok).toBe(false)
  })

  test('file name', () => {
    expect(backupFileName(new Date('2026-12-12T10:00:00Z'))).toBe('optimized-sim-2026-12-12.osim.json')
  })
})
