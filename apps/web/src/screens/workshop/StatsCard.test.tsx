// @vitest-environment jsdom
// The Workshop character's "Stats" card: Typical / Custom / None, the custom grid (percentages shown, fractions
// stored), "Start from typical" and "Copy from <team>".
import type { CustomCharacterSetup } from '@osim/core'
import { typicalStats } from '@osim/workshop'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { StatsCard, type StatsCardProps } from './StatsCard'

afterEach(cleanup)

const COPY = {
  teamId: 'team_a',
  teamName: 'Keqing · Pingmo (beta)',
  stats: { hp: 5079, atk: 329, 'atk%': 0.4659, 'hydro%': 0.466, er: 0.2751, cr: 0.7465, cd: 1.2716 },
}

function renderCard(setup: CustomCharacterSetup, patch: Partial<StatsCardProps> = {}) {
  const onChange = vi.fn()
  render(
    <StatsCard name="Pingmo" element="hydro" setup={setup} onChange={onChange} copySources={[COPY]} {...patch} />,
  )
  return onChange
}

/** Types `text` into a number field and leaves it (NumberInput commits on blur). */
function typeInto(input: HTMLElement, text: string) {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
  fireEvent.blur(input)
}

describe('StatsCard', () => {
  test('typical by default: the typical stats are listed; picking Custom changes the mode', () => {
    const onChange = renderCard({})
    expect(screen.getByRole('heading', { name: 'Stats' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Typical' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(/CRIT Rate 61.1% · CRIT DMG 80% · Hydro DMG Bonus 46.6%/)).toBeTruthy()
    expect(screen.getByText(/go into every team with Pingmo/)).toBeTruthy()
    expect(screen.getByText(/the two add up/)).toBeTruthy()
    expect(screen.queryByRole('group', { name: "Pingmo's custom stats" })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }))
    expect(onChange).toHaveBeenCalledWith({ stats: 'custom' })
    fireEvent.click(screen.getByRole('radio', { name: 'None' }))
    expect(onChange).toHaveBeenLastCalledWith({ stats: 'none' })
  })

  test('none: says where the stats come from instead', () => {
    renderCard({ stats: 'none', customStats: { cr: 0.5 } })
    expect(screen.getByRole('radio', { name: 'None' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(/only has the stats a team's script writes/)).toBeTruthy()
  })

  test('custom: percent fields show percentages and store fractions; clearing removes a stat', () => {
    const onChange = renderCard({ stats: 'custom', customStats: { cr: 0.7465, cd: 1.2716, hp: 5079 } })
    const grid = screen.getByRole('group', { name: "Pingmo's custom stats" })
    const cr = within(grid).getByLabelText('CRIT Rate') as HTMLInputElement
    expect(cr.value).toBe('74.65')
    expect((within(grid).getByLabelText('CRIT DMG') as HTMLInputElement).value).toBe('127.16')
    expect((within(grid).getByLabelText('HP') as HTMLInputElement).value).toBe('5,079')
    expect(within(grid).getByText('without the base 100%')).toBeTruthy()
    typeInto(cr, '80.5')
    expect(onChange).toHaveBeenLastCalledWith({ customStats: { cr: 0.805, cd: 1.2716, hp: 5079 } })
    typeInto(within(grid).getByLabelText('Energy Recharge'), '27.51')
    expect(onChange).toHaveBeenLastCalledWith({ customStats: { cr: 0.7465, cd: 1.2716, hp: 5079, er: 0.2751 } })
    typeInto(within(grid).getByLabelText('CRIT DMG'), '')
    expect(onChange).toHaveBeenLastCalledWith({ customStats: { cr: 0.7465, hp: 5079 } })
    // the other elements are under "More stats"
    expect(within(grid).getByText('More stats')).toBeTruthy()
    typeInto(within(grid).getByLabelText('Physical DMG Bonus'), '58.3')
    expect(onChange).toHaveBeenLastCalledWith({ customStats: { cr: 0.7465, cd: 1.2716, hp: 5079, 'phys%': 0.583 } })
  })

  test('"Start from typical" and "Copy from <team>" fill the grid (draft only)', () => {
    const onChange = renderCard({ stats: 'custom' })
    expect(screen.getByText(/Nothing entered yet: no stats line is written/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start from typical' }))
    expect(onChange).toHaveBeenLastCalledWith({ customStats: typicalStats('hydro') })
    fireEvent.click(screen.getByRole('button', { name: 'Copy from Keqing · Pingmo (beta)' }))
    expect(onChange).toHaveBeenLastCalledWith({ customStats: COPY.stats })
    // no team writes the stats: no copy button
    cleanup()
    renderCard({ stats: 'custom' }, { copySources: [] })
    expect(screen.queryByRole('button', { name: /Copy from/ })).toBeNull()
  })

  test('teams whose script writes the stats: a warning while the Workshop adds stats too', () => {
    const teams = ['Keqing · Pingmo (beta)', 'Keqing · Xilonen · Pingmo (beta)']
    renderCard({ stats: 'custom', customStats: { cr: 0.5 } }, { addUpTeams: teams })
    expect(screen.getByRole('note').textContent).toBe(
      "Keqing · Pingmo (beta) and Keqing · Xilonen · Pingmo (beta) write Pingmo's stats in their script: there these " +
        "stats come on top of the script's line, so Pingmo would get both. To keep each team's own stats, leave this on " +
        'None and edit them under “Stats in teams”.',
    )
    cleanup()
    renderCard({}, { addUpTeams: teams.slice(0, 1) })
    expect(screen.getByRole('note').textContent).toMatch(/^Keqing · Pingmo \(beta\) writes Pingmo's stats in its script/)
    // None, or Custom with nothing entered: no Workshop stats, nothing adds up
    for (const setup of [{ stats: 'none' as const }, { stats: 'custom' as const }]) {
      cleanup()
      renderCard(setup, { addUpTeams: teams })
      expect(screen.queryByRole('note')).toBeNull()
    }
  })

  test('a validation problem is shown under the grid', () => {
    renderCard({ stats: 'custom', customStats: { crit: 1 } }, { error: 'Custom stats: "crit" is not a gcsim stat' })
    expect(screen.getByText('Custom stats: "crit" is not a gcsim stat')).toBeTruthy()
  })
})
