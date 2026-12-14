import type { EnergyCharacterSamples, EnergyNeeds, Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  DEFAULT_ENERGY_PERCENTILE,
  ER_SUBSTAT_ROLL,
  energyConstraintNote,
  energyPercentile,
  energyPercentileLabel,
  energyRequirement,
  engineEffectiveEr,
  memberEnergy,
  memberFormulaEr,
  memberSamples,
  noBurstsCounted,
  roundUpTenth,
  unreachableShare,
} from './energy'
import { teamFormulaOptions } from './team'

/** 1 … n in a shuffled order (the percentile must sort). */
const shuffled = (n: number, f: (i: number) => number | null = (i) => i) => {
  const xs = Array.from({ length: n }, (_, i) => f(i + 1))
  for (let i = xs.length - 1; i > 0; i--) {
    const j = (i * 7919) % (i + 1)
    ;[xs[i], xs[j]] = [xs[j]!, xs[i]!]
  }
  return xs
}

describe('percentiles', () => {
  test('read like gcsim: sorted, index floor(n × p), the last for 100', () => {
    const xs = shuffled(10)
    expect(energyPercentile(xs, 50)).toBe(6) // index 5
    expect(energyPercentile(xs, 80)).toBe(9) // index 8 — gcsim percentile(arr, 0.8)
    expect(energyPercentile(xs, 95)).toBe(10) // index 9
    expect(energyPercentile(xs, 100)).toBe(10)
    expect(energyPercentile([0.3], 80)).toBe(0.3)
    expect(energyPercentile([], 80)).toBeUndefined()
    expect(DEFAULT_ENERGY_PERCENTILE).toBe(80)
  })

  test('nulls are not reachable: they sort above every number and have a share', () => {
    // 10 iterations, 2 unreachable
    const xs = shuffled(10, (i) => (i > 8 ? null : i / 10))
    expect(unreachableShare(xs)).toBeCloseTo(0.2, 9)
    expect(energyPercentile(xs, 50)).toBeCloseTo(0.6, 9)
    expect(energyPercentile(xs, 80)).toBeNull() // index 8 is the first null
    expect(energyPercentile(xs, 100)).toBeNull()
    expect(unreachableShare([])).toBe(0)
    expect(unreachableShare([1, Number.NaN])).toBe(0.5)
  })

  test('labels', () => {
    expect([50, 80, 95, 100].map(energyPercentileLabel)).toEqual([
      'Median',
      '80% of iterations',
      '95% of iterations',
      'Every iteration',
    ])
    expect(energyConstraintNote({ min: 141, percentile: 80 })).toBe('ER ≥ 141% from the rotation (80% of iterations)')
    expect(energyConstraintNote({ min: 141.25, percentile: 50 })).toBe('ER ≥ 141.3% from the rotation (median)')
    expect(energyConstraintNote({ min: 120, percentile: 100 })).toBe('ER ≥ 120% from the rotation (every iteration)')
  })

  test("an ER roll is GO's mean 5★ ER substat roll (≈ gcsim's 0.0551)", () => {
    expect(ER_SUBSTAT_ROLL).toBeCloseTo(5.505, 3)
    expect(roundUpTenth(141.21)).toBe(141.3)
    expect(roundUpTenth(141.2)).toBe(141.2)
  })
})

/**
 * Samples as the engine reports them: `needed` per iteration (null = not reachable), the ER the particles arrived with
 * (`had`, which includes the config's osim_buff lines) and the starting ER `er` (read before the script runs, without
 * them): additional = needed − had.
 */
const samples = (
  key: string,
  needed: (number | null)[],
  had: number,
  er = had,
  patch: Partial<EnergyCharacterSamples> = {},
): EnergyCharacterSamples => ({
  key,
  energyMax: 60,
  er,
  erNeeded: needed,
  additional: needed.map((n) => (n === null ? null : n - had)),
  bursts: needed.map(() => 2),
  ...patch,
})

