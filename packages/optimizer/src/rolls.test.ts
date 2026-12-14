import { type BuildTeamConfigArgs, buildTeamConfig, type GeneratedConfig } from '@osim/config-gen'
import type { RunOptions, RunOutput, ScriptVersion, SimEngine, Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { describe, expect, test } from 'vitest'
import { ER_SUBSTAT_ROLL } from './energy'
import {
  currentDistribution,
  DEFAULT_MOVABLE,
  erFloorRolls,
  findScriptStatsLine,
  guessMainStats,
  MAIN_STAT_CHOICES,
  MAIN_STAT_VALUE,
  type MainStats,
  mainStatPart,
  ROLL_VALUE,
  type RollDistribution,
  type RollEval,
  type RollSpace,
  type RollStat,
  renderStatsLine,
  replaceStatsLine,
  rollGainThreshold,
  rollKey,
  rollSpace,
  runRollOptimization,
  type ScriptStatsLine,
  searchRolls,
  statsWithRolls,
} from './rolls'
import { isAbortError } from './solve'

const PINGMO =
  'pingmo add stats hp=5079 atk=329 atk%=0.565 hydro%=0.466 er=1.1008 cr=0.416 cd=0.8093 hp%=0.105 def%=0.073 def=44;'
const KEQING = 'keqing add stats def%=0.051 def=44 hp=4989 atk=327 atk%=0.852 em=40 cr=0.793 cd=1.151 electro%=0.466;'

/** A pasted gcsim config: characters, options, energy, enemy, aliases in the rotation. */
const PASTED = `pingmo char lvl=90/90 cons=0 talent=9,9,9;
pingmo add weapon="favoniuslance" refine=3 lvl=90/90;
pingmo add set="emblemofseveredfate" count=4;
${PINGMO}

keqing char lvl=100/100 cons=6 talent=10,10,10;
keqing add weapon="beyondthechrysalis" refine=5 lvl=90/90;
keqing add set="thundersoother" count=4;
${KEQING}

options iteration=10000 swap_delay=12;
target lvl=110 resist=0.1 radius=2 pos=0,2.4 hp=21370000000;

active pingmo;
pingmo skill, burst;
keq skill, burst, skill, dash, attack, charge;
`

const line = (rotation: string, key: string): ScriptStatsLine => {
  const r = findScriptStatsLine(rotation, key)
  if (!('line' in r)) throw new Error(r.problem)
  return r.line
}
const problem = (rotation: string, key: string): string => {
  const r = findScriptStatsLine(rotation, key)
  if (!('problem' in r)) throw new Error('expected a problem')
  return r.problem
}

describe('roll values', () => {
  test('average 5★ substat rolls come from GO (mean of the four tiers), in gcsim units', () => {
    expect(ROLL_VALUE.er).toBeCloseTo(0.05505, 8)
    expect(ROLL_VALUE.er * 100).toBeCloseTo(ER_SUBSTAT_ROLL, 8)
    expect(ROLL_VALUE.cr).toBeCloseTo(0.03305, 8)
    expect(ROLL_VALUE.cd).toBeCloseTo(0.06605, 8)
    expect(ROLL_VALUE['atk%']).toBeCloseTo(0.04955, 8)
    expect(ROLL_VALUE['hp%']).toBeCloseTo(0.04955, 8)
    expect(ROLL_VALUE['def%']).toBeCloseTo(0.06195, 8)
    expect(ROLL_VALUE.em).toBeCloseTo(19.815, 6)
    expect(ROLL_VALUE.atk).toBeCloseTo(16.535, 6)
    expect(ROLL_VALUE.hp).toBeCloseTo(253.94, 6)
    expect(ROLL_VALUE.def).toBeCloseTo(19.675, 6)
  })

  test('5★ +20 main stats, gcsim keys', () => {
    expect(MAIN_STAT_VALUE).toMatchObject({
      hp: 4780,
      atk: 311,
      er: 0.518,
      'atk%': 0.466,
      'hp%': 0.466,
      'def%': 0.583,
      em: 186.5,
      cr: 0.311,
      cd: 0.622,
      heal: 0.359,
      'phys%': 0.583,
      'hydro%': 0.466,
      'electro%': 0.466,
      'dendro%': 0.466,
    })
    expect(MAIN_STAT_CHOICES.sands).toEqual(['er', 'atk%', 'hp%', 'def%', 'em'])
    expect(MAIN_STAT_CHOICES.goblet).toHaveLength(12)
    expect(MAIN_STAT_CHOICES.circlet).toContain('heal')
    // every choice has a value
    for (const k of [...MAIN_STAT_CHOICES.sands, ...MAIN_STAT_CHOICES.goblet, ...MAIN_STAT_CHOICES.circlet])
      expect(MAIN_STAT_VALUE[k], k).toBeGreaterThan(0)
  })
})

describe('findScriptStatsLine', () => {
  test('finds the member by its gcsim key, aliases resolved, with offsets and values as written', () => {
    const p = line(PASTED, 'pingmo')
    expect(p.text).toBe(PINGMO)
    expect(PASTED.slice(p.from, p.to)).toBe(PINGMO)
    expect(p.stats).toEqual({
      hp: 5079,
      atk: 329,
      'atk%': 0.565,
      'hydro%': 0.466,
      er: 1.1008,
      cr: 0.416,
      cd: 0.8093,
      'hp%': 0.105,
      'def%': 0.073,
      def: 44,
    })
    const aliased = PASTED.replace('keqing add stats', 'keq add stats')
    const k = line(aliased, 'keqing')
    expect(k.gcsimKey).toBe('keqing')
    expect(k.text).toBe(KEQING.replace('keqing', 'keq'))
    expect(k.stats['electro%']).toBe(0.466)
    // the key may be given as an alias too
    expect(line(PASTED, 'keq').from).toBe(line(PASTED, 'keqing').from)
  })

  test('a statement over several lines, with comments, label and repeated keys (gcsim adds them up)', () => {
    const rot = [
      'keqing char lvl=90/90 cons=0 talent=9,9,9;',
      'keqing add stats hp=4780 atk=311 # main stats',
      '   atk%=0.466 electro%=0.466',
      '   // substats',
      '   cr=0.311 label=main cr=0.2 cd=.5;',
      'keqing add set="thundersoother" count=4;',
    ].join('\n')
    const l = line(rot, 'keqing')
    expect(l.text.split('\n')).toHaveLength(4)
    expect(l.text.endsWith('cd=.5;')).toBe(true)
    expect(l.stats).toEqual({ hp: 4780, atk: 311, 'atk%': 0.466, 'electro%': 0.466, cr: 0.511, cd: 0.5 })
  })

  test('problems: none, several, unreadable', () => {
    expect(problem('keqing char lvl=90/90;\nkeqing add set="thundersoother" count=4;', 'keqing')).toMatch(
      /no "keqing add stats/,
    )
    expect(problem(`${KEQING}\nkeqing add stats cr=0.1;`, 'keqing')).toMatch(/2 "add stats" statements \(lines 1, 2\)/)
    expect(problem('keqing char lvl=90/90;\nkeqing add stats cr=abc cd=0.5;', 'keqing')).toMatch(
      /^Line 2: the value of "cr" is not a number/,
    )
    expect(problem('keqing add stats crit=0.5;', 'keqing')).toMatch(/"crit" is not a gcsim stat/)
    expect(problem('keqing add stats random rarity=5 sand=atk% goblet=electro% circlet=cr;', 'keqing')).toMatch(
      /random/,
    )
    expect(problem('keqing add stats cr=;', 'keqing')).toMatch(/not a number/)
    // another member's statement is not this one's
    expect(problem(PINGMO, 'keqing')).toMatch(/no "keqing add stats/)
  })
})

describe('guessMainStats', () => {
  test('Pingmo: ER sands (20 ER rolls in all vs 11.4 ATK%), Hydro goblet, CRIT Rate circlet', () => {
    expect(guessMainStats(line(PASTED, 'pingmo').stats, 'hydro')).toEqual({
      sands: 'er',
      goblet: 'hydro%',
      circlet: 'cr',
    })
  })

  test('Keqing: ATK% sands (the only one the totals hold), Electro goblet, CRIT Rate circlet (24.0 vs 17.4 rolls)', () => {
    expect(guessMainStats(line(PASTED, 'keqing').stats, 'electro')).toEqual({
      sands: 'atk%',
      goblet: 'electro%',
      circlet: 'cr',
    })
  })

  test('other shapes: double ATK%, CRIT DMG circlet, HP% vs EM sands, Physical goblet, Healing circlet', () => {
    expect(guessMainStats({ hp: 4780, atk: 311, 'atk%': 1.03, cr: 0.6, cd: 1.0 }, 'pyro')).toEqual({
      sands: 'atk%',
      goblet: 'atk%',
      circlet: 'cr',
    })
    expect(guessMainStats({ hp: 4780, atk: 311, 'atk%': 0.6, 'pyro%': 0.466, cr: 0.3, cd: 1.3 }, 'pyro')).toEqual({
      sands: 'atk%',
      goblet: 'pyro%',
      circlet: 'cd',
    })
    // Hu Tao: 15.5 HP% rolls in all vs 13.4 EM → HP% sands
    expect(
      guessMainStats({ hp: 4780, atk: 311, 'hp%': 0.766, em: 266.5, 'pyro%': 0.466, cr: 0.611, cd: 1.2 }, 'pyro'),
    ).toEqual({ sands: 'hp%', goblet: 'pyro%', circlet: 'cr' })
    expect(guessMainStats({ hp: 4780, atk: 311, 'atk%': 0.6, 'phys%': 0.583, cr: 0.5, cd: 1.0 }, 'cryo').goblet).toBe(
      'phys%',
    )
    expect(guessMainStats({ hp: 4780, atk: 311, 'hp%': 1.0, er: 0.3, heal: 0.359 }, 'hydro')).toEqual({
      sands: 'hp%',
      goblet: 'hp%',
      circlet: 'heal',
    })
  })
})

const PINGMO_MAIN: MainStats = { sands: 'er', goblet: 'hydro%', circlet: 'cr' }
const KEQING_MAIN: MainStats = { sands: 'atk%', goblet: 'electro%', circlet: 'cr' }

describe('rollSpace', () => {
  test('Pingmo: current rolls, whole total, caps per main stats, ER floor', () => {
    const stats = line(PASTED, 'pingmo').stats
    const s = rollSpace({ stats, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE, erFloor: 2 })
    expect(s.movable).toEqual(['er', 'cr', 'cd', 'atk%'])
    expect(s.current.er).toBeCloseTo((1.1008 - 0.518) / 0.05505, 6)
    expect(s.current.cr).toBeCloseTo((0.416 - 0.311) / 0.03305, 6)
    expect(s.current.cd).toBeCloseTo(0.8093 / 0.06605, 6)
    expect(s.current['atk%']).toBeCloseTo(0.565 / 0.04955, 6)
    expect(currentDistribution(s)).toEqual({ er: 10, cr: 3, cd: 12, 'atk%': 11 })
    expect(s.total).toBe(36)
    // ER sands and CRIT Rate circlet: 4 pieces can carry them; CRIT DMG and ATK%: all 5
    expect(s.caps).toEqual({ er: 24, cr: 24, cd: 30, 'atk%': 30 })
    expect(s.floors).toEqual({ er: 2 })
    expect(s.problems).toEqual([])
    expect(s.notes).toEqual([])
  })

  test('a count just under a whole roll (rounded totals) is that whole roll', () => {
    const stats = line(PASTED, 'keqing').stats
    const s = rollSpace({ stats, main: { ...KEQING_MAIN, circlet: 'cd' }, movable: ['cr', 'cd'] })
    expect(s.current.cr).toBeCloseTo(23.994, 3)
    expect(currentDistribution(s)).toEqual({ cr: 24, cd: 8 })
    expect(s.caps).toEqual({ cr: 30, cd: 24 })
    // with ATK% sands, Pingmo's ER is 19.996 rolls → 20
    const p = rollSpace({
      stats: line(PASTED, 'pingmo').stats,
      main: { ...PINGMO_MAIN, sands: 'atk%' },
      movable: ['er', 'atk%'],
    })
    expect(currentDistribution(p)).toEqual({ er: 20, 'atk%': 2 })
  })

  test('a stat absent from the line starts at 0 rolls', () => {
    const s = rollSpace({ stats: line(PASTED, 'keqing').stats, main: KEQING_MAIN, movable: DEFAULT_MOVABLE })
    expect(currentDistribution(s)).toEqual({ er: 0, cr: 14, cd: 17, 'atk%': 7 })
    expect(s.total).toBe(38)
    expect(s.caps).toEqual({ er: 30, cr: 24, cd: 30, 'atk%': 24 })
  })

  test('problems: below the main stat, floors above the cap or the total, nothing to move', () => {
    const stats = line(PASTED, 'pingmo').stats
    // the other circlet reading holds too (0.8093 ≥ 0.622): CRIT Rate then has 12.6 rolls, CRIT DMG 2.8
    const other = rollSpace({ stats, main: { ...PINGMO_MAIN, circlet: 'cd' }, movable: DEFAULT_MOVABLE })
    expect(other.problems).toEqual([])
    expect(currentDistribution(other)).toMatchObject({ cr: 12, cd: 2 })
    const below = rollSpace({ stats: { ...stats, cr: 0.2 }, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE })
    expect(below.problems).toEqual(['CRIT Rate (0.2) is below its main stat value (0.311): check the main stats'])
    expect(rollSpace({ stats, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE, erFloor: 25 }).problems).toEqual([
      'The rotation needs 25 ER rolls, more than the pieces can hold with these main stats (24)',
    ])
    expect(rollSpace({ stats, main: PINGMO_MAIN, movable: ['er', 'cr'], erFloor: 14 }).problems).toEqual([
      'The rotation needs 14 ER rolls, but only 13 rolls can move among these stats',
    ])
    expect(rollSpace({ stats, main: PINGMO_MAIN, movable: ['cr'] }).problems).toEqual([
      'Choose at least two stats to move rolls between',
    ])
    expect(rollSpace({ stats: { hp: 4780 }, main: PINGMO_MAIN, movable: ['hp', 'def'] }).problems).toEqual([
      'These stats have no whole substat rolls to move',
    ])
  })

  test('notes: a stat above its cap (fine: it can only give rolls), ER not movable, fixed main stats not reached', () => {
    const s = rollSpace({
      stats: { hp: 4780, atk: 311, er: 0.518, 'hydro%': 0.466, cr: 0.311 + 25 * 0.03305, cd: 0.3 },
      main: PINGMO_MAIN,
      movable: ['cr', 'cd'],
      erFloor: 3,
    })
    expect(s.problems).toEqual([])
    expect(s.notes).toEqual([
      'CRIT Rate has 25 rolls, more than 24 (6 per piece that can carry it with these main stats): rolls can move out of it, not in',
      'ER does not move: the rotation needs 3 ER rolls, the build has 0',
    ])
    const fixed = rollSpace({ stats: { atk: 311, cr: 0.5, cd: 0.5 }, main: PINGMO_MAIN, movable: ['cr', 'cd'] })
    expect(fixed.notes).toEqual([
      'Flat HP (0) is below its main stat value (4780): check the main stats',
      'Energy Recharge (0) is below its main stat value (0.518): check the main stats',
      'hydro% (0) is below its main stat value (0.466): check the main stats',
    ])
  })

  test('mainStatPart: flower / plume and every slot with that main', () => {
    expect(mainStatPart(PINGMO_MAIN, 'hp')).toBe(4780)
    expect(mainStatPart(PINGMO_MAIN, 'atk')).toBe(311)
    expect(mainStatPart({ sands: 'atk%', goblet: 'atk%', circlet: 'atk%' }, 'atk%')).toBeCloseTo(1.398, 9)
    expect(mainStatPart(PINGMO_MAIN, 'cd')).toBe(0)
  })
})

describe('render / replace round trip', () => {
  const p = line(PASTED, 'pingmo')
  const space = rollSpace({ stats: p.stats, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE })

  test('the current distribution gives the same stats, text and rotation', () => {
    const cur = currentDistribution(space)
    expect(statsWithRolls(p.stats, space, cur)).toEqual(p.stats)
    expect(renderStatsLine(p, p.stats)).toBe(PINGMO)
    expect(replaceStatsLine(PASTED, p, renderStatsLine(p, p.stats))).toBe(PASTED)
    expect(rollKey(cur)).toBe('er:10,cr:3,cd:12,atk%:11')
  })

  test('moved rolls: only the changed values are rewritten (4 decimals), in place; fractions stay', () => {
    const moved: RollDistribution = { er: 4, cr: 9, cd: 12, 'atk%': 11 }
    const stats = statsWithRolls(p.stats, space, moved)
    expect(stats['er']).toBeCloseTo(1.1008 - 6 * ROLL_VALUE.er, 12)
    expect(stats['cr']).toBeCloseTo(0.416 + 6 * ROLL_VALUE.cr, 12)
    expect(stats['cd']).toBe(0.8093)
    const text = renderStatsLine(p, stats)
    expect(text).toBe(
      'pingmo add stats hp=5079 atk=329 atk%=0.565 hydro%=0.466 er=0.7705 cr=0.6143 cd=0.8093 hp%=0.105 def%=0.073 def=44;',
    )
    const rotation = replaceStatsLine(PASTED, p, text)
    expect(rotation).toBe(PASTED.replace(PINGMO, text))
    // read back: the same rolls (the fraction of ER stays .5868)
    const again = line(rotation, 'pingmo')
    const s2 = rollSpace({ stats: again.stats, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE })
    expect(currentDistribution(s2)).toEqual(moved)
    expect((s2.current.er ?? 0) - 4).toBeCloseTo((space.current.er ?? 0) - 10, 3)
  })

  test('a stat the line lacks is appended; flat stats get 1 decimal; a multi-line statement keeps its layout', () => {
    const k = line(PASTED, 'keqing')
    const ks = rollSpace({ stats: k.stats, main: KEQING_MAIN, movable: ['er', 'cr', 'em'] })
    const text = renderStatsLine(k, statsWithRolls(k.stats, ks, { er: 3, cr: 11, em: 2 }))
    expect(text).toBe(
      'keqing add stats def%=0.051 def=44 hp=4989 atk=327 atk%=0.852 em=40 cr=0.6939 cd=1.151 electro%=0.466 er=0.1651;',
    )
    const em = renderStatsLine(k, statsWithRolls(k.stats, ks, { er: 0, cr: 13, em: 4 }))
    expect(em).toContain(' em=79.6 ')
    const multi = 'keq add stats hp=4780 atk=311\n  cr=0.311 cr=0.2 # two\n  cd=0.5;'
    const ml = line(multi, 'keqing')
    const ms = rollSpace({ stats: ml.stats, main: KEQING_MAIN, movable: ['cr', 'cd'] })
    const out = renderStatsLine(ml, statsWithRolls(ml.stats, ms, { cr: (ms.current.cr ?? 0) < 7 ? 7 : 5, cd: 5 }))
    expect(out.split('\n')).toHaveLength(3)
    expect(out).toMatch(/^keq add stats hp=4780 atk=311\n {2}cr=[\d.]+ cr=0 # two\n {2}cd=[\d.]+;$/)
    const back = line(replaceStatsLine(multi, ml, out), 'keqing')
    expect(currentDistribution(rollSpace({ stats: back.stats, main: KEQING_MAIN, movable: ['cr', 'cd'] }))).toEqual({
      cr: 7,
      cd: 5,
    })
  })

  test('replace refuses a rotation that no longer has the statement there', () => {
    expect(() => replaceStatsLine(`# moved\n${PASTED}`, p, 'x')).toThrow(/no longer where it was/)
  })
})

describe('erFloorRolls', () => {
  test('current rolls + the shortfall in rolls, rounded up, never below 0', () => {
    // needs 160%, had 210.08% → 9.1 rolls to spare of 10.59
    expect(erFloorRolls({ currentErRolls: 10.5868, required: 160, erInRun: 210.08 })).toBe(2)
    // short by 2 rolls
    expect(erFloorRolls({ currentErRolls: 3, required: 150 + 2 * ER_SUBSTAT_ROLL, erInRun: 150 })).toBe(5)
    // exactly enough: no extra roll for floating noise
    expect(erFloorRolls({ currentErRolls: 4, required: 140, erInRun: 140 })).toBe(4)
    expect(erFloorRolls({ currentErRolls: 2, required: 100, erInRun: 200 })).toBe(0)
    expect(() => erFloorRolls({ currentErRolls: 2, required: Number.NaN, erInRun: 200 })).toThrow()
  })
})

// ---------- search ----------

/** A separable concave objective: 1000 − Σ w (x − target)². */
function concave(target: Partial<Record<RollStat, number>>, weight: Partial<Record<RollStat, number>>) {
  return (d: RollDistribution) => {
    let f = 1000
    for (const k of Object.keys(target) as RollStat[]) f -= (weight[k] ?? 1) * ((d[k] ?? 0) - (target[k] ?? 0)) ** 2
    return f
  }
}

function syntheticSpace(patch: Partial<RollSpace> = {}): RollSpace {
  return {
    main: PINGMO_MAIN,
    movable: ['er', 'cr', 'cd', 'atk%'],
    current: { er: 20.3, cr: 3, cd: 12, 'atk%': 5.5 },
    total: 40,
    caps: { er: 24, cr: 24, cd: 30, 'atk%': 30 },
    floors: { er: 8 },
    problems: [],
    ...patch,
  }
}

function recorder(f: (d: RollDistribution) => number) {
  const calls: RollDistribution[][] = []
  const evaluate = async (ds: readonly RollDistribution[]): Promise<RollEval[]> => {
    calls.push(ds.map((d) => ({ ...d })))
    return ds.map((d) => ({ mean: f(d), sd: 0, iterations: 100 }))
  }
  return { calls, evaluate }
}

const sum = (d: RollDistribution) => Object.values(d).reduce((a, b) => a + (b ?? 0), 0)

describe('searchRolls', () => {
  const target = { er: 4, cr: 14, cd: 16, 'atk%': 6 }
  const weight = { er: 1, cr: 3, cd: 2, 'atk%': 1 }

  test('starts at the ER floor and finds the optimum of a concave objective; no distribution twice', async () => {
    const f = concave(target, weight)
    const { calls, evaluate } = recorder(f)
    const phases: string[] = []
    const res = await searchRolls({
      space: syntheticSpace(),
      evaluate,
      minGain: 0,
      onProgress: (p) => phases.push(p.phase),
    })
    // ER 20 → floor 8: three chunks of 4 freed, each to the best stat
    expect(res.start.er).toBe(8)
    expect(sum(res.start)).toBe(40)
    expect(res.current).toEqual({
      rolls: { er: 20, cr: 3, cd: 12, 'atk%': 5 },
      eval: { mean: f({ er: 20, cr: 3, cd: 12, 'atk%': 5 }), sd: 0, iterations: 100 },
    })
    // the constrained optimum: ER at its floor, the 4-roll deficit spread by weight
    expect(res.best).toEqual({ er: 8, cr: 13, cd: 15, 'atk%': 4 })
    expect(res.bestEval.mean).toBe(975)
    expect(res.rounds).toBeGreaterThan(0)
    // every evaluated distribution: same total, floors and caps kept, evaluated once
    const keys = res.history.map((h) => rollKey(h.rolls))
    expect(new Set(keys).size).toBe(keys.length)
    expect(calls.flat().length).toBe(keys.length)
    for (const h of res.history) {
      expect(sum(h.rolls)).toBe(40)
      expect(h.rolls.er ?? 0).toBeGreaterThanOrEqual(8)
      expect(h.rolls.cr ?? 0).toBeLessThanOrEqual(24)
    }
    // each round is one batch
    expect(calls[0]).toEqual([{ er: 20, cr: 3, cd: 12, 'atk%': 5 }])
    expect(calls[1]).toHaveLength(3)
    expect(phases).toContain('Placing the freed ER rolls')
    expect(phases).toContain('Moving 4 rolls')
    expect(phases).toContain('Moving 1 roll')
    expect(phases.at(-1)).toBe('Done')
  })

  test('respects caps (the optimum would need more than the cap)', async () => {
    const { evaluate } = recorder(concave(target, weight))
    const res = await searchRolls({
      space: syntheticSpace({ caps: { er: 24, cr: 24, cd: 12, 'atk%': 30 } }),
      evaluate,
      minGain: 0,
    })
    expect(res.best.cd).toBe(12)
    expect(res.best.er).toBe(8)
    for (const h of res.history.slice(1)) expect(h.rolls.cd ?? 0).toBeLessThanOrEqual(12)
    // with CRIT DMG held at 12, CRIT Rate and ATK% reach their targets exactly (8 + 14 + 12 + 6 = 40)
    expect(res.best).toEqual({ er: 8, cr: 14, cd: 12, 'atk%': 6 })
    expect(res.bestEval.mean).toBe(1000 - 16 - 2 * 16)
  })

  test('missing ER rolls are taken from the stat whose loss hurts least', async () => {
    const f = concave({ er: 0, cr: 14, cd: 16, 'atk%': 6 }, { er: 1, cr: 3, cd: 2, 'atk%': 0.1 })
    const { evaluate } = recorder(f)
    const res = await searchRolls({
      space: syntheticSpace({ current: { er: 2, cr: 14, cd: 16, 'atk%': 8 } }),
      evaluate,
      minGain: 0,
    })
    expect(res.start).toEqual({ er: 8, cr: 14, cd: 16, 'atk%': 2 })
    expect(res.current?.rolls).toEqual({ er: 2, cr: 14, cd: 16, 'atk%': 8 })
    expect(res.best.er).toBe(8)
  })

  test('no ER floor: starts at the current rolls (no `current` in the result)', async () => {
    const { evaluate } = recorder(concave(target, weight))
    const res = await searchRolls({ space: syntheticSpace({ floors: {} }), evaluate, minGain: 0 })
    expect(res.start).toEqual({ er: 20, cr: 3, cd: 12, 'atk%': 5 })
    expect(res.current).toBeUndefined()
    // the unconstrained optimum is the targets themselves (4 + 14 + 16 + 6 = 40)
    expect(res.best).toEqual(target)
    expect(res.bestEval.mean).toBe(1000)
  })

  test('a move must beat the threshold: noise and tiny gains do not move', async () => {
    const f = (d: RollDistribution) => 10_000 + (d.cr ?? 0) // +0.01% per roll
    const res = await searchRolls({ space: syntheticSpace({ floors: {} }), evaluate: recorder(f).evaluate })
    expect(res.rounds).toBe(0)
    expect(res.best).toEqual(res.start)
    expect(rollGainThreshold({ mean: 10_000, sd: 0, iterations: 300 }, { mean: 10_000, sd: 0, iterations: 300 })).toBe(
      10,
    )
    expect(
      rollGainThreshold({ mean: 10_000, sd: 3000, iterations: 300 }, { mean: 10_000, sd: 3000, iterations: 300 }),
    ).toBeCloseTo(0.5 * Math.sqrt((2 * 3000 * 3000) / 300), 9)
  })

  test('maxRounds caps the improving moves', async () => {
    const { evaluate } = recorder(concave(target, weight))
    const res = await searchRolls({ space: syntheticSpace(), evaluate, minGain: 0, maxRounds: 1 })
    expect(res.rounds).toBe(1)
  })

  test('abort: rejects with an AbortError and stops evaluating', async () => {
    const ctl = new AbortController()
    let batches = 0
    const evaluate = async (ds: readonly RollDistribution[]) => {
      batches++
      if (batches === 2) ctl.abort()
      return ds.map(() => ({ mean: 1, sd: 0, iterations: 1 }))
    }
    const err = await searchRolls({ space: syntheticSpace(), evaluate, signal: ctl.signal }).catch((e: unknown) => e)
    expect(isAbortError(err)).toBe(true)
    expect(batches).toBe(2)
  })

  test('refuses a space with problems', async () => {
    await expect(
      searchRolls({ space: syntheticSpace({ problems: ['Nope'] }), evaluate: recorder(() => 0).evaluate }),
    ).rejects.toThrow('Nope')
  })
})

// ---------- with a simulation ----------

const team = (members: Team['members']): Team => ({
  id: 'team_r',
  name: 'Rolls',
  members,
  loadouts: {},
  scriptId: 'script_r',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
})
const version = (rotation: string): ScriptVersion => ({
  n: 4,
  rotation,
  options: { iterations: 1000, swapDelay: 12 },
  createdAt: 0,
})

/** Engine stub: DPS from the `<key> add stats` line in the config (crit and ER), noise from the seed only. */
function statsEngine(key: string, log: { text: string; opts: RunOptions }[]): SimEngine {
  return {
    ready: async () => {},
    version: () => 'stub',
    validate: async () => ({ ok: true }),
    sample: async () => ({}),
    async run(config: string, opts?: RunOptions): Promise<RunOutput> {
      log.push({ text: config, opts: opts ?? {} })
      const m = new RegExp(`^${key} add stats ([^;]*);`, 'm').exec(config)
      const stats: Record<string, number> = {}
      for (const pair of (m?.[1] ?? '').trim().split(/\s+/)) {
        const [k, v] = pair.split('=')
        if (k && v) stats[k] = (stats[k] ?? 0) + Number(v)
      }
      const cr = Math.min(1, 0.05 + (stats['cr'] ?? 0))
      const cd = 0.5 + (stats['cd'] ?? 0)
      // the rotation needs 160% ER: below that, bursts come late
      const er = 1 + (stats['er'] ?? 0)
      const dps = 10_000 * (1 + cr * cd) * (er >= 1.6 ? 1 : 0.8) + (Number(opts?.seed) % 97)
      return {
        result: {
          character_details: [{ name: key }, { name: 'other' }],
          statistics: {
            dps: { mean: dps + 5000, sd: 0 },
            character_dps: [
              { mean: dps, sd: 0 },
              { mean: 5000, sd: 0 },
            ],
          },
        },
        seed: String(opts?.seed),
        iterations: opts?.iterations ?? 0,
        wallMs: 1,
      }
    },
  }
}

describe('runRollOptimization', () => {
  test('every distribution runs as the config with the replaced line, with one seed; best line and rotation', async () => {
    const log: { text: string; opts: RunOptions }[] = []
    const builds: BuildTeamConfigArgs[] = []
    const fakeConfig = (args: BuildTeamConfigArgs): GeneratedConfig => {
      builds.push(args)
      return {
        text: `# generated\n${args.version.rotation}`,
        regions: {} as GeneratedConfig['regions'],
        lineSources: {},
        unsupported: [],
        customContent: null,
        gcsimKeys: { 'custom:pingmo': 'pingmo' },
      }
    }
    const p = line(PASTED, 'pingmo')
    const s0 = rollSpace({ stats: p.stats, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE })
    // the energy run said: 160% needed, 210.08% in the run
    const erFloor = erFloorRolls({ currentErRolls: s0.current.er ?? 0, required: 160, erInRun: 210.08 })
    const space = rollSpace({ stats: p.stats, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE, erFloor })
    const progress: number[] = []
    const res = await runRollOptimization({
      engine: statsEngine('pingmo', log),
      team: team(['custom:pingmo', 'Keqing']),
      version: version(PASTED),
      inventory: {} as Inventory,
      workshop: [],
      builds: [],
      buildTeamConfig: fakeConfig,
      engineHasOsim: true,
      member: 'custom:pingmo',
      line: p,
      space,
      goal: 'character_dps',
      iterations: 120,
      concurrency: 3,
      onProgress: (x) => progress.push(x.evaluated),
    })
    // one seed for all, the iterations asked, optimizer priority
    expect(new Set(log.map((l) => l.opts.seed))).toEqual(new Set([res.seed]))
    expect(log.every((l) => l.opts.iterations === 120 && l.opts.priority === 'optimizer')).toBe(true)
    expect(log.length).toBe(res.history.length)
    // every config carries its distribution's line, nothing else of the rotation changed
    res.history.forEach((h, i) => {
      const text = renderStatsLine(p, statsWithRolls(p.stats, space, h.rolls))
      expect(
        log.some((l) => l.text === `# generated\n${PASTED.replace(PINGMO, text)}`),
        `distribution ${i}`,
      ).toBe(true)
    })
    expect(builds.every((b) => b.engineHasOsim && b.version.n === 4)).toBe(true)
    // ER stays at or above the floor (160%), the rest goes to crit
    expect(res.start.er).toBe(erFloor)
    expect(1 + 0.518 + (res.best.er ?? 0) * ROLL_VALUE.er).toBeGreaterThanOrEqual(1.6 - 0.05)
    expect(res.bestEval.mean).toBeGreaterThan(res.current?.eval.mean ?? Number.POSITIVE_INFINITY)
    expect(res.best['atk%']).toBe(0)
    expect(res.bestLine).toBe(renderStatsLine(p, statsWithRolls(p.stats, space, res.best)))
    expect(res.bestRotation).toBe(PASTED.replace(PINGMO, res.bestLine))
    expect(line(res.bestRotation, 'pingmo').text).toBe(res.bestLine)
    // progress counted the runs as they finished
    expect(Math.max(...progress)).toBe(res.history.length)
  })

  test('with the real config generator: the pasted team, Keqing by alias, team DPS', async () => {
    const log: { text: string; opts: RunOptions }[] = []
    const rot = PASTED.split('\n')
      .filter((l) => !l.startsWith('pingmo') && !l.startsWith('active'))
      .join('\n')
      .replace('keqing add stats', 'keq add stats')
    const k = line(rot, 'keqing')
    const space = rollSpace({ stats: k.stats, main: KEQING_MAIN, movable: ['cr', 'cd', 'atk%'] })
    const res = await runRollOptimization({
      engine: statsEngine('keq', log),
      team: team(['Keqing']),
      version: version(rot),
      inventory: fixtureInventory(),
      workshop: [],
      builds: [],
      buildTeamConfig,
      engineHasOsim: true,
      member: 'Keqing',
      line: k,
      space,
      goal: 'team_dps',
      steps: [2, 1],
    })
    expect(log.length).toBe(res.history.length)
    expect(log[0]?.text).toContain(`\n${k.text}\n`)
    expect(log[0]?.opts.iterations).toBe(300)
    // the stub ignores ATK%: its 7 rolls go to crit; nothing else changes
    expect(res.start).toEqual({ cr: 14, cd: 17, 'atk%': 7 })
    expect(res.best['atk%']).toBe(0)
    expect((res.best.cr ?? 0) + (res.best.cd ?? 0)).toBe(38)
    expect(res.bestEval.mean).toBeGreaterThan(res.startEval.mean)
    for (const h of res.history)
      expect(
        log.some((l) => l.text.includes(`\n${renderStatsLine(k, statsWithRolls(k.stats, space, h.rolls))}\n`)),
      ).toBe(true)
    expect(res.bestRotation).toBe(rot.replace(k.text, res.bestLine))
    // ATK% keeps its main stat and the 0.79-roll fraction: 0.466 + 0.79 × 0.04955
    expect(res.bestLine).toMatch(
      /^keq add stats def%=0\.051 def=44 hp=4989 atk=327 atk%=0\.5051 em=40 cr=[\d.]+ cd=[\d.]+ electro%=0\.466;$/,
    )
  })

  test('refuses up front: a member that cannot be simulated, a statement that moved', async () => {
    const log: { text: string; opts: RunOptions }[] = []
    const p = line(PASTED, 'pingmo')
    const space = rollSpace({ stats: p.stats, main: PINGMO_MAIN, movable: DEFAULT_MOVABLE })
    const args = {
      engine: statsEngine('pingmo', log),
      team: team(['custom:pingmo']),
      version: version(PASTED),
      inventory: {} as Inventory,
      workshop: [],
      builds: [],
      engineHasOsim: true,
      member: 'custom:pingmo' as const,
      line: p,
      space,
      goal: 'team_dps' as const,
    }
    const unsupported = (a: BuildTeamConfigArgs): GeneratedConfig => ({
      text: a.version.rotation,
      regions: {} as GeneratedConfig['regions'],
      lineSources: {},
      unsupported: [{ member: 'custom:pingmo', reason: 'Pingmo needs a newer engine.' }],
      customContent: null,
      gcsimKeys: {},
    })
    await expect(runRollOptimization({ ...args, buildTeamConfig: unsupported })).rejects.toThrow(
      'Some members cannot be simulated: Pingmo needs a newer engine.',
    )
    await expect(
      runRollOptimization({ ...args, version: version(`# edited\n${PASTED}`), buildTeamConfig: unsupported }),
    ).rejects.toThrow(/no longer where it was/)
    expect(log).toEqual([])
  })
})
