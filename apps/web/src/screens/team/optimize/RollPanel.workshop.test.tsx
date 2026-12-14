// @vitest-environment jsdom
// "Substat rolls · <name>" (RollPanel) for a Workshop character's own stats (`workshop`): the label and the line the
// config gets, which teams use the stats (before applying), the Workshop wording of the tables and the ER floor, and
// "Apply to the Workshop item" with its states; the script source's note when the Workshop stats add up with the
// statement; the missing panel's Workshop hint. Fakes of @osim/optimizer rolls.ts (rollTesting.ts).
import type { MemberKey } from '@osim/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
  type WorkshopStatsTeams,
} from './rollModel'
import { PINGMO_STATS_LINE } from './rollTesting'

vi.mock('@osim/optimizer', async (orig) => ({
  ...(await orig<typeof import('@osim/optimizer')>()),
  ...(await import('./rollTesting')).fakeRolls,
}))

afterEach(cleanup)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const STATS = { hp: 5079, atk: 329, 'atk%': 0.565, 'hydro%': 0.466, er: 1.1008, cr: 0.416, cd: 0.8093 }
const LINE = 'pingmo add stats hp=5079 atk=329 atk%=0.565 er=1.1008 cr=0.416 cd=0.8093 hydro%=0.466;'
const TEAMS: WorkshopStatsTeams = {
  uses: ['Keqing · Pingmo', 'Raid team'],
  addsUp: ['Own line'],
  all: ['Keqing · Pingmo', 'Raid team', 'Own line', 'Built'],
}
const baseForm: RollForm = defaultRollForm(STATS, 'hydro')

