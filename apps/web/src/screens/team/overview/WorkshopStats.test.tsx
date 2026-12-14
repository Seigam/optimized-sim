// @vitest-environment jsdom
// The stats part of a Workshop member's Overview card: the stats line with its links (Workshop item page, the team's
// Script tab) and the run chips (warn above 100% CRIT Rate, muted from an older run).
import type { StartStats } from '@osim/results'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { WorkshopStats } from './WorkshopStats'
import { runStatsView, type StatSourceView } from './workshopStatsModel'

// plain anchors instead of the router's links (no router in this test)
vi.mock('@tanstack/react-router', async () => {
  const { createElement } = await import('react')
  return {
    Link: ({
      to,
      params,
      className,
      children,
    }: {
      to: string
      params: Record<string, string>
      className?: string
      children: ReactNode
    }) => createElement('a', { href: to.replace(/\$(\w+)/g, (_, k: string) => params[k] ?? ''), className }, children),
  }
})

afterEach(cleanup)

const zeroDmg = { pyro: 0, hydro: 0, cryo: 0, electro: 0, anemo: 0, geo: 0, dendro: 0, physical: 0 }
const start: StartStats = {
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
const starts = new Map([['custom:wsc_pingmo' as const, start]])
const addUp: StatSourceView = {
  parts: [
    { kind: 'text', text: 'Stats: ' },
    { kind: 'workshop', text: 'Workshop item' },
    { kind: 'text', text: ' (typical) + ' },
    { kind: 'script', text: "the team's script (line 32)" },
    { kind: 'text', text: ' — they add up' },
  ],
  tone: 'warn',
  title: 'Both put artifact stats into the config',
}

describe('WorkshopStats', () => {
  test('the stats line links the Workshop item and the Script tab; chips from the latest run', () => {
    render(
      <WorkshopStats
        teamId="team_1"
        itemId="wsc_pingmo"
        source={addUp}
        run={runStatsView({ run: { stale: false }, starts, member: 'custom:wsc_pingmo' })}
      />,
    )
    const line = screen.getByTitle('Both put artifact stats into the config')
    expect(line.textContent).toBe("Stats: Workshop item (typical) + the team's script (line 32) — they add up")
    expect(line.className).toContain('text-warn')
    expect(screen.getByRole('link', { name: 'Workshop item' }).getAttribute('href')).toBe(
      '/workshop/character/wsc_pingmo',
    )
    expect(screen.getByRole('link', { name: "the team's script (line 32)" }).getAttribute('href')).toBe(
      '/teams/team_1/script',
    )
    const chips = screen.getByTitle('At the start of the latest run (before buffs that start later)')
    expect(chips.textContent).toBe('CR101.7%CD215.6%ER127.5%')
    const cr = screen.getByText('CR').closest('span[title]') as HTMLElement
    expect(cr.title).toMatch(/^1\.7% over 100% at the start/)
    expect((cr.firstElementChild as HTMLElement).className).toContain('text-warn')
    expect(screen.queryByText('from an older run')).toBeNull()
  })

  test('an older run: muted chips with a hint; no run: "Simulate to see stats"', () => {
    const { unmount } = render(
      <WorkshopStats
        teamId="team_1"
        itemId="wsc_pingmo"
        source={undefined}
        run={runStatsView({ run: { stale: true }, starts, member: 'custom:wsc_pingmo' })}
      />,
    )
    expect(screen.getByText('from an older run')).toBeTruthy()
    const cd = screen.getByText('CD').parentElement as HTMLElement
    expect(cd.className).toContain('opacity-60')
    unmount()
    render(
      <WorkshopStats
        teamId="team_1"
        itemId="wsc_pingmo"
        source={{ parts: [{ kind: 'text', text: 'Stats: ' }], tone: 'muted', title: 't' }}
        run={runStatsView({ run: null, starts: undefined, member: 'custom:wsc_pingmo' })}
      />,
    )
    expect(screen.getByText('Simulate to see stats')).toBeTruthy()
    expect(screen.getByTitle('t').className).toContain('text-muted')
  })
})
