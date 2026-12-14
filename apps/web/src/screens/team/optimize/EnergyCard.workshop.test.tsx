// @vitest-environment jsdom
// The Energy card's roll actions for Workshop characters whose stats come from their Workshop item: "Optimize rolls"
// (its tooltip says whose stats move), what a member without Workshop stats or a statement can do, and the label of
// the list shown before any energy calculation.
import type { EnergyNeeds, MemberKey } from '@osim/core'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { EnergyCard, type EnergyCardProps, type EnergyMemberInfo } from './EnergyCard'

vi.mock('@genshin-optimizer/gi/assets', () => ({}))

afterEach(cleanup)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const BARE: MemberKey = 'custom:wsc_bare'
const ten = (x: number) => Array.from({ length: 10 }, () => x)
const record: EnergyNeeds = {
  teamId: 'team_1',
  scriptVersion: 2,
  fingerprint: { characters: {}, scriptHash: 'h', workshop: {}, engineVersion: 'e1' },
  engine: { version: 'e1', osim: '0.7.0' },
  seed: '1',
  iterations: 500,
  includeFirstBurst: false,
  createdAt: 0,
  gcsimKeys: { [PINGMO]: 'pingmo', [BARE]: 'osimcustom1', Xingqiu: 'xingqiu' },
  formulaEr: {},
  characters: [
    { key: 'pingmo', energyMax: 60, er: 2.1, erNeeded: ten(2.2), additional: ten(-0.1), bursts: ten(2) },
    { key: 'osimcustom1', energyMax: 60, er: 1.2, erNeeded: ten(1.3), additional: ten(0.1), bursts: ten(2) },
    { key: 'xingqiu', energyMax: 80, er: 1.8, erNeeded: ten(1.6), additional: ten(-0.2), bursts: ten(2) },
  ],
}
const members: EnergyMemberInfo[] = [
  {
    member: PINGMO,
    name: 'Pingmo',
    element: 'hydro',
    kind: 'workshop',
    rolls: { ready: true, gcsimKey: 'pingmo', source: 'workshop' },
  },
  {
    member: BARE,
    name: 'Bare hero',
    element: 'electro',
    kind: 'workshop',
    rolls: {
      ready: false,
      gcsimKey: 'osimcustom1',
      problem: 'Bare hero’s Workshop item has no artifact stats (Stats: None) …',
      fix: 'workshop',
    },
  },
]
const xingqiu: EnergyMemberInfo = {
  member: 'Xingqiu',
  name: 'Xingqiu',
  shortName: 'Xingqiu',
  charKey: 'Xingqiu',
  element: 'hydro',
  kind: 'script',
  rolls: { ready: true, gcsimKey: 'xingqiu', source: 'script' },
}

function renderCard(patch: Partial<EnergyCardProps> = {}) {
  const props: EnergyCardProps = {
    members,
    record,
    percentile: 80,
    onPercentileChange: vi.fn(),
    running: false,
    onCalculate: vi.fn(),
    onCancel: vi.fn(),
    onOptimize: vi.fn(),
    onOptimizeRolls: vi.fn(),
    ...patch,
  }
  render(<EnergyCard {...props} />)
  return props
}

describe('EnergyCard, Workshop stats', () => {
  test('"Optimize rolls" on the Workshop stats; a member without any: choose Workshop stats or write a statement', () => {
    renderCard()
    const pingmo = within(screen.getByRole('listitem', { name: 'Pingmo' }))
    expect(pingmo.getByRole('button', { name: 'Optimize Pingmo’s rolls' }).getAttribute('title')).toBe(
      'Moves Pingmo’s substat rolls between ER, CRIT and other stats in Pingmo’s Workshop stats (used by every team with Pingmo that has no stats statement of its own)',
    )
    const bare = screen.getByRole('listitem', { name: 'Bare hero' })
    expect(within(bare).queryByRole('button')).toBeNull()
    expect(bare.textContent).toContain(
      'No artifact stats in the Workshop item. To optimize the substat rolls, choose Custom or Typical stats in its Workshop item, or write them in the script as one osimcustom1 add stats …; statement with the totals.',
    )
  })

  test('before a calculation: the list is labelled by where the stats are', () => {
    renderCard({ record: null })
    expect(screen.getByText('Workshop stats:')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Optimize Pingmo’s rolls' })).toBeTruthy()
    cleanup()
    renderCard({ record: null, members: [...members, xingqiu] })
    expect(screen.getByText('Substat rolls:')).toBeTruthy()
    cleanup()
    renderCard({ record: null, members: [xingqiu] })
    expect(screen.getByText('Stats written in the script:')).toBeTruthy()
  })
})
