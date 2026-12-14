// @vitest-environment jsdom
// "Stats in teams" on the Workshop character page: per team where the stats come from (the Script tab's line number),
// weapon / set overrides, the start stats of the latest run (older run, not simulated), the Workshop-change preview, and
// editing the team script's stats line: saved as a new script version, refused when the script changed meanwhile.
// Data hooks, the script read and the save are mocked.
import { type CustomCharacter, defaultScriptOptions, type MemberKey, type Script, type Team } from '@osim/core'
import { GCSIM_STAT_ORDER } from '@osim/results'
import type { StoredRun } from '@osim/storage'
import { empyreanSojourn, pingmoCharacter, pingmoPolearm } from '@osim/workshop/testing'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memberStatSource } from '../team/memberStats'
import { StatsInTeamsCard, type TeamStatsEntry } from './StatsInTeamsCard'

const save = vi.hoisted(() => vi.fn())
const read = vi.hoisted(() => vi.fn())
const state = vi.hoisted(() => ({
  staleness: {} as Record<string, unknown>,
  results: {} as Record<string, unknown>,
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, params, className }: { children: ReactNode; params: { teamId: string }; className?: string }) => (
    <a href={`/teams/${params.teamId}`} className={className}>
      {children}
    </a>
  ),
}))
vi.mock('../../data', async (orig) => ({
  ...(await orig<typeof import('../../data')>()),
  saveScriptVersion: save,
  useRunResult: (ref: string | undefined) => (ref ? state.results[ref] : undefined),
}))
vi.mock('../../sim', () => ({
  useTeamStaleness: (id: string) => state.staleness[id] ?? { run: null, stale: false, reasons: [], summary: undefined },
}))
vi.mock('./statsData', () => ({ readTeamScript: read }))
// the generated config: 30 generated lines before the rotation (the Script tab's line = 30 + rotation line)
vi.mock('../team/script/useTeamConfig', () => ({
  useTeamConfig: (team: unknown) =>
    team
      ? { config: { regions: { rotation: { from: 31 } } }, error: null, loading: false }
      : { config: null, error: null, loading: true },
}))
vi.mock('../team/results/members', () => ({
  resultContextFor: () => ({ gcsimKeys: { Keqing: 'keqing', 'custom:wsc_pingmo': 'pingmo' } }),
}))

afterEach(cleanup)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const item: CustomCharacter = (() => {
  const p = pingmoCharacter()
  return { ...p, simulation: { ...p.simulation, setup: { level: 100, cons: 6, talents: [1, 10, 10], stats: 'none' } } }
})()
const items = [item, pingmoPolearm(), empyreanSojourn()]

const LINE_A =
  'pingmo add stats hp=5079 atk=329 atk%=0.4659 hydro%=0.466 er=0.2751 cr=0.7465 cd=1.2716 hp%=0.105 def%=0.073 def=44;'
const LINE_B =
  'pingmo add stats hp=5079 atk=329 atk%=0.565 hydro%=0.466 er=0.388 cr=0.416 cd=1.664 hp%=0.105 def%=0.073 def=44;'
const ROTATION_A = `keqing add stats cr=0.3;\n${LINE_A}\nwhile 1 { pingmo skill; keqing burst; }`
const ROTATION_B = `${LINE_B}\nwhile 1 { pingmo skill; }`

const team = (id: string, name: string, patch: Partial<Team> = {}): Team => ({
  id,
  name,
  members: ['Keqing', PINGMO, 'Bennett'],
  loadouts: {},
  scriptId: `script_${id}`,
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch,
})
const overrides: Partial<Team> = {
  weaponOverrides: { [PINGMO]: { weaponId: 'wsw_pingmo_polearm', refinement: 5 } },
  setOverrides: { [PINGMO]: { kind: '4pc', set: { kind: 'beta', setId: 'wsa_empyrean' } } },
}
const TEAM_A = team('team_a', 'Keqing · Pingmo (beta)', overrides)
const TEAM_B = team('team_b', 'Keqing · Xilonen · Pingmo (beta)', overrides)
const TEAM_C = team('team_c', 'Pingmo solo')
const script = (t: Team, rotation: string, n = 2): Script => ({
  id: t.scriptId,
  teamId: t.id,
  versions: [{ n, rotation, options: defaultScriptOptions, createdAt: 0 }],
})
const SCRIPTS: Record<string, Script> = {
  team_a: script(TEAM_A, ROTATION_A),
  team_b: script(TEAM_B, ROTATION_B),
  team_c: script(TEAM_C, 'while 1 { pingmo skill; }'),
}
const entry = (t: Team): TeamStatsEntry => {
  const s = SCRIPTS[t.id] ?? null
  return {
    team: t,
    script: s,
    source: memberStatSource({ team: t, member: PINGMO, rotation: s?.versions.at(-1)?.rotation ?? '', items }),
  }
}

