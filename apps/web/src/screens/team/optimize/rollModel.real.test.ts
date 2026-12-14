// The Optimize screen's roll adapters (rollModel.ts) over the real @osim/optimizer rolls.ts (no fakes): the user's
// kind of statement is found, its space has nothing blocking, the ER floor follows the energy calculation, and Apply
// replaces just the statement. Exact roll numbers are rolls.ts's own tests; here only how the pieces fit.
import { defaultScriptOptions, type EnergyNeeds, type MemberKey } from '@osim/core'
import { currentDistribution, renderStatsLine, statsWithRolls } from '@osim/optimizer'
import { describe, expect, test } from 'vitest'
import { applyPlan, defaultRollForm, memberRollLine, rollResultView, rollRows, rollSetup } from './rollModel'
import { PINGMO_STATS_LINE } from './rollTesting'

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const ROTATION = `pingmo char lvl=90/90 cons=0 talent=9,9,9;\n${PINGMO_STATS_LINE}\nwhile 1 { pingmo skill, burst; }`
const rollLine = memberRollLine(ROTATION, 'pingmo')
if (!('line' in rollLine)) throw new Error(rollLine.problem)
const line = rollLine.line
const record = (needed: number, had: number): EnergyNeeds => ({
  teamId: 't',
  scriptVersion: 3,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e' },
  engine: { version: 'e', osim: '0.7.0' },
  seed: '1',
  iterations: 10,
  includeFirstBurst: false,
  createdAt: 0,
  gcsimKeys: { [PINGMO]: 'pingmo' },
  formulaEr: {},
  characters: [
    {
      key: 'pingmo',
      energyMax: 60,
      er: had,
      erNeeded: Array.from({ length: 10 }, () => needed),
      additional: Array.from({ length: 10 }, () => needed - had),
      bursts: Array.from({ length: 10 }, () => 2),
    },
  ],
})
const args = {
  line,
  key: 'pingmo',
  member: PINGMO,
  name: 'Pingmo',
  percentile: 80,
  script: { versions: [{ n: 3, rotation: ROTATION, options: defaultScriptOptions, createdAt: 0 }] },
}

describe('rollModel with the real rolls.ts', () => {
  test('the statement, a searchable space, ER kept as written without a calculation', () => {
    expect(line.text).toBe(PINGMO_STATS_LINE)
    expect(line.stats['er']).toBeCloseTo(1.1008, 9)
    const form = defaultRollForm(line.stats, 'hydro')
    const { space, floor } = rollSetup({ ...args, form, record: null })
    expect(space.problems).toEqual([])
    expect(floor.source).toBe('kept')
    expect(floor.rolls).toBe(currentDistribution(space)['er'])
    expect(space.floors['er']).toBe(floor.rolls)
    expect(rollRows(line, space).map((r) => r.stat)).toEqual(space.movable)
  })

  test('the energy calculation moves the floor by the ER lacked / to spare, in rolls', () => {
    const form = defaultRollForm(line.stats, 'hydro')
    const kept = rollSetup({ ...args, form, record: null }).floor.rolls ?? 0
    // she had 11% ER to spare: two rolls fewer than now (rounded up); 11% short: two more
    const spare = rollSetup({ ...args, form, record: record(2.2, 2.31) }).floor
    const short = rollSetup({ ...args, form, record: record(2.42, 2.31) }).floor
    expect(spare.source).toBe('energy')
    expect(short.rolls).toBeGreaterThan(kept)
    expect(spare.rolls).toBeLessThanOrEqual(kept)
    // ±1.998 rolls each way, rounded up: 4 apart (3 when the ER rolls sit within 0.002 of a whole number)
    expect((short.rolls ?? 0) - (spare.rolls ?? 0)).toBeGreaterThanOrEqual(3)
    expect((short.rolls ?? 0) - (spare.rolls ?? 0)).toBeLessThanOrEqual(4)
  })

  test('Apply replaces only the statement', () => {
    const form = defaultRollForm(line.stats, 'hydro')
    const { space } = rollSetup({ ...args, form, record: null })
    const now = currentDistribution(space)
    const best = { ...now, cr: (now.cr ?? 0) - 1, cd: (now.cd ?? 0) + 1 }
    const bestLine = renderStatsLine(line, statsWithRolls(line.stats, space, best))
    expect(bestLine).not.toBe(line.text)
    const view = rollResultView(line, space, {
      start: now,
      startEval: { mean: 1, sd: 0, iterations: 1 },
      best,
      bestEval: { mean: 2, sd: 0, iterations: 1 },
    })
    expect(view.rows.find((r) => r.stat === 'cd')?.delta).toBe(1)
    const edited = `${ROTATION}\n# later edit`
    const plan = applyPlan(
      { n: 4, rotation: edited },
      { scriptVersion: 3, rotation: ROTATION, gcsimKey: 'pingmo', line, bestLine, bestRotation: '' },
    )
    expect(plan).toEqual({ kind: 'save', rotation: edited.replace(PINGMO_STATS_LINE, bestLine) })
  })
})
