import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import raw from '../../../fixtures/sample-result.json'
import { actionOccurrences, configTeamKeys, diagnoseRotation, relocateDiagnostics } from './index'

const config = readFileSync(resolve(__dirname, '../../../fixtures/sample-config.txt'), 'utf8')
const lineOf = (needle: string) => config.split(/\r?\n/).findIndex((l) => l.includes(needle)) + 1

describe('actionOccurrences', () => {
  it('finds the team in config order', () => {
    expect(configTeamKeys(config)).toEqual(['raiden', 'xingqiu', 'xiangling', 'bennett'])
  })

  it('lists every scripted action with its column', () => {
    const occ = actionOccurrences(config)
    const xq = occ.filter((o) => o.key === 'xingqiu')
    expect(xq.map((o) => o.action)).toEqual(['skill', 'burst', 'attack'])
    const line = lineOf('xingqiu skill, burst')
    expect(xq[1]?.line).toBe(line)
    const text = config.split(/\r?\n/)[line - 1] ?? ''
    expect(text.slice((xq[1]?.column ?? 0) - 1, (xq[1]?.column ?? 0) - 1 + (xq[1]?.length ?? 0))).toBe('burst')
    // setup lines are not actions
    expect(occ.some((o) => o.action === 'char' || o.action === 'add')).toBe(false)
    // attack:4 and charge are read as actions
    expect(occ.filter((o) => o.key === 'raiden' && o.action === 'charge')).toHaveLength(3)
  })

  it('handles one-line loops, params and comments', () => {
    const cfg = 'a char lvl=90/90;\nb char lvl=90/90;\nwhile 1 { a skill[hold=1], burst; b attack:3 # b burst\n}'
    const occ = actionOccurrences(cfg)
    expect(occ.map((o) => `${o.key}.${o.action}@${o.line}:${o.column}`)).toEqual([
      'a.skill@3:13',
      'a.burst@3:28',
      'b.attack@3:37',
    ])
  })

  it('accepts aliases for the team keys', () => {
    const occ = actionOccurrences('raidenshogun skill;', { teamKeys: ['raiden'] })
    expect(occ[0]?.charIndex).toBe(0)
  })
})

describe('diagnoseRotation', () => {
  const ctx = { names: { xingqiu: 'Xingqiu', xiangling: 'Xiangling', bennett: 'Bennett', raidenshogun: 'Raiden' } }

  it('puts burst energy waits on the burst of the rotation line', () => {
    const d = diagnoseRotation(raw, config, { rotationFromLine: lineOf('# Rotation'), ctx })
    const xq = d.find((x) => x.charIndex === 1 && x.note.reason === 'insufficient_energy')
    expect(xq?.line).toBe(lineOf('xingqiu skill, burst'))
    expect(xq?.severity).toBe('warning')
    expect(xq?.message).toBe('Xingqiu burst waited for energy in every iteration (1.8 s per iteration)')
    const text = config.split(/\r?\n/)[(xq?.line ?? 1) - 1] ?? ''
    expect(text.slice((xq?.column ?? 1) - 1, (xq?.endColumn ?? 1) - 1)).toBe('burst')
    // the swap wait goes to the start of Bennett's first statements
    const swaps = d.filter((x) => x.note.reason === 'swap_cd')
    expect(swaps.map((x) => x.line)).toEqual([lineOf('bennett skill, burst'), lineOf('  bennett skill;')])
    // nothing lands in the setup
    expect(d.every((x) => x.line >= lineOf('# Rotation'))).toBe(true)
  })

  it('falls back to the config stored in the result', () => {
    expect(diagnoseRotation(raw, '').length).toBeGreaterThan(0)
  })

  it('relocates diagnostics after edits', () => {
    const d = diagnoseRotation(raw, config, { ctx })
    const xq = d.filter((x) => x.charIndex === 1 && x.note.reason === 'insufficient_energy')
    const edited = config.replace('active raiden;', 'active raiden;\n# a new comment')
    const moved = relocateDiagnostics(xq, edited)
    expect(moved[0]?.line).toBe((xq[0]?.line ?? 0) + 1)
    expect(relocateDiagnostics(xq, config.replace('xingqiu skill, burst, attack;', 'xingqiu skill;'))).toEqual([])
  })
})
