import 'fake-indexeddb/auto'
import type { CustomBuff, OptimizeJob, Run, SetOverride, WorkshopItem } from '@osim/core'
import { liveQuery } from 'dexie'
import { afterEach, describe, expect, test } from 'vitest'
import type { WorkshopDraft } from './repos/workshop'
import { openSlotStorage, type SlotStorage } from './slotStorage'

let n = 0
const opened: SlotStorage[] = []
async function fresh(): Promise<SlotStorage> {
  const s = await openSlotStorage(1, { dbName: `test-repos-${n++}-${Date.now()}` })
  opened.push(s)
  return s
}
afterEach(async () => {
  for (const s of opened.splice(0)) await s.close()
})

function runInput(teamId: string, createdAt: number, origin: Run['origin'] = 'manual') {
  return {
    run: {
      teamId,
      scriptVersion: 1,
      fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e1' },
      engine: { version: 'e1' },
      config: 'raiden char lvl=90/90;',
      summary: {
        teamDps: { mean: 1000, sd: 10, min: 900, max: 1100 },
        characters: [],
        elements: {},
        durationS: 90,
        iterations: 100,
        warnings: [],
      },
      seed: '1',
      iterations: 100,
      createdAt,
      origin,
    },
    result: { big: 'result', createdAt },
    sample: { log: [createdAt] },
  }
}

const buffDraft: WorkshopDraft = {
  kind: 'buff',
  name: 'Beta · Electro resonance ×2',
  source: '6.x beta notes',
  verified: false,
  notes: '',
  status: 'active',
  scope: 'team',
  appliesTo: { element: 'electro' },
  effects: [{ stat: 'atk_', value: 25 }],
  timing: { kind: 'permanent' },
}

