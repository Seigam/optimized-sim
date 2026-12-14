// @vitest-environment jsdom
// The Kit card of a character fix: Live / beta kit switch, Keqing's summary and team note, simulation-only and engine
// warnings.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { BETA_KIT_NOTES, BetaKitCard, betaKitNote } from './BetaKitCard'

afterEach(cleanup)

const KIT = { gcsimKey: 'keqing', label: 'GI 7.4 beta (v7.3.50)' }
const props = (patch: Partial<Parameters<typeof BetaKitCard>[0]> = {}) => ({
  name: 'Keqing',
  kit: KIT,
  on: false,
  teams: 6,
  active: true,
  engineOsim: '0.6.0',
  onChange: () => {},
  ...patch,
})

describe('BetaKitCard', () => {
  test('Live by default; picking the beta kit calls onChange(true); the summary and team note are shown', () => {
    const onChange = vi.fn()
    render(<BetaKitCard {...props({ onChange })} />)
    expect(screen.getByRole('heading', { name: 'Kit' })).toBeTruthy()
    const live = screen.getByRole('radio', { name: 'Live (default)' })
    const beta = screen.getByRole('radio', { name: 'GI 7.4 beta (v7.3.50)' })
    expect(live.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(beta)
    expect(onChange).toHaveBeenCalledWith(true)
    expect(screen.getByText(/Keqing becomes Enlightened/)).toBeTruthy()
    expect(screen.getByText(/Accord needs a Profound Yin teammate/)).toBeTruthy()
    expect(screen.getByText(/every team with Keqing \(6 teams\)/)).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  test('on: the beta kit is selected and marked simulation only', () => {
    render(<BetaKitCard {...props({ on: true })} />)
    expect(screen.getByRole('radio', { name: 'GI 7.4 beta (v7.3.50)' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('beta kit · simulation only')).toBeTruthy()
  })

  test('warns on an engine older than 0.6.0 and when the engine lists no beta kit', () => {
    render(<BetaKitCard {...props({ on: true, engineOsim: '0.5.0' })} />)
    expect(screen.getByRole('status').textContent).toContain('cannot run beta kits (needs 0.6.0)')
    cleanup()
    render(<BetaKitCard {...props({ on: true, kit: undefined })} />)
    expect(screen.getByRole('status').textContent).toContain('This engine build has no beta kit for Keqing')
    cleanup()
    // still loading talents.json: no warning yet
    render(<BetaKitCard {...props({ on: true, kit: undefined, loading: true })} />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  test('notes: Keqing has a written summary; other kits get a generic one', () => {
    expect(BETA_KIT_NOTES['keqing']?.summary).toContain('Sublime Starslash')
    expect(betaKitNote('keqing', 'Keqing').summary).toContain('×1.15')
    expect(betaKitNote('xiao', 'Xiao').summary).toBe(
      "The engine's beta kit of Xiao (estimated beta data; it may change).",
    )
  })
})
