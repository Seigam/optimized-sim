// @vitest-environment jsdom
// "Substat rolls · <name>" wired up for a Workshop character's own stats (RollOptimizer, Workshop source): Run asks for
// a Workshop run with the ER floor of an up-to-date energy calculation (none when it is out of date), the teams that
// use the stats are named, and "Apply to the Workshop item" reads the item again and saves the best stats as a new
// item version (saveWorkshopItem) — then says so, which teams get them, that the ER calculation and the teams' runs
// are out of date; refused when the item changed since the run, "already" when it has them. Fakes of @osim/optimizer
// rolls.ts (rollTesting.ts), a fixed run state, a mocked read and save.
import {
  type CustomCharacter,
  defaultScriptOptions,
  type EnergyNeeds,
  type MemberKey,
  type Script,
  type WorkshopItem,
} from '@osim/core'
import type { WorkshopDraft } from '@osim/storage'
import { customStatsLine, setupStats } from '@osim/workshop'
import { pingmoCharacter } from '@osim/workshop/testing'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RollOptimizer, type RollOptimizerProps } from './RollOptimizer'
import { memberRollSource, type RollLine, rollSetup, type WorkshopStatsTeams } from './rollModel'
import type { RollRunRequest, useRollRun } from './rollRun'
import { PINGMO_STATS_LINE } from './rollTesting'

vi.mock('@osim/optimizer', async (orig) => ({
  ...(await orig<typeof import('@osim/optimizer')>()),
  ...(await import('./rollTesting')).fakeRolls,
}))
const saveScript = vi.hoisted(() => vi.fn())
const saveItem = vi.hoisted(() => vi.fn())
vi.mock('../../../data', () => ({ saveScriptVersion: saveScript, saveWorkshopItem: saveItem }))
const read = vi.hoisted(() => vi.fn())
vi.mock('@osim/storage', async (orig) => ({
  ...(await orig<typeof import('@osim/storage')>()),
  getStorage: () => ({ workshop: { get: read } }),
}))
const runState = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('./rollRun', async (orig) => ({
  ...(await orig<typeof import('./rollRun')>()),
  useRollRun: () => runState.current,
}))

afterEach(cleanup)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const CUSTOM = { hp: 5079, atk: 329, 'atk%': 0.565, 'hydro%': 0.466, er: 1.1008, cr: 0.416, cd: 0.8093 }
const BEST = { ...CUSTOM, cr: 0.35, cd: 0.9413 }
const withStats = (stats: 'typical' | 'custom', customStats?: Record<string, number>): CustomCharacter => {
  const base = pingmoCharacter({ version: 4 })
  return {
    ...base,
    simulation: {
      ...base.simulation,
      setup: { ...base.simulation.setup, stats, ...(customStats ? { customStats } : {}) },
    },
  }
}
const ROTATION = 'keqing skill;\npingmo skill, burst;'
const script: Script = {
  id: 'script_w',
  teamId: 'team_w',
  versions: [{ n: 2, rotation: ROTATION, options: defaultScriptOptions, createdAt: 0 }],
}
const TEAMS: WorkshopStatsTeams = {
  uses: ['Keqing · Pingmo', 'Raid team'],
  addsUp: ['Own line'],
  all: ['Keqing · Pingmo', 'Raid team', 'Own line'],
}
const sourceOf = (item: CustomCharacter, rotation = ROTATION): RollLine =>
  memberRollSource({ rotation, key: 'pingmo', item })

/** Pingmo needs 241% ER, her particles arrived with 230% (energy run of script v2). */
const record: EnergyNeeds = {
  teamId: 'team_w',
  scriptVersion: 2,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: { wsc_pingmo: 4 }, engineVersion: 'e' },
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
      er: 2.1,
      erNeeded: Array.from({ length: 10 }, () => 2.41),
      additional: Array.from({ length: 10 }, () => 0.11),
      bursts: Array.from({ length: 10 }, () => 2),
    },
  ],
}

