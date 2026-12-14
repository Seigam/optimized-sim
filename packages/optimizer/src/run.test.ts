import { allArtifactSlotKeys, type ArtifactSlotKey } from '@genshin-optimizer/gi/consts'
import type { BuildTeamConfigArgs, GeneratedConfig } from '@osim/config-gen'
import type { Build, OptimizeJob, RunOptions, RunOutput, SimEngine, Team, TargetFormula } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { evaluateTargetFormula } from '@osim/workshop'
import { beforeEach, describe, expect, test } from 'vitest'
import { candidateBuildInput, equipCandidate, sideBySideConfigs } from './actions'
import { buildPool } from './pool'
import { buildTargetProblem } from './problem'
import { resolveTarget, runOptimizeJob } from './run'
import { matchesSetCombos, setCountsOf } from './sets'
import { candidateOverrides, effectiveEquipment, pieceSource, teamFormulaOptions } from './team'

let inv: Inventory
beforeEach(() => {
  inv = fixtureInventory()
})

const team: Team = {
  id: 'team_1',
  name: 'Raiden National',
  members: ['RaidenShogun', 'Xiangling', 'Bennett', 'Xingqiu'],
  loadouts: { RaidenShogun: { kind: 'equipped' }, Xiangling: { kind: 'equipped' }, Bennett: { kind: 'equipped' }, Xingqiu: { kind: 'equipped' } },
  scriptId: 'script_1',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
}

const mainStats = { sands: ['enerRech_', 'atk_'], goblet: ['electro_dmg_', 'atk_'], circlet: ['critRate_', 'critDMG_'] }
const sets = [
  { kind: 'four', set: 'EmblemOfSeveredFate' },
  { kind: 'twoTwo', a: 'EmblemOfSeveredFate', b: 'GladiatorsFinale' },
  { kind: 'twoTwo', a: 'EmblemOfSeveredFate', b: 'NoblesseOblige' },
] as const

function job(patch: Partial<OptimizeJob> = {}): OptimizeJob {
  return {
    id: 'opt_1',
    teamId: team.id,
    targetCharacter: 'RaidenShogun',
    mode: 'target',
    prefilter: null,
    targetId: 'RaidenShogun.burst.dmg',
    simGoal: 'team_dps',
    constraints: [{ stat: 'enerRech_', min: 200 }],
    setFilters: [...sets],
    mainStats,
    options: { useOthersArtifacts: true, excludeLocked: false, includeWorkshop: false, itersPerCandidate: 300 },
    status: 'idle',
    progress: { phase: '', done: 0, total: 0 },
    results: [],
    createdAt: 0,
    ...patch,
  }
}

