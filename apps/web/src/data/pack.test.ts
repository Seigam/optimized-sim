// Packs end to end: createPack → JSON → parsePack → planPackImport → writePackImport between two slots, the app's
// pack mutations (createPackFile / readPackFile / importPack) on the open slot, and someone else's pack imported into
// a slot with the user's own content (nothing that is there changes, in both scopes).
import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { newId, type OsimPack, type WorkshopItem } from '@osim/core'
import { getInventory } from '@osim/inventory'
import {
  createPack,
  getStorage,
  openSlotStorage,
  packImportState,
  parsePack,
  type SlotStorage,
  type WorkshopDraft,
  writePackImport,
} from '@osim/storage'
import {
  activeCorrection,
  newArtifactSet,
  newCorrection,
  newEnemy,
  newPermanentBuff,
  planPackImport,
  withHistory,
} from '@osim/workshop'
import { empyreanSojourn, pingmoCharacter, pingmoPolearm } from '@osim/workshop/testing'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { bootstrapData } from './bootstrap'
import {
  createPackFile,
  createTeam,
  deleteTeam,
  importPack,
  readPackFile,
  saveBuild,
  saveScriptVersion,
  saveWorkshopItem,
} from './mutations'

const draftOf = (item: WorkshopItem): WorkshopDraft => {
  const { version: _v, createdAt: _c, updatedAt: _u, ...rest } = item
  return rest as WorkshopDraft
}

/** Saves an item the way the app does (history on every save). */
async function save(s: SlotStorage, draft: WorkshopDraft): Promise<WorkshopItem> {
  const existing = draft.id ? await s.workshop.get(draft.id) : undefined
  return s.workshop.save(withHistory(draft, existing))
}

