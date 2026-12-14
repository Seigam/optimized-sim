import { describe, expect, it } from 'vitest'
import { simRunningText } from './simText'

describe('simRunningText', () => {
  it('describes each running phase', () => {
    expect(simRunningText({ phase: 'preparing' })).toBe('Preparing the simulation…')
    expect(simRunningText({ phase: 'saving' }, { short: true })).toBe('Saving…')
    expect(simRunningText({ phase: 'running', progress: { done: 420, total: 1000 } })).toBe('Simulating 42%')
    expect(simRunningText({ phase: 'running', progress: { done: 420, total: 1000, dpsMean: 38_120.4 } })).toBe(
      'Simulating 42% · 38,120 DPS so far',
    )
    expect(
      simRunningText({ phase: 'running', progress: { done: 1, total: 4, dpsMean: 41_000 } }, { short: true }),
    ).toBe('Simulating 25% · 41,000 DPS')
  })
})