describe('teams and scripts', () => {
  test('create makes a team with a default script; update bumps updatedAt', async () => {
    const s = await fresh()
    const { team, script } = await s.teams.create({ name: 'Raiden National', members: ['RaidenShogun', 'Xiangling'] })
    expect(team.loadouts).toEqual({ RaidenShogun: { kind: 'equipped' }, Xiangling: { kind: 'equipped' } })
    expect(team.scriptId).toBe(script.id)
    expect(script.versions).toHaveLength(1)
    expect(script.versions[0]).toMatchObject({ n: 1, rotation: '', options: { iterations: 1000, swapDelay: 12 } })
    expect(await s.scripts.byTeam(team.id)).toEqual(script)

    const updated = await s.teams.update(team.id, { members: ['RaidenShogun', 'Xiangling', 'Bennett'], name: 'National' })
    expect(updated.updatedAt).toBeGreaterThan(team.updatedAt)
    expect(updated.loadouts['Bennett']).toEqual({ kind: 'equipped' })
    await expect(s.teams.update(team.id, { members: ['Furina', 'Furina'] })).rejects.toThrow('twice')
    await expect(s.teams.create({ name: 'x', members: ['Furina', 'Navia', 'Skirk', 'Bennett', 'Xilonen'] })).rejects.toThrow('at most 4')
  })

  test('list is newest first', async () => {
    const s = await fresh()
    const a = await s.teams.create({ name: 'A' })
    const b = await s.teams.create({ name: 'B' })
    await s.teams.update(a.team.id, { name: 'A2' })
    expect((await s.teams.list()).map((t) => t.name)).toEqual(['A2', 'B'])
    void b
  })

  test('saveVersion appends versions and skips no-op saves', async () => {
    const s = await fresh()
    const { script } = await s.teams.create({ name: 'T', members: ['Furina'] })
    const first = await s.scripts.saveVersion(script.id, { rotation: 'furina skill;' })
    expect(first.created).toBe(true)
    expect(first.version.n).toBe(2)
    const same = await s.scripts.saveVersion(script.id, { rotation: 'furina skill;' })
    expect(same.created).toBe(false)
    const opts = await s.scripts.saveVersion(script.id, { rotation: 'furina skill;', options: { iterations: 500 } })
    expect(opts.version).toMatchObject({ n: 3, options: { iterations: 500, swapDelay: 12 } })
    const noted = await s.scripts.setNote(script.id, 3, 'fewer iterations')
    expect(noted.versions[2]?.note).toBe('fewer iterations')
    expect((await s.scripts.get(script.id))?.versions.map((v) => v.n)).toEqual([1, 2, 3])
  })

  test("saveVersion keeps starting energy 'empty' and stores 'full' as absent", async () => {
    const s = await fresh()
    const { script } = await s.teams.create({ name: 'T', members: ['Keqing'], options: { startEnergy: 'full' } })
    expect('startEnergy' in (script.versions[0]?.options ?? {})).toBe(false)
    // 'full' over an absent value is no change
    const same = await s.scripts.saveVersion(script.id, { rotation: '', options: { startEnergy: 'full' } })
    expect(same.created).toBe(false)
    const empty = await s.scripts.saveVersion(script.id, { rotation: '', options: { startEnergy: 'empty' } })
    expect(empty.created).toBe(true)
    expect(empty.version.options).toEqual({ iterations: 1000, swapDelay: 12, startEnergy: 'empty' })
    // other option changes keep it (input options are merged over the current version's)
    const more = await s.scripts.saveVersion(script.id, { rotation: '', options: { iterations: 500 } })
    expect(more.version.options).toEqual({ iterations: 500, swapDelay: 12, startEnergy: 'empty' })
    // switching back to 'full' is a change and is stored without the key
    const full = await s.scripts.saveVersion(script.id, { rotation: '', options: { startEnergy: 'full' } })
    expect(full.created).toBe(true)
    expect(full.version.options).toEqual({ iterations: 500, swapDelay: 12 })
    const stored = await s.scripts.get(script.id)
    expect(stored?.versions.map((v) => v.options.startEnergy)).toEqual([undefined, 'empty', 'empty', undefined])
    const created = await s.teams.create({ name: 'U', options: { startEnergy: 'empty' } })
    expect(created.script.versions[0]?.options.startEnergy).toBe('empty')
  })

  test('delete cascades to script, runs, results, samples and optimizer jobs', async () => {
    const s = await fresh()
    const { team } = await s.teams.create({ name: 'T', members: ['Navia'] })
    const keep = await s.teams.create({ name: 'Keep', members: ['Skirk'] })
    await s.runs.save(runInput(team.id, 1))
    await s.runs.save(runInput(keep.team.id, 1))
    await s.optimizeJobs.save(jobInput(team.id))
    await s.teams.delete(team.id)
    expect(await s.teams.get(team.id)).toBeUndefined()
    expect(await s.scripts.byTeam(team.id)).toBeUndefined()
    expect(await s.runs.byTeam(team.id)).toEqual([])
    expect(await s.db.run_results.where('teamId').equals(team.id).count()).toBe(0)
    expect(await s.db.run_samples.where('teamId').equals(team.id).count()).toBe(0)
    expect(await s.optimizeJobs.byTeam(team.id)).toEqual([])
    expect(await s.runs.byTeam(keep.team.id)).toHaveLength(1)
  })

  test('duplicate copies the current script version', async () => {
    const s = await fresh()
    const { team, script } = await s.teams.create({ name: 'T', members: ['Furina'] })
    await s.scripts.saveVersion(script.id, { rotation: 'furina burst;' })
    const copy = await s.teams.duplicate(team.id)
    expect(copy.team.name).toBe('T (copy)')
    expect(copy.script.versions).toHaveLength(1)
    expect(copy.script.versions[0]?.rotation).toBe('furina burst;')
  })
})

function jobInput(teamId: string): Omit<OptimizeJob, 'id' | 'createdAt'> {
  return {
    teamId,
    targetCharacter: 'Navia',
    mode: 'simulation',
    prefilter: { enabled: true, size: 200, targetId: 'Navia.skill.dmg' },
    simGoal: 'team_dps',
    constraints: [],
    setFilters: [],
    mainStats: { sands: [], goblet: [], circlet: [] },
    options: { useOthersArtifacts: false, excludeLocked: false, includeWorkshop: true, itersPerCandidate: 300 },
    status: 'idle',
    progress: { phase: '', done: 0, total: 0 },
    results: [],
  }
}

