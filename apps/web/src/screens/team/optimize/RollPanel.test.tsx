// @vitest-environment jsdom
// "Substat rolls · <name>" (RollPanel) from a space / result made with fakes of @osim/optimizer rolls.ts: the
// statement, main stats, movable chips, the rolls table, the ER floor (energy / kept / free), Run / Cancel with
// progress, the result (current → start → best, the new statement, Copy) and Apply.
import type { MemberKey } from '@osim/core'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { RollPanel, RollPanelMissing, type RollPanelProps, type RollPanelResult } from './RollPanel'
import {
  defaultRollForm,
  type ErFloor,
  memberRollLine,
  type RollForm,
  rollResultView,
  rollRows,
  rollSetup,
} from './rollModel'
import { PINGMO_STATS_LINE } from './rollTesting'

vi.mock('@osim/optimizer', async (orig) => ({
  ...(await orig<typeof import('@osim/optimizer')>()),
  ...(await import('./rollTesting')).fakeRolls,
}))

afterEach(cleanup)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const found = memberRollLine(PINGMO_STATS_LINE, 'pingmo')
if (!('line' in found)) throw new Error(found.problem)
const line = found.line
const baseForm: RollForm = defaultRollForm(line.stats, 'hydro')

function props(patch: Partial<RollPanelProps> = {}, form: RollForm = baseForm): RollPanelProps {
  const setup = rollSetup({ line, key: 'pingmo', member: PINGMO, name: 'Pingmo', percentile: 80, form, record: null })
  return {
    name: 'Pingmo',
    form,
    onFormChange: vi.fn(),
    guess: baseForm.main,
    line,
    space: setup.space,
    rows: rollRows(line, setup.space),
    floor: setup.floor,
    percentile: 80,
    energy: { hasRecord: false, running: false, onCalculate: vi.fn() },
    phase: 'idle',
    onRun: vi.fn(),
    onCancel: vi.fn(),
    onApply: vi.fn(),
    ...patch,
  }
}
const panel = (p: RollPanelProps) => {
  render(<RollPanel {...p} />)
  return p
}
const energyFloor: ErFloor = {
  rolls: 13,
  source: 'energy',
  required: 241,
  erInRun: 230,
  runRolls: 10.59,
  scriptVersion: 3,
}