// Keqing (inventory, built from the inventory), Pingmo (Workshop character bound to the engine's pingmo; a beta set's
// +20% ER comes from an osim_buff line, so her `er` is 2.10 but her particles arrive with 2.30), a generic Workshop
// character (osimcustom1) and Xingqiu, whose build the script writes
const record = (patch: Partial<EnergyNeeds> = {}): EnergyNeeds => ({
  teamId: 'team_1',
  scriptVersion: 4,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e1' },
  engine: { version: 'e1', osim: '0.7.0' },
  seed: '1',
  iterations: 10,
  includeFirstBurst: false,
  createdAt: 1_700_000_000_000,
  gcsimKeys: { Keqing: 'keqing', 'custom:pingmo1': 'pingmo', 'custom:ws2': 'osimcustom1', Xingqiu: 'xingqiu' },
  formulaEr: { Keqing: 135.2 },
  characters: [
    // the engine counts 1.30 ER (a permanent buff the formula lacks): additional is relative to that
    samples(
      'keqing',
      shuffled(10, (i) => 1.3 + (i - 5) / 100),
      1.3,
    ),
    samples(
      'pingmo',
      shuffled(10, (i) => (i <= 9 ? 2.0 + i / 100 : null)),
      2.3,
      2.1,
    ),
    samples(
      'osimcustom1',
      shuffled(10, () => 1.4),
      1.0,
    ),
    samples(
      'xingqiu',
      shuffled(10, (i) => 1.6 + i / 100),
      1.8,
    ),
  ],
  ...patch,
})

describe('members', () => {
  test('map engine characters to members by the gcsim keys of the run', () => {
    const r = record()
    expect(memberSamples(r, 'Keqing')?.key).toBe('keqing')
    expect(memberSamples(r, 'custom:pingmo1')?.key).toBe('pingmo')
    expect(memberSamples(r, 'custom:ws2')?.key).toBe('osimcustom1')
    expect(memberSamples(r, 'Bennett')).toBeUndefined() // added to the team after the run
    const missing = memberEnergy({ record: r, member: 'Bennett', percentile: 80 })
    expect(missing).toMatchObject({ samples: undefined, required: undefined, margin: undefined, unreachable: 0 })
  })

  test('inventory member: required = the formula ER at the run + additional × 100; ER now is the current formula ER', () => {
    const r = record()
    // additional at 80%: index 8 of (−0.04 … 0.05) = 0.04
    const k = memberEnergy({ record: r, member: 'Keqing', percentile: 80, erNow: 135.2 })
    expect(k.basis).toBe('formula')
    expect(k.erBase).toBe(135.2)
    expect(k.required).toBeCloseTo(139.2, 9)
    expect(k.erNow).toBe(135.2)
    expect(k.margin).toBeCloseTo(-4, 9)
    expect(k.rolls).toBeCloseTo(-4 / ER_SUBSTAT_ROLL, 9)
    // the engine's absolute ER needed is reported as well (GO units)
    expect(k.erNeeded).toBeCloseTo(134, 9)
    expect(k.bursts).toBe(2)
    expect(k.energyMax).toBe(60)
    expect(k.noBursts).toBe(false)
    // the constraint is rounded up to 0.1
    expect(energyRequirement({ record: r, member: 'Keqing', percentile: 80, erNow: 135.2 })).toBe(139.2)
    // a build changed since the run: the requirement stays, the margin follows the build
    const later = memberEnergy({ record: r, member: 'Keqing', percentile: 80, erNow: 150 })
    expect(later.required).toBeCloseTo(139.2, 9)
    expect(later.margin).toBeCloseTo(10.8, 9)
    // median / every iteration
    expect(memberEnergy({ record: r, member: 'Keqing', percentile: 50, erNow: 135.2 }).required).toBeCloseTo(136.2, 9)
    expect(memberEnergy({ record: r, member: 'Keqing', percentile: 100, erNow: 135.2 }).required).toBeCloseTo(140.2, 9)
  })

  test("with the team's Workshop buffs the formula base is the one read with them", () => {
    const r = record({ formulaErWorkshop: { Keqing: 155.2 } })
    expect(
      memberEnergy({ record: r, member: 'Keqing', percentile: 80, erNow: 155.2, includeWorkshop: true }).required,
    ).toBeCloseTo(159.2, 9)
    expect(memberEnergy({ record: r, member: 'Keqing', percentile: 80, erNow: 135.2 }).required).toBeCloseTo(139.2, 9)
  })

  test('Workshop characters (engine-bound Pingmo, osimcustom<n>) and script builds: the absolute ER needed vs the ER in the run', () => {
    const r = record()
    // Pingmo: ER needed at 50% = index 5 of (2.01 … 2.09, null) = 2.06; she had 2.30 (not her `er` 2.10)
    const p = memberEnergy({ record: r, member: 'custom:pingmo1', percentile: 50, erNow: 999 })
    expect(p.basis).toBe('engine')
    expect(p.erBase).toBeUndefined()
    expect(p.erNow).toBeCloseTo(230, 9) // the ER in the run; the caller's erNow is ignored for engine members
    expect(p.required).toBeCloseTo(206, 9)
    expect(p.margin).toBeCloseTo(24, 9)
    expect(p.unreachable).toBeCloseTo(0.1, 9)
    // what `er + additional` would have said (her osim_buff ER missing) is not used
    expect(p.required).not.toBeCloseTo(210 + (2.06 - 2.3) * 100, 3)
    // 95%: index 9 is the unreachable iteration
    const p95 = memberEnergy({ record: r, member: 'custom:pingmo1', percentile: 95 })
    expect(p95.required).toBeNull()
    expect(p95.erNeeded).toBeNull()
    expect(p95.margin).toBeUndefined()
    expect(energyRequirement({ record: r, member: 'custom:pingmo1', percentile: 95 })).toBeUndefined()
    // a generic Workshop character
    const ws = memberEnergy({ record: r, member: 'custom:ws2', percentile: 80 })
    expect(ws.required).toBeCloseTo(140, 9)
    expect(ws.erNow).toBeCloseTo(100, 9)
    // Xingqiu's build is written by the script (no formula ER recorded): 1.69 needed at 80%, 1.80 in the run
    const x = memberEnergy({ record: r, member: 'Xingqiu', percentile: 80, erNow: 120 })
    expect(x.basis).toBe('engine')
    expect(x.required).toBeCloseTo(169, 9)
    expect(x.erNow).toBeCloseTo(180, 9)
  })

  test('the ER in the run is the median over iterations with a counted, reachable burst', () => {
    const s = samples('pingmo', [2.0, 2.1, null, 1], 2.3, 2.1, { bursts: [2, 2, 2, 0] })
    s.additional = [-0.3, -0.1, null, 1 - 2.1] // a slower window had 2.20; the burst-less iteration reports 1 − er
    expect(engineEffectiveEr(s)).toBeCloseTo(2.25, 9)
    expect(engineEffectiveEr(samples('x', [null, null], 1.5))).toBeUndefined()
  })

  test('no burst counted in any iteration (the rotation waits for energy): no requirement, said explicitly', () => {
    const waiting = samples(
      'keqing',
      shuffled(10, () => 1),
      1.3,
      1.3,
      { bursts: Array(10).fill(0) },
    )
    waiting.additional = waiting.additional.map(() => 1 - 1.3)
    const r = record({ characters: [waiting] })
    expect(noBurstsCounted(waiting)).toBe(true)
    const k = memberEnergy({ record: r, member: 'Keqing', percentile: 80, erNow: 135.2 })
    expect(k).toMatchObject({ noBursts: true, required: undefined, margin: undefined, rolls: undefined, bursts: 0 })
    expect(energyRequirement({ record: r, member: 'Keqing', percentile: 80, erNow: 135.2 })).toBeUndefined()
    // some iterations without a burst are just low values
    expect(noBurstsCounted({ ...waiting, bursts: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0] })).toBe(false)
  })

  test('never below 100%: a character with ER to spare needs the base only', () => {
    // the formula sees less ER than the engine had (1.80): additional = 1 − 1.80
    const r = record({
      characters: [
        samples(
          'keqing',
          shuffled(10, () => 1),
          1.8,
        ),
      ],
    })
    expect(memberEnergy({ record: r, member: 'Keqing', percentile: 80, erNow: 135.2 }).required).toBe(100)
  })
})