const request: RollRunRequest = {
  main: { sands: 'er', goblet: 'hydro%', circlet: 'cr' },
  movable: ['er', 'cr', 'cd', 'atk%'],
  erFloor: 12,
  erFree: false,
  goal: 'team_dps',
  iterations: 300,
  source: 'workshop',
}
type RunView = ReturnType<typeof useRollRun>
function setRun(
  item: CustomCharacter,
  start: Record<string, number> = CUSTOM,
  best: Record<string, number> = BEST,
): RunView {
  const space = rollSetup({
    line: { stats: start },
    key: 'pingmo',
    member: PINGMO,
    name: 'Pingmo',
    percentile: 80,
    record,
    form: { ...request },
    workshop: { stale: undefined },
  }).space
  const view: RunView = {
    phase: 'done',
    running: false,
    request,
    meta: {
      scriptVersion: 2,
      rotation: ROTATION,
      gcsimKey: 'pingmo',
      space,
      workshop: {
        itemId: item.id,
        itemVersion: item.version,
        mode: item.simulation.setup?.stats === 'typical' ? 'typical' : 'custom',
        stats: start,
        text: customStatsLine('pingmo', start) ?? '',
      },
    },
    result: {
      start: { er: 12, cr: 2, cd: 2, 'atk%': 2 },
      startEval: { mean: 39_000, sd: 880, iterations: 300 },
      current: { rolls: { er: 10, cr: 3, cd: 3, 'atk%': 3 }, eval: { mean: 40_000, sd: 900, iterations: 300 } },
      best: { er: 12, cr: 0, cd: 4, 'atk%': 2 },
      bestEval: { mean: 42_000, sd: 910, iterations: 300 },
      history: [],
      rounds: 3,
      bestLine: customStatsLine('pingmo', best) ?? '',
      bestRotation: ROTATION,
      seed: '9',
      bestStats: best,
    },
    ms: 9_000,
    start: vi.fn(),
    cancel: vi.fn(),
  }
  runState.current = view
  return view
}
function setIdle(): RunView {
  const view: RunView = { phase: 'idle', running: false, start: vi.fn(), cancel: vi.fn() }
  runState.current = view
  return view
}

function renderIt(patch: Partial<RollOptimizerProps> = {}) {
  const props: RollOptimizerProps = {
    teamId: 'team_w',
    script,
    member: PINGMO,
    name: 'Pingmo',
    element: 'hydro',
    rollLine: sourceOf(withStats('custom', CUSTOM)),
    record,
    percentile: 80,
    energy: { hasRecord: true, running: false, onCalculate: vi.fn() },
    form: undefined,
    onFormChange: vi.fn(),
    workshopTeams: TEAMS,
    ...patch,
  }
  render(<RollOptimizer {...props} />)
  return props
}

const savedAs = (draft: WorkshopDraft, version: number): WorkshopItem =>
  ({ ...draft, id: draft.id ?? 'x', version, createdAt: 1, updatedAt: 2 }) as WorkshopItem

beforeEach(() => {
  saveScript.mockReset()
  saveItem.mockReset()
  read.mockReset()
})