describe('RollPanel settings', () => {
  test('the statement, main stats (guessed), movable chips and the rolls table', () => {
    const p = panel(props())
    expect(screen.getByRole('heading', { name: 'Substat rolls · Pingmo' })).toBeTruthy()
    expect(screen.getByText(PINGMO_STATS_LINE)).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Sands main stat' }).textContent).toContain('Energy Recharge')
    expect(screen.getByRole('combobox', { name: 'Goblet main stat' }).textContent).toContain('Hydro DMG')
    expect(screen.getByRole('combobox', { name: 'Circlet main stat' }).textContent).toContain('Crit Rate')
    expect(screen.getByText('guessed from the totals')).toBeTruthy()

    expect(screen.getByRole('button', { name: 'ER' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Crit DMG' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'EM' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'EM' }))
    expect(p.onFormChange).toHaveBeenCalledWith({ movable: ['er', 'cr', 'cd', 'atk%', 'em'] })
    fireEvent.click(screen.getByRole('button', { name: 'Crit Rate' }))
    expect(p.onFormChange).toHaveBeenLastCalledWith({ movable: ['er', 'cd', 'atk%'] })

    const table = screen.getByRole('table', { name: 'Rolls in the statement' })
    const er = within(table).getByRole('rowheader', { name: 'ER' }).closest('tr') as HTMLElement
    // 110.1% in the statement, one roll 5.5%, 10.6 rolls now, floor 10 (kept), cap 30
    expect([...er.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['110.1%', '5.5%', '10.6', '10', '30'])
    expect(within(table).getAllByRole('row')).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(p.onRun).toHaveBeenCalled()
    expect(screen.getByText('No result yet')).toBeTruthy()
  })

  test('ER floor: kept without a calculation (Calculate, let it move), free, from the calculation (out of date)', () => {
    const kept = panel(props())
    expect(screen.getByText(/ER keeps its 10 whole rolls/)).toBeTruthy()
    expect(screen.getByText(/No energy calculation for this team yet\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(kept.energy.onCalculate).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'let ER move freely' }))
    expect(kept.onFormChange).toHaveBeenCalledWith({ erFree: true })
    cleanup()

    const free = panel(props({}, { ...baseForm, erFree: true }))
    expect(screen.getByText(/ER moves freely/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keep ER as it is' }))
    expect(free.onFormChange).toHaveBeenCalledWith({ erFree: false })
    cleanup()

    panel(
      props({
        floor: energyFloor,
        energy: { hasRecord: true, stale: 'Script changed (v3 → v4)', running: false, onCalculate: vi.fn() },
      }),
    )
    expect(screen.getByText('At least 13 ER rolls.')).toBeTruthy()
    expect(
      screen.getByText(
        /Pingmo needs 241\.0% ER at 80% of iterations \(energy calculation of script v3\); that run had 230\.0% with 10\.6 ER rolls/,
      ),
    ).toBeTruthy()
    expect(screen.getByText(/The energy calculation is out of date \(Script changed \(v3 → v4\)\)/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Recalculate' })).toBeTruthy()
  })

  test('blocked, problems, running with progress, cancelled, errors', () => {
    panel(
      props({
        blocked: 'Choose at least two stats to move rolls between.',
        space: { ...props().space, problems: ['Floors above the total.'] },
      }),
    )
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Choose at least two stats to move rolls between.')).toBeTruthy()
    expect(screen.getByText('Floors above the total.')).toBeTruthy()
    cleanup()

    const running = panel(
      props({
        phase: 'running',
        progress: {
          phase: 'Moving 2 rolls',
          round: 3,
          evaluated: 27,
          best: { er: 13, cr: 2, cd: 4, 'atk%': 1 },
          bestMean: 41_500,
        },
      }),
    )
    expect(screen.getByText('Moving 2 rolls')).toBeTruthy()
    expect(screen.getByText('Round 3 · 27 distributions simulated')).toBeTruthy()
    expect(screen.getByText('Best so far: 41,500 · ER 13 · Crit Rate 2 · Crit DMG 4 · ATK% 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(running.onCancel).toHaveBeenCalled()
    cleanup()

    panel(
      props({ phase: 'cancelled', progress: { phase: 'Moving 1 roll', round: 5, evaluated: 40, best: { er: 13 } } }),
    )
    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText(/Best so far: — · ER 13/)).toBeTruthy()
    cleanup()

    panel(props({ phase: 'error', error: 'The roll optimization failed: boom' }))
    expect(screen.getByRole('alert').textContent).toContain('boom')
  })
})

describe('RollPanel result', () => {
  const p0 = props()
  const view = rollResultView(line, p0.space, {
    current: { rolls: { er: 10, cr: 3, cd: 2, 'atk%': 2 }, eval: { mean: 40_000, sd: 900, iterations: 300 } },
    start: { er: 13, cr: 2, cd: 1, 'atk%': 1 },
    startEval: { mean: 39_000, sd: 880, iterations: 300 },
    best: { er: 13, cr: 0, cd: 4, 'atk%': 0 },
    bestEval: { mean: 42_000, sd: 910, iterations: 300 },
  })
  const bestLine = PINGMO_STATS_LINE.replace('cr=0.416', 'cr=0.311').replace('cd=0.8093', 'cd=0.9413')
  const result = (plan: RollPanelResult['plan']): RollPanelResult => ({
    view,
    goalLabel: 'Team DPS',
    bestLine,
    evaluated: 64,
    rounds: 6,
    iterations: 300,
    ms: 81_200,
    seed: '42',
    plan,
  })

  test('current → start → best with DPS ± sd and % vs current, rolls per stat, the new statement, Copy, Apply', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const p = panel(props({ phase: 'done', result: result({ kind: 'save', rotation: 'new' }) }))
    expect(screen.getByRole('heading', { name: 'Result · Team DPS' })).toBeTruthy()
    expect(screen.getByText('64 distributions · 300 iterations each · 6 rounds · 81.2 s')).toBeTruthy()
    const current = screen.getByRole('listitem', { name: 'Current' })
    expect(current.textContent).toContain('40,000')
    expect(current.textContent).toContain('± 900 sd')
    expect(screen.getByRole('listitem', { name: 'Start · ER floor' }).textContent).toContain('−2.5% vs. current')
    const best = screen.getByRole('listitem', { name: 'Best' })
    expect(best.textContent).toContain('42,000')
    expect(best.textContent).toContain('+5.0% vs. current')

    const table = screen.getByRole('table', { name: 'Rolls per stat' })
    const cd = within(table).getByRole('rowheader', { name: 'Crit DMG' }).closest('tr') as HTMLElement
    // best value: the statement's fraction of a roll kept (0.26) + 4 whole rolls of 6.6%
    expect([...cd.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['2', '1', '4+2', '28.1%'])

    expect(screen.getByText(bestLine)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith(bestLine)
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()

    expect(screen.getByText(/Nothing in the script changes until you apply/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Apply to the script' }))
    expect(p.onApply).toHaveBeenCalled()
  })

  test('nothing to apply, already applied, the statement changed; messages after Apply', () => {
    panel(props({ phase: 'done', result: result({ kind: 'same' }) }))
    expect(screen.getByText(/nothing to apply/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply to the script' })).toBeNull()
    cleanup()
    panel(props({ phase: 'done', result: result({ kind: 'applied', version: 7 }) }))
    expect(screen.getByText('Applied: script v7 has this statement.')).toBeTruthy()
    cleanup()
    panel(props({ phase: 'done', result: result({ kind: 'changed' }) }))
    expect(screen.getByText(/statement in the script changed since this run/)).toBeTruthy()
    cleanup()
    panel(
      props({
        phase: 'done',
        result: result({ kind: 'applied', version: 7 }),
        messages: [
          { tone: 'ok', text: 'Saved as script v7.' },
          { tone: 'warn', text: 'The ER calculation is for script v6, so it is now out of date.' },
        ],
      }),
    )
    expect(screen.getByText('Saved as script v7.')).toBeTruthy()
    expect(screen.getByText(/now out of date/)).toBeTruthy()
  })

  test('a member without a statement: what is missing and what to write', () => {
    render(
      <RollPanelMissing name="Pingmo" problem='The script has no "pingmo add stats" statement.' gcsimKey="pingmo" />,
    )
    expect(screen.getByRole('heading', { name: 'Substat rolls · Pingmo' })).toBeTruthy()
    expect(screen.getByText('The script has no "pingmo add stats" statement.')).toBeTruthy()
    expect(screen.getByText(/pingmo add stats hp=4780/)).toBeTruthy()
  })
})
