// @vitest-environment jsdom
// Hit breakdown dialog, stint dialog and Buff impact card over fixtures/sample-hits.json (Pingmo · Keqing · Durin · Nicole).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type ResultMember, sampleHits } from '@osim/results'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { BuffImpactCard } from './BuffImpactCard'
import { resultBuffSources } from './buffNames'
import { HitDialog } from './HitDialog'
import { StintDialog } from './StintDialog'

afterEach(cleanup)

const sample: unknown = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../../../fixtures/sample-hits.json'), 'utf8'),
)
const hits = sampleHits(sample)
const member = (index: number, key: string, name: string, element: string): ResultMember => ({
  index,
  key,
  name,
  element,
  level: 100,
  maxLevel: 100,
  cons: 6,
  weapon: { key: '', refine: 1, level: 90 },
  talents: { attack: 10, skill: 10, burst: 10 },
  sets: {},
})
const members = [
  member(0, 'pingmo', 'Pingmo', 'hydro'),
  member(1, 'keqing', 'Keqing', 'electro'),
  member(2, 'durin', 'Durin', 'pyro'),
  member(3, 'nicole', 'Nicole', 'pyro'),
]
const sources = resultBuffSources({ sample, members })
const hitAt = (frame: number) => {
  const h = hits.find((x) => x.frame === frame)
  if (!h) throw new Error(`no hit at ${frame}`)
  return h
}

describe('HitDialog', () => {
  test('shows the formula and the buffs by formula part, with the damage each added', () => {
    render(<HitDialog hit={hitAt(395)} open onOpenChange={() => {}} members={members} sources={sources} />)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: /Normal 0/ })).toBeTruthy()
    for (const h of ['ATK', 'DMG Bonus', 'CRIT', 'Enemy DEF', 'Enemy RES', 'Flat damage'])
      expect(within(dialog).getByRole('heading', { name: new RegExp(`^${h} \\d+$`) })).toBeTruthy()
    expect(dialog.textContent).toContain('= 73,891')
    expect(dialog.textContent).toContain('372,636')
    const c2 = within(dialog).getByText('Nicole C2').closest('tr') as HTMLElement
    expect(c2.textContent).toContain('+300 ATK')
    expect(c2.textContent).toContain('+5,234')
    expect(c2.textContent).toContain('Nicole')
    // rejected and no-effect buffs behind the toggle
    expect(within(dialog).queryByRole('heading', { name: /Not active on this hit/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: /buffs without effect on this hit/ }))
    expect(within(dialog).getByRole('heading', { name: /Not active on this hit/ })).toBeTruthy()
    const none = within(dialog).getByRole('heading', { name: /No effect on this hit/ })
    expect(none).toBeTruthy()
    expect(dialog.textContent).toContain('the hit is Electro')
  })

  test('transformative and vaporize hits', () => {
    const { unmount } = render(
      <HitDialog hit={hitAt(343)} open onOpenChange={() => {}} members={members} sources={sources} />,
    )
    expect(screen.getByRole('dialog').textContent).toContain('reaction base')
    unmount()
    render(<HitDialog hit={hitAt(467)} open onOpenChange={() => {}} members={members} sources={sources} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('Vaporize')
    expect(dialog.textContent).toContain('= 599,310')
  })
})

describe('StintDialog and Buff impact card', () => {
  test('stint: team damage by character and the buff impact of its hits', () => {
    const stint = { charIndex: 1, from: 300, to: 500, actions: [], label: 'N1C' }
    render(
      <StintDialog
        stint={stint}
        last={false}
        open
        onOpenChange={() => {}}
        hits={hits}
        members={members}
        sources={sources}
      />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: /Team damage during the stint/ }).textContent).toContain(
      '5 hits',
    )
    expect(within(dialog).getByRole('table', { name: /Buff impact during the stint/ })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Durin' }))
    expect(within(dialog).getByRole('table', { name: /on Durin/ })).toBeTruthy()
  })

  test('card: by source (one row per member, expandable), by buff (top rows), filter by whose damage', () => {
    render(
      <BuffImpactCard
        hits={hits}
        members={members}
        sources={sources}
        state={{ status: 'ready', sample, seed: '42' }}
        onRetry={() => {}}
      />,
    )
    const table = () => screen.getByRole('table', { name: 'Buff impact on the team' })
    const bodyRows = () => within(table()).getAllByRole('row').length - 1
    // by source: one row per member who brought something (+ team & other)
    const groups = within(table()).getAllByRole('button')
    expect(groups.length).toBeGreaterThanOrEqual(3)
    expect(groups.length).toBeLessThanOrEqual(5)
    expect(bodyRows()).toBe(groups.length)
    const nicole = within(table()).getByRole('button', { name: /^Nicole \d+ buffs? ·/ })
    expect(nicole.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(nicole)
    expect(nicole.getAttribute('aria-expanded')).toBe('true')
    expect(bodyRows()).toBeGreaterThan(groups.length)
    expect(within(table()).getByText('Nicole C2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    const expanded = bodyRows()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(bodyRows()).toBe(groups.length)
    // by buff: the top rows; everything behind "Show all"
    fireEvent.click(screen.getByRole('radio', { name: 'By buff' }))
    expect(within(table()).queryAllByRole('button')).toHaveLength(0)
    const top = bodyRows()
    expect(top).toBeLessThanOrEqual(10)
    const showAll = screen.queryByRole('button', { name: /^Show all \d+ buffs$/ })
    if (showAll) {
      fireEvent.click(showAll)
      expect(bodyRows()).toBeGreaterThan(top)
    }
    expect(expanded - groups.length).toBeGreaterThanOrEqual(top)
    expect(screen.getByText(/seed 42/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keqing' }))
    expect(screen.getByRole('table', { name: 'Buff impact on Keqing' })).toBeTruthy()
  })

  test('card: loading and error states', () => {
    const { unmount } = render(
      <BuffImpactCard
        hits={undefined}
        members={members}
        sources={sources}
        state={{ status: 'loading' }}
        onRetry={() => {}}
      />,
    )
    expect(screen.getByText('Simulating the debug iteration…')).toBeTruthy()
    unmount()
    render(
      <BuffImpactCard
        hits={undefined}
        members={members}
        sources={sources}
        state={{ status: 'error', message: 'boom' }}
        onRetry={() => {}}
      />,
    )
    expect(screen.getByText('boom')).toBeTruthy()
  })
})