describe('workshop', () => {
  test('save starts at version 1 and every save bumps it', async () => {
    const s = await fresh()
    const created = await s.workshop.save(buffDraft)
    expect(created.version).toBe(1)
    expect(created.id).toMatch(/^wsb_/)
    const saved = await s.workshop.save({ ...(created as CustomBuff), effects: [{ stat: 'atk_', value: 30 }] })
    expect(saved.version).toBe(2)
    expect(saved.createdAt).toBe(created.createdAt)
    expect(saved.updatedAt).toBeGreaterThan(created.updatedAt)
    await expect(s.workshop.save({ ...(saved as CustomBuff), kind: 'enemy' } as unknown as WorkshopDraft)).rejects.toThrow()
  })

  test('byKind and duplicate', async () => {
    const s = await fresh()
    const buff = await s.workshop.save(buffDraft)
    await s.workshop.save({
      kind: 'enemy',
      name: 'Abyss 12-3',
      source: '',
      verified: true,
      notes: '',
      status: 'active',
      level: 100,
      hp: 'infinite',
      targets: [{ x: 0, y: 0, radius: 1 }],
      resist: { pyro: 0.1, hydro: 0.1, cryo: 0.1, electro: 0.1, anemo: 0.1, geo: 0.1, dendro: 0.1, physical: 0.1 },
      freezeResist: 0,
      endWhenDead: false,
    })
    expect((await s.workshop.byKind('buff')).map((i) => i.name)).toEqual([buffDraft.name])
    expect((await s.workshop.byKind('enemy')).map((i) => i.name)).toEqual(['Abyss 12-3'])
    const copy = await s.workshop.duplicate(buff.id)
    expect(copy).toMatchObject({ name: `${buffDraft.name} (copy)`, version: 1, status: 'draft' })
    const many = await s.workshop.many([copy.id, 'missing', buff.id])
    expect(many.map((i: WorkshopItem) => i.id)).toEqual([copy.id, buff.id])
  })

  test('character fixes get their own id prefix; history is kept on save and dropped by duplicate', async () => {
    const s = await fresh()
    const fix = await s.workshop.save({
      kind: 'correction',
      name: 'Raiden Shogun fixes',
      source: '',
      verified: false,
      notes: '',
      status: 'active',
      character: 'RaidenShogun',
    })
    expect(fix.id).toMatch(/^wsx_/) // "wsc_" is a custom character's
    const history = [{ version: 1, savedAt: fix.updatedAt, snapshot: { kind: 'correction', name: fix.name } }]
    const v2 = await s.workshop.save({ ...fix, energyCost: 80, history } as WorkshopDraft)
    expect(v2.history).toEqual(history)
    const copy = await s.workshop.duplicate(v2.id)
    expect(copy.history).toBeUndefined()
    expect(copy).toMatchObject({ kind: 'correction', energyCost: 80, version: 1 })
  })
})

