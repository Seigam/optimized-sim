import { describe, expect, it } from 'vitest'
import raw from '../../../fixtures/sample-result.json'
import {
  characterTable,
  damageOverTime,
  damageShareIn,
  dpsDistribution,
  elementShares,
  endStats,
  failureNotes,
  failureTotals,
  minNonZeroIterations,
  reactionCounts,
  resultMembers,
  resultOverview,
  summarizeResult,
  targetInfo,
} from './index'

const result: unknown = raw
const st = raw.statistics

const ctx = {
  gcsimKeys: { RaidenShogun: 'raidenshogun', Xingqiu: 'xingqiu', Xiangling: 'xiangling', Bennett: 'bennett' },
  names: { RaidenShogun: 'Raiden Shogun', Xingqiu: 'Xingqiu', Xiangling: 'Xiangling', Bennett: 'Bennett' },
}

describe('summarizeResult', () => {
  it('keeps the team DPS statistics of the fixture', () => {
    const s = summarizeResult(result, ctx)
    expect(s.teamDps.mean).toBe(st.dps.mean)
    expect(s.teamDps.sd).toBe(st.dps.sd)
    expect(s.teamDps.min).toBe(st.dps.min)
    expect(s.teamDps.max).toBe(st.dps.max)
    expect(s.teamDps.q2).toBe(st.dps.q2)
    expect(s.iterations).toBe(1000)
    expect(s.durationS).toBe(90)
  })

  it('maps characters to members with shares that add up to 1', () => {
    const s = summarizeResult(result, ctx)
    expect(s.characters.map((c) => c.key)).toEqual(['raidenshogun', 'xingqiu', 'xiangling', 'bennett'])
    expect(s.characters.map((c) => c.member)).toEqual(['RaidenShogun', 'Xingqiu', 'Xiangling', 'Bennett'])
    expect(s.characters[0]?.dps.mean).toBe(st.character_dps[0]?.mean)
    const total = s.characters.reduce((a, c) => a + c.share, 0)
    expect(total).toBeCloseTo(1, 10)
    expect(s.characters[0]?.share).toBeCloseTo(
      20782.65391231739 / (20782.65391231739 + 7981.818258864055 + 20071.906611073035 + 1298.4136596196847),
      10,
    )
  })

  it('lists element DPS and warnings for waits', () => {
    const s = summarizeResult(result, ctx)
    expect(s.elements['pyro']).toBe(st.element_dps.pyro.mean)
    expect(s.elements['electro']).toBe(st.element_dps.electro.mean)
    expect(s.warnings).toContain('Xingqiu burst waited for energy in every iteration (1.8 s per iteration)')
    expect(s.warnings.some((w) => w.startsWith('Xiangling burst waited for energy in at least'))).toBe(true)
    // Raiden waited 0.4 s at most in a handful of iterations: info only, not a warning
    expect(s.warnings.some((w) => w.startsWith('Raiden Shogun burst'))).toBe(false)
  })

  it('works without context and on empty input', () => {
    const s = summarizeResult(result)
    expect(s.characters[0]?.member).toBeUndefined()
    expect(resultMembers(result)[0]?.name).toBe('Raiden Shogun')
    const empty = summarizeResult({})
    expect(empty.teamDps.mean).toBe(0)
    expect(empty.characters).toEqual([])
    expect(summarizeResult(null).warnings).toEqual([])
  })

  it('maps custom characters back through gcsimKeys, with members as the index fallback', () => {
    const custom = {
      ...raw,
      character_details: raw.character_details.map((c, i) => (i === 1 ? { ...c, name: 'osimcustom1' } : c)),
    }
    const m = resultMembers(custom, {
      gcsimKeys: { RaidenShogun: 'raiden', 'custom:beta': 'osimcustom1', Xiangling: 'xiangling', Bennett: 'bennett' },
      names: { 'custom:beta': 'Beta Hero' },
    })
    expect(m.map((x) => x.member)).toEqual(['RaidenShogun', 'custom:beta', 'Xiangling', 'Bennett'])
    expect(m[1]?.name).toBe('Beta Hero')
    const byIndex = resultMembers(custom, { members: ['A', 'B', 'C', 'D'] })
    expect(byIndex.map((x) => x.member)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('does not guess by position when other characters matched by key (config order ≠ team order)', () => {
    // the config writes a Workshop character first (e.g. Pingmo's generated char line before the script's own builds),
    // and the app's gcsimKeys still has a stale key for it: the first result character must not become member 0
    const reordered = {
      ...raw,
      character_details: [{ ...raw.character_details[0], name: 'pingmo' }, ...raw.character_details.slice(0, 3)],
    }
    const m = resultMembers(reordered, {
      gcsimKeys: { RaidenShogun: 'raiden', 'custom:pm': 'osimcustom1', Xiangling: 'xiangling', Bennett: 'bennett' },
    })
    expect(m[0]?.member).toBeUndefined()
    expect(m[0]?.name).toBe('Pingmo')
    expect(m[1]?.member).toBe('RaidenShogun')
  })
})

describe('chart selectors', () => {
  it('builds the DPS histogram with even bin edges over [min, max]', () => {
    const d = dpsDistribution(result)
    expect(d.bins).toHaveLength(st.dps.histogram.length)
    expect(d.bins.map((b) => b.count)).toEqual(st.dps.histogram)
    expect(d.bins.reduce((a, b) => a + b.count, 0)).toBe(1000)
    expect(d.bins[0]?.from).toBe(st.dps.min)
    expect(d.bins.at(-1)?.to).toBe(st.dps.max)
    expect(d.binWidth).toBeCloseTo((st.dps.max - st.dps.min) / st.dps.histogram.length, 8)
    expect(d.median).toBe(st.dps.q2)
    expect(d.peak?.count).toBe(141)
    // bins far from the mean are outside ±1σ
    expect(d.bins[0]?.withinSd).toBe(false)
    expect(d.bins[13]?.withinSd).toBe(true)
  })

  it('sorts element shares and sums them to 1', () => {
    const e = elementShares(result)
    expect(e.map((x) => x.element)).toEqual(['pyro', 'electro', 'hydro', 'physical'])
    expect(e[0]?.dps).toBe(st.element_dps.pyro.mean)
    expect(e.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 10)
  })

  it('sums reactions over the team', () => {
    const r = reactionCounts(result)
    const byKey = Object.fromEntries(r.map((x) => [x.reaction, x]))
    const sumOf = (k: string) =>
      st.source_reactions.reduce((a, s) => a + ((s.sources as Record<string, { mean: number }>)[k]?.mean ?? 0), 0)
    expect(byKey['vaporize']?.count).toBeCloseTo(sumOf('vaporize'), 10)
    expect(byKey['overload']?.count).toBeCloseTo(sumOf('overload'), 10)
    expect(byKey['electrocharged']?.label).toBe('Electro-Charged')
    expect(byKey['overload']?.short).toBe('OL')
    expect(r[0]?.reaction).toBe('electrocharged')
    expect(byKey['vaporize']?.mainIndex).toBe(2) // Xiangling
  })

  it('fills the per-character table from the matching statistics', () => {
    const t = characterTable(result, ctx)
    const raiden = t.rows[0]
    expect(raiden?.name).toBe('Raiden Shogun')
    expect(raiden?.cons).toBe(0)
    expect(raiden?.weapon).toEqual({ key: 'engulfinglightning', refine: 1, level: 90 })
    expect(raiden?.fieldTimeS).toBe(st.field_time[0]?.mean)
    expect(raiden?.fieldShare).toBeCloseTo((st.field_time[0]?.mean ?? 0) / 90, 10)
    // actions exclude swaps: 44 attacks + 4.848 bursts + 12 charges + 5 skills
    expect(raiden?.actions).toBeCloseTo(44 + 4.847999999999992 + 12 + 5, 10)
    expect(raiden?.actionsBy['swap']).toBe(5)
    expect(raiden?.damage).toBeCloseTo(20782.65391231739 * 90, 6)
    expect(raiden?.energyWaitS).toBe(st.failed_actions[0]?.insufficient_energy.mean)
    expect(raiden?.endingEnergy).toBe(st.end_stats[0]?.ending_energy.mean)
    expect(raiden?.reactionsBy.map((x) => x.short)).toEqual(['EC', 'OL', 'Vape'])
    expect(t.rows[1]?.cons).toBe(6)
    expect(t.total.dps).toBe(st.dps.mean)
    expect(t.total.damage).toBe(st.total_damage.mean)
    expect(t.total.fieldTimeS).toBeCloseTo(
      st.field_time.reduce((a, f) => a + f.mean, 0),
      10,
    )
  })

  it('reads damage over time per 0.5 s bucket', () => {
    const d = damageOverTime(result)
    expect(d.bucketS).toBe(0.5)
    expect(d.buckets).toHaveLength(180)
    expect(d.buckets[1]?.mean).toBe(st.damage_buckets.buckets[1]?.mean)
    expect(d.buckets[2]?.fromS).toBe(1)
    const peak = Math.max(...st.damage_buckets.buckets.map((b) => b.mean))
    expect(d.peak?.mean).toBe(peak)
    // the buckets add up to the mean total damage
    expect(d.total / st.total_damage.mean).toBeCloseTo(1, 2)
    expect(damageShareIn(d, [{ fromS: 0, toS: 90 }])).toBeCloseTo(1, 10)
    expect(damageShareIn(d, [])).toBe(0)
  })

  it('summarizes overview, targets and end stats', () => {
    const o = resultOverview(result)
    expect(o.iterations).toBe(1000)
    expect(o.minVsMean).toBeCloseTo((st.dps.min - st.dps.mean) / st.dps.mean, 10)
    expect(o.seeds.sample).toBe(raw.sample_seed)
    expect(o.swapDelay).toBe(12)
    expect(o.failedMain).toBe('burst_cd')
    const t = targetInfo(result)
    expect(t).toHaveLength(1)
    expect(t[0]?.level).toBe(100)
    expect(t[0]?.hp).toBeUndefined()
    expect(t[0]?.resist['electro']).toBe(0.1)
    expect(t[0]?.position).toEqual({ x: 0, y: 2.4, r: 1 })
    expect(t[0]?.particles).toEqual({ threshold: 250000, count: 1, element: 'none' })
    expect(t[0]?.dps).toBe(st.target_dps['1'].mean)
    expect(t[0]?.auraUptime['hydro']).toBe(st.target_aura_uptime[0]?.sources.hydro.mean)
    expect(endStats(result)[3]?.endingEnergy.mean).toBe(st.end_stats[3]?.ending_energy.mean)
  })
})

describe('failed actions', () => {
  it('reports waits with their action and a lower bound on affected iterations', () => {
    const notes = failureNotes(result, ctx)
    const xqEnergy = notes.find((n) => n.characterIndex === 1 && n.reason === 'insufficient_energy')
    expect(xqEnergy?.always).toBe(true)
    expect(xqEnergy?.minIterations).toBe(1000)
    expect(xqEnergy?.action).toBe('burst')
    expect(xqEnergy?.severity).toBe('warning')
    const xlEnergy = notes.find((n) => n.characterIndex === 2 && n.reason === 'insufficient_energy')
    expect(xlEnergy?.always).toBe(false)
    expect(xlEnergy?.minIterations).toBe(16)
    expect(xlEnergy?.message).toBe('Xiangling burst waited for energy in at least 16 of 1,000 iterations (up to 6.7 s)')
    const swap = notes.find((n) => n.reason === 'swap_cd')
    expect(swap?.name).toBe('Bennett')
    expect(swap?.severity).toBe('info')
    expect(swap?.message).toBe(
      'Swapping to Bennett waited for the swap cooldown in every iteration (0.8 s per iteration)',
    )
    // most time lost first
    expect(notes[0]?.meanS).toBeGreaterThanOrEqual(notes[1]?.meanS ?? 0)
  })

  it('bounds the iteration count correctly', () => {
    // 10 of 100 iterations wait 2 s: mean 0.2, max 2 → bound by max = 10
    const values = [...Array(10).fill(2), ...Array(90).fill(0)] as number[]
    const mean = values.reduce((a, b) => a + b) / values.length
    const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1))
    expect(minNonZeroIterations(100, { mean, sd, min: 0, max: 2 })).toBe(10)
    expect(minNonZeroIterations(100, { mean: 1, sd: 0, min: 1, max: 1 })).toBe(100)
    expect(minNonZeroIterations(100, { mean: 0, sd: 0, min: 0, max: 0 })).toBe(0)
  })

  it('totals the time per reason', () => {
    const t = failureTotals(result)
    const energy = st.failed_actions.reduce((a, f) => a + f.insufficient_energy.mean, 0)
    expect(t.byReason.insufficient_energy).toBeCloseTo(energy, 10)
    expect(t.totalS).toBeGreaterThan(energy)
  })
})
