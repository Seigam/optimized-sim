import type { CustomCharacter, MemberKey } from '@osim/core'
import { pingmoCharacter } from '@osim/workshop/testing'
import { describe, expect, test } from 'vitest'
import { memberStatSource, workshopAddsStats, workshopStatsMode } from './memberStats'

const withStats = (stats: 'typical' | 'none' | 'custom', customStats?: Record<string, number>): CustomCharacter => {
  const p = pingmoCharacter()
  return {
    ...p,
    simulation: {
      ...p.simulation,
      setup: { ...p.simulation.setup, stats, ...(customStats ? { customStats } : {}) },
    },
  }
}
const team = { members: ['Keqing', 'custom:wsc_pingmo', 'Durin', 'Nicole'] as MemberKey[] }
const LINE = 'pingmo add stats hp=5079 atk=329 atk%=0.4659 hydro%=0.466 er=0.2751 cr=0.7465 cd=1.2716;'

describe('memberStatSource', () => {
  test("a Workshop character with the team script's own add stats line", () => {
    const rotation = `keqing char lvl=90/90 cons=0 talent=9,9,9;\n\n${LINE}\nwhile 1 { pingmo skill; }`
    const s = memberStatSource({ team, member: 'custom:wsc_pingmo', rotation, items: [withStats('none')] })
    expect(s.gcsimKey).toBe('pingmo')
    expect(s.workshop).toBe('none')
    expect(s.scriptBuilt).toBe(false)
    expect(s.script && 'line' in s.script ? s.script.lineNumber : undefined).toBe(3)
    expect(s.script && 'line' in s.script ? s.script.line.stats['cr'] : undefined).toBe(0.7465)
  })

  test('no script line: the Workshop setting only; inventory members by their gcsim key', () => {
    const rotation = 'while 1 { keqing skill; }'
    const s = memberStatSource({ team, member: 'custom:wsc_pingmo', rotation, items: [withStats('typical')] })
    expect(s).toEqual({ gcsimKey: 'pingmo', workshop: 'typical', scriptBuilt: false, script: undefined })
    const k = memberStatSource({ team, member: 'Keqing', rotation, items: [] })
    expect(k).toEqual({ gcsimKey: 'keqing', workshop: undefined, scriptBuilt: false, script: undefined })
  })

  test('a script char line marks the member script-built; two stats lines are a problem', () => {
    const rotation = `keq char lvl=90/90 cons=0 talent=9,9,9;\nkeq add stats cr=0.3;\nkeqing add stats cd=0.6;\n`
    const s = memberStatSource({ team, member: 'Keqing', rotation, items: [] })
    expect(s.scriptBuilt).toBe(true)
    expect(s.script && 'problem' in s.script ? s.script.problem : '').toMatch(/2 "add stats" statements/)
  })

  test('an add weapon / set line is not a stats line', () => {
    const rotation = 'pingmo add weapon="favoniuslance" refine=3 lvl=90/90;\nwhile 1 { pingmo skill; }'
    const s = memberStatSource({ team, member: 'custom:wsc_pingmo', rotation, items: [withStats('none')] })
    expect(s.script).toBeUndefined()
  })
})

describe('Workshop stats setting', () => {
  test('typical by default; custom adds stats only with a non-zero value', () => {
    const p = pingmoCharacter()
    const { stats: _s, ...setup } = p.simulation.setup ?? {}
    expect(workshopStatsMode({ simulation: { ...p.simulation, setup } })).toBe('typical')
    expect(workshopAddsStats(withStats('typical'))).toBe(true)
    expect(workshopAddsStats(withStats('none', { cr: 0.5 }))).toBe(false)
    expect(workshopAddsStats(withStats('custom', { cr: 0 }))).toBe(false)
    expect(workshopAddsStats(withStats('custom', { cr: 0.5 }))).toBe(true)
  })
})
