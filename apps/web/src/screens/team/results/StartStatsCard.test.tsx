// @vitest-environment jsdom
// "Stats at the start" card: one row per member with the engine's start stats, the CRIT Rate note above 100%, the
// caption; hidden for results without the snapshot.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type ResultMember, resultMembers, type StartStats } from '@osim/results'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { StartStatsCard } from './StartStatsCard'

// avatars show initials (GO's image module is not needed here)
vi.mock('@genshin-optimizer/gi/assets', () => ({}))

afterEach(cleanup)

const sample: unknown = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../../../fixtures/gcsim-sample.json'), 'utf8'),
)
const zeroDmg = { pyro: 0, hydro: 0, cryo: 0, electro: 0, anemo: 0, geo: 0, dendro: 0, physical: 0 }
// the maintainer's Pingmo at the start of a run: her script statement puts CRIT Rate above 100%
const pingmoStart: StartStats = {
  hp: 19717,
  atk: 2240,
  def: 880,
  baseHp: 14000,
  baseAtk: 1000,
  baseDef: 760,
  em: 0,
  er: 1.2751,
  cr: 1.017,
  cd: 2.1556,
  heal: 0,
  dmg: { ...zeroDmg, hydro: 0.466 },
  allDmg: 0,
  atkSpd: 0,
}
const member = (index: number, key: string, name: string, element: string, start?: StartStats): ResultMember => ({
  index,
  key,
  name,
  element,
  level: 90,
  maxLevel: 90,
  cons: 2,
  weapon: { key: 'osimweaponpolearm', refine: 5, level: 90 },
  talents: { attack: 9, skill: 9, burst: 9 },
  sets: {},
  ...(start ? { start } : {}),
})

describe('StartStatsCard', () => {
  test('a row per member with HP … DMG Bonus; the caption says what is (not) included', () => {
    const members = [...resultMembers(sample), member(4, 'pingmo', 'Pingmo', 'hydro', pingmoStart)]
    render(<StartStatsCard members={members} />)
    const card = screen.getByRole('region', { name: 'Stats at the start' })
    const table = within(card).getByRole('table')
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent)
    expect(headers).toEqual([
      'Character',
      'HP',
      'ATK',
      'DEF',
      'EM',
      'Energy Recharge',
      'CRIT Rate',
      'CRIT DMG',
      'DMG Bonus',
    ])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    const bennett = rows[0] as HTMLElement
    expect(bennett.textContent).toContain('18,915')
    expect(bennett.textContent).toContain('137.7%')
    expect(bennett.textContent).toContain('46.6%Pyro · +12.0% all')

    const pingmo = within(table)
      .getByRole('rowheader', { name: /Pingmo/ })
      .closest('tr') as HTMLElement
    expect(pingmo.textContent).toContain('Beta polearm R5')
    const cells = within(pingmo)
      .getAllByRole('cell')
      .map((c) => c.textContent)
    expect(cells).toEqual([
      '19,717',
      '2,240',
      '880',
      '0',
      '127.5%',
      '101.7%1.7% over 100% at the start',
      '215.6%',
      '46.6%Hydro',
    ])
    const cr = within(pingmo).getByText('1.7% over 100% at the start').closest('td') as HTMLElement
    expect(cr.title).toMatch(/the part over 100% does nothing/)
    expect(card.textContent).toContain('Buffs that start later are not included')
    expect(card.textContent).toContain("the Event log's hit details show each hit's own CRIT Rate and DMG")
  })

  test('Healing Bonus only when someone heals; hidden without start stats', () => {
    const { unmount } = render(
      <StartStatsCard
        members={[
          member(0, 'pingmo', 'Pingmo', 'hydro', pingmoStart),
          member(1, 'bennett', 'Bennett', 'pyro', { ...pingmoStart, cr: 0.5, heal: 0.15 }),
        ]}
      />,
    )
    expect(screen.getByRole('columnheader', { name: 'Healing Bonus' })).toBeTruthy()
    expect(screen.getByText('15.0%')).toBeTruthy()
    unmount()
    const { container } = render(<StartStatsCard members={[member(0, 'keqing', 'Keqing', 'electro')]} />)
    expect(container.textContent).toBe('')
  })
})
