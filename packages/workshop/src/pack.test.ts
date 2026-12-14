// Planning a pack import (pack.ts): only new records are written — clashes come in as copies with references rewired,
// global effects arrive switched off, a second import writes nothing — plus notes, warnings, scopes and the summary.
import type {
  Build,
  CharacterCorrection,
  CustomBuff,
  CustomCharacter,
  CustomEnemy,
  OsimPack,
  Script,
  SetBonusEffect,
  Team,
  WorkshopItem,
} from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  newCorrection,
  newCustomCharacter,
  newEnemy,
  newPermanentBuff,
  type PackImportPlan,
  type PackImportState,
  packClosure,
  packReferences,
  planPackImport,
} from './index'
import { empyreanSojourn, pingmoCharacter, pingmoPolearm } from './testing'

const saved = <T extends WorkshopItem>(draft: object, id: string, patch: object = {}): T =>
  ({ ...draft, id, version: 1, createdAt: 10, updatedAt: 10, ...patch }) as T

/** The same value with every object's keys in reverse order (what zod's schema order does to a stored item). */
function reordered<T>(x: T): T {
  if (Array.isArray(x)) return x.map(reordered) as T
  if (typeof x !== 'object' || x === null) return x
  return Object.fromEntries(
    Object.entries(x)
      .reverse()
      .map(([k, v]) => [k, reordered(v)]),
  ) as T
}

const contract = saved<CustomBuff>({ ...newPermanentBuff(), name: 'Contract', scope: 'team' }, 'wsb_contract')
const c2 = saved<CustomBuff>({ ...newPermanentBuff(), name: 'Keqing C2' }, 'wsb_c2')
const keqingFix = saved<CharacterCorrection>(
  { ...newCorrection('Keqing'), betaKit: true, cons: { '2': { builtIn: false, buffIds: ['wsb_c2'] } } },
  'wsx_keqing',
)

const team = (patch: Partial<Team> = {}): Team => ({
  id: 'team_beta',
  name: 'Keqing Pingmo',
  members: ['Keqing', 'custom:wsc_pingmo', 'Bennett'],
  loadouts: {
    Keqing: { kind: 'saved', buildId: 'build_k' },
    'custom:wsc_pingmo': { kind: 'equipped' },
    Bennett: { kind: 'equipped' },
  },
  scriptId: 'script_beta',
  workshop: { buffIds: ['wsb_contract'], customCharacterIds: [] },
  setOverrides: {
    Keqing: {
      kind: '2+2',
      sets: [
        { kind: 'game', set: 'GladiatorsFinale' },
        { kind: 'beta', setId: 'wsa_empyrean' },
      ],
    },
  },
  weaponOverrides: { 'custom:wsc_pingmo': { weaponId: 'wsw_pingmo_polearm', refinement: 1 } },
  tags: ['beta'],
  createdAt: 100,
  updatedAt: 200,
  ...patch,
})
const script = (patch: Partial<Script> = {}): Script => ({
  id: 'script_beta',
  teamId: 'team_beta',
  versions: [
    { n: 1, rotation: 'keqing skill;', options: { iterations: 1000, swapDelay: 12 }, createdAt: 100 },
    {
      n: 2,
      rotation: 'keqing skill, burst;',
      options: { iterations: 1000, swapDelay: 12 },
      note: 'v2',
      createdAt: 150,
    },
  ],
  ...patch,
})
const build = (patch: Partial<Build> = {}): Build => ({
  id: 'build_k',
  characterKey: 'Keqing',
  name: 'Beta Keqing',
  weaponId: 'weapon_3',
  artifactIds: { flower: 'artifact_1', plume: null, sands: null, goblet: null, circlet: null },
  source: 'user',
  createdAt: 50,
  ...patch,
})
const beta = (): WorkshopItem[] => [pingmoCharacter(), keqingFix, empyreanSojourn(), pingmoPolearm(), contract, c2]
const packOf = (patch: Partial<OsimPack> = {}): OsimPack => ({
  format: 'osim-pack',
  version: 1,
  app: 'optimized-sim',
  createdAt: 1,
  name: 'GI 7.4 beta (v7.3.50)',
  workshop: beta(),
  teams: [team()],
  scripts: [script()],
  builds: [build()],
  ...patch,
})
const state = (patch: Partial<PackImportState> = {}): PackImportState => ({
  workshop: [],
  teams: [],
  scripts: [],
  builds: [],
  inventoryCharacters: new Set(['Keqing', 'Bennett']),
  ...patch,
})
function opts(scope?: 'all' | 'workshop') {
  let n = 0
  return { now: 5000, newId: (prefix: string) => `${prefix}_new${++n}`, ...(scope ? { scope } : {}) }
}
/** Someone else's team in the slot (the slot "already has teams"). */
const mine = team({ id: 'team_mine', name: 'Mine', members: ['Bennett'], scriptId: 'script_mine', loadouts: {} })