describe('set overrides and beta artifact sets', () => {
  const setDraft: WorkshopDraft = {
    kind: 'artifactSet',
    name: 'Beta · new set',
    source: '',
    verified: false,
    notes: '',
    status: 'draft',
    rarity: 5,
    bonuses: { 2: [{ text: 'ATK +18%', scope: 'character', appliesTo: 'wearer', effects: [{ stat: 'atk_', value: 18 }], timing: { kind: 'permanent' } }], 4: [] },
  }

  test('teams keep, copy and normalize overrides', async () => {
    const s = await fresh()
    const set = await s.workshop.save(setDraft)
    expect(set.id).toMatch(/^wsa_/)
    const beta = { kind: '4pc', set: { kind: 'beta', setId: set.id } } as const
    const { team } = await s.teams.create({
      name: 'T',
      members: ['Keqing', 'Bennett'],
      setOverrides: { Keqing: beta, Furina: { kind: 'none' } },
    })
    expect(team.setOverrides).toEqual({ Keqing: beta }) // non-members dropped
    const copy = await s.teams.duplicate(team.id)
    expect(copy.team.setOverrides).toEqual({ Keqing: beta })
    // a member that leaves the team loses its override; `{}` clears them all
    const updated = await s.teams.update(team.id, { members: ['Bennett'] })
    expect(updated.setOverrides).toBeUndefined()
    const t2 = await s.teams.update(copy.team.id, { setOverrides: { Keqing: beta, Bennett: { kind: 'none' } } })
    expect(t2.setOverrides).toEqual({ Keqing: beta, Bennett: { kind: 'none' } })
    const t3 = await s.teams.update(copy.team.id, { name: 'renamed' })
    expect(t3.setOverrides).toEqual(t2.setOverrides)
    const t4 = await s.teams.update(copy.team.id, { setOverrides: {} })
    expect('setOverrides' in t4).toBe(false)
  })

  test('deleting a beta set takes it out of every override that uses it', async () => {
    const s = await fresh()
    const set = await s.workshop.save(setDraft)
    const other = await s.workshop.save({ ...setDraft, name: 'Other' })
    const uses: SetOverride = { kind: '2+2', sets: [{ kind: 'beta', setId: set.id }, { kind: 'game', set: 'GladiatorsFinale' }] }
    const keeps = { kind: '4pc', set: { kind: 'beta', setId: other.id } } as const
    const a = await s.teams.create({ name: 'A', members: ['Keqing', 'Bennett'], setOverrides: { Keqing: uses, Bennett: keeps } })
    const b = await s.teams.create({ name: 'B', members: ['Keqing'], setOverrides: { Keqing: uses } })
    const c = await s.teams.create({ name: 'C', members: ['Keqing'] })
    const res = await s.workshop.delete(set.id)
    expect(res.clearedOverrides.sort((x, y) => x.teamId.localeCompare(y.teamId))).toEqual(
      [
        { teamId: a.team.id, members: ['Keqing'] },
        { teamId: b.team.id, members: ['Keqing'] },
      ].sort((x, y) => x.teamId.localeCompare(y.teamId)),
    )
    expect((await s.teams.get(a.team.id))?.setOverrides).toEqual({ Bennett: keeps })
    expect((await s.teams.get(b.team.id))?.setOverrides).toBeUndefined()
    expect((await s.teams.get(c.team.id))?.updatedAt).toBe(c.team.updatedAt)
    expect(await s.workshop.get(set.id)).toBeUndefined()
    // the other set: Bennett's override in A; a missing id: nothing
    expect((await s.workshop.delete(other.id)).clearedOverrides).toHaveLength(1)
    expect((await s.workshop.delete('missing')).clearedOverrides).toEqual([])
  })
})