/** The user's beta content: Pingmo, a Keqing fix with its beta kit, Empyrean Sojourn, the polearm, buffs, a team. */
async function seedBeta(s: SlotStorage) {
  const c2 = await save(s, { ...newPermanentBuff(), name: 'Keqing C2 (beta)' })
  const contract = await save(s, { ...newPermanentBuff(), name: 'Contract', scope: 'team' })
  await save(s, { ...newPermanentBuff(), name: 'Not in the pack' })
  const pingmo = await save(s, draftOf(pingmoCharacter()))
  const set = await save(s, draftOf(empyreanSojourn()))
  await save(s, { ...draftOf(set), notes: 'second version' })
  const polearm = await save(s, draftOf(pingmoPolearm()))
  const fix = await save(s, {
    ...newCorrection('Keqing'),
    betaKit: true,
    cons: { '2': { builtIn: false, buffIds: [c2.id] } },
  })
  const build = await s.builds.save({
    characterKey: 'Keqing',
    name: 'Beta Keqing',
    weaponId: 'weapon_3',
    artifactIds: { flower: 'artifact_1', plume: null, sands: null, goblet: null, circlet: null },
    source: 'user',
  })
  const { team, script } = await s.teams.create({
    name: 'Keqing Pingmo',
    members: ['Keqing', `custom:${pingmo.id}`, 'Bennett'],
    workshop: { buffIds: [contract.id], customCharacterIds: [] },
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
  for (let i = 2; i <= 6; i++) await s.scripts.saveVersion(script.id, { rotation: `keqing skill, burst; # v${i}` })
  return { team, script, fix, set, build }
}

describe('round trip between two slots', () => {
  const opened: SlotStorage[] = []
  let n = 0
  const fresh = async () => {
    const s = await openSlotStorage(2, { dbName: `test-pack-roundtrip-${n++}-${Date.now()}` })
    opened.push(s)
    return s
  }
  afterEach(async () => {
    for (const s of opened.splice(0)) await s.close()
  })
  const inventory = { inventoryCharacters: new Set(['Keqing', 'Bennett']) }

  test('into an empty slot everything is new; after writing, the slot has the same records and a second plan is all same', async () => {
    const a = await fresh()
    const x = await seedBeta(a)
    const pack = await createPack(a, { name: 'GI 7.4 beta (v7.3.50)', workshopIds: [], teamIds: [x.team.id] })
    expect(pack.workshop).toHaveLength(6) // not the unused buff
    const parsed = parsePack(JSON.parse(JSON.stringify(pack)))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))

    const b = await fresh()
    const plan = planPackImport(
      parsed.pack,
      { ...(await packImportState(b)), ...inventory },
      { now: Date.now(), newId },
    )
    expect([...plan.workshop, ...plan.teams, ...plan.builds].every((r) => r.change === 'new')).toBe(true)
    expect(plan.summary).toMatchObject({ new: 8, warnings: 0, records: 9 })
    await writePackImport(b, plan.writes)

    const sortById = <T extends { id: string }>(list: T[]) => [...list].sort((p, q) => (p.id < q.id ? -1 : 1))
    const ids = new Set(pack.workshop.map((i) => i.id))
    expect(sortById(await b.db.workshop.toArray())).toEqual(
      sortById((await a.db.workshop.toArray()).filter((i) => ids.has(i.id))),
    )
    expect(await b.db.teams.toArray()).toEqual([await a.teams.get(x.team.id)])
    expect(await b.db.scripts.toArray()).toEqual([await a.scripts.get(x.script.id)])
    expect((await b.scripts.get(x.script.id))?.versions).toHaveLength(6)
    expect((await b.workshop.get(x.set.id))?.history).toHaveLength(1)
    expect(await b.db.builds.toArray()).toEqual([x.build])

    const again = planPackImport(
      parsed.pack,
      { ...(await packImportState(b)), ...inventory },
      { now: Date.now(), newId },
    )
    expect([...again.workshop, ...again.teams, ...again.builds].every((r) => r.change === 'same')).toBe(true)
    expect(again.summary.records).toBe(0)
    // and back into the slot it was made from: the same
    const home = planPackImport(
      parsed.pack,
      { ...(await packImportState(a)), ...inventory },
      { now: Date.now(), newId },
    )
    expect(home.summary).toMatchObject({ same: 8, records: 0 })
  })

  // the maintainer's local pack (personal data, git-ignored): skipped in a fresh clone
  const betaPack = resolve(__dirname, '../../../../docs/beta/gi-7-4-beta-v7-3-50-2026-12-14.osim-pack.json')
  test.skipIf(!existsSync(betaPack))('the saved beta pack (docs/beta) still parses and imports into an empty slot', async () => {
    const text = readFileSync(betaPack, 'utf8')
    const parsed = parsePack(JSON.parse(text))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    const kinds = parsed.pack.workshop.map((i) => i.kind)
    expect(kinds).toEqual(expect.arrayContaining(['character', 'correction', 'artifactSet', 'weapon']))
    expect(parsed.pack.workshop.find((i) => i.kind === 'character')).toMatchObject({ engineCharacter: 'pingmo' })
    expect(parsed.pack.workshop.find((i) => i.kind === 'correction')).toMatchObject({ character: 'Keqing', betaKit: true })

    const b = await fresh()
    const members = new Set(parsed.pack.teams.flatMap((t) => t.members).filter((m) => !m.startsWith('custom:')))
    const plan = planPackImport(
      parsed.pack,
      { ...(await packImportState(b)), inventoryCharacters: members },
      { now: Date.now(), newId },
    )
    expect(plan.summary).toMatchObject({ copied: 0, warnings: 0, switchedOff: 0 })
    expect(plan.summary.new).toBe(parsed.pack.workshop.length + parsed.pack.teams.length + parsed.pack.builds.length)
    await writePackImport(b, plan.writes)
    expect(await b.db.workshop.count()).toBe(parsed.pack.workshop.length)
    expect(await b.db.teams.count()).toBe(parsed.pack.teams.length)
    for (const s of parsed.pack.scripts) expect((await b.scripts.get(s.id))?.versions).toHaveLength(s.versions.length)
    const again = planPackImport(
      parsed.pack,
      { ...(await packImportState(b)), inventoryCharacters: members },
      { now: Date.now(), newId },
    )
    expect(again.summary.records).toBe(0)
  })

  // the clean Workshop-only beta pack (Pingmo, Keqing beta kit fix, Empyrean Sojourn, Pingmo's polearm), also local
  const workshopPack = resolve(
    __dirname,
    '../../../../docs/beta/gi-7-4-beta-v7-3-50-workshop-2026-12-14.osim-pack.json',
  )
  test.skipIf(!existsSync(workshopPack) || !existsSync(betaPack))(
    'the clean beta Workshop pack imports into an empty slot and matches the full beta pack',
    async () => {
      const parsed = parsePack(JSON.parse(readFileSync(workshopPack, 'utf8')))
      if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
      expect(parsed.pack.teams).toEqual([])
      expect(parsed.pack.workshop.map((i) => i.kind)).toEqual(['character', 'correction', 'artifactSet', 'weapon'])
      expect(parsed.pack.workshop.every((i) => !i.history)).toBe(true)

      // into an empty slot through the Workshop import: four new items, the fix switched off
      const b = await fresh()
      const plan = planPackImport(
        parsed.pack,
        { ...(await packImportState(b)), inventoryCharacters: new Set() },
        { now: Date.now(), newId, scope: 'workshop' },
      )
      expect(plan.summary).toMatchObject({ new: 4, copied: 0, warnings: 0, switchedOff: 1, records: 4 })
      await writePackImport(b, plan.writes)
      expect((await b.db.workshop.toArray()).find((i) => i.kind === 'correction')).toMatchObject({
        character: 'Keqing',
        betaKit: true,
        status: 'off',
      })

      // the same items as in the full beta pack (what this database has): nothing to import
      const full = parsePack(JSON.parse(readFileSync(betaPack, 'utf8')))
      if (!full.ok) throw new Error(full.errors.join('\n'))
      const here = planPackImport(
        parsed.pack,
        { workshop: full.pack.workshop, teams: [], scripts: [], builds: [], inventoryCharacters: new Set() },
        { now: Date.now(), newId, scope: 'workshop' },
      )
      expect(here.summary).toMatchObject({ same: 4, records: 0 })
    },
  )
})