/** Every written record has an id the slot does not have: nothing that is here is overwritten. */
function expectAddsOnly(plan: PackImportPlan, current: PackImportState) {
  const taken = new Set([...current.workshop, ...current.teams, ...current.scripts, ...current.builds].map((r) => r.id))
  const w = plan.writes
  for (const r of [...w.workshop, ...w.teams, ...w.scripts, ...w.builds]) expect(taken.has(r.id)).toBe(false)
}
/** The slot after the plan's writes. */
const applied = (current: PackImportState, plan: PackImportPlan): PackImportState => ({
  ...current,
  workshop: [...current.workshop, ...plan.writes.workshop],
  teams: [...current.teams, ...plan.writes.teams],
  scripts: [...current.scripts, ...plan.writes.scripts],
  builds: [...current.builds, ...plan.writes.builds],
})
const rows = (plan: PackImportPlan) => new Map(plan.workshop.map((r) => [r.item.id, r]))

describe('Workshop items', () => {
  test('into an empty database everything is new and written as it is (history and status included)', () => {
    const withHistory = empyreanSojourn({
      version: 2,
      history: [{ version: 1, savedAt: 1, snapshot: { kind: 'artifactSet', name: 'Empyrean Sojourn' } }],
    })
    const pack = packOf({ workshop: [pingmoCharacter(), keqingFix, withHistory, pingmoPolearm(), contract, c2] })
    const plan = planPackImport(pack, state(), opts())
    expect(plan.scope).toBe('all')
    expect(plan.workshop.map((r) => r.change)).toEqual(['new', 'new', 'new', 'new', 'new', 'new'])
    expect(plan.writes.workshop).toEqual(pack.workshop)
    expect(plan.writes.workshop[2]?.history).toHaveLength(1)
    expect(plan.teams.map((r) => r.change)).toEqual(['new'])
    expect(plan.writes.teams).toEqual([team()])
    expect(plan.writes.scripts).toEqual([script()])
    expect(plan.writes.builds).toEqual([build()])
    expect(plan.summary).toEqual({
      new: 8,
      copied: 0,
      same: 0,
      kept: 0,
      warnings: 0,
      switchedOff: 0,
      skippedTeams: 0,
      records: 9,
    })
    expect(plan.workshop.every((r) => r.notes.length === 0 && r.warnings.length === 0 && !r.switchedOff)).toBe(true)
  })

  test('the same content in another key order, version, timestamps and status is the same: nothing is written', () => {
    const current = state({
      workshop: beta().map((i) => reordered({ ...i, version: 7, updatedAt: 999, status: 'off' as const })),
      teams: [reordered(team({ updatedAt: 9999 }))],
      scripts: [reordered(script())],
      builds: [reordered(build())],
    })
    const plan = planPackImport(packOf(), current, opts())
    expect([...plan.workshop, ...plan.teams, ...plan.builds].map((r) => r.change)).toEqual(Array(8).fill('same'))
    expect(plan.writes).toEqual({ workshop: [], teams: [], scripts: [], builds: [] })
    expect(plan.summary).toMatchObject({ same: 8, records: 0, warnings: 0 })
  })

  test('same id and kind, other content: a copy under a new id, "(imported)", version 1, no history; the one here stays', () => {
    const existing = empyreanSojourn({
      version: 4,
      createdAt: 2,
      updatedAt: 300,
      rarity: 4,
      history: [{ version: 3, savedAt: 200, snapshot: { kind: 'artifactSet', name: 'Empyrean Sojourn', rarity: 4 } }],
    })
    const fromPack = empyreanSojourn({
      history: [{ version: 1, savedAt: 1, snapshot: { kind: 'artifactSet', name: 'pack history' } }],
    })
    const current = state({ workshop: [existing] })
    const plan = planPackImport(packOf({ workshop: [fromPack] }), current, opts())
    const row = plan.workshop[0]
    expect(row?.change).toBe('copy')
    expect(row?.notes).toEqual([
      'This database has another version of it; the pack\'s is added as "Empyrean Sojourn (imported)".',
    ])
    const { history: _h, ...content } = fromPack
    expect(row?.written).toEqual({
      ...content,
      id: 'wsa_new1',
      name: 'Empyrean Sojourn (imported)',
      version: 1,
      createdAt: 5000,
      updatedAt: 5000,
    })
    expect(plan.writes.workshop).toEqual([row?.written])
    expectAddsOnly(plan, current)
    // the team's 2+2 pick points to the copy
    const t = plan.teams[0]
    expect(t?.written?.setOverrides?.Keqing).toEqual({
      kind: '2+2',
      sets: [
        { kind: 'game', set: 'GladiatorsFinale' },
        { kind: 'beta', setId: 'wsa_new1' },
      ],
    })
    expect(t?.notes).toContain('Uses "Empyrean Sojourn (imported)" for the pack\'s "Empyrean Sojourn".')
    expect(plan.summary).toMatchObject({ new: 2, copied: 1, records: 4 })
  })

  test('same id, other kind: a copy too; references inside the import point to it, the items here are untouched', () => {
    const enemy = saved<CustomEnemy>(newEnemy(), 'wsb_contract')
    const fixBuffTaken = saved<CustomEnemy>({ ...newEnemy(), name: 'Twins' }, 'wsb_c2')
    const current = state({ workshop: [enemy, fixBuffTaken] })
    const plan = planPackImport(packOf(), current, opts())
    const byId = rows(plan)
    expect(byId.get('wsb_contract')).toMatchObject({
      change: 'copy',
      written: { id: 'wsb_new1', name: 'Contract (imported)' },
    })
    expect(byId.get('wsb_contract')?.notes).toEqual([
      'This database has an enemy with the same id ("Abyss 12-3 twins"); this buff is added as "Contract (imported)".',
    ])
    expect(byId.get('wsb_c2')).toMatchObject({ change: 'copy', written: { id: 'wsb_new2', kind: 'buff' } })
    // the fix's C2 buff and the team's buff are the copies
    const fix = byId.get('wsx_keqing')
    expect(fix).toMatchObject({
      change: 'new',
      written: { id: 'wsx_keqing', cons: { '2': { buffIds: ['wsb_new2'] } } },
    })
    expect(fix?.notes).toEqual(['Uses "Keqing C2 (imported)" for the pack\'s "Keqing C2".'])
    expect(fix?.warnings).toEqual([])
    expect(plan.writes.teams[0]?.workshop.buffIds).toEqual(['wsb_new1'])
    expect(plan.teams[0]?.warnings).toEqual([])
    expectAddsOnly(plan, current)
    expect(plan.summary).toMatchObject({ new: 6, copied: 2, warnings: 0, records: 9 })
  })

  test('rewiring across items: a set and a team pointing at a copied character, a character whose passive buff is copied', () => {
    const group: SetBonusEffect = {
      text: 'Pingmo gets ATK',
      scope: 'character',
      appliesTo: { character: 'wsc_pingmo' } as unknown as SetBonusEffect['appliesTo'],
      effects: [{ stat: 'atk_', value: 18 }],
      timing: { kind: 'permanent' },
    }
    const pingmoSet = empyreanSojourn({ id: 'wsa_pingmo', name: 'Pingmo set', bonuses: { 2: [group], 4: [] } })
    const custom = saved<CustomCharacter>(
      { ...newCustomCharacter(), name: 'Custom Keqing', passives: [{ key: 'A1', text: '', buffId: 'wsb_c2' }] },
      'wsc_custom',
    )
    const current = state({
      workshop: [
        pingmoCharacter({ notes: 'my own Pingmo' }),
        saved<CustomBuff>({ ...newPermanentBuff(), name: 'Mine' }, 'wsb_c2'),
      ],
    })
    const pack = packOf({ workshop: [...beta(), pingmoSet, custom] })
    const plan = planPackImport(pack, current, opts())
    const byId = rows(plan)
    expect(byId.get('wsc_pingmo')).toMatchObject({
      change: 'copy',
      written: { id: 'wsc_new1', name: 'Pingmo (imported)' },
    })
    expect(byId.get('wsb_c2')).toMatchObject({ change: 'copy', written: { id: 'wsb_new2' } })
    expect(byId.get('wsa_pingmo')?.written).toMatchObject({
      bonuses: { 2: [{ appliesTo: { character: 'wsc_new1' } }] },
    })
    expect(byId.get('wsc_custom')?.written).toMatchObject({ passives: [{ key: 'A1', buffId: 'wsb_new2' }] })
    expect(byId.get('wsx_keqing')?.written).toMatchObject({ cons: { '2': { buffIds: ['wsb_new2'] } } })
    // the team: custom member, its loadout and weapon override keys
    const t = plan.writes.teams[0] as Team
    expect(t.members).toEqual(['Keqing', 'custom:wsc_new1', 'Bennett'])
    expect(Object.keys(t.loadouts)).toEqual(['Keqing', 'custom:wsc_new1', 'Bennett'])
    expect(t.weaponOverrides).toEqual({ 'custom:wsc_new1': { weaponId: 'wsw_pingmo_polearm', refinement: 1 } })
    expect(plan.teams[0]?.warnings).toEqual([])
    expectAddsOnly(plan, current)
  })

  test('an item here with the same content that uses items coming in as copies is copied too (the one here stays)', () => {
    const current = state({
      workshop: [keqingFix, saved<CustomBuff>({ ...newPermanentBuff(), name: 'Mine' }, 'wsb_c2')],
    })
    const plan = planPackImport(
      packOf({ workshop: [keqingFix, c2], teams: [], scripts: [], builds: [] }),
      current,
      opts(),
    )
    const fix = rows(plan).get('wsx_keqing')
    expect(fix).toMatchObject({ change: 'copy', written: { id: 'wsx_new1', cons: { '2': { buffIds: ['wsb_new2'] } } } })
    expect(fix?.notes[0]).toBe(
      'It uses items that come in as copies, so it is added as "Keqing fixes (imported)"; the one here is not changed.',
    )
    expectAddsOnly(plan, current)
  })

  test('items that point at each other are copied together, and found again by the next import', () => {
    const cyc = saved<CustomCharacter>(
      { ...newCustomCharacter(), name: 'Cyclic', passives: [{ key: 'A1', text: '', buffId: 'wsb_cyc' }] },
      'wsc_cyc',
    )
    const appliesTo = { character: 'wsc_cyc' } as unknown as CustomBuff['appliesTo']
    const cycBuff = saved<CustomBuff>({ ...newPermanentBuff(), name: 'Cyclic buff', appliesTo }, 'wsb_cyc')
    const current = state({ workshop: [cyc, { ...cycBuff, effects: [{ stat: 'atk_', value: 1 }] }] })
    const pack = packOf({ workshop: [cyc, cycBuff], teams: [], scripts: [], builds: [] })
    const plan = planPackImport(pack, current, opts())
    expect(plan.workshop.map((r) => [r.change, r.written?.id])).toEqual([
      ['copy', 'wsc_new1'],
      ['copy', 'wsb_new2'],
    ])
    expect(plan.writes.workshop[0]).toMatchObject({ passives: [{ buffId: 'wsb_new2' }] })
    expect(plan.writes.workshop[1]).toMatchObject({ appliesTo: { character: 'wsc_new1' } })
    const again = planPackImport(pack, applied(current, plan), opts())
    expect(again.workshop.map((r) => [r.change, r.notes])).toEqual([
      ['same', ['Already imported as "Cyclic (imported)".']],
      ['same', ['Already imported as "Cyclic buff (imported)".']],
    ])
    expect(again.summary.records).toBe(0)
  })

  test('another item of the same kind and name, the same engine character, a second fix for a character: notes', () => {
    const mineSet = empyreanSojourn({ id: 'wsa_mine', updatedAt: 50 })
    const mineFix = saved<CharacterCorrection>({ ...newCorrection('Keqing'), name: 'My Keqing fix' }, 'wsx_mine', {
      updatedAt: 9999,
    })
    const minePingmo = pingmoCharacter({ id: 'wsc_mine', name: 'My Pingmo' })
    const plan = planPackImport(packOf(), state({ workshop: [mineSet, mineFix, minePingmo] }), opts())
    const byId = rows(plan)
    expect(byId.get('wsa_empyrean')?.change).toBe('new')
    expect(byId.get('wsa_empyrean')?.notes).toEqual(['Another Empyrean Sojourn already exists; both are kept.'])
    expect(byId.get('wsc_pingmo')?.notes).toEqual([
      'Another Workshop character ("My Pingmo") is the same engine character (pingmo); both are kept, and each team uses one of them.',
    ])
    expect(byId.get('wsx_keqing')?.notes).toEqual([
      'Keqing already has another fix ("My Keqing fix"); when both are on, only the most recently saved one applies (now "My Keqing fix").',
    ])
  })

  test('items referring to something missing after the import are warned', () => {
    const pack = packOf({ workshop: [keqingFix], teams: [], scripts: [], builds: [] })
    const plan = planPackImport(pack, state(), opts())
    expect(plan.workshop[0]?.warnings).toEqual([
      'Refers to a Workshop item that is not in the pack or this database (wsb_c2).',
    ])
    // present in the database: fine
    expect(planPackImport(pack, state({ workshop: [c2] }), opts()).workshop[0]?.warnings).toEqual([])
  })
})