describe('weapon overrides and beta weapons', () => {
  const weaponDraft: WorkshopDraft = {
    kind: 'weapon',
    name: 'Beta · new sword',
    source: '',
    verified: false,
    notes: '',
    status: 'draft',
    weaponType: 'sword',
    rarity: 5,
    baseAtk: 608,
    substat: { key: 'critRate_', value: 33.1 },
    passiveName: '',
    passive: [],
  }

  test('teams keep, copy and normalize overrides (members only, matching weapon type, refinement 1–5)', async () => {
    const s = await fresh()
    const sword = await s.workshop.save(weaponDraft)
    const bow = await s.workshop.save({ ...weaponDraft, name: 'Beta bow', weaponType: 'bow' } as WorkshopDraft)
    expect(sword.id).toMatch(/^wsw_/)
    const ov = { weaponId: sword.id, refinement: 5 } as const
    const { team } = await s.teams.create({
      name: 'T',
      members: ['Keqing', 'Bennett', 'Fischl'],
      weaponOverrides: {
        Keqing: ov,
        Furina: ov, // not a member
        Fischl: { weaponId: sword.id, refinement: 1 }, // a bow user: wrong type
        Bennett: { weaponId: 'wsw_unknown', refinement: 9 as never }, // unknown weapon: kept, refinement clamped
      },
    })
    expect(team.weaponOverrides).toEqual({ Keqing: ov, Bennett: { weaponId: 'wsw_unknown', refinement: 5 } })
    const copy = await s.teams.duplicate(team.id)
    expect(copy.team.weaponOverrides).toEqual(team.weaponOverrides)
    // a member that leaves the team loses its override; `{}` clears them all
    const updated = await s.teams.update(team.id, { members: ['Bennett', 'Fischl'], weaponOverrides: { Fischl: { weaponId: bow.id, refinement: 2 } } })
    expect(updated.weaponOverrides).toEqual({ Fischl: { weaponId: bow.id, refinement: 2 } })
    const renamed = await s.teams.update(team.id, { name: 'renamed' })
    expect(renamed.weaponOverrides).toEqual(updated.weaponOverrides)
    const cleared = await s.teams.update(team.id, { weaponOverrides: {} })
    expect('weaponOverrides' in cleared).toBe(false)
  })

  test('deleting a beta weapon takes it out of every override that uses it', async () => {
    const s = await fresh()
    const w = await s.workshop.save(weaponDraft)
    const other = await s.workshop.save({ ...weaponDraft, name: 'Other' })
    const a = await s.teams.create({
      name: 'A',
      members: ['Keqing', 'Bennett'],
      weaponOverrides: { Keqing: { weaponId: w.id, refinement: 1 }, Bennett: { weaponId: other.id, refinement: 3 } },
    })
    const b = await s.teams.create({ name: 'B', members: ['Keqing'], weaponOverrides: { Keqing: { weaponId: w.id, refinement: 2 } } })
    const c = await s.teams.create({ name: 'C', members: ['Keqing'] })
    const res = await s.workshop.delete(w.id)
    expect(res.clearedOverrides.map((x) => x.teamId).sort()).toEqual([a.team.id, b.team.id].sort())
    expect((await s.teams.get(a.team.id))?.weaponOverrides).toEqual({ Bennett: { weaponId: other.id, refinement: 3 } })
    expect((await s.teams.get(b.team.id))?.weaponOverrides).toBeUndefined()
    expect((await s.teams.get(c.team.id))?.updatedAt).toBe(c.team.updatedAt)
    // duplicating a weapon copies it as a draft
    const dup = await s.workshop.duplicate(other.id)
    expect(dup).toMatchObject({ kind: 'weapon', name: 'Other (copy)', status: 'draft', baseAtk: 608 })
  })
})

