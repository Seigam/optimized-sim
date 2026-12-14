// @vitest-environment jsdom
// "Energy Recharge for this rotation": every member (Workshop characters too) with ER needed · ER now · margin ·
// rolls at the chosen percentile, the Optimize action for inventory members, states of the calculation.
import type { EnergyCharacterSamples, EnergyNeeds, MemberKey } from '@osim/core'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { EnergyCard, type EnergyCardProps, type EnergyMemberInfo, rollsText, rotationUsesBurst } from './EnergyCard'

// avatars show initials (GO's image module is not needed here)
vi.mock('@genshin-optimizer/gi/assets', () => ({}))

afterEach(cleanup)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const tenOf = (f: (i: number) => number | null) => Array.from({ length: 10 }, (_, i) => f(i + 1))
/** `had`: the ER the particles arrived with (with the config's osim_buff lines); `er`: the starting ER, without them */
const samples = (
  key: string,
  er: number,
  additional: (number | null)[],
  had = er,
  bursts = 2,
): EnergyCharacterSamples => ({
  key,
  energyMax: 60,
  er,
  erNeeded: additional.map((a) => (a === null ? null : had + a)),
  additional,
  bursts: additional.map(() => bursts),
})
const WAITING: MemberKey = 'custom:wsc_wait'

const record: EnergyNeeds = {
  teamId: 'team_1',
  scriptVersion: 4,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e1' },
  engine: { version: 'e1', osim: '0.7.0' },
  seed: '1',
  iterations: 500,
  includeFirstBurst: false,
  createdAt: Date.UTC(2026, 11, 14, 12, 0),
  gcsimKeys: { RaidenShogun: 'raidenshogun', [PINGMO]: 'pingmo', Xingqiu: 'xingqiu', [WAITING]: 'osimcustom1' },
  formulaEr: { RaidenShogun: 230.1 },
  characters: [
    // Raiden has ≈ 81% to spare at 80% (additional −0.89 … −0.80)
    samples(
      'raidenshogun',
      2.4,
      tenOf((i) => -0.9 + i / 100),
    ),
    // Pingmo: `er` 2.10, but a beta set's +20% (an osim_buff line) makes her particles arrive with 2.30; she lacks
    // 0.11 at 80% and one iteration is unreachable
    samples(
      'pingmo',
      2.1,
      tenOf((i) => (i === 10 ? null : 0.02 + i / 100)),
      2.3,
    ),
    samples(
      'xingqiu',
      1.8,
      tenOf(() => -0.2),
    ),
    // a rotation that waits for her full gauge: no burst in the energy run
    samples(
      'osimcustom1',
      1.0,
      tenOf(() => 0),
      1.0,
      0,
    ),
  ],
}

const members: EnergyMemberInfo[] = [
  {
    member: 'RaidenShogun',
    name: 'Raiden Shogun',
    shortName: 'Raiden',
    charKey: 'RaidenShogun',
    element: 'electro',
    kind: 'inventory',
    erNow: 230.1,
  },
  { member: PINGMO, name: 'Pingmo', element: 'hydro', kind: 'workshop' },
  {
    member: 'Xingqiu',
    name: 'Xingqiu',
    shortName: 'Xingqiu',
    charKey: 'Xingqiu',
    element: 'hydro',
    kind: 'script',
    erNow: 140,
  },
  {
    member: 'Bennett',
    name: 'Bennett',
    shortName: 'Bennett',
    charKey: 'Bennett',
    element: 'pyro',
    kind: 'inventory',
    erNow: 200,
  },
  { member: WAITING, name: 'Patient hero', element: 'electro', kind: 'workshop' },
]

function renderCard(patch: Partial<EnergyCardProps> = {}) {
  const props: EnergyCardProps = {
    members,
    record,
    percentile: 80,
    onPercentileChange: vi.fn(),
    running: false,
    onCalculate: vi.fn(),
    onCancel: vi.fn(),
    selected: 'RaidenShogun',
    onOptimize: vi.fn(),
    ...patch,
  }
  render(<EnergyCard {...props} />)
  return props
}
const tile = (name: string) => screen.getByRole('listitem', { name })

