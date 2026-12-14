import 'fake-indexeddb/auto'
import type { CustomCharacter, OsimPack } from '@osim/core'
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createPack, packFileName, packImportState, packSlug, parsePack, parsePackText, writePackImport } from './pack'
import type { WorkshopDraft } from './repos/workshop'
import { configureAppDb } from './settings'
import { openSlotStorage, type SlotStorage } from './slotStorage'

let n = 0
const opened: SlotStorage[] = []
async function fresh(): Promise<SlotStorage> {
  const s = await openSlotStorage(1, { dbName: `test-pack-${n++}-${Date.now()}` })
  opened.push(s)
  return s
}
beforeEach(() => configureAppDb(`test-pack-app-${n++}-${Date.now()}`))
afterEach(async () => {
  for (const s of opened.splice(0)) await s.close()
})
afterAll(() => configureAppDb(undefined))

const meta = { source: 'GI 7.4 beta (v7.3.50)', verified: false, notes: '', status: 'active' as const }

/** A slot with beta content: Pingmo, Empyrean Sojourn, a polearm, a Keqing fix, buffs and two teams. */
async function seed(s: SlotStorage) {
  const c2 = await s.workshop.save({
    ...meta,
    kind: 'buff',
    name: 'Keqing C2 (beta)',
    scope: 'character',
    appliesTo: { character: 'Keqing' },
    effects: [{ stat: 'electro_dmg_', value: 15 }],
    timing: { kind: 'permanent' },
  })
  const teamBuff = await s.workshop.save({
    ...meta,
    kind: 'buff',
    name: 'Contract',
    scope: 'team',
    appliesTo: 'all',
    effects: [{ stat: 'dmg_', value: 10 }],
    timing: { kind: 'permanent' },
  })
  const unused = await s.workshop.save({
    ...meta,
    kind: 'enemy',
    name: 'Unused enemy',
    level: 100,
    hp: 'infinite',
    targets: [{ x: 0, y: 0, radius: 1 }],
    resist: { pyro: 0.1 },
    freezeResist: 0,
    endWhenDead: false,
  } as WorkshopDraft)
  const pingmo = await s.workshop.save({
    ...meta,
    kind: 'character',
    name: 'Pingmo',
    engineCharacter: 'pingmo',
    base: { element: 'hydro', weapon: 'polearm', rarity: 5 },
    stats: { hp: 1, atk: 1, def: 1, ascensionStat: { key: 'critRate_', value: 19.2 } },
    talents: { normal: [], charged: [], plunge: [], skill: [], burst: [] },
    passives: [],
    simulation: {
      frames: {},
      particles: { skill: 3, element: 'hydro' },
      burstCost: 60,
      skillCooldownS: 10,
      burstCooldownS: 15,
    },
  })
  const set = await s.workshop.save({
    ...meta,
    kind: 'artifactSet',
    name: 'Empyrean Sojourn',
    rarity: 5,
    bonuses: {
      2: [
        {
          text: 'ER +20%',
          scope: 'character',
          appliesTo: 'wearer',
          effects: [{ stat: 'enerRech_', value: 20 }],
          timing: { kind: 'permanent' },
        },
      ],
      4: [],
    },
  })
  const polearm = await s.workshop.save({
    ...meta,
    kind: 'weapon',
    name: "Pingmo's polearm",
    weaponType: 'polearm',
    rarity: 5,
    baseAtk: 674.33,
    substat: { key: 'critRate_', value: 22.05 },
    passiveName: 'Adeptal Melody',
    passive: [],
  })
  const fix = await s.workshop.save({
    ...meta,
    kind: 'correction',
    name: 'Keqing fixes',
    character: 'Keqing',
    betaKit: true,
    cons: { '2': { builtIn: false, buffIds: [c2.id] } },
    history: [{ version: 1, savedAt: 5, snapshot: { kind: 'correction', name: 'Keqing fixes', character: 'Keqing' } }],
  })
  const build = await s.builds.save({
    characterKey: 'Keqing',
    name: 'Beta Keqing',
    weaponId: 'weapon_3',
    artifactIds: { flower: 'artifact_1', plume: null, sands: null, goblet: null, circlet: null },
    source: 'user',
  })
  const other = await s.builds.save({
    characterKey: 'Bennett',
    name: 'Not used',
    weaponId: 'weapon_4',
    artifactIds: { flower: null, plume: null, sands: null, goblet: null, circlet: null },
    source: 'user',
  })
  const { team, script } = await s.teams.create({
    name: 'Keqing Pingmo',
    members: ['Keqing', `custom:${pingmo.id}`, 'Bennett'],
    workshop: { buffIds: [teamBuff.id], customCharacterIds: [] },
    loadouts: { Keqing: { kind: 'saved', buildId: build.id } },
    setOverrides: {
      Keqing: {
        kind: '2+2',
        sets: [
          { kind: 'game', set: 'GladiatorsFinale' },
          { kind: 'beta', setId: set.id },
        ],
      },
    },
    weaponOverrides: { [`custom:${pingmo.id}`]: { weaponId: polearm.id, refinement: 1 as const } },
    rotation: 'keqing skill;',
  })
  await s.scripts.saveVersion(script.id, { rotation: 'keqing skill, burst;', note: 'v2' })
  await s.scripts.saveVersion(script.id, { rotation: 'keqing skill, burst, attack:3;' })
  const second = await s.teams.create({ name: 'Another team', members: ['Bennett'] })
  return { c2, teamBuff, unused, pingmo, set, polearm, fix, build, other, team, script, second }
}