/** Pingmo at the start of a run: CRIT Rate 105% (5% over), ATK 2,200 of 1,000 base. */
const RESULT = {
  character_details: [
    {
      name: 'pingmo',
      element: 'hydro',
      snapshot: GCSIM_STAT_ORDER.map(
        (k) =>
          ({
            hp: 21_000,
            atk: 2_200,
            def: 900,
            base_hp: 15_000,
            base_atk: 1_000,
            base_def: 800,
            er: 1.2751,
            cr: 1.05,
            cd: 1.9,
            'hydro%': 0.616,
          })[k as string] ?? 0,
      ),
    },
  ],
}
const run = (id: string) => ({ id, resultRef: `res_${id}` }) as unknown as StoredRun

beforeEach(() => {
  save.mockReset()
  read.mockReset()
  state.staleness = {
    team_a: { run: run('a'), stale: false, reasons: [], summary: undefined },
    team_b: { run: run('b'), stale: true, reasons: [], summary: 'Pingmo changed in the Workshop' },
  }
  state.results = { res_a: RESULT, res_b: RESULT }
})

function renderCard(patch: Partial<Parameters<typeof StatsInTeamsCard>[0]> = {}) {
  render(
    <StatsInTeamsCard
      name="Pingmo"
      element="hydro"
      member={PINGMO}
      item={item}
      items={items}
      entries={[entry(TEAM_A), entry(TEAM_B), entry(TEAM_C)]}
      {...patch}
    />,
  )
}
const row = (name: string) => screen.getByRole('listitem', { name })

