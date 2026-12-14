// The roll optimizer's Workshop source (rollModel.ts) over fakes of @osim/optimizer rolls.ts (rollTesting.ts): whose
// stats (the script's statement first; a Workshop character's Typical / Custom stats when the script has none and does
// not build it; what to do when neither), the ER floor from an up-to-date energy calculation only, the teams that use
// the Workshop stats, and what "Apply to the Workshop item" saves (refused when the item changed, already applied,
// Typical becomes Custom).
import type { CustomCharacter, EnergyCharacterSamples, EnergyNeeds, MemberKey, ScriptVersion } from '@osim/core'
import { defaultScriptOptions } from '@osim/core'
import { customStatsLine, setupStats } from '@osim/workshop'
import { pingmoCharacter } from '@osim/workshop/testing'
import { describe, expect, test, vi } from 'vitest'
import type { MemberStatSource } from '../memberStats'
import {
  defaultRollForm,
  isRollSource,
  memberRollSource,
  type RollForm,
  rollRows,
  rollSetup,
  sourceStats,
  workshopApplyPlan,
  workshopStatsDraft,
  workshopStatsLabel,
  workshopStatsTeams,
  workshopTeamsText,
} from './rollModel'
import { PINGMO_STATS_LINE } from './rollTesting'

vi.mock('@osim/optimizer', async (orig) => ({
  ...(await orig<typeof import('@osim/optimizer')>()),
  ...(await import('./rollTesting')).fakeRolls,
}))

const PINGMO: MemberKey = 'custom:wsc_pingmo'
/** Pingmo's totals of PINGMO_STATS_LINE as Workshop custom stats (ER 110.08%: an ER sands + 10.6 rolls). */
const CUSTOM = {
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
}
const withStats = (stats: 'typical' | 'custom' | 'none', customStats?: Record<string, number>): CustomCharacter => {
  const base = pingmoCharacter({ version: 6 })
  return {
    ...base,
    simulation: {
      ...base.simulation,
      setup: { ...base.simulation.setup, stats, ...(customStats ? { customStats } : {}) },
    },
  }
}
const ROTATION = 'active pingmo;\nwhile 1 { pingmo skill, burst; }'
const version = (n: number, rotation: string): ScriptVersion => ({
  n,
  rotation,
  options: defaultScriptOptions,
  createdAt: 0,
})