describe('app mutations on the open slot', () => {
  beforeAll(async () => {
    await bootstrapData()
    getInventory().addCharacter('Keqing')
  })

  test('createPackFile → readPackFile plans against the slot → importPack only adds records', async () => {
    const s = getStorage()
    const c2 = await saveWorkshopItem({ ...newPermanentBuff(), name: 'Keqing C2 (beta)' })
    const fix = await saveWorkshopItem({
      ...newCorrection('Keqing'),
      betaKit: true,
      cons: { '2': { builtIn: false, buffIds: [c2.id] } },
    })
    const build = await saveBuild({
      characterKey: 'Keqing',
      name: 'Beta Keqing',
      weaponId: '',
      artifactIds: { flower: null, plume: null, sands: null, goblet: null, circlet: null },
      source: 'user',
    })
    const { team, script } = await createTeam({
      name: 'Beta Keqing',
      members: ['Keqing'],
      loadouts: { Keqing: { kind: 'saved', buildId: build.id } },
    })
    await saveScriptVersion(script.id, { rotation: 'keqing skill, burst;' })
    const keep = await createTeam({ name: 'Not in the pack', members: ['Keqing'] })

    const file = await createPackFile({ name: 'GI 7.4 beta (v7.3.50)', workshopIds: [], teamIds: [team.id] })
    expect(file.fileName).toMatch(/^gi-7-4-beta-v7-3-50-\d{4}-\d{2}-\d{2}\.osim-pack\.json$/)
    expect(file).toMatchObject({ workshop: 2, teams: 1 })

    const same = await readPackFile(file.text)
    if (!same.ok) throw new Error(same.errors.join('\n'))
    expect(same.plan.summary).toMatchObject({ same: 4, records: 0, warnings: 0 })

    // the team is deleted and the fix changed here: the import brings the team back and adds the pack's fix as a
    // copy (switched off: this slot has a team); the fix here is not touched
    await deleteTeam(team.id)
    const mineFix = await saveWorkshopItem({ ...draftOf(fix), betaKit: false } as WorkshopDraft)
    const read = await readPackFile(file.text)
    if (!read.ok) throw new Error(read.errors.join('\n'))
    expect(read.plan.teams[0]?.change).toBe('new')
    expect(read.plan.workshop.find((r) => r.item.id === fix.id)).toMatchObject({ change: 'copy', switchedOff: true })
    const summary = await importPack(read.pack)
    expect(summary).toMatchObject({ new: 1, copied: 1, same: 2, switchedOff: 1, records: 3 })

    expect(await s.teams.get(team.id)).toMatchObject({ id: team.id, name: 'Beta Keqing' })
    expect((await s.scripts.get(script.id))?.versions).toHaveLength(2)
    expect(await s.teams.get(keep.team.id)).toBeDefined()
    expect(await s.workshop.get(fix.id)).toEqual(mineFix)
    const copies = (await s.workshop.byKind('correction')).filter((i) => i.name === 'Keqing fixes (imported)')
    expect(copies).toHaveLength(1)
    expect(copies[0]).toMatchObject({ betaKit: true, status: 'off', version: 1, cons: { '2': { buffIds: [c2.id] } } })

    // again: nothing to write
    expect(await importPack(read.pack)).toMatchObject({ records: 0 })
    expect(await importPack(read.pack, 'workshop')).toMatchObject({ records: 0, skippedTeams: 1 })

    expect(await readPackFile('not json')).toEqual({ ok: false, errors: ['The file is not valid JSON'] })
  })
})

