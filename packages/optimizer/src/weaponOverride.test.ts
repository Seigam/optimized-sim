// The optimized character's weapon override (Team.weaponOverrides) in "by target" and by simulation: every candidate
// wields the beta weapon (Lv 90 base ATK + substat, its passive as formula buffs); the weapon itself is not optimized.
import type { BuildTeamConfigArgs, GeneratedConfig } from '@osim/config-gen'
import type { CustomWeapon, OptimizeJob, RunOptions, RunOutput, SimEngine, Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { newWeapon } from '@osim/workshop'
import { beforeAll, describe, expect, test } from 'vitest'
import { runOptimizeJob } from './run'
import { teamFormulaOptions, weaponOverrideBlock } from './team'

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

const R = 'RaidenShogun' as const
const BURST = 'RaidenShogun.burst.dmg'
const mainStats = { sands: ['enerRech_', 'atk_'], goblet: ['electro_dmg_', 'atk_'], circlet: ['critRate_', 'critDMG_'] }
const beta: CustomWeapon = {
  ...newWeapon('Beta · new polearm', 'polearm'),
  id: 'wsw_beta',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  passive: [
    {
      text: '',
      scope: 'character',
      appliesTo: 'wearer',
      effects: [{ stat: 'burst_dmg_', values: [20, 25, 30, 35, 40] }],
      timing: { kind: 'permanent' },
    },
  ],
}
const team = (weaponOverrides?: Team['weaponOverrides']): Team => ({
  id: 'team_1',
  name: 'Raiden',
  members: [R, 'Bennett'],
  loadouts: { [R]: { kind: 'equipped' }, Bennett: { kind: 'equipped' } },
  scriptId: 'script_1',
  workshop: { buffIds: [], customCharacterIds: [] },
  ...(weaponOverrides ? { weaponOverrides } : {}),
  tags: [],
  createdAt: 0,
  updatedAt: 0,
})
const override: Team['weaponOverrides'] = { [R]: { weaponId: beta.id, refinement: 3 } }
const job = (patch: Partial<OptimizeJob> = {}): OptimizeJob => ({
  id: 'opt_1',
  teamId: 'team_1',
  targetCharacter: R,
  mode: 'target',
  prefilter: null,
  targetId: BURST,
  simGoal: 'team_dps',
  constraints: [],
  setFilters: [],
  mainStats,
  options: {
    useOthersArtifacts: false,
    excludeLocked: false,
    includeWorkshop: false,
    itersPerCandidate: 30,
    resultCount: 5,
    successiveHalving: false,
  },
  status: 'idle',
  progress: { phase: '', done: 0, total: 0 },
  results: [],
  createdAt: 0,
  ...patch,
})

describe('weapon override in the optimizer', () => {
  test('teamFormulaOptions carries the beta weapon and its passive at the refinement', () => {
    const options = teamFormulaOptions({
      inventory: inv,
      team: team(override),
      charKey: R,
      builds: [],
      workshop: [beta],
      includeWorkshop: false,
    })
    expect(options.weapons).toEqual({ [R]: { baseAtk: 608, substat: { key: 'critRate_', value: 33.1 } } })
    expect(options.buffs).toEqual([{ stat: 'burst_dmg_', value: 30 }])
    expect(weaponOverrideBlock(team(override), R, [beta])).toBeUndefined()
    expect(weaponOverrideBlock(team(override), R, [])).toMatch(/no longer exists.*Choose another weapon/)
    expect(weaponOverrideBlock(team(override), R, [{ ...beta, weaponType: 'sword' }])).toMatch(/is a Sword/)
  })

  test('by target: notes the override, values = formula with the beta weapon; a broken override blocks the job', async () => {
    const t = team(override)
    const res = await runOptimizeJob(job(), {
      inventory: inv,
      team: t,
      builds: [],
      workshop: [beta],
      inlineSolver: true,
    })
    expect(res.status).toBe('done')
    expect(res.notes).toContain(
      'Raiden Shogun wields the beta weapon "Beta · new polearm R3" (weapon override) in every candidate',
    )
    const options = teamFormulaOptions({
      inventory: inv,
      team: t,
      charKey: R,
      builds: [],
      workshop: [beta],
      includeWorkshop: false,
    })
    const best = res.results![0]!
    expect(best.targetValue).toBeCloseTo(
      inv.formula.computeTarget(R, BURST, { ...options, equipment: { artifactIds: best.artifactIds } })!.avg,
      6,
    )
    // the same artifacts with the equipped weapon score differently
    const plain = inv.formula.computeTarget(R, BURST, {
      team: ['Bennett'],
      equipment: { artifactIds: best.artifactIds },
    })!.avg
    expect(Math.abs(plain - best.targetValue!)).toBeGreaterThan(1)
    const broken = await runOptimizeJob(job(), {
      inventory: inv,
      team: t,
      builds: [],
      workshop: [],
      inlineSolver: true,
    })
    expect(broken.status).toBe('error')
    expect(broken.error).toMatch(/no longer exists/)
  })

  test('simulation: every candidate config carries the override', async () => {
    const seen: BuildTeamConfigArgs[] = []
    const fake = (args: BuildTeamConfigArgs): GeneratedConfig => {
      seen.push(args)
      return {
        text: 'x',
        regions: {} as GeneratedConfig['regions'],
        lineSources: {},
        unsupported: [],
        customContent: null,
        gcsimKeys: {},
      }
    }
    const engine: SimEngine = {
      ready: async () => {},
      version: () => 'e',
      validate: async () => ({ ok: true }),
      run: async (_cfg: string, o?: RunOptions): Promise<RunOutput> => ({
        result: {
          statistics: { dps: { mean: 1000, sd: 1 }, character_dps: [{ mean: 500, sd: 1 }] },
          character_details: [{ name: 'raidenshogun' }],
        },
        seed: o?.seed ?? '1',
        iterations: o?.iterations ?? 1,
        wallMs: 1,
      }),
      sample: async () => ({}),
    }
    const version = { n: 1, rotation: 'raidenshogun burst;', options: { iterations: 100, swapDelay: 12 }, createdAt: 0 }
    const res = await runOptimizeJob(
      job({ mode: 'simulation', prefilter: { enabled: true, size: 6, targetId: BURST } }),
      {
        inventory: inv,
        team: team(override),
        builds: [],
        workshop: [beta],
        inlineSolver: true,
        sim: { engine, version, engineHasOsim: true, buildTeamConfig: fake },
      },
    )
    expect(res.status).toBe('done')
    expect(seen.length).toBeGreaterThan(1)
    for (const a of seen) expect(a.team.weaponOverrides).toEqual(override)
  })
})