function props(patch: Partial<RollPanelProps> = {}, form: RollForm = baseForm): RollPanelProps {
  const setup = rollSetup({
    line: { stats: STATS },
    key: 'pingmo',
    member: PINGMO,
    name: 'Pingmo',
    percentile: 80,
    form,
    record: null,
    workshop: { stale: undefined },
  })
  return {
    name: 'Pingmo',
    form,
    onFormChange: vi.fn(),
    guess: baseForm.main,
    line: { text: LINE },
    workshop: { label: 'Pingmo’s Workshop stats (Custom)', mode: 'custom', teams: TEAMS },
    space: setup.space,
    rows: rollRows({ stats: STATS }, setup.space),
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

describe('RollPanel, Workshop source', () => {
  test('the Workshop stats, the line the config gets, every team that uses them, Workshop wording', () => {
    panel(props())
    expect(screen.getByText('Pingmo’s Workshop stats (Custom)')).toBeTruthy()
    expect(screen.getByText(LINE)).toBeTruthy()
    expect(screen.getByText(/The line the config gets from the Workshop item/)).toBeTruthy()
    expect(
      screen.getByText(
        'Every team with Pingmo that has no stats statement of its own gets these Workshop stats: Keqing · Pingmo and Raid team. In Own line they add up with the script’s own statement. Applying a result changes Pingmo’s stats in all of them.',
      ),
    ).toBeTruthy()
    expect(screen.getByText(/every other stat of the Workshop stats stay/)).toBeTruthy()
    expect(screen.getByText('Rolls move only between these; the other Workshop stats stay as they are.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Rolls in the Workshop stats' })).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Rolls in the Workshop stats' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'In the Workshop stats' })).toBeTruthy()
    expect(screen.queryByText('The statement in the script')).toBeNull()
    // no calculation: ER keeps its rolls as set in the Workshop
    expect(screen.getByText(/\(as set in the Workshop\)/)).toBeTruthy()
    expect(screen.getByText(/the best one can be applied to the Workshop item as a new version/)).toBeTruthy()
  })

  test('typical: summed into one line, saved as Custom; teams still loading', () => {
    panel(props({ workshop: { label: 'Pingmo’s Workshop stats (Typical)', mode: 'typical', teams: undefined } }))
    expect(screen.getByText('Pingmo’s Workshop stats (Typical)')).toBeTruthy()
    expect(
      screen.getByText(/the Typical stats’ two lines summed\. Applying a result saves them as Custom stats\./),
    ).toBeTruthy()
    expect(screen.getByText(/These are the Workshop stats every team with Pingmo gets/)).toBeTruthy()
  })

  test('the ER floor from the energy calculation counts the rolls in the Workshop stats', () => {
    const floor: ErFloor = {
      rolls: 12,
      source: 'energy',
      required: 241,
      erInRun: 230,
      runRolls: 10.59,
      scriptVersion: 3,
    }
    panel(props({ floor, energy: { hasRecord: true, running: false, onCalculate: vi.fn() } }))
    expect(screen.getByText(/that run had 230\.0% with 10\.6 ER rolls in the Workshop stats\./)).toBeTruthy()
  })

  const view = rollResultView({ stats: STATS }, props().space, {
    current: { rolls: { er: 10, cr: 3, cd: 2, 'atk%': 2 }, eval: { mean: 40_000, sd: 900, iterations: 300 } },
    start: { er: 12, cr: 2, cd: 1, 'atk%': 2 },
    startEval: { mean: 39_000, sd: 880, iterations: 300 },
    best: { er: 12, cr: 0, cd: 5, 'atk%': 0 },
    bestEval: { mean: 42_000, sd: 910, iterations: 300 },
  })
  const bestLine = LINE.replace('cr=0.416', 'cr=0.317').replace('cd=0.8093', 'cd=1.0073')
  const result = (plan: RollPanelResult['plan']): RollPanelResult => ({
    view,
    goalLabel: 'Team DPS',
    bestLine,
    evaluated: 30,
    rounds: 4,
    iterations: 300,
    seed: '1',
    plan,
  })

  test('the result: the new Workshop stats line and Apply to the Workshop item (Typical becomes Custom)', () => {
    const p = panel(props({ phase: 'done', result: result({ kind: 'save', customStats: STATS, typical: true }) }))
    expect(screen.getByText('The new Workshop stats')).toBeTruthy()
    expect(screen.getByText(bestLine)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply to the script' })).toBeNull()
    expect(
      screen.getByText(
        /Saves a new version of Pingmo’s Workshop item with these stats as Custom stats \(its Typical stats become Custom\)\. Every team that uses Pingmo’s Workshop stats gets them\./,
      ),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Apply to the Workshop item' }))
    expect(p.onApply).toHaveBeenCalled()
  })

  test('nothing to apply, already applied, changed since the run', () => {
    panel(props({ phase: 'done', result: result({ kind: 'same' }) }))
    expect(screen.getByText(/The Workshop stats as they stand are the best distribution found/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply to the Workshop item' })).toBeNull()
    cleanup()
    panel(props({ phase: 'done', result: result({ kind: 'applied', version: 8 }) }))
    expect(screen.getByText('Applied: Pingmo’s Workshop item (version 8) has these stats.')).toBeTruthy()
    cleanup()
    panel(props({ phase: 'done', result: result({ kind: 'changed' }) }))
    expect(
      screen.getByText('Pingmo’s Workshop stats changed since this run: run again to apply a result.'),
    ).toBeTruthy()
  })
})

describe('RollPanel, script source with Workshop stats on top', () => {
  test('a warn note: they add up, only the statement moves, main stats from the statement alone', () => {
    const found = memberRollLine(PINGMO_STATS_LINE, 'pingmo')
    if (!('line' in found)) throw new Error(found.problem)
    const { line } = found
    const setup = rollSetup({
      line,
      key: 'pingmo',
      member: PINGMO,
      name: 'Pingmo',
      percentile: 80,
      form: baseForm,
      record: null,
    })
    panel(
      props({
        line,
        workshop: undefined,
        workshopAddsUp: { mode: 'typical' },
        space: setup.space,
        rows: rollRows(line, setup.space),
        floor: setup.floor,
      }),
    )
    expect(screen.getByText('The statement in the script')).toBeTruthy()
    expect(
      screen.getByText(
        'Pingmo’s Workshop item adds Typical stats too: in this team’s config they add up with the statement. Only the statement’s rolls move, and the main stats are guessed from the statement alone.',
      ),
    ).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Rolls in the statement' })).toBeTruthy()
  })
})

describe('RollPanelMissing, Workshop hint', () => {
  test('choose Custom or Typical stats in the Workshop item, or write a statement', () => {
    render(
      <RollPanelMissing
        name="Pingmo"
        problem='Pingmo’s Workshop item has no artifact stats (Stats: None), and the script has no "pingmo add stats …;" statement.'
        gcsimKey="pingmo"
        fix="workshop"
      />,
    )
    expect(screen.getByText(/Stats: None/)).toBeTruthy()
    expect(
      screen.getByText(
        /To optimize Pingmo’s substat rolls, choose Custom or Typical stats under “Stats” in Pingmo’s Workshop item/,
      ),
    ).toBeTruthy()
    expect(screen.getByText(/pingmo add stats hp=4780/)).toBeTruthy()
  })
})