describe('runOptimizeJob: by target', () => {
  test('Raiden burst with ER ≥ 200%: best builds, constraints and sets hold, current is scored', async () => {
    const patches: Partial<OptimizeJob>[] = []
    const t0 = performance.now()
    const res = await runOptimizeJob(job(), { inventory: inv, team, builds: [], workshop: [], inlineSolver: true }, { onUpdate: (p) => patches.push(p) })
    const ms = performance.now() - t0
    expect(res.status).toBe('done')
    expect(ms).toBeLessThan(5000)
    const results = res.results!
    expect(results.length).toBe(20)
    expect(res.counts!.combinations).toBeGreaterThan(20_000)
    for (let i = 1; i < results.length; i++) expect(results[i - 1]!.targetValue!).toBeGreaterThanOrEqual(results[i]!.targetValue!)
    results.forEach((r, i) => {
      expect(r.targetRank).toBe(i + 1)
      expect(r.stats['enerRech_']).toBeGreaterThanOrEqual(200 - 1e-6)
      const arts = allArtifactSlotKeys.map((s) => inv.artifact(r.artifactIds[s])!)
      expect(matchesSetCombos(setCountsOf(arts.map((a) => a.setKey)), sets)).toBe(true)
      expect(mainStats.sands).toContain(arts[2]!.mainStatKey)
      expect(r.weaponId).toBe(inv.character('RaidenShogun')!.equippedWeapon)
    })
    // the best build's value is what the inventory formula says for it
    const opts = teamFormulaOptions({ inventory: inv, team, charKey: 'RaidenShogun', builds: [], workshop: [], includeWorkshop: false })
    const best = results[0]!
    expect(inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg', { ...opts, equipment: { artifactIds: best.artifactIds } })!.avg).toBeCloseTo(best.targetValue!, 4)
    // current build: same scoring
    expect(res.current!.targetValue).toBeCloseTo(inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg', opts)!.avg, 4)
    expect(best.targetValue!).toBeGreaterThanOrEqual(res.current!.targetValue! - 1e-6)
    // progress went through running → done
    expect(patches[0]!.status).toBe('running')
    expect(patches.some((p) => p.progress?.phase === 'Scoring by formula')).toBe(true)
  })

  test("the rotation's ER is one of the constraints; the job notes where it came from", async () => {
    const res = await runOptimizeJob(
      job({ constraints: [{ stat: 'enerRech_', min: 230 }], energy: { min: 230, percentile: 80, computedAt: 1, scriptVersion: 2 } }),
      { inventory: inv, team, builds: [], workshop: [], inlineSolver: true },
    )
    expect(res.status).toBe('done')
    expect(res.notes?.[0]).toBe('ER ≥ 230% from the rotation (80% of iterations)')
    for (const r of res.results!) expect(r.stats['enerRech_']).toBeGreaterThanOrEqual(230 - 1e-6)
  })

  test('errors and cancel end up in the patch', async () => {
    const ctx = { inventory: inv, team, builds: [], workshop: [], inlineSolver: true }
    expect((await runOptimizeJob(job({ constraints: [{ stat: 'enerRech_', min: 900 }] }), ctx)).error).toBe('No build meets the constraints')
    expect((await runOptimizeJob(job({ mainStats: { ...mainStats, sands: ['hydro_dmg_'] } }), ctx)).error).toMatch(/No sands artifacts/)
    expect((await runOptimizeJob(job({ mode: 'simulation', prefilter: { enabled: true, size: 10, targetId: 'RaidenShogun.burst.dmg' } }), ctx)).error).toMatch(/engine is not available/)
    const ac = new AbortController()
    ac.abort()
    expect((await runOptimizeJob(job(), ctx, { signal: ac.signal })).status).toBe('cancelled')
  })
})

describe('Workshop target formulas', () => {
  const target: TargetFormula = {
    id: 'ws_t1',
    kind: 'target',
    name: 'Raiden Q + N1 crits',
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    source: '',
    verified: true,
    notes: '',
    status: 'active',
    character: 'RaidenShogun',
    terms: [
      { enabled: true, source: 'RaidenShogun', hit: 'RaidenShogun.burst.dmg', multiplier: 1, mode: 'avg' },
      { enabled: true, source: 'RaidenShogun', hit: 'RaidenShogun.normal_0.dmg', multiplier: 3, mode: 'crit' },
      { enabled: true, source: 'Xiangling', hit: 'Xiangling.normal_0.dmg', multiplier: 2, mode: 'noncrit' },
      { enabled: false, source: 'RaidenShogun', hit: 'RaidenShogun.charged.dmg', multiplier: 40, mode: 'avg' },
    ],
    assumptions: { buffIds: [], conditionals: {}, targetCount: 1 },
  }

  test('terms (own and teammate, crit modes) are summed like the inventory formula', () => {
    const base = teamFormulaOptions({ inventory: inv, team, charKey: 'RaidenShogun', builds: [], workshop: [], includeWorkshop: false })
    const { objective, options } = resolveTarget('workshop:ws_t1', base, { workshop: [target], team }, 'RaidenShogun')
    expect(objective.length).toBe(3)
    const calc = inv.formula.build('RaidenShogun', options)
    const pool = buildPool(inv.artifacts(), { charKey: 'RaidenShogun', mainStats, excludeLocked: false, useOthersArtifacts: true })
    const problem = buildTargetProblem({ calc, objective, constraints: [], pool, setFilters: [] })
    const value = problem.score(inv.equipment('RaidenShogun')!.artifacts).target
    const q = inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg', options)!.avg
    const n1 = inv.formula.computeTarget('RaidenShogun', 'RaidenShogun.normal_0.dmg', options)!.crit
    const xl = inv.formula.computeTarget('Xiangling', 'Xiangling.normal_0.dmg', { ...options, team: ['RaidenShogun', 'Xiangling', 'Bennett', 'Xingqiu'] })!.nonCrit
    expect(value).toBeCloseTo(q + 3 * n1 + 2 * xl, 3)
    // same number as the Workshop's own evaluation, also with a target count
    const ws = evaluateTargetFormula(target, { items: [target], team: team.members, computeTarget: (k, id, o) => inv.formula.computeTarget(k, id, o) })
    expect(value).toBeCloseTo(ws.value, 3)
    const t2 = { ...target, assumptions: { ...target.assumptions, targetCount: 2 } }
    const r2 = resolveTarget('workshop:ws_t1', base, { workshop: [t2], team }, 'RaidenShogun')
    const p2 = buildTargetProblem({ calc: inv.formula.build('RaidenShogun', r2.options), objective: r2.objective, constraints: [], pool, setFilters: [] })
    expect(p2.score(inv.equipment('RaidenShogun')!.artifacts).target).toBeCloseTo(2 * value, 3)
    expect(() => resolveTarget('workshop:nope', base, { workshop: [target], team }, 'RaidenShogun')).toThrow()
  })

  test('a by-target job on a Workshop target scores the current build like evaluateTargetFormula', async () => {
    const res = await runOptimizeJob(job({ targetId: 'workshop:ws_t1' }), { inventory: inv, team, builds: [], workshop: [target], inlineSolver: true })
    expect(res.error).toBeUndefined()
    expect(res.status).toBe('done')
    const ws = evaluateTargetFormula(target, { items: [target], team: team.members, computeTarget: (k, id, o) => inv.formula.computeTarget(k, id, o) })
    expect(res.current!.targetValue).toBeCloseTo(ws.value, 3)
    expect(res.results![0]!.targetValue!).toBeGreaterThanOrEqual(res.current!.targetValue! - 1e-6)
    // a term that cannot resolve fails the job with the Workshop's reason
    const broken: TargetFormula = { ...target, id: 'ws_bad', terms: [{ enabled: true, source: 'RaidenShogun', hit: 'RaidenShogun.nope.dmg', multiplier: 1, mode: 'avg' }] }
    const bad = await runOptimizeJob(job({ targetId: 'workshop:ws_bad' }), { inventory: inv, team, builds: [], workshop: [broken], inlineSolver: true })
    expect(bad.status).toBe('error')
  })
})

describe('team context and actions', () => {
  test('candidate overrides: a teammate that loses a piece gets the replaced one (GO swap); saved builds stay', () => {
    const raiden = inv.character('RaidenShogun')!
    const xlCirclet = inv.character('Xiangling')!.equippedArtifacts.circlet
    const cand = { ...raiden.equippedArtifacts, circlet: xlCirclet }
    const o = candidateOverrides(inv, team, [], 'RaidenShogun', { artifactIds: cand })
    expect(o.RaidenShogun?.artifactIds?.circlet).toBe(xlCirclet)
    expect(o.Xiangling).toEqual({ artifactIds: { circlet: raiden.equippedArtifacts.circlet } })
    expect(o.Bennett).toBeUndefined()
    expect(pieceSource(inv, 'RaidenShogun', xlCirclet)).toEqual({ kind: 'other', from: 'Xiangling' })
    expect(pieceSource(inv, 'RaidenShogun', raiden.equippedArtifacts.flower)).toEqual({ kind: 'own' })
    // Xiangling on a saved build keeps it
    const saved: Build = {
      id: 'build_x',
      characterKey: 'Xiangling',
      name: 'x',
      weaponId: inv.character('Xiangling')!.equippedWeapon,
      artifactIds: { ...inv.character('Xiangling')!.equippedArtifacts },
      source: 'user',
      createdAt: 0,
    }
    const t2: Team = { ...team, loadouts: { ...team.loadouts, Xiangling: { kind: 'saved', buildId: 'build_x' } } }
    expect(candidateOverrides(inv, t2, [saved], 'RaidenShogun', { artifactIds: cand }).Xiangling).toBeUndefined()
    expect(effectiveEquipment(inv, t2, 'Xiangling', [saved]).artifactIds.circlet).toBe(xlCirclet)
  })

  test('equip: pieces move, the previous owner gets the swapped piece and is reported', () => {
    const raidenOld = { ...inv.character('RaidenShogun')!.equippedArtifacts }
    const xlCirclet = inv.character('Xiangling')!.equippedArtifacts.circlet
    const cand = { artifactIds: { ...raidenOld, circlet: xlCirclet } as Record<ArtifactSlotKey, string>, weaponId: inv.character('RaidenShogun')!.equippedWeapon }
    const r = equipCandidate(inv, 'RaidenShogun', cand)
    expect(r.ok).toBe(true)
    expect(r.changed).toEqual(['circlet'])
    expect(r.taken).toEqual([{ slot: 'circlet', artifactId: xlCirclet, from: 'Xiangling', receives: raidenOld.circlet }])
    expect(inv.character('RaidenShogun')!.equippedArtifacts.circlet).toBe(xlCirclet)
    expect(inv.character('Xiangling')!.equippedArtifacts.circlet).toBe(raidenOld.circlet)
    const b = candidateBuildInput('RaidenShogun', cand, 'Optimizer #1')
    expect(b).toMatchObject({ characterKey: 'RaidenShogun', source: 'optimizer', name: 'Optimizer #1' })
    expect(b.artifactIds.circlet).toBe(xlCirclet)
  })

  test('side by side: two configs, the candidate one with overrides', () => {
    const calls: BuildTeamConfigArgs[] = []
    const fake = (args: BuildTeamConfigArgs): GeneratedConfig => {
      calls.push(args)
      return { text: JSON.stringify(args.overrides ?? null), regions: {} as GeneratedConfig['regions'], lineSources: {}, unsupported: [], customContent: null, gcsimKeys: {} }
    }
    const xlCirclet = inv.character('Xiangling')!.equippedArtifacts.circlet
    const cand = { artifactIds: { ...inv.character('RaidenShogun')!.equippedArtifacts, circlet: xlCirclet }, weaponId: '' }
    const r = sideBySideConfigs({
      inventory: inv,
      team,
      version: { n: 1, rotation: '', options: { iterations: 100, swapDelay: 12 }, createdAt: 0 },
      workshop: [],
      builds: [],
      engineHasOsim: false,
      charKey: 'RaidenShogun',
      candidate: cand,
      buildTeamConfig: fake,
    })
    expect(calls.length).toBe(2)
    expect(calls[0]!.overrides).toBeUndefined()
    expect(JSON.parse(r.candidate.text).Xiangling.artifactIds.circlet).toBeDefined()
  })
})

describe('runOptimizeJob: hybrid (prefilter by target + simulation)', () => {
  /** Engine stub: team DPS = a deterministic function of the config text, noise from the seed only. */
  function engine(log: RunOptions[]): SimEngine {
    return {
      ready: async () => {},
      version: () => 'stub',
      validate: async () => ({ ok: true }),
      sample: async () => ({}),
      async run(config: string, opts?: RunOptions): Promise<RunOutput> {
        log.push(opts ?? {})
        let h = 0
        for (let i = 0; i < config.length; i++) h = (h * 31 + config.charCodeAt(i)) >>> 0
        const dps = 40000 + (h % 5000)
        const noise = (Number(opts?.seed) % 101) - 50
        return {
          result: {
            character_details: [{ name: 'raiden' }, { name: 'xiangling' }, { name: 'bennett' }, { name: 'xingqiu' }],
            statistics: { dps: { mean: dps + noise, sd: 900 }, character_dps: [{ mean: dps / 2, sd: 400 }, { mean: dps / 4, sd: 200 }, { mean: 1000, sd: 50 }, { mean: dps / 4 - 1000, sd: 200 }] },
          },
          seed: String(opts?.seed),
          iterations: opts?.iterations ?? 0,
          wallMs: 1,
        }
      },
    }
  }
  const buildTeamConfig = (args: BuildTeamConfigArgs): GeneratedConfig => ({
    text: `raiden ${JSON.stringify(args.overrides?.RaidenShogun?.artifactIds ?? 'current')}`,
    regions: {} as GeneratedConfig['regions'],
    lineSources: {},
    unsupported: [],
    customContent: null,
    gcsimKeys: { RaidenShogun: 'raiden', Xiangling: 'xiangling', Bennett: 'bennett', Xingqiu: 'xingqiu' },
  })

  test('top 40 by formula → successive halving → ranked by simulation with target ranks kept', async () => {
    const log: RunOptions[] = []
    const updates: Partial<OptimizeJob>[] = []
    const res = await runOptimizeJob(
      job({ mode: 'simulation', prefilter: { enabled: true, size: 40, targetId: 'RaidenShogun.burst.dmg' } }),
      {
        inventory: inv,
        team,
        builds: [],
        workshop: [],
        inlineSolver: true,
        sim: { engine: engine(log), version: { n: 3, rotation: '', options: { iterations: 1000, swapDelay: 12 }, createdAt: 0 }, engineHasOsim: false, buildTeamConfig, concurrency: 2 },
      },
      { onUpdate: (p) => updates.push(p) }
    )
    expect(res.status).toBe('done')
    expect(res.scriptVersion).toBe(3)
    expect(res.counts?.candidates).toBe(40)
    const results = res.results!
    expect(results.length).toBe(40)
    // 40 + 1 (current) runs of 100, 10 + 1 of 300, 10 + 1 of 1000
    expect(log.map((o) => o.iterations)).toEqual([...Array(41).fill(100), ...Array(11).fill(300), ...Array(11).fill(1000)])
    expect(new Set(log.slice(0, 41).map((o) => o.seed)).size).toBe(1)
    // sim ranks: the 10 finalists first, by pooled mean
    const finalists = results.slice(0, 10)
    finalists.forEach((r, i) => {
      expect(r.simRank).toBe(i + 1)
      expect(r.sim!.iterations).toBe(1400)
      expect(r.sim!.round).toBe(2)
      if (i) expect(finalists[i - 1]!.sim!.mean).toBeGreaterThanOrEqual(r.sim!.mean)
      expect(r.targetRank).toBeGreaterThanOrEqual(1)
      expect(r.sim!.members?.['Xiangling']).toBeDefined()
    })
    expect(results[39]!.sim!.iterations).toBe(100)
    expect(new Set(results.map((r) => r.targetRank)).size).toBe(40)
    expect(res.current!.sim!.iterations).toBe(1400)
    // interim ranking was published while running
    expect(updates.some((u) => u.results?.some((r) => r.sim) && u.status === undefined)).toBe(true)
  })

  test('refuses a character whose build the script writes, and notes fixed teammates', async () => {
    const script = (rotation: string) => ({ n: 2, rotation, options: { iterations: 1000, swapDelay: 12 }, createdAt: 0 })
    const ctx = (rotation: string, log: RunOptions[] = []) => ({
      inventory: inv,
      team,
      builds: [],
      workshop: [],
      inlineSolver: true,
      sim: { engine: engine(log), version: script(rotation), engineHasOsim: false, buildTeamConfig },
    })
    const log: RunOptions[] = []
    const refused = await runOptimizeJob(
      job({ mode: 'simulation', prefilter: { enabled: true, size: 10, targetId: 'RaidenShogun.burst.dmg' } }),
      ctx('raiden char lvl=90/90 cons=0 talent=9,9,9;\nraiden add weapon="engulfinglightning" refine=1 lvl=90/90;', log),
    )
    expect(refused.status).toBe('error')
    expect(refused.error).toMatch(/^Raiden Shogun's build comes from the script/)
    expect(log).toEqual([])
    const ok = await runOptimizeJob(
      job({ mode: 'simulation', prefilter: { enabled: true, size: 10, targetId: 'RaidenShogun.burst.dmg' } }),
      ctx('bennett char lvl=90/90 cons=6 talent=9,13,13;'),
    )
    expect(ok.status).toBe('done')
    expect(ok.notes).toEqual(['Bennett is simulated with the build written in the script'])
  })

  test('without prefilter, too many builds is an error that says what to do', async () => {
    const res = await runOptimizeJob(job({ mode: 'simulation', prefilter: { enabled: false, size: 200, targetId: 'RaidenShogun.burst.dmg' } }), {
      inventory: inv,
      team,
      builds: [],
      workshop: [],
      inlineSolver: true,
      sim: { engine: engine([]), version: { n: 1, rotation: '', options: { iterations: 1000, swapDelay: 12 }, createdAt: 0 }, engineHasOsim: false, buildTeamConfig },
    })
    expect(res.status).toBe('error')
    expect(res.error).toMatch(/Prefilter by target/)
  })
})