describe("someone else's pack never changes what is here", () => {
  const opened: SlotStorage[] = []
  let n = 0
  const fresh = async () => {
    const s = await openSlotStorage(3, { dbName: `test-pack-others-${n++}-${Date.now()}` })
    opened.push(s)
    return s
  }
  afterEach(async () => {
    for (const s of opened.splice(0)) await s.close()
  })
  const inventory = { inventoryCharacters: new Set(['Keqing', 'Bennett']) }

  /** Every record of the tables a pack import may write to (and runs, which it must not touch). */
  async function records(s: SlotStorage) {
    const [workshop, teams, scripts, builds, runs] = await Promise.all([
      s.db.workshop.toArray(),
      s.db.teams.toArray(),
      s.db.scripts.toArray(),
      s.db.builds.toArray(),
      s.db.runs.toArray(),
    ])
    return { workshop, teams, scripts, builds, runs }
  }
  /** Each record of `before` is still there, deep-equal. */
  function expectUnchanged(before: Awaited<ReturnType<typeof records>>, after: Awaited<ReturnType<typeof records>>) {
    for (const table of ['workshop', 'teams', 'scripts', 'builds', 'runs'] as const) {
      const now = new Map<string, unknown>(after[table].map((r) => [r.id, r]))
      for (const r of before[table]) expect(now.get(r.id)).toEqual(r)
    }
  }

  /** My slot: an active Keqing fix with a C2 buff, a team buff and a team using them. */
  async function seedMine(s: SlotStorage) {
    const myBuff = await save(s, { ...newPermanentBuff(), id: 'wsb_shared', name: 'My C2 buff', status: 'active' })
    const myContract = await save(s, { ...newPermanentBuff(), id: 'wsb_contract', name: 'Contract', scope: 'team' })
    const myFix = await save(s, { ...newCorrection('Keqing'), cons: { '2': { builtIn: true, buffIds: [myBuff.id] } } })
    const { team } = await s.teams.create({
      name: 'My Keqing team',
      members: ['Keqing', 'Bennett'],
      workshop: { buffIds: [myBuff.id, myContract.id], customCharacterIds: [] },
      rotation: 'keqing skill;',
    })
    return { myBuff, myContract, myFix, team }
  }

  /** Their beta content: a buff under my buff's id, an enemy under my team buff's id, a Keqing fix, a stand-in set and
   * a team. */
  async function theirPack() {
    const b = await fresh()
    const theirBuff = await save(b, {
      ...newPermanentBuff(),
      id: 'wsb_shared',
      name: 'Their C2 buff',
      effects: [{ stat: 'atk_', value: 40 }],
    })
    const theirEnemy = await save(b, { ...newEnemy(), id: 'wsb_contract', name: 'Their enemy' })
    const theirFix = await save(b, {
      ...newCorrection('Keqing'),
      name: 'Keqing beta fix',
      betaKit: true,
      cons: { '2': { builtIn: false, buffIds: [theirBuff.id] } },
    })
    const theirSet = await save(b, {
      ...newArtifactSet(),
      name: 'Beta Gladiator',
      goSetKey: 'GladiatorsFinale',
      status: 'active',
    })
    const { team } = await b.teams.create({
      name: 'Their Keqing team',
      members: ['Keqing', 'Bennett'],
      workshop: { enemyId: theirEnemy.id, buffIds: [theirBuff.id], customCharacterIds: [] },
      setOverrides: { Keqing: { kind: '4pc', set: { kind: 'beta', setId: theirSet.id } } },
      rotation: 'keqing skill, burst;',
    })
    const pack = await createPack(b, { name: 'Their beta', workshopIds: [theirSet.id], teamIds: [team.id] })
    const parsed = parsePack(JSON.parse(JSON.stringify(pack)))
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
    return { pack: parsed.pack, theirBuff, theirEnemy, theirFix, theirSet, team }
  }

  /** Plans importing `pack` into slot `s`. */
  const planInto = async (s: SlotStorage, pack: OsimPack, scope?: 'all' | 'workshop') =>
    planPackImport(pack, { ...(await packImportState(s)), ...inventory }, { now: Date.now(), newId, scope })

  test('Settings scope: only new records; copies with rewired references; globals off; twice = once', async () => {
    const a = await fresh()
    const mine = await seedMine(a)
    const theirs = await theirPack()
    expect(theirs.pack.workshop.map((i) => i.id).sort()).toEqual(
      [theirs.theirBuff.id, theirs.theirEnemy.id, theirs.theirFix.id, theirs.theirSet.id].sort(),
    )
    const before = await records(a)

    const plan = await planInto(a, theirs.pack)
    await writePackImport(a, plan.writes)
    const after = await records(a)
    expectUnchanged(before, after)
    expect(after.workshop).toHaveLength(before.workshop.length + 4)
    expect(after.teams).toHaveLength(2)

    // the copies: new ids of their kind, "(imported)"
    const byName = new Map(after.workshop.map((i) => [i.name, i]))
    const buffCopy = byName.get('Their C2 buff (imported)')
    const enemyCopy = byName.get('Their enemy (imported)')
    expect(buffCopy).toMatchObject({ kind: 'buff', version: 1 })
    expect(buffCopy?.id).toMatch(/^wsb_/)
    expect(buffCopy?.id).not.toBe('wsb_shared')
    expect(enemyCopy?.kind).toBe('enemy')
    expect(enemyCopy?.id).toMatch(/^wse_/)
    // their fix and stand-in set: added switched off; the fix's C2 buff is the copy
    const fix = await a.workshop.get(theirs.theirFix.id)
    expect(fix).toMatchObject({ status: 'off', betaKit: true, cons: { '2': { buffIds: [buffCopy?.id] } } })
    expect(await a.workshop.get(theirs.theirSet.id)).toMatchObject({ status: 'off', goSetKey: 'GladiatorsFinale' })
    // my fix still applies to Keqing
    expect(activeCorrection('Keqing', after.workshop)?.id).toBe(mine.myFix.id)
    // their team: rewired to the copies, its beta set as it is
    const team = await a.teams.get(theirs.team.id)
    expect(team?.workshop).toEqual({ enemyId: enemyCopy?.id, buffIds: [buffCopy?.id], customCharacterIds: [] })
    expect(team?.setOverrides).toEqual({ Keqing: { kind: '4pc', set: { kind: 'beta', setId: theirs.theirSet.id } } })
    const teamRow = plan.teams[0]
    expect(teamRow?.notes).toContain(
      'Uses "Beta Gladiator", which arrives switched off; switch it on in the Workshop for this team to use it.',
    )

    // again: nothing written, nothing changed
    const again = await planInto(a, theirs.pack)
    expect(again.summary.records).toBe(0)
    await writePackImport(a, again.writes)
    expect(await records(a)).toEqual(after)
  })

  test('Workshop scope: only the Workshop items (switched off), the same guarantees', async () => {
    const a = await fresh()
    await seedMine(a)
    const theirs = await theirPack()
    const before = await records(a)
    const plan = await planInto(a, theirs.pack, 'workshop')
    expect(plan.summary).toMatchObject({ new: 2, copied: 2, switchedOff: 2, skippedTeams: 1, records: 4 })
    await writePackImport(a, plan.writes)
    const after = await records(a)
    expectUnchanged(before, after)
    expect(after.teams).toEqual(before.teams)
    expect(after.scripts).toEqual(before.scripts)
    expect(await a.workshop.get(theirs.theirFix.id)).toMatchObject({ status: 'off' })
    expect(await a.workshop.get(theirs.theirSet.id)).toMatchObject({ status: 'off' })
    expect((await planInto(a, theirs.pack, 'workshop')).summary.records).toBe(0)
  })
})