describe('RollOptimizer, Workshop source', () => {
  test('Run asks for a Workshop run with the ER floor of the (up-to-date) calculation; the teams are named', () => {
    const run = setIdle()
    renderIt()
    expect(screen.getByText('Pingmo’s Workshop stats (Custom)')).toBeTruthy()
    expect(screen.getByText(customStatsLine('pingmo', CUSTOM) ?? '')).toBeTruthy()
    expect(
      screen.getByText(/gets these Workshop stats: Keqing · Pingmo and Raid team\. In Own line they add up/),
    ).toBeTruthy()
    // ER sands + 10.59 rolls in the item's stats; needs 241% with 230%: 12 whole rolls
    expect(screen.getByText('At least 12 ER rolls.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(run.start).toHaveBeenCalledWith({
      main: { sands: 'er', goblet: 'hydro%', circlet: 'cr' },
      movable: ['er', 'cr', 'cd', 'atk%'],
      erFloor: 12,
      erFree: false,
      goal: 'team_dps',
      iterations: 300,
      source: 'workshop',
    })
  })

  test('an out-of-date energy calculation gives no floor: ER keeps its rolls, with the reason', () => {
    const run = setIdle()
    renderIt({
      energy: { hasRecord: true, stale: 'Workshop item "Pingmo" changed', running: false, onCalculate: vi.fn() },
    })
    expect(
      screen.getByText(
        /The energy calculation is out of date \(Workshop item "Pingmo" changed\), so it gives no ER floor for Pingmo's Workshop stats\./,
      ),
    ).toBeTruthy()
    expect(screen.getByText(/ER keeps its 10 whole rolls/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(run.start).toHaveBeenCalledWith(expect.objectContaining({ erFloor: 10, source: 'workshop' }))
  })

  test('Apply reads the item again, saves a new version with the best as Custom stats, then says what it touched', async () => {
    const item = withStats('custom', CUSTOM)
    setRun(item)
    read.mockResolvedValue(item)
    saveItem.mockImplementation(async (d: WorkshopDraft) => savedAs(d, 5))
    renderIt({ rollLine: sourceOf(item) })
    expect(
      screen.getByText(/Saves a new version of Pingmo’s Workshop item with these stats as Custom stats\./),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Apply to the Workshop item' }))
    expect(
      await screen.findByText(
        'Saved as Pingmo’s Workshop stats (version 5). Every team with Pingmo that has no stats statement of its own gets these Workshop stats: Keqing · Pingmo and Raid team. In Own line they add up with the script’s own statement.',
      ),
    ).toBeTruthy()
    expect(read).toHaveBeenCalledWith('wsc_pingmo')
    expect(saveItem).toHaveBeenCalledTimes(1)
    const draft = saveItem.mock.calls[0]?.[0] as WorkshopDraft
    expect(draft).not.toHaveProperty('version')
    if (draft.kind !== 'character') throw new Error('expected a character draft')
    expect(draft.simulation.setup?.stats).toBe('custom')
    expect(draft.simulation.setup?.customStats).toEqual(BEST)
    expect(
      screen.getByText(
        'The ER calculation used Pingmo’s earlier Workshop stats, so it is now out of date: recalculate it on the Energy card above.',
      ),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'The runs of Keqing · Pingmo, Raid team and Own line are now out of date (the Workshop item’s version is part of their inputs): run them again.',
      ),
    ).toBeTruthy()
    expect(saveScript).not.toHaveBeenCalled()
  })

  test('Typical becomes Custom (said before and after)', async () => {
    const item = withStats('typical')
    const start = setupStats(item)
    const best = { ...start, cr: 0.677, cd: 0.734 }
    setRun(item, start, best)
    read.mockResolvedValue(item)
    saveItem.mockImplementation(async (d: WorkshopDraft) => savedAs(d, 5))
    renderIt({ rollLine: sourceOf(item), record: null })
    expect(screen.getByText('Pingmo’s Workshop stats (Typical)')).toBeTruthy()
    expect(screen.getByText(/\(its Typical stats become Custom\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Apply to the Workshop item' }))
    expect(
      await screen.findByText(
        /^Saved as Pingmo’s Workshop stats \(version 5\): its Typical stats are now Custom stats\./,
      ),
    ).toBeTruthy()
    // no energy calculation: nothing about it
    expect(screen.queryByText(/The ER calculation/)).toBeNull()
  })

  test('refused when the item changed since the run; "already" when it has the best', async () => {
    const item = withStats('custom', CUSTOM)
    setRun(item)
    read.mockResolvedValue(withStats('custom', { ...CUSTOM, hp: 4780 }))
    renderIt({ rollLine: sourceOf(item) })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to the Workshop item' }))
    expect(
      await screen.findByText(
        'Not saved: Pingmo’s Workshop stats changed since this run. Run again to apply a result.',
      ),
    ).toBeTruthy()
    expect(saveItem).not.toHaveBeenCalled()
    cleanup()

    read.mockResolvedValue({ ...withStats('custom', BEST), version: 9 })
    renderIt({ rollLine: sourceOf(item) })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to the Workshop item' }))
    expect(await screen.findByText('Pingmo’s Workshop item (version 9) already has these stats.')).toBeTruthy()
    expect(saveItem).not.toHaveBeenCalled()
  })

  test('the live item already has the best: "Applied" instead of the button', () => {
    setRun(withStats('custom', CUSTOM))
    renderIt({ rollLine: sourceOf({ ...withStats('custom', BEST), version: 5 }) })
    expect(screen.getByText('Applied: Pingmo’s Workshop item (version 5) has these stats.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply to the Workshop item' })).toBeNull()
  })

  test('the script now writes a statement: the Workshop run’s result is not shown against it', () => {
    setRun(withStats('custom', CUSTOM))
    renderIt({ rollLine: sourceOf(withStats('custom', CUSTOM), `${PINGMO_STATS_LINE}\n${ROTATION}`) })
    expect(screen.getByText('The statement in the script')).toBeTruthy()
    expect(screen.getByText(/Pingmo’s Workshop item adds Custom stats too/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply to the Workshop item' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Apply to the script' })).toBeNull()
  })

  test('without Workshop stats or a statement: what to do', () => {
    setIdle()
    const base = pingmoCharacter()
    const none: CustomCharacter = {
      ...base,
      simulation: { ...base.simulation, setup: { ...base.simulation.setup, stats: 'none' } },
    }
    renderIt({ rollLine: sourceOf(none) })
    expect(screen.getByText(/Workshop item has no artifact stats \(Stats: None\)/)).toBeTruthy()
    expect(screen.getByText(/choose Custom or Typical stats under “Stats” in Pingmo’s Workshop item/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull()
  })
})