describe('memberRollSource', () => {
  test('no statement, not built by the script: the Workshop stats (Custom / Typical)', () => {
    const custom = memberRollSource({ rotation: ROTATION, key: 'pingmo', item: withStats('custom', CUSTOM) })
    expect(custom).toMatchObject({ kind: 'workshop', key: 'pingmo', mode: 'custom', stats: CUSTOM })
    expect(isRollSource(custom)).toBe(true)
    if (!isRollSource(custom) || custom.kind !== 'workshop') throw new Error('expected the Workshop source')
    expect(custom.item.id).toBe('wsc_pingmo')
    expect(custom.text).toBe(customStatsLine('pingmo', CUSTOM))
    expect(sourceStats(custom)).toEqual(CUSTOM)

    const typical = memberRollSource({ rotation: ROTATION, key: 'pingmo', item: withStats('typical') })
    expect(typical).toMatchObject({ kind: 'workshop', mode: 'typical', stats: setupStats(withStats('typical')) })
    // the two typical lines as the one line the panel shows
    if (!isRollSource(typical) || typical.kind !== 'workshop') throw new Error('expected the Workshop source')
    expect(typical.text).toMatch(/^pingmo add stats hp=4780 atk=311 atk%=0\.666 /)
  })

  test('the script’s own statement wins; Workshop stats that add up with it are noted', () => {
    const rotation = `${PINGMO_STATS_LINE}\n${ROTATION}`
    const both = memberRollSource({ rotation, key: 'pingmo', item: withStats('typical') })
    expect(both).toMatchObject({ kind: 'script', key: 'pingmo', workshopAddsUp: { mode: 'typical' } })
    if (!isRollSource(both) || both.kind !== 'script') throw new Error('expected the script source')
    expect(both.line.text).toBe(PINGMO_STATS_LINE)
    // None (or Custom without values): nothing adds up
    const alone = memberRollSource({ rotation, key: 'pingmo', item: withStats('none') })
    expect(alone).toMatchObject({ kind: 'script' })
    expect('workshopAddsUp' in alone).toBe(false)
    expect(memberRollSource({ rotation, key: 'pingmo', item: withStats('custom', {}) })).not.toHaveProperty(
      'workshopAddsUp',
    )
  })

  test('not optimizable: None / empty Custom without a statement says what to do; the script’s problems stay', () => {
    const none = memberRollSource({ rotation: ROTATION, key: 'pingmo', item: withStats('none') })
    expect(none).toEqual({
      problem:
        'Pingmo’s Workshop item has no artifact stats (Stats: None), and the script has no "pingmo add stats …;" statement.',
      key: 'pingmo',
      fix: 'workshop',
    })
    expect(memberRollSource({ rotation: ROTATION, key: 'pingmo', item: withStats('custom', {}) })).toMatchObject({
      problem: expect.stringMatching(/Custom stats without values/),
      fix: 'workshop',
    })
    // built by the script: the Workshop stats are not used — the statement's problem as before
    const built = memberRollSource({ rotation: ROTATION, key: 'pingmo', item: withStats('typical'), scriptBuilt: true })
    expect(built).toMatchObject({ problem: expect.stringMatching(/no "pingmo add stats"/) })
    expect(built).not.toHaveProperty('fix')
    // two statements (they add up with the Workshop stats): the script's problem, no Workshop source
    const two = memberRollSource({
      rotation: `pingmo add stats cr=0.1;\npingmo add stats cd=0.2;\n${ROTATION}`,
      key: 'pingmo',
      item: withStats('typical'),
    })
    expect(two).toMatchObject({ problem: expect.stringMatching(/2 "pingmo add stats" statements/) })
    // no Workshop item (inventory members), no key, no script: as memberRollLine
    expect(memberRollSource({ rotation: ROTATION, key: 'xingqiu' })).toMatchObject({
      problem: expect.stringMatching(/no "xingqiu add/),
    })
    expect(memberRollSource({ rotation: ROTATION, key: undefined, item: withStats('typical') })).toMatchObject({
      problem: expect.stringMatching(/not simulated/),
    })
    expect(memberRollSource({ rotation: ' ', key: 'pingmo', item: withStats('typical') })).toMatchObject({
      problem: expect.stringMatching(/no script yet/),
    })
  })

  test('labels', () => {
    expect(workshopStatsLabel('Pingmo', 'custom')).toBe('Pingmo’s Workshop stats (Custom)')
    expect(workshopStatsLabel('Pingmo', 'typical')).toBe('Pingmo’s Workshop stats (Typical)')
  })
})

/** Pingmo needs 241% ER in every iteration; her particles arrived with 230% (an energy run of script v3). */
const samples: EnergyCharacterSamples = {
  key: 'pingmo',
  energyMax: 60,
  er: 2.1,
  erNeeded: Array.from({ length: 10 }, () => 2.41),
  additional: Array.from({ length: 10 }, () => 0.11),
  bursts: Array.from({ length: 10 }, () => 2),
}
const record: EnergyNeeds = {
  teamId: 't',
  scriptVersion: 3,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: { wsc_pingmo: 6 }, engineVersion: 'e' },
  engine: { version: 'e', osim: '0.7.0' },
  seed: '1',
  iterations: 10,
  includeFirstBurst: false,
  createdAt: 0,
  gcsimKeys: { [PINGMO]: 'pingmo' },
  formulaEr: {},
  characters: [samples],
}

describe('rollSetup: the ER floor of the Workshop stats', () => {
  const form = (patch: Partial<RollForm> = {}): RollForm => ({ ...defaultRollForm(CUSTOM, 'hydro'), ...patch })
  const base = { line: { stats: CUSTOM }, key: 'pingmo', member: PINGMO, name: 'Pingmo', percentile: 80 }

  test('an up-to-date calculation: the item’s ER rolls now + what she lacked (not a statement of the run’s script)', () => {
    // the run's script version has a statement with other ER: not the Workshop source's business
    const other = `${PINGMO_STATS_LINE.replace('er=1.1008', 'er=0.5')}\n${ROTATION}`
    const s = rollSetup({
      ...base,
      form: form(),
      record,
      script: { versions: [version(3, other)] },
      workshop: { stale: undefined },
    })
    expect(s.floor).toMatchObject({ source: 'energy', rolls: 12, scriptVersion: 3 })
    expect(s.floor.runRolls).toBeCloseTo((1.1008 - 0.518) / 0.05505, 6)
    expect(s.space.floors).toEqual({ er: 12 })
    expect(rollRows({ stats: CUSTOM }, s.space)[0]).toMatchObject({ value: '110.1%', floor: 12 })
  })

  test('out of date (e.g. the item changed since): no floor from it, with the reason; ER kept or free', () => {
    const stale = 'Workshop item "Pingmo" changed'
    const kept = rollSetup({ ...base, form: form(), record, workshop: { stale } })
    expect(kept.floor).toEqual({
      rolls: 10,
      source: 'kept',
      reason:
        'The energy calculation is out of date (Workshop item "Pingmo" changed), so it gives no ER floor for Pingmo\'s Workshop stats.',
    })
    const free = rollSetup({ ...base, form: form({ erFree: true }), record, workshop: { stale } })
    expect(free.floor).toMatchObject({ rolls: undefined, source: 'free', reason: expect.stringMatching(/out of date/) })
    // no calculation at all: as for a statement
    expect(rollSetup({ ...base, form: form(), record: null, workshop: { stale } }).floor).toEqual({
      rolls: 10,
      source: 'kept',
    })
  })
})

