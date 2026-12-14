// @vitest-environment jsdom
// "Substat rolls · <name>" wired up (RollOptimizer): Run asks for the form with the ER floor of the energy calculation,
// the last run's settings come back with its result, and "Apply to the script" saves the run's rotation as a new
// script version (saveScriptVersion), then says the ER calculation is out of date. Fakes of @osim/optimizer rolls.ts
// (rollTesting.ts), a fixed run state and a mocked save.
import { defaultScriptOptions, type EnergyNeeds, type MemberKey, type Script } from '@osim/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RollOptimizer, type RollOptimizerProps } from './RollOptimizer'
import { memberRollLine, rollSetup } from './rollModel'
import type { RollRunRequest, useRollRun } from './rollRun'
import { PINGMO_STATS_LINE } from './rollTesting'

vi.mock('@osim/optimizer', async (orig) => ({
  ...(await orig<typeof import('@osim/optimizer')>()),
  ...(await import('./rollTesting')).fakeRolls,
}))
const save = vi.hoisted(() => vi.fn())
vi.mock('../../../data', () => ({ saveScriptVersion: save }))
const runState = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('./rollRun', async (orig) => ({
  ...(await orig<typeof import('./rollRun')>()),
  useRollRun: () => runState.current,
}))

afterEach(cleanup)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const ROTATION = `pingmo char lvl=90/90 cons=0 talent=9,9,9;\n${PINGMO_STATS_LINE}\npingmo skill, burst;`
const script: Script = {
  id: 'script_r',
  teamId: 'team_r',
  versions: [{ n: 2, rotation: ROTATION, options: defaultScriptOptions, createdAt: 0 }],
}
const rollLine = memberRollLine(ROTATION, 'pingmo')
if (!('line' in rollLine)) throw new Error(rollLine.problem)
const line = rollLine.line
const bestLine = PINGMO_STATS_LINE.replace('cr=0.416', 'cr=0.350').replace('cd=0.8093', 'cd=0.9413')
const bestRotation = ROTATION.replace(PINGMO_STATS_LINE, bestLine)

/** Pingmo needs 241% ER, her particles arrived with 230% (energy run of script v2). */
const record: EnergyNeeds = {
  teamId: 'team_r',
  scriptVersion: 2,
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
  erFloor: 13,
  erFree: false,
  goal: 'character_dps',
  iterations: 300,
}
type RunView = ReturnType<typeof useRollRun>
function setRun(patch: Partial<RunView> = {}): RunView {
  const space = rollSetup({
    line,
    key: 'pingmo',
    member: PINGMO,
    name: 'Pingmo',
    percentile: 80,
    record,
    script,
    form: { ...request },
  }).space
  const view: RunView = {
    phase: 'done',
    running: false,
    request,
    meta: { scriptVersion: 2, rotation: ROTATION, gcsimKey: 'pingmo', line, space },
    result: {
      start: { er: 13, cr: 2, cd: 2, 'atk%': 2 },
      startEval: { mean: 39_000, sd: 880, iterations: 300 },
      current: { rolls: { er: 10, cr: 3, cd: 3, 'atk%': 3 }, eval: { mean: 40_000, sd: 900, iterations: 300 } },
      best: { er: 13, cr: 0, cd: 4, 'atk%': 2 },
      bestEval: { mean: 42_000, sd: 910, iterations: 300 },
      history: [],
      rounds: 3,
      bestLine,
      bestRotation,
      seed: '9',
    },
    ms: 12_000,
    start: vi.fn(),
    cancel: vi.fn(),
    ...patch,
  }
  runState.current = view
  return view
}
/** No run of this member yet. */
function setIdle(): RunView {
  const view: RunView = { phase: 'idle', running: false, start: vi.fn(), cancel: vi.fn() }
  runState.current = view
  return view
}

function renderIt(patch: Partial<RollOptimizerProps> = {}) {
  const props: RollOptimizerProps = {
    teamId: 'team_r',
    script,
    member: PINGMO,
    name: 'Pingmo',
    element: 'hydro',
    rollLine,
    record,
    percentile: 80,
    energy: { hasRecord: true, running: false, onCalculate: vi.fn() },
    form: undefined,
    onFormChange: vi.fn(),
    ...patch,
  }
  render(<RollOptimizer {...props} />)
  return props
}

beforeEach(() => {
  save.mockReset()
})

describe('RollOptimizer', () => {
  test('Apply saves the run’s rotation as a new script version, then the ER calculation is out of date', async () => {
    setRun()
    save.mockResolvedValue({
      version: { n: 3, rotation: bestRotation, options: defaultScriptOptions, createdAt: 1 },
      created: true,
    })
    renderIt()
    // the last run's settings come back (goal: Pingmo DPS)
    expect(screen.getByRole('radio', { name: 'Pingmo DPS' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('heading', { name: 'Result · Pingmo DPS' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Apply to the script' }))
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('script_r', {
      rotation: bestRotation,
      note: 'Substat rolls of Pingmo (Optimize): ER 10 → 13 · Crit Rate 3 → 0 · Crit DMG 3 → 4 · ATK% 3 → 2',
    })
    expect(await screen.findByText('Saved as script v3.')).toBeTruthy()
    expect(
      screen.getByText(
        'The ER calculation is for script v2, so it is now out of date: recalculate it on the Energy card above.',
      ),
    ).toBeTruthy()
  })

  test('Run asks for the form with the ER floor from the energy calculation', () => {
    const run = setIdle()
    const props = renderIt()
    // ER sands + 10.59 rolls in the run, needs 241% with 230% (+ 1.998 rolls): 12 whole rolls + the kept 0.59 suffice
    expect(screen.getByText('At least 12 ER rolls.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(run.start).toHaveBeenCalledWith({
      main: { sands: 'er', goblet: 'hydro%', circlet: 'cr' },
      movable: ['er', 'cr', 'cd', 'atk%'],
      erFloor: 12,
      erFree: false,
      goal: 'team_dps',
      iterations: 300,
    })
    // a change goes to the screen's per-member form
    fireEvent.click(screen.getByRole('radio', { name: 'Pingmo DPS' }))
    expect(props.onFormChange).toHaveBeenCalledWith(expect.objectContaining({ goal: 'character_dps', erFree: false }))
    expect(save).not.toHaveBeenCalled()
  })

  test('without a statement: what is missing', () => {
    setIdle()
    renderIt({ rollLine: { problem: 'The script has no "pingmo add stats …;" statement', key: 'pingmo' } })
    expect(screen.getByText('The script has no "pingmo add stats …;" statement')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull()
  })
})