describe('a second import writes nothing', () => {
  test('copies, rewired items and teams of the first import are found again (renamed copy, switched-on status too)', () => {
    const enemy = saved<CustomEnemy>(newEnemy(), 'wsb_contract')
    const mineC2 = saved<CustomBuff>({ ...newPermanentBuff(), name: 'Mine' }, 'wsb_c2')
    const current = state({
      workshop: [enemy, mineC2, empyreanSojourn({ rarity: 4 })],
      teams: [mine],
      scripts: [script({ id: 'script_mine', teamId: 'team_mine' })],
    })
    const first = planPackImport(packOf(), current, opts())
    expect(first.summary).toMatchObject({ copied: 3, records: 9 })
    expectAddsOnly(first, current)
    // the user switches the imported fix on and renames nothing; a copy keeps "(imported)"
    const after = applied(current, first)
    after.workshop = after.workshop.map((i) =>
      i.id === 'wsx_keqing' ? { ...i, status: 'active' as const, updatedAt: 6000 } : i,
    )
    const again = planPackImport(packOf(), after, opts())
    expect(again.summary).toMatchObject({ new: 0, copied: 0, records: 0 })
    expect(again.writes).toEqual({ workshop: [], teams: [], scripts: [], builds: [] })
    expect(rows(again).get('wsb_contract')?.notes).toEqual(['Already imported as "Contract (imported)".'])
    expect(again.teams[0]?.change).toBe('same')
  })

  test('the same id written under a new script id is found again', () => {
    const current = state({ workshop: beta(), scripts: [script({ teamId: 'team_other' })], builds: [build()] })
    const first = planPackImport(packOf(), current, opts())
    expect(first.writes.teams[0]?.scriptId).toBe('script_new1')
    const again = planPackImport(packOf(), applied(current, first), opts())
    expect(again.summary.records).toBe(0)
  })
})