describe('StatsInTeamsCard', () => {
  test('one row per team: source (Script tab line), weapon / set, start stats, older run, not simulated', () => {
    renderCard()
    expect(screen.getByRole('heading', { name: 'Stats in teams' })).toBeTruthy()
    expect(screen.getByText('3 teams')).toBeTruthy()

    const a = within(row('Keqing · Pingmo (beta)'))
    expect(a.getByRole('link', { name: 'Keqing · Pingmo (beta)' }).getAttribute('href')).toBe('/teams/team_a')
    // rotation line 2 → the Script tab's line 32
    expect(a.getByText("The team's script, line 32")).toBeTruthy()
    expect(a.getByText("Pingmo's polearm R5")).toBeTruthy()
    expect(a.getByText('Empyrean Sojourn ×4')).toBeTruthy()
    expect(a.getAllByText('· team override')).toHaveLength(2)
    expect(a.getByText('105.0%')).toBeTruthy()
    expect(a.getByText('(5.0% over 100%)')).toBeTruthy()
    expect(a.getByText('2,200')).toBeTruthy()
    expect(a.getByText('127.5%')).toBeTruthy()
    expect(a.getByText('Hydro DMG')).toBeTruthy()
    expect(a.queryByText('from an older run')).toBeNull()
    expect(a.getByRole('button', { name: 'Edit' })).toBeTruthy()

    const b = within(row('Keqing · Xilonen · Pingmo (beta)'))
    expect(b.getByText("The team's script, line 31")).toBeTruthy()
    expect(b.getByText('from an older run').getAttribute('title')).toBe('Pingmo changed in the Workshop')

    const c = within(row('Pingmo solo'))
    expect(c.getByText('None: no Workshop stats and no stats line in the script (no artifact stats)')).toBeTruthy()
    expect(c.getByText('Favonius Lance R3')).toBeTruthy()
    expect(c.getAllByText('· Workshop default')).toHaveLength(2)
    expect(c.getByText('Not simulated yet')).toBeTruthy()
    expect(c.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  test('typical Workshop stats and a script line: they add up (warn)', () => {
    const typical = { ...item, simulation: { ...item.simulation, setup: { ...item.simulation.setup, stats: 'typical' as const } } }
    const its = [typical, pingmoPolearm(), empyreanSojourn()]
    const rotation = ROTATION_A
    renderCard({
      item: typical,
      items: its,
      entries: [{ team: TEAM_A, script: SCRIPTS['team_a'], source: memberStatSource({ team: TEAM_A, member: PINGMO, rotation, items: its }) }],
    })
    const text = screen.getByText("The team's script, line 32, and the Workshop's typical stats: they add up")
    expect(text.className).toContain('text-warn')
    expect(screen.getByText('1 team')).toBeTruthy()
  })

  test("Edit → the grid from the script line, a preview from the run, Save writes a new script version", async () => {
    read.mockResolvedValue(SCRIPTS['team_a'])
    save.mockResolvedValue({ version: { n: 3 }, created: true })
    renderCard()
    const a = within(row('Keqing · Pingmo (beta)'))
    fireEvent.click(a.getByRole('button', { name: 'Edit' }))
    expect(a.getByText("Pingmo's stats in Keqing · Pingmo (beta)'s script (line 32)")).toBeTruthy()
    const grid = within(a.getByRole('group', { name: "Pingmo's stats in Keqing · Pingmo (beta)'s script" }))
    const cr = grid.getByLabelText('CRIT Rate') as HTMLInputElement
    expect(cr.value).toBe('74.65')
    expect((grid.getByLabelText('Hydro DMG Bonus') as HTMLInputElement).value).toBe('46.6')
    fireEvent.focus(cr)
    fireEvent.change(cr, { target: { value: '64.65' } })
    fireEvent.blur(cr)
    // CRIT Rate 105% − 10%: an estimate from the (up-to-date) latest run
    const preview = within(a.getByRole('group', { name: 'After the edit · estimate from the latest run' }))
    expect(preview.getByText('105.0% → 95.0%')).toBeTruthy()
    expect(a.getByText(/Saves a new version of Keqing · Pingmo \(beta\)'s script right away, separate from this item's Save/)).toBeTruthy()

    fireEvent.click(a.getByRole('button', { name: "Save to the team's script" }))
    expect(await a.findByText(/Saved as script v3 of Keqing · Pingmo \(beta\)/)).toBeTruthy()
    expect(read).toHaveBeenCalledWith('team_a')
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('script_team_a', {
      rotation: ROTATION_A.replace(LINE_A, LINE_A.replace('cr=0.7465', 'cr=0.6465')),
      note: "Pingmo's stats edited in the Workshop",
    })
    // the editor is closed
    expect(a.queryByRole('button', { name: "Save to the team's script" })).toBeNull()
  })

  test('the script changed since the editor opened: nothing is saved', async () => {
    read.mockResolvedValue(script(TEAM_A, ROTATION_A.replace('keqing add stats cr=0.3;', 'keqing add stats cr=0.4;'), 3))
    renderCard()
    const a = within(row('Keqing · Pingmo (beta)'))
    fireEvent.click(a.getByRole('button', { name: 'Edit' }))
    const cr = a.getByLabelText('CRIT Rate')
    fireEvent.focus(cr)
    fireEvent.change(cr, { target: { value: '70' } })
    fireEvent.blur(cr)
    fireEvent.click(a.getByRole('button', { name: "Save to the team's script" }))
    expect(
      await a.findByText(
        "Not saved: the team's script changed since the editor was opened (v2 → v3). Cancel and edit again to start from the current script.",
      ),
    ).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
    // the editor stays open
    expect(a.getByRole('button', { name: "Save to the team's script" })).toBeTruthy()
  })

  test('no preview from an out-of-date run', () => {
    renderCard()
    const b = within(row('Keqing · Xilonen · Pingmo (beta)'))
    fireEvent.click(b.getByRole('button', { name: 'Edit' }))
    expect((b.getByLabelText('CRIT Rate') as HTMLInputElement).value).toBe('41.6')
    expect(b.getByText('No preview: the latest run is out of date (simulate the team again).')).toBeTruthy()
    expect(b.queryByRole('group', { name: 'After the edit · estimate from the latest run' })).toBeNull()
  })

  test('an unsaved change of the Workshop stats: a preview per team that uses them', () => {
    renderCard({ workshopChange: { before: {}, after: { cr: 0.1, 'atk%': 0.2 } } })
    const a = within(row('Keqing · Pingmo (beta)'))
    const preview = within(a.getByRole('group', { name: 'After saving the Workshop stats · estimate from the latest run' }))
    expect(preview.getByText('105.0% → 115.0%')).toBeTruthy()
    expect(preview.getByText('2,200 → 2,400')).toBeTruthy()
    expect(preview.getByText('(15.0% over 100%)')).toBeTruthy()
    expect(within(row('Keqing · Xilonen · Pingmo (beta)')).getByText(/No preview: the latest run is out of date/)).toBeTruthy()
    expect(within(row('Pingmo solo')).getByText('No preview: the team has not been simulated yet.')).toBeTruthy()
  })

  test('no team yet', () => {
    renderCard({ entries: [] })
    expect(screen.getByText('No team has Pingmo yet.')).toBeTruthy()
  })
})