describe('createPack', () => {
  test('a team brings its script (all versions), its saved builds and every Workshop item it uses', async () => {
    const s = await fresh()
    const x = await seed(s)
    const pack = await createPack(s, {
      name: '  GI 7.4 beta (v7.3.50) ',
      note: ' ',
      workshopIds: [],
      teamIds: [x.team.id],
    })
    expect(pack).toMatchObject({ format: 'osim-pack', version: 1, app: 'optimized-sim', name: 'GI 7.4 beta (v7.3.50)' })
    expect('note' in pack).toBe(false)
    // kind order of the Workshop list, then name; the Keqing fix (global) and its C2 buff come along
    expect(pack.workshop.map((i) => i.name)).toEqual([
      'Pingmo',
      'Keqing fixes',
      'Empyrean Sojourn',
      "Pingmo's polearm",
      'Contract',
      'Keqing C2 (beta)',
    ])
    expect(pack.teams.map((t) => t.id)).toEqual([x.team.id])
    expect(pack.scripts).toHaveLength(1)
    expect(pack.scripts[0]?.versions.map((v) => v.rotation)).toEqual([
      'keqing skill;',
      'keqing skill, burst;',
      'keqing skill, burst, attack:3;',
    ])
    expect(pack.builds.map((b) => b.id)).toEqual([x.build.id])
    expect(pack.workshop.find((i) => i.id === x.fix.id)?.history).toHaveLength(1)
  })

  test('chosen items alone; history stripped on request; a note is kept; unknown ids are skipped', async () => {
    const s = await fresh()
    const x = await seed(s)
    const pack = await createPack(s, {
      name: '',
      note: 'For the 7.4 beta',
      workshopIds: [x.unused.id, x.fix.id, 'wsb_gone'],
      teamIds: ['team_gone'],
      includeHistory: false,
    })
    expect(pack.name).toBe('optimized-sim pack')
    expect(pack.note).toBe('For the 7.4 beta')
    expect(pack.workshop.map((i) => i.id).sort()).toEqual([x.c2.id, x.fix.id, x.unused.id].sort())
    expect(pack.workshop.every((i) => !('history' in i))).toBe(true)
    expect(pack.teams).toEqual([])
    expect(pack.scripts).toEqual([])
    expect(pack.builds).toEqual([])
  })
})

describe('parsePack', () => {
  test('accepts a pack after a JSON round trip; drops unknown keys', async () => {
    const s = await fresh()
    const x = await seed(s)
    const pack = await createPack(s, { name: 'Beta', workshopIds: [], teamIds: [x.team.id, x.second.team.id] })
    const raw = JSON.parse(JSON.stringify(pack))
    raw.teams[0].evil = '<img src=x onerror=alert(1)>'
    raw.extra = 1
    const parsed = parsePack(raw)
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    expect(parsed.pack.teams).toHaveLength(2)
    expect('evil' in parsed.pack.teams[0]!).toBe(false)
    expect('extra' in parsed.pack).toBe(false)
    expect(parsed.pack.workshop).toEqual(pack.workshop)
    expect(parsed.pack.scripts).toEqual(pack.scripts)
    expect(parsePackText(JSON.stringify(pack)).ok).toBe(true)
  })

  test("keeps a Workshop character's custom stats", async () => {
    const s = await fresh()
    const x = await seed(s)
    const customStats = { hp: 5079, atk: 329, 'atk%': 0.565, er: 0.388, cr: 0.416, cd: 1.664 }
    const pingmo = x.pingmo as CustomCharacter
    await s.workshop.save({
      ...pingmo,
      simulation: { ...pingmo.simulation, setup: { stats: 'custom', customStats } },
    } as WorkshopDraft)
    const pack = await createPack(s, { name: 'Beta', workshopIds: [x.pingmo.id], teamIds: [] })
    const parsed = parsePack(JSON.parse(JSON.stringify(pack)))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    expect(parsed.pack.workshop.find((i) => i.id === x.pingmo.id)).toMatchObject({
      simulation: { setup: { stats: 'custom', customStats } },
    })
  })

  test('refuses other files, newer versions, broken records and teams / scripts that do not match', async () => {
    expect(parsePack([1])).toEqual({ ok: false, errors: ['Not a JSON object'] })
    expect(parsePack({ format: 'osim-backup', version: 1 })).toMatchObject({ ok: false })
    expect(parsePack({ format: 'osim-pack', version: 2 })).toEqual({
      ok: false,
      errors: ['Pack version 2 is newer than this app supports (1)'],
    })
    expect(parsePackText('not json')).toEqual({ ok: false, errors: ['The file is not valid JSON'] })

    const s = await fresh()
    const x = await seed(s)
    const text = JSON.stringify(await createPack(s, { name: 'Beta', workshopIds: [], teamIds: [x.team.id] }))
    const fails = (mutate: (p: OsimPack & Record<string, unknown>) => void): string[] => {
      const raw = JSON.parse(text)
      mutate(raw)
      const res = parsePack(raw)
      if (res.ok) throw new Error('expected the pack to be refused')
      return res.errors
    }
    expect(fails((p) => Object.assign(p.teams[0]!, { members: 'not an array' }))[0]).toContain('teams.0.members')
    expect(fails((p) => Object.assign(p.workshop[0]!, { kind: 'spell' })).length).toBeGreaterThan(0)
    expect(fails((p) => Object.assign(p.scripts[0]!, { teamId: 'team_other' }))).toEqual([
      `The script of team "Keqing Pingmo" belongs to another team`,
      `Script ${x.script.id} does not belong to a team in the pack`,
    ])
    expect(fails((p) => p.scripts.splice(0))).toEqual(['Team "Keqing Pingmo" has no script in the pack'])
    expect(fails((p) => p.workshop.push(p.workshop[0]!))).toEqual([
      `The pack has two Workshop items with the id ${x.pingmo.id}`,
    ])
    expect(fails((p) => Object.assign(p.teams[0]!, { members: ['Keqing', 'Keqing'] }))).toEqual([
      'Team "Keqing Pingmo" has the same member twice',
    ])
  })
})