describe('items with a global effect arrive switched off', () => {
  const standInSet = empyreanSojourn({ goSetKey: 'GladiatorsFinale' })
  const standInWeapon = pingmoPolearm({ goWeaponKey: 'StaffOfHoma' })
  const draftFix = saved<CharacterCorrection>({ ...newCorrection('Bennett'), status: 'draft' }, 'wsx_bennett')
  const pack = () =>
    packOf({ workshop: [pingmoCharacter(), keqingFix, standInSet, standInWeapon, contract, c2, draftFix] })
  const switched = (plan: PackImportPlan) =>
    plan.workshop.filter((r) => r.switchedOff).map((r) => [r.item.id, r.written?.status])

  test('Workshop scope: always; the note says what it does when on; drafts and other items keep their status', () => {
    const plan = planPackImport(pack(), state(), opts('workshop'))
    expect(switched(plan)).toEqual([
      ['wsx_keqing', 'off'],
      ['wsa_empyrean', 'off'],
      ['wsw_pingmo_polearm', 'off'],
    ])
    const byId = rows(plan)
    expect(byId.get('wsx_keqing')?.notes).toEqual(['Arrives switched off: when on, it changes every team with Keqing.'])
    expect(byId.get('wsa_empyrean')?.notes).toEqual([
      "Arrives switched off: when on, it stands in for Gladiator's Finale everywhere.",
    ])
    expect(byId.get('wsw_pingmo_polearm')?.notes).toEqual([
      'Arrives switched off: when on, it stands in for Staff of Homa everywhere.',
    ])
    expect(byId.get('wsc_pingmo')?.written?.status).toBe('active')
    expect(byId.get('wsx_bennett')?.written?.status).toBe('draft')
    expect(plan.summary.switchedOff).toBe(3)
  })

  test('Settings scope: only when the database already has a team; the teams using them are told', () => {
    const empty = planPackImport(pack(), state(), opts())
    expect(switched(empty)).toEqual([])
    expect(empty.writes.workshop.map((i) => i.status)).toEqual(pack().workshop.map((i) => i.status))

    const withTeams = planPackImport(pack(), state({ teams: [mine] }), opts())
    expect(switched(withTeams).map(([id]) => id)).toEqual(['wsx_keqing', 'wsa_empyrean', 'wsw_pingmo_polearm'])
    expect(withTeams.summary.switchedOff).toBe(3)
    expect(withTeams.teams[0]?.notes).toEqual([
      'Uses "Empyrean Sojourn", which arrives switched off; switch it on in the Workshop for this team to use it.',
      'Uses "Pingmo\'s polearm", which arrives switched off; switch it on in the Workshop for this team to use it.',
      'Keqing\'s fix "Keqing fixes" arrives switched off; switch it on in the Workshop for this team to use it.',
    ])
  })

  test('a copy of a fix arrives switched off too', () => {
    const current = state({ workshop: [{ ...keqingFix, betaKit: false }], teams: [mine] })
    const plan = planPackImport(
      packOf({ workshop: [keqingFix, c2], teams: [], scripts: [], builds: [] }),
      current,
      opts(),
    )
    const fix = rows(plan).get('wsx_keqing')
    expect(fix).toMatchObject({ change: 'copy', switchedOff: true, written: { status: 'off', betaKit: true } })
    expect(fix?.notes).toEqual([
      'This database has another version of it; the pack\'s is added as "Keqing fixes (imported)".',
      'Arrives switched off: when on, it changes every team with Keqing.',
      'Keqing already has another fix ("Keqing fixes"); when both are on, only the most recently saved one applies (now "Keqing fixes (imported)").',
    ])
  })
})

