// The optimized character's set override (Team.setOverrides) in "by target" and the hybrid prefilter: candidates keep
// the override's set bonus (their own sets do not count), set filters are ignored, and the scores are GO's formula
// with the override.
import { allArtifactSlotKeys, type ArtifactSlotKey } from '@genshin-optimizer/gi/consts'
import type { ICachedArtifact } from '@genshin-optimizer/gi/db'
import type { BuildTeamConfigArgs, GeneratedConfig } from '@osim/config-gen'
import type { CustomArtifactSet, OptimizeJob, RunOptions, RunOutput, SimEngine, Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { newArtifactSet } from '@osim/workshop'
import { beforeAll, describe, expect, test } from 'vitest'
import { type ArtifactPool, buildPool, emptyPool } from './pool'
import { buildTargetProblem } from './problem'
import { runOptimizeJob } from './run'
import { solveTargetProblem } from './solve'
import { teamFormulaOptions } from './team'

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

const R = 'RaidenShogun' as const
const BURST = 'RaidenShogun.burst.dmg'
const mainStats = { sands: ['enerRech_', 'atk_'], goblet: ['electro_dmg_', 'atk_'], circlet: ['critRate_', 'critDMG_'] }
const beta: CustomArtifactSet = {
  ...newArtifactSet(),
  id: 'wsa_beta',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  bonuses: {
    2: [{ text: '', scope: 'character', appliesTo: 'wearer', effects: [{ stat: 'electro_dmg_', value: 15 }], timing: { kind: 'permanent' } }],
    4: [{ text: '', scope: 'character', appliesTo: 'wearer', effects: [{ stat: 'burst_dmg_', value: 30 }], timing: { kind: 'permanent' } }],
  },
}
const team = (setOverrides?: Team['setOverrides']): Team => ({
  id: 'team_1',
  name: 'Raiden solo',
  members: [R, 'Bennett'],
  loadouts: { [R]: { kind: 'equipped' }, Bennett: { kind: 'equipped' } },
  scriptId: 'script_1',
  workshop: { buffIds: [], customCharacterIds: [] },
  ...(setOverrides ? { setOverrides } : {}),
  tags: [],
  createdAt: 0,
  updatedAt: 0,
})
const override: Team['setOverrides'] = { [R]: { kind: '4pc', set: { kind: 'beta', setId: beta.id } } }

/** Raiden's pieces + a few others per slot, mixed sets. */
function smallPool(perSlot: number): ArtifactPool {
  const full = buildPool(inv.artifacts(), { charKey: R, mainStats, excludeLocked: false, useOthersArtifacts: true })
  const own = inv.equipment(R)!.artifacts
  const pool = emptyPool()
  for (const slot of allArtifactSlotKeys) {
    const mine = own[slot]
    pool[slot] = [...(mine ? [mine] : []), ...full[slot].filter((a) => a.id !== mine?.id)].slice(0, perSlot)
  }
  return pool
}
function* builds(pool: ArtifactPool): Generator<Record<ArtifactSlotKey, ICachedArtifact>> {
  const idx = allArtifactSlotKeys.map(() => 0)
  while (true) {
    const b = {} as Record<ArtifactSlotKey, ICachedArtifact>
    allArtifactSlotKeys.forEach((s, i) => {
      b[s] = pool[s][idx[i]!]!
    })
    yield b
    let i = idx.length - 1
    while (i >= 0) {
      idx[i]!++
      if (idx[i]! < pool[allArtifactSlotKeys[i]!].length) break
      idx[i] = 0
      i--
    }
    if (i < 0) return
  }
}
const idsOf = (b: Record<ArtifactSlotKey, ICachedArtifact>) =>
  Object.fromEntries(allArtifactSlotKeys.map((s) => [s, b[s].id])) as Record<ArtifactSlotKey, string>

describe('by target with a set override', () => {
  test('teamFormulaOptions carries the override; every candidate is scored with it (not with its own sets)', () => {
    const t = team(override)
    const options = teamFormulaOptions({ inventory: inv, team: t, charKey: R, builds: [], workshop: [beta], includeWorkshop: false })
    expect(options.setCounts).toEqual({ [R]: {} })
    expect(options.buffs).toEqual([
      { stat: 'electro_dmg_', value: 15 },
      { stat: 'burst_dmg_', value: 30 },
    ])
    const pool = smallPool(3)
    const fixed = buildTargetProblem({ calc: inv.formula.build(R, options), objective: [{ targetId: BURST }], constraints: [], pool, setFilters: [], fixedSets: true })
    const plain = buildTargetProblem({ calc: inv.formula.build(R, { team: ['Bennett'] }), objective: [{ targetId: BURST }], constraints: [], pool, setFilters: [] })
    let n = 0
    let differs = 0
    for (const b of builds(pool)) {
      if (n++ % 23) continue
      const s = fixed.score(b)
      const o = { ...options, equipment: { artifactIds: idsOf(b) } }
      expect(s.target).toBeCloseTo(inv.formula.computeTarget(R, BURST, o)!.avg, 6)
      const stats = inv.formula.computeCharacterStats(R, o)
      for (const k of ['atk', 'enerRech_', 'critRate_', 'electro_dmg_']) expect(s.stats[k]).toBeCloseTo(stats[k]!, 6)
      if (Math.abs(plain.score(b).target - s.target) > 1) differs++
    }
    expect(differs).toBeGreaterThan(0)
  })

  test('set filters are ignored and the solver still returns the true best', async () => {
    const t = team(override)
    const options = teamFormulaOptions({ inventory: inv, team: t, charKey: R, builds: [], workshop: [beta], includeWorkshop: false })
    const pool = smallPool(4)
    const problem = buildTargetProblem({
      calc: inv.formula.build(R, options),
      objective: [{ targetId: BURST }],
      constraints: [{ stat: 'enerRech_', min: 180 }],
      pool,
      setFilters: [{ kind: 'four', set: 'EmblemOfSeveredFate' }],
      fixedSets: true,
    })
    expect(problem.combinations).toBe(4 ** 5)
    const all: { ids: string[]; value: number }[] = []
    for (const b of builds(pool)) {
      const s = problem.score(b)
      if (s.ok) all.push({ ids: allArtifactSlotKeys.map((k) => b[k].id), value: s.target })
    }
    all.sort((a, b) => b.value - a.value)
    const top = await solveTargetProblem(problem, { topN: 3, inline: true })
    top.forEach((x, i) => {
      expect(x.value).toBeCloseTo(all[i]!.value, 6)
    })
  })

  test('runOptimizeJob: notes the override, ignores the sets to try, values = formula with the override', async () => {
    const job: OptimizeJob = {
      id: 'opt_1',
      teamId: 'team_1',
      targetCharacter: R,
      mode: 'target',
      prefilter: null,
      targetId: BURST,
      simGoal: 'team_dps',
      constraints: [],
      setFilters: [{ kind: 'four', set: 'EmblemOfSeveredFate' }],
      mainStats,
      options: { useOthersArtifacts: false, excludeLocked: false, includeWorkshop: false, itersPerCandidate: 300, resultCount: 5 },
      status: 'idle',
      progress: { phase: '', done: 0, total: 0 },
      results: [],
      createdAt: 0,
    }
    const t = team(override)
    const res = await runOptimizeJob(job, { inventory: inv, team: t, builds: [], workshop: [beta], inlineSolver: true })
    expect(res.status).toBe('done')
    expect(res.notes?.[0]).toMatch(/keeps the set bonus override "Beta · new set ×4"/)
    const unfiltered = await runOptimizeJob({ ...job, setFilters: [] }, { inventory: inv, team: t, builds: [], workshop: [beta], inlineSolver: true })
    expect(res.counts?.combinations).toBe(unfiltered.counts?.combinations)
    const options = teamFormulaOptions({ inventory: inv, team: t, charKey: R, builds: [], workshop: [beta], includeWorkshop: false })
    const best = res.results![0]!
    expect(best.targetValue).toBeCloseTo(inv.formula.computeTarget(R, BURST, { ...options, equipment: { artifactIds: best.artifactIds } })!.avg, 6)
    // a deleted beta set blocks the job with a clear message
    const broken = await runOptimizeJob(job, { inventory: inv, team: t, builds: [], workshop: [], inlineSolver: true })
    expect(broken.status).toBe('error')
    expect(broken.error).toMatch(/no longer exists/)
  })

  test('simulation: every candidate config carries the override; unsupported members stop the job', async () => {
    const seen: BuildTeamConfigArgs[] = []
    const fake = (args: BuildTeamConfigArgs): GeneratedConfig => {
      seen.push(args)
      return { text: 'x', regions: {} as GeneratedConfig['regions'], lineSources: {}, unsupported: [], customContent: null, gcsimKeys: {} }
    }
    const engine: SimEngine = {
      ready: async () => {},
      version: () => 'e',
      validate: async () => ({ ok: true }),
      run: async (_cfg: string, o?: RunOptions): Promise<RunOutput> => ({
        result: { statistics: { dps: { mean: 1000, sd: 1 }, character_dps: [{ mean: 500, sd: 1 }] }, character_details: [{ name: 'raidenshogun' }] },
        seed: o?.seed ?? '1',
        iterations: o?.iterations ?? 1,
        wallMs: 1,
      }),
      sample: async () => ({}),
    }
    const job: OptimizeJob = {
      id: 'opt_2',
      teamId: 'team_1',
      targetCharacter: R,
      mode: 'simulation',
      prefilter: { enabled: true, size: 10, targetId: BURST },
      simGoal: 'team_dps',
      constraints: [],
      setFilters: [],
      mainStats,
      options: { useOthersArtifacts: false, excludeLocked: false, includeWorkshop: false, itersPerCandidate: 30, successiveHalving: false },
      status: 'idle',
      progress: { phase: '', done: 0, total: 0 },
      results: [],
      createdAt: 0,
    }
    const version = { n: 1, rotation: 'raidenshogun burst;', options: { iterations: 100, swapDelay: 12 }, createdAt: 0 }
    const t = team(override)
    const res = await runOptimizeJob(job, {
      inventory: inv,
      team: t,
      builds: [],
      workshop: [beta],
      inlineSolver: true,
      sim: { engine, version, engineHasOsim: true, buildTeamConfig: fake },
    })
    expect(res.status).toBe('done')
    expect(seen.length).toBeGreaterThan(1)
    for (const a of seen) expect(a.team.setOverrides).toEqual(override)
    const blocked = await runOptimizeJob(job, {
      inventory: inv,
      team: t,
      builds: [],
      workshop: [beta],
      inlineSolver: true,
      sim: { engine, version, engineHasOsim: true, buildTeamConfig: (a) => ({ ...fake(a), unsupported: [{ member: R, reason: 'Raiden: nope.' }] }) },
    })
    expect(blocked.status).toBe('error')
    expect(blocked.error).toMatch(/cannot be simulated: Raiden: nope\./)
  })
})