describe('the teams that use the Workshop stats', () => {
  const src = (patch: Partial<MemberStatSource>): MemberStatSource => ({
    gcsimKey: 'pingmo',
    workshop: 'custom',
    scriptBuilt: false,
    script: undefined,
    ...patch,
  })
  const line = { gcsimKey: 'pingmo', from: 0, to: 1, text: 'pingmo add stats cr=0.1;', stats: { cr: 0.1 } }
  const teams = workshopStatsTeams([
    { team: { name: 'Keqing · Pingmo' }, source: src({}) },
    { team: { name: 'Raid team' }, source: src({}) },
    { team: { name: 'Own line' }, source: src({ script: { line, lineNumber: 2 } }) },
    { team: { name: 'Unreadable' }, source: src({ script: { problem: 'Line 2: no' } }) },
    { team: { name: 'Built' }, source: src({ scriptBuilt: true, script: { line, lineNumber: 1 } }) },
    { team: { name: 'Not simulated' }, source: src({ gcsimKey: undefined }) },
    { team: { name: 'Loading' }, source: undefined },
  ])

  test('alone, on top of the script’s statement, every team with the member', () => {
    expect(teams).toEqual({
      uses: ['Keqing · Pingmo', 'Raid team'],
      addsUp: ['Own line', 'Unreadable'],
      all: ['Keqing · Pingmo', 'Raid team', 'Own line', 'Unreadable', 'Built', 'Not simulated', 'Loading'],
    })
  })

  test('the text names them', () => {
    expect(workshopTeamsText('Pingmo', teams)).toBe(
      'Every team with Pingmo that has no stats statement of its own gets these Workshop stats: Keqing · Pingmo and Raid team. In Own line and Unreadable they add up with the script’s own statement.',
    )
    expect(workshopTeamsText('Pingmo', { uses: ['Solo'], addsUp: [], all: ['Solo'] })).toBe(
      'Every team with Pingmo that has no stats statement of its own gets these Workshop stats: Solo.',
    )
    expect(workshopTeamsText('Pingmo', undefined)).toMatch(/^These are the Workshop stats every team with Pingmo gets/)
  })
})

describe('Apply to the Workshop item', () => {
  const best = { ...CUSTOM, er: 0.8256, cr: 0.5149 }

  test('saves the best as Custom stats; Typical becomes Custom', () => {
    const item = withStats('custom', CUSTOM)
    expect(workshopApplyPlan(item, { itemId: item.id, stats: CUSTOM, best })).toEqual({
      kind: 'save',
      customStats: best,
      typical: false,
    })
    const typical = withStats('typical')
    const start = setupStats(typical)
    const moved = { ...start, cr: 0.677, cd: 0.734 }
    expect(workshopApplyPlan(typical, { itemId: typical.id, stats: start, best: moved })).toEqual({
      kind: 'save',
      customStats: moved,
      typical: true,
    })
  })

  test('nothing to apply, already applied, changed since the run, gone', () => {
    const item = withStats('custom', CUSTOM)
    expect(workshopApplyPlan(item, { itemId: item.id, stats: CUSTOM, best: { ...CUSTOM } })).toEqual({ kind: 'same' })
    expect(workshopApplyPlan(withStats('custom', best), { itemId: item.id, stats: CUSTOM, best })).toEqual({
      kind: 'applied',
      version: 6,
    })
    // compared as the line writes them: 0.82561 is 0.8256
    expect(
      workshopApplyPlan(withStats('custom', { ...best, er: 0.82561 }), { itemId: item.id, stats: CUSTOM, best }),
    ).toMatchObject({ kind: 'applied' })
    expect(
      workshopApplyPlan(withStats('custom', { ...CUSTOM, def: 60 }), { itemId: item.id, stats: CUSTOM, best }),
    ).toEqual({ kind: 'changed' })
    expect(workshopApplyPlan(withStats('none'), { itemId: item.id, stats: CUSTOM, best })).toEqual({ kind: 'changed' })
    expect(workshopApplyPlan(undefined, { itemId: item.id, stats: CUSTOM, best })).toEqual({ kind: 'changed' })
    expect(workshopApplyPlan(item, { itemId: 'wsc_other', stats: CUSTOM, best })).toEqual({ kind: 'changed' })
  })

  test('the draft: the item with Custom stats, storage-managed fields left out', () => {
    const item = withStats('typical')
    const draft = workshopStatsDraft(item, { cr: 0.5, cd: 1.2, em: 0 })
    expect(draft).not.toHaveProperty('version')
    expect(draft).not.toHaveProperty('createdAt')
    expect(draft).not.toHaveProperty('updatedAt')
    expect(draft).toMatchObject({ id: item.id, kind: 'character', name: 'Pingmo', engineCharacter: 'pingmo' })
    if (draft.kind !== 'character') throw new Error('expected a character')
    expect(draft.simulation.setup).toEqual({
      ...item.simulation.setup,
      stats: 'custom',
      customStats: { cr: 0.5, cd: 1.2 },
    })
  })
})