describe('Workshop scope', () => {
  test('only the Workshop items: no teams, scripts or builds; the teams left out are counted', () => {
    const plan = planPackImport(packOf(), state(), opts('workshop'))
    expect(plan.scope).toBe('workshop')
    expect(plan.workshop).toHaveLength(6)
    expect(plan.teams).toEqual([])
    expect(plan.builds).toEqual([])
    expect(plan.writes.teams).toEqual([])
    expect(plan.writes.scripts).toEqual([])
    expect(plan.writes.builds).toEqual([])
    expect(plan.skippedTeams).toBe(1)
    expect(plan.summary).toMatchObject({ new: 6, skippedTeams: 1, switchedOff: 1, records: 6 })
  })
})

describe('teams', () => {
  test('a different team with the same id is added as a copy under new ids; the existing one is not touched', () => {
    const current = state({
      workshop: beta(),
      teams: [team({ tags: [] })],
      scripts: [script({ versions: [script().versions[0]!] })],
      builds: [build()],
    })
    const plan = planPackImport(packOf(), current, opts())
    const row = plan.teams[0]
    expect(row?.change).toBe('copy')
    expect(row?.written).toEqual({
      ...team(),
      id: 'team_new1',
      name: 'Keqing Pingmo (from pack)',
      scriptId: 'script_new2',
      createdAt: 5000,
      updatedAt: 5000,
    })
    expect(row?.notes).toEqual([
      'This database has a different version of this team; the pack\'s is added as "Keqing Pingmo (from pack)".',
    ])
    expect(plan.writes.teams.map((t) => t.id)).toEqual(['team_new1'])
    expect(plan.writes.scripts).toEqual([{ ...script(), id: 'script_new2', teamId: 'team_new1' }])
    expect(plan.summary).toMatchObject({ copied: 1, same: 7, records: 2 })
    expectAddsOnly(plan, current)

    // importing the same pack again (even with the copy renamed): no second copy
    const after = state({
      ...current,
      teams: [...current.teams, { ...plan.writes.teams[0]!, name: 'Renamed copy', updatedAt: 9000 }],
      scripts: [...current.scripts, ...plan.writes.scripts],
    })
    const again = planPackImport(packOf(), after, opts())
    expect(again.teams[0]).toMatchObject({ change: 'same', notes: ['Already imported as "Renamed copy".'] })
    expect(again.summary.records).toBe(0)
  })

  test("a new team whose script id is taken here (another team's or a leftover) gets a new script id", () => {
    for (const taken of [script({ teamId: 'team_other' }), script()]) {
      const current = state({ workshop: beta(), scripts: [taken] })
      const plan = planPackImport(packOf(), current, opts())
      expect(plan.teams[0]?.change).toBe('new')
      expect(plan.writes.teams[0]).toEqual({ ...team(), scriptId: 'script_new1' })
      expect(plan.writes.scripts).toEqual([{ ...script(), id: 'script_new1' }])
      expectAddsOnly(plan, current)
    }
  })

  test('warnings: characters not in the inventory, custom members, Workshop items and saved builds missing', () => {
    const t = team({
      members: ['Durin', 'custom:wsc_pingmo', 'Bennett'],
      loadouts: { Durin: { kind: 'saved', buildId: 'build_gone' } },
      workshop: { buffIds: ['wsb_gone'], customCharacterIds: [] },
      setOverrides: {},
      weaponOverrides: {},
    })
    const pack = packOf({ workshop: [], teams: [t], builds: [] })
    const plan = planPackImport(pack, state({ inventoryCharacters: new Set(['Bennett']) }), opts())
    expect(plan.teams[0]?.warnings).toEqual([
      "Durin is not in this database's inventory.",
      'Custom character wsc_pingmo is not in the pack or this database.',
      'Uses a Workshop item that is not in the pack or this database (wsb_gone).',
      "Durin's saved build is not in the pack or this database.",
    ])
    expect(plan.summary.warnings).toBe(4)
    // the custom character already in the database: no warning for it
    const here = planPackImport(
      pack,
      state({ workshop: [pingmoCharacter()], inventoryCharacters: new Set(['Bennett']) }),
      opts(),
    )
    expect(here.teams[0]?.warnings).not.toContain('Custom character wsc_pingmo is not in the pack or this database.')
  })
})