describe('runs', () => {
  test('byTeam is newest first, filters by origin, and results are separate', async () => {
    const s = await fresh()
    const r1 = await s.runs.save(runInput('t1', 100))
    await s.runs.save(runInput('t1', 300, 'optimizer'))
    const r3 = await s.runs.save(runInput('t1', 200))
    await s.runs.save(runInput('t2', 400))
    expect((await s.runs.byTeam('t1')).map((r) => r.createdAt)).toEqual([300, 200, 100])
    expect((await s.runs.byTeam('t1', { origin: 'manual' })).map((r) => r.id)).toEqual([r3.id, r1.id])
    expect((await s.runs.byTeam('t1', { origin: 'manual', limit: 1 })).map((r) => r.id)).toEqual([r3.id])
    expect((await s.runs.latest('t1'))?.id).toBe(r3.id)
    expect(await s.runs.result(r1.resultRef)).toEqual({ big: 'result', createdAt: 100 })
    expect(await s.runs.sample(r1.sampleRef!)).toEqual({ log: [100] })
  })

  test('retention keeps the newest N full results per team and group, marks the rest', async () => {
    const s = await fresh()
    for (let i = 1; i <= 5; i++) await s.runs.save(runInput('t1', i * 10), { keep: 3 })
    for (let i = 1; i <= 2; i++) await s.runs.save(runInput('t1', 100 + i, 'optimizer'), { keep: 3 })
    const runs = await s.runs.byTeam('t1', { origin: 'manual' })
    expect(runs).toHaveLength(5) // summaries are kept
    expect(runs.map((r) => !!r.resultDeleted)).toEqual([false, false, false, true, true])
    const old = runs[4]!
    expect(old.sampleRef).toBeUndefined()
    expect(await s.runs.result(old.resultRef)).toBeUndefined()
    expect(await s.runs.result(runs[0]!.resultRef)).toBeDefined()
    // optimizer runs do not push manual ones out
    expect((await s.runs.byTeam('t1', { origin: 'optimizer' })).every((r) => !r.resultDeleted)).toBe(true)
    expect(await s.db.run_results.count()).toBe(5)
    expect(await s.runs.applyRetention('t1', 3)).toBe(0) // idempotent
  })

  test('delete removes the run with its rows; saveSample attaches a sample', async () => {
    const s = await fresh()
    const { sample: _s, ...noSample } = runInput('t1', 1)
    const run = await s.runs.save(noSample)
    expect(run.sampleRef).toBeUndefined()
    await s.runs.saveSample(run.id, { log: ['x'] })
    const withSample = await s.runs.get(run.id)
    expect(await s.runs.sample(withSample!.sampleRef!)).toEqual({ log: ['x'] })
    await s.runs.delete(run.id)
    expect(await s.runs.get(run.id)).toBeUndefined()
    expect(await s.db.run_results.count()).toBe(0)
    expect(await s.db.run_samples.count()).toBe(0)
  })
})

describe('builds, optimizer jobs, slot meta', () => {
  test('builds by character', async () => {
    const s = await fresh()
    const b = await s.builds.save({
      characterKey: 'Furina',
      name: 'HP crit',
      weaponId: 'weapon_1',
      artifactIds: { flower: 'artifact_1', plume: null, sands: null, goblet: null, circlet: null },
      source: 'user',
    })
    const { id: _id, ...rest } = b
    await s.builds.save({ ...rest, characterKey: 'Navia', name: 'Navia' })
    expect((await s.builds.byCharacter('Furina')).map((x) => x.id)).toEqual([b.id])
    await s.builds.save({ ...b, name: 'renamed' })
    expect((await s.builds.get(b.id))?.name).toBe('renamed')
    await s.builds.delete(b.id)
    expect(await s.builds.list()).toHaveLength(1)
  })

  test('optimizer jobs save and update', async () => {
    const s = await fresh()
    const job = await s.optimizeJobs.save(jobInput('t1'))
    const next = await s.optimizeJobs.update(job.id, { status: 'running', progress: { phase: 'prefilter', done: 1, total: 10 } })
    expect(next.status).toBe('running')
    expect((await s.optimizeJobs.byTeam('t1')).map((j) => j.status)).toEqual(['running'])
  })

  test('slot meta', async () => {
    const s = await fresh()
    await s.meta.set('name', 'Main account')
    expect(await s.meta.get('name')).toBe('Main account')
    expect(await s.meta.all()).toEqual({ name: 'Main account' })
    await s.meta.set('name', undefined)
    expect(await s.meta.all()).toEqual({})
  })
})

describe('liveQuery', () => {
  test('team list queries re-run on change', async () => {
    const s = await fresh()
    const seen: number[] = []
    const sub = liveQuery(() => s.teams.list()).subscribe((teams) => seen.push(teams.length))
    const waitFor = async (n: number) => {
      for (let i = 0; i < 100 && seen[seen.length - 1] !== n; i++) await new Promise((r) => setTimeout(r, 10))
    }
    await waitFor(0)
    await s.teams.create({ name: 'A' })
    await waitFor(1)
    await s.teams.create({ name: 'B' })
    await waitFor(2)
    sub.unsubscribe()
    expect(seen[0]).toBe(0)
    expect(seen).toContain(1)
    expect(seen[seen.length - 1]).toBe(2)
  })
})