describe('EnergyCard', () => {
  test('every member, Workshop characters included, with ER needed · ER now · margin · rolls', () => {
    renderCard()
    expect(screen.getByRole('heading', { name: 'Energy Recharge for this rotation' })).toBeTruthy()
    expect(screen.getByText(/For script v4 · .* · 500 iterations/)).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(5)

    // Raiden: formula ER 230.1% at the run − 81% (index 8 of −0.89 … −0.80 = −0.81) → 149.1% needed
    const raiden = tile('Raiden Shogun')
    expect(raiden.textContent).toContain('ER now230.1%')
    expect(raiden.textContent).toContain('149.1%')
    expect(raiden.textContent).toContain('+81.0%')
    expect(raiden.textContent).toContain('≈ 15 ER rolls to spare')
    expect(within(raiden).getByRole('button', { name: 'Optimizing' }).getAttribute('aria-pressed')).toBe('true')

    // Pingmo: 2.41 needed at 80% (absolute), 230% in the run (her `er` 210% misses the beta set's ER), short ≈ 2 rolls
    const pingmo = tile('Pingmo')
    expect(pingmo.textContent).toContain('ER needed241.0%')
    expect(pingmo.textContent).toContain('ER in the run230.0%')
    expect(pingmo.textContent).not.toContain('210.0%')
    expect(pingmo.textContent).not.toContain('ER now')
    expect(pingmo.textContent).toContain('−11.0%')
    expect(pingmo.textContent).toContain('short ≈ 2 rolls')
    expect(pingmo.textContent).toContain('Not reachable by ER in 10% of the iterations.')
    expect(pingmo.textContent).toContain('Stats are set in the Workshop.')
    expect(within(pingmo).queryByRole('button')).toBeNull()

    // the script's build: the engine's ER needed and the ER in the run (160% needed, 180% in the run)
    const xq = tile('Xingqiu')
    expect(xq.textContent).toContain('Build from the script')
    expect(xq.textContent).toContain('ER needed160.0%')
    expect(xq.textContent).toContain('ER in the run180.0%')

    // a member added after the calculation
    expect(tile('Bennett').textContent).toContain('Not in the last calculation')

    // a rotation that waits for the full gauge never bursts in the energy run: said instead of "needs 100%"
    const waiting = tile('Patient hero')
    expect(waiting.textContent).toContain('No burst in the energy run — does the rotation wait for energy?')
    expect(waiting.textContent).not.toContain('100.0%')
  })

  test('the Optimize action switches the character', () => {
    const props = renderCard()
    fireEvent.click(within(tile('Xingqiu')).getByRole('button', { name: 'Optimize Xingqiu' }))
    expect(props.onOptimize).toHaveBeenCalledWith('Xingqiu')
  })

  test('the percentile moves the numbers; at a percentile that lands on an unreachable iteration there is none', () => {
    renderCard({ percentile: 50 })
    expect(tile('Raiden Shogun').textContent).toContain('146.1%') // index 5: −0.84
    cleanup()
    renderCard({ percentile: 100 })
    const pingmo = tile('Pingmo')
    expect(pingmo.textContent).toContain('ER needed—')
    expect(pingmo.textContent).toContain('Not reachable by ER at every iteration')
  })

  test('calculate / recalculate, progress with cancel, errors, out of date, blocked', () => {
    const empty = renderCard({ record: null })
    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(empty.onCalculate).toHaveBeenCalled()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
    cleanup()

    const running = renderCard({ running: true, progress: { done: 120, total: 500 } })
    expect(screen.getByRole('progressbar', { name: 'Energy calculation progress' })).toBeTruthy()
    expect(screen.getByText('120 / 500 iterations')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(running.onCancel).toHaveBeenCalled()
    cleanup()

    renderCard({ error: 'The engine failed: boom', stale: 'Script changed (v4 → v5)' })
    expect(screen.getByRole('alert').textContent).toContain('The engine failed: boom')
    expect(screen.getByText(/Script changed \(v4 → v5\) — the numbers below are from before/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Recalculate' })).toBeTruthy()
    cleanup()

    renderCard({ record: null, blocked: 'needs the optimized-sim engine extension 0.7.0' })
    expect((screen.getByRole('button', { name: 'Calculate' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/extension 0\.7\.0/)).toBeTruthy()
  })

  test('no burst counted: "waits for energy" when the rotation uses the burst, "does not use it" when it never does', () => {
    renderCard({ rotation: 'osimcustom1 skill;\nwhile 1 { if .osimcustom1.energy == 60 { osimcustom1 burst; } }' })
    expect(tile('Patient hero').textContent).toContain('does the rotation wait for energy?')
    cleanup()
    renderCard({
      rotation: 'osimcustom1 skill, attack:3; # osimcustom1 burst\nif .osimcustom1.burst.ready { xingqiu burst; }',
    })
    const never = tile('Patient hero')
    expect(never.textContent).toContain('Does not use Patient hero’s burst in this rotation')
    expect(never.textContent).not.toContain('wait for energy')
  })

  test('"Optimize rolls" for members whose stats statement the script writes; what to write when there is none', () => {
    const withRolls: EnergyMemberInfo[] = members.map((m) =>
      m.member === PINGMO
        ? { ...m, rolls: { ready: true, gcsimKey: 'pingmo' } }
        : m.member === 'Xingqiu'
          ? { ...m, rolls: { ready: true, gcsimKey: 'xingqiu' } }
          : m.member === WAITING
            ? {
                ...m,
                rolls: { ready: false, problem: 'No "osimcustom1 add stats" statement.', gcsimKey: 'osimcustom1' },
              }
            : m,
    )
    const onOptimizeRolls = vi.fn()
    const props = renderCard({ members: withRolls, onOptimizeRolls, rollMember: PINGMO, selected: undefined })
    const pingmo = tile('Pingmo')
    // the tile's text says "Optimizing rolls"; its accessible name says whose
    const active = within(pingmo).getByRole('button', { name: 'Optimizing Pingmo’s rolls' })
    expect(active.textContent).toBe('Optimizing rolls')
    expect(active.getAttribute('aria-pressed')).toBe('true')
    expect(pingmo.textContent).not.toContain('Stats are set in the Workshop.')
    // a build written by the script: the artifact action and the roll action
    const xq = tile('Xingqiu')
    expect(within(xq).getByRole('button', { name: 'Optimize Xingqiu' })).toBeTruthy()
    fireEvent.click(within(xq).getByRole('button', { name: 'Optimize Xingqiu’s rolls' }))
    expect(onOptimizeRolls).toHaveBeenCalledWith('Xingqiu')
    // nobody is "Optimizing" artifacts while a roll panel is open
    expect(within(tile('Raiden Shogun')).getByRole('button', { name: 'Optimize Raiden' })).toBeTruthy()
    expect(props.onOptimize).not.toHaveBeenCalled()
    // a Workshop character without a statement: what to write
    const waiting = tile('Patient hero')
    expect(within(waiting).queryByRole('button')).toBeNull()
    expect(waiting.textContent).toContain(
      'To optimize the substat rolls, write them in the script as one osimcustom1 add stats …; statement',
    )
    cleanup()

    // before any energy calculation: the roll actions are listed under the card
    renderCard({ members: withRolls, onOptimizeRolls, record: null })
    expect(screen.getByText('Stats written in the script:')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Optimize Pingmo’s rolls' }))
    expect(onOptimizeRolls).toHaveBeenLastCalledWith(PINGMO)
    expect(screen.getByRole('button', { name: 'Optimize Xingqiu’s rolls' })).toBeTruthy()
  })

  test('rotationUsesBurst', () => {
    expect(rotationUsesBurst('nicole skill, burst;', 'nicole')).toBe(true)
    expect(rotationUsesBurst('nicole attack:3, burst;', 'nicole')).toBe(true)
    expect(rotationUsesBurst('if .nicole.burst.ready { keqing burst; }', 'nicole')).toBe(false)
    expect(rotationUsesBurst('nicole skill; // nicole burst', 'nicole')).toBe(false)
    expect(rotationUsesBurst('xnicole burst;', 'nicole')).toBe(false)
  })

  test('rolls text', () => {
    expect(rollsText(12.2)).toBe('≈ 12 ER rolls to spare')
    expect(rollsText(1.1)).toBe('≈ 1 ER roll to spare')
    expect(rollsText(-2.4)).toBe('short ≈ 2 rolls')
    expect(rollsText(-0.2)).toBe('short < 1 roll')
    expect(rollsText(0.3)).toBe('just enough (< 1 ER roll to spare)')
  })
})