describe('builds', () => {
  test('new builds are written, an equal one is the same, a different one is kept and the team is told', () => {
    const second = build({ id: 'build_b', characterKey: 'Bennett', name: 'Bennett', weaponId: 'weapon_9' })
    second.artifactIds = { flower: 'artifact_7', plume: 'artifact_8', sands: null, goblet: null, circlet: null }
    const third = build({ id: 'build_c', name: 'Third' })
    const pack = packOf({ builds: [build(), second, third] })
    const current = state({
      workshop: beta(),
      builds: [build({ name: 'Other' })],
      inventoryItemIds: new Set(['weapon_3']),
    })
    const plan = planPackImport(pack, current, opts())
    expect(plan.builds.map((r) => r.change)).toEqual(['kept', 'new', 'new'])
    expect(plan.builds[0]?.notes).toEqual(['This database has a different build with the same id; that one is kept.'])
    // the kept build is the one here: the pack's GO ids do not matter
    expect(plan.builds[0]?.warnings).toEqual([])
    expect(plan.builds[1]?.warnings).toEqual(["Its weapon and 2 artifacts are not in this database's inventory."])
    expect(plan.builds[2]?.warnings).toEqual(["1 artifact is not in this database's inventory."])
    expect(plan.writes.builds).toEqual([second, third])
    expect(plan.teams[0]?.warnings).toEqual([
      'Keqing\'s saved build "Beta Keqing" differs from the build with the same id here; the one here is used.',
    ])
    expect(plan.summary).toMatchObject({ kept: 1, new: 3, warnings: 3 })
    expectAddsOnly(plan, current)
    const same = planPackImport(packOf(), state({ builds: [reordered(build())] }), opts())
    expect(same.builds[0]?.change).toBe('same')
  })
})

describe('references (re-exported from @osim/core) with the GI 7.4 beta fixtures', () => {
  test('a team with Pingmo, a 2+2 Empyrean Sojourn and the polearm pulls in the Keqing fix and its C2 buff', () => {
    expect(packReferences(team())).toEqual(['wsb_contract', 'wsc_pingmo', 'wsa_empyrean', 'wsw_pingmo_polearm'])
    const ids = packClosure([], [team()], [...beta(), saved<CustomBuff>(newPermanentBuff(), 'wsb_unused')])
    expect([...ids].sort()).toEqual(
      ['wsb_c2', 'wsb_contract', 'wsc_pingmo', 'wsa_empyrean', 'wsw_pingmo_polearm', 'wsx_keqing'].sort(),
    )
  })
})
