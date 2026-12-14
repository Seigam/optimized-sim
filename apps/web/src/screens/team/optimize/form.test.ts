// The rotation's ER constraint in the Optimize form: on by default when the character has a requirement, a manual ER
// constraint replaces it, it can be switched off, jobInput adds it, formFromJob restores it.
import { defaultSettings, type OptimizeJob, type OptimizeJobEnergy } from '@osim/core'
import { describe, expect, test } from 'vitest'
import { energyConstraintState, formFromJob, jobInput, type OptimizeForm } from './form'

const form = (patch: Partial<OptimizeForm> = {}): OptimizeForm => ({
  mode: 'simulation',
  prefilter: true,
  prefilterSize: 200,
  simGoal: 'team_dps',
  targetId: 'RaidenShogun.burst.dmg',
  constraints: [{ stat: 'critRate_', min: 60 }],
  setFilters: [],
  setChoices: [{ kind: 'rainbow' }],
  mainStats: { sands: ['enerRech_'], goblet: ['electro_dmg_'], circlet: ['critRate_'] },
  useOthersArtifacts: true,
  excludeLocked: false,
  includeWorkshop: false,
  itersPerCandidate: 300,
  resultCount: 20,
  energyConstraint: true,
  ...patch,
})

const req: OptimizeJobEnergy = { min: 141.3, percentile: 80, computedAt: 1_700_000_000_000, scriptVersion: 4 }

describe('energyConstraintState', () => {
  test('on by default with a requirement; none without one', () => {
    expect(energyConstraintState(form(), req)).toBe('on')
    expect(energyConstraintState(form(), undefined)).toBe('none')
  })
  test('a manual ER constraint replaces it; it can be switched off', () => {
    expect(energyConstraintState(form({ constraints: [{ stat: 'enerRech_', min: 200 }] }), req)).toBe('replaced')
    expect(energyConstraintState(form({ energyConstraint: false }), req)).toBe('off')
    // a manual one wins even while switched off
    expect(
      energyConstraintState(form({ energyConstraint: false, constraints: [{ stat: 'enerRech_', min: 200 }] }), req),
    ).toBe('replaced')
  })
})

describe('jobInput', () => {
  test('adds ER ≥ min to the constraints and says where it came from', () => {
    const j = jobInput(form(), 'team_1', 'RaidenShogun', defaultSettings, req)
    expect(j.constraints).toEqual([
      { stat: 'critRate_', min: 60 },
      { stat: 'enerRech_', min: 141.3 },
    ])
    expect(j.energy).toEqual(req)
  })
  test('switched off, replaced or without a requirement: the job has no energy and only the manual constraints', () => {
    for (const [f, r] of [
      [form({ energyConstraint: false }), req],
      [form({ constraints: [{ stat: 'enerRech_', min: 200 }] }), req],
      [form(), undefined],
    ] as const) {
      const j = jobInput(f, 'team_1', 'RaidenShogun', defaultSettings, r)
      expect('energy' in j).toBe(false)
      expect(j.constraints).toEqual(f.constraints)
    }
  })
})

describe('formFromJob', () => {
  const asJob = (f: OptimizeForm, r?: OptimizeJobEnergy): OptimizeJob => ({
    ...jobInput(f, 'team_1', 'RaidenShogun', defaultSettings, r),
    id: 'opt_1',
    createdAt: 1,
  })

  test('restores the rotation constraint switched on, without its entry among the manual constraints', () => {
    const restored = formFromJob(asJob(form(), req), form({ constraints: [], energyConstraint: false }))
    expect(restored.constraints).toEqual([{ stat: 'critRate_', min: 60 }])
    expect(restored.energyConstraint).toBe(true)
    // and the job it makes again is the same
    expect(jobInput(restored, 'team_1', 'RaidenShogun', defaultSettings, req).constraints).toEqual(
      asJob(form(), req).constraints,
    )
  })

  test('stored jobs without the field keep working: manual constraints as they are, the default for the switch', () => {
    const old = asJob(form({ constraints: [{ stat: 'enerRech_', min: 220 }] }))
    expect('energy' in old).toBe(false)
    const restored = formFromJob(old, form({ constraints: [] }))
    expect(restored.constraints).toEqual([{ stat: 'enerRech_', min: 220 }])
    expect(restored.energyConstraint).toBe(true)
    expect(energyConstraintState(restored, req)).toBe('replaced')
  })
})
