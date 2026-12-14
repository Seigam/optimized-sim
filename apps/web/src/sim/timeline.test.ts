import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadNodeEngine } from '@osim/sim-runtime/nodeEngine'
import { describe, expect, it } from 'vitest'
import { buildTimeline, rotationPeriod } from './timeline'

describe('rotationPeriod', () => {
  it('finds the loop body', () => {
    expect(rotationPeriod(['a', 'b', 'c', 'a', 'b', 'c', 'a'])).toBe(3)
    expect(rotationPeriod(['a', 'b', 'a', 'c'])).toBe(0)
    expect(rotationPeriod([])).toBe(0)
  })
})

describe('buildTimeline', () => {
  it('returns null without logs', () => {
    expect(buildTimeline(null)).toBeNull()
    expect(buildTimeline({ logs: [] })).toBeNull()
  })

  it('turns a gcsim sample into rows of E / Q / N…C chips and burst effects', async () => {
    const e = await loadNodeEngine()
    e.registerCustomContent('')
    const cfg = readFileSync(resolve(process.cwd(), 'fixtures/sample-config.txt'), 'utf8')
    const sample = JSON.parse(e.sample(cfg, '7')) as unknown
    const t = buildTimeline(sample, ['RaidenShogun', 'Xingqiu', 'Xiangling', 'Bennett'])
    expect(t).not.toBeNull()
    if (!t) return
    expect(t.rows.map((r) => r.gcsimKey)).toEqual(['raidenshogun', 'xingqiu', 'xiangling', 'bennett'])
    expect(t.rows[0]?.member).toBe('RaidenShogun')
    // the whole iteration is drawn (the card scrolls); one loop of the sample rotation is ~19 s
    expect(t.frames).toBeGreaterThan(60 * 60)
    expect(t.loopFrames).toBeGreaterThan(15 * 60)
    expect(t.loopFrames).toBeLessThan(25 * 60)
    expect(t.rows[0]?.actions.at(-1)?.frame ?? 0).toBeGreaterThan(t.loopFrames ?? 0)
    const raiden = t.rows[0]?.actions.map((a) => a.label) ?? []
    expect(raiden[0]).toBe('E')
    expect(raiden).toContain('Q')
    expect(raiden).toContain('N4C')
    expect(t.rows[1]?.actions.map((a) => a.label).slice(0, 3)).toEqual(['E', 'Q', 'N1'])
    for (const r of t.rows)
      for (const a of r.actions) {
        expect(a.frame).toBeGreaterThanOrEqual(0)
        expect(a.end).toBeGreaterThan(a.frame)
        expect(a.frame).toBeLessThanOrEqual(t.frames)
      }
    // Xingqiu's rain swords stay ~15 s
    const xqEffect = t.rows[1]?.effects[0]
    expect(xqEffect && xqEffect.to - xqEffect.from).toBeGreaterThan(10 * 60)
  })
})