describe('packFileName', () => {
  test('slug of the name and the date', () => {
    const d = new Date('2026-12-14T10:00:00Z')
    expect(packFileName('GI 7.4 beta (v7.3.50)', d)).toBe('gi-7-4-beta-v7-3-50-2026-12-14.osim-pack.json')
    expect(packFileName('', d)).toBe('optimized-sim-pack-2026-12-14.osim-pack.json')
    expect(packFileName('  ✨ !! ', d)).toBe('optimized-sim-pack-2026-12-14.osim-pack.json')
    expect(packSlug('Naïve café -- Empyrean  Sojourn')).toBe('naive-cafe-empyrean-sojourn')
    const long = packSlug(`${'a'.repeat(59)} bcd`)
    expect(long).toBe('a'.repeat(59))
    expect(packSlug('x'.repeat(100))).toHaveLength(60)
  })
})

describe('writePackImport', () => {
  test('puts the records and never deletes: unrelated rows, runs and the rest survive', async () => {
    const a = await fresh()
    const x = await seed(a)
    const pack = await createPack(a, { name: 'Beta', workshopIds: [], teamIds: [x.team.id] })

    const b = await fresh()
    const mine = await b.teams.create({ name: 'Mine', members: ['Furina'] })
    const myItem = await b.workshop.save({
      ...meta,
      kind: 'buff',
      name: 'Mine',
      scope: 'team',
      appliesTo: 'all',
      effects: [],
      timing: { kind: 'permanent' },
    })
    const myBuild = await b.builds.save({
      characterKey: 'Furina',
      name: 'HP',
      weaponId: 'weapon_9',
      artifactIds: { flower: null, plume: null, sands: null, goblet: null, circlet: null },
      source: 'optimizer',
    })
    await b.runs.save(
      {
        run: {
          teamId: mine.team.id,
          scriptVersion: 1,
          fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e' },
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

    await writePackImport(b, { workshop: pack.workshop, teams: pack.teams, scripts: pack.scripts, builds: pack.builds })
    const state = await packImportState(b)
    expect(state.workshop.map((i) => i.id).sort()).toEqual([myItem.id, ...pack.workshop.map((i) => i.id)].sort())
    expect(state.teams.map((t) => t.id).sort()).toEqual([mine.team.id, x.team.id].sort())
    expect(state.scripts.map((s) => s.id).sort()).toEqual([mine.script.id, x.script.id].sort())
    expect(state.builds.map((bd) => bd.id).sort()).toEqual([myBuild.id, x.build.id].sort())
    expect(await b.teams.get(x.team.id)).toEqual(await a.teams.get(x.team.id))
    expect(await b.db.runs.count()).toBe(1)
    expect(await b.db.run_results.count()).toBe(1)

    // nothing to write: nothing changes
    await writePackImport(b, { workshop: [], teams: [], scripts: [], builds: [] })
    expect((await packImportState(b)).teams).toHaveLength(2)
  })

  test('only adds: a record whose id is already here fails the whole import and nothing is written', async () => {
    const a = await fresh()
    const x = await seed(a)
    const before = await packImportState(a)
    const fresher = { ...x.c2, id: 'wsb_brand_new', name: 'New' }
    const changedFix = { ...x.fix, name: 'Overwritten?' }
    await expect(
      writePackImport(a, { workshop: [fresher, changedFix], teams: [], scripts: [], builds: [] }),
    ).rejects.toThrow()
    expect(await packImportState(a)).toEqual(before)
    await expect(
      writePackImport(a, { workshop: [], teams: [{ ...x.team, name: 'Overwritten?' }], scripts: [], builds: [] }),
    ).rejects.toThrow()
    expect(await packImportState(a)).toEqual(before)
  })
})