describe('formula ER at the run', () => {
  let inv: Inventory
  beforeAll(() => {
    inv = fixtureInventory()
  })
  const team: Team = {
    id: 'team_1',
    name: 'Raiden National',
    members: ['RaidenShogun', 'Xiangling', 'Bennett', 'Xingqiu'],
    loadouts: {},
    scriptId: 'script_1',
    workshop: { buffIds: [], customCharacterIds: [] },
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  }

  test('inventory members in their team; members whose build the script writes are left out', () => {
    const { formulaEr, formulaErWorkshop } = memberFormulaEr({
      inventory: inv,
      team,
      builds: [],
      workshop: [],
      rotation: 'xingqiu char lvl=90/90 cons=6 talent=9,9,9;\nraiden burst;',
    })
    expect(formulaErWorkshop).toBeUndefined()
    expect(Object.keys(formulaEr).sort()).toEqual(['Bennett', 'RaidenShogun', 'Xiangling'])
    const raiden = inv.formula.computeCharacterStats(
      'RaidenShogun',
      teamFormulaOptions({
        inventory: inv,
        team,
        charKey: 'RaidenShogun',
        builds: [],
        workshop: [],
        includeWorkshop: false,
      }),
    )['enerRech_']!
    expect(formulaEr.RaidenShogun).toBeCloseTo(raiden, 9)
    expect(raiden).toBeGreaterThan(100)
  })
})
