import type { RunOptions, RunOutput, SimEngine } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  addBatch,
  confidenceInterval,
  emptyPooled,
  halvingSchedule,
  indistinguishable,
  pooledSd,
  scheduleIterations,
  survivorsCount,
} from './halving'
import { readSimMetrics, roundSeed, runSimulationStage } from './sim'

describe('successive halving schedule', () => {
  test('default 300 per candidate is 100 → top 25% → 300 → top 10 → 1000', () => {
    const r = halvingSchedule(200, 300)
    expect(r.map((x) => x.iterations)).toEqual([100, 300, 1000])
    expect(survivorsCount(200, r[0]!.keep)).toBe(50)
    expect(survivorsCount(50, r[1]!.keep)).toBe(10)
    expect(r[2]!.keep).toBeUndefined()
    // 200×100 + 50×300 + 10×1000 vs a flat 200×300
    expect(scheduleIterations(200, r)).toBe(45_000)
  })

  test('small pools: round 1 keeps at least the final count; ≤ 10 candidates go straight to the final round', () => {
    const r = halvingSchedule(20, 300)
    expect(survivorsCount(20, r[0]!.keep)).toBe(10)
    expect(halvingSchedule(10, 300)).toEqual([{ iterations: 1000 }])
    expect(halvingSchedule(3, 90).map((x) => x.iterations)).toEqual([300])
  })

  test('halving off: one round for everyone', () => {
    expect(halvingSchedule(200, 300, { halving: false })).toEqual([{ iterations: 300 }])
  })
})

describe('pooled statistics', () => {
  test('merging batches equals computing over all samples', () => {
    const rnd = (() => {
      let s = 7
      return () => {
        s = (s * 16807) % 2147483647
        return (s / 2147483647) * 100
      }
    })()
    const xs = [...Array(1400)].map(rnd)
    const batches = [xs.slice(0, 100), xs.slice(100, 400), xs.slice(400)]
    const summ = (b: number[]) => {
      const m = b.reduce((a, x) => a + x, 0) / b.length
      const sd = Math.sqrt(b.reduce((a, x) => a + (x - m) ** 2, 0) / (b.length - 1))
      return { m, sd }
    }
    let p = emptyPooled()
    for (const b of batches) {
      const { m, sd } = summ(b)
      p = addBatch(p, b.length, m, sd)
    }
    const all = summ(xs)
    expect(p.n).toBe(1400)
    expect(p.mean).toBeCloseTo(all.m, 9)
    expect(pooledSd(p)).toBeCloseTo(all.sd, 9)
  })

  test('confidence intervals and indistinguishable', () => {
    const ci = confidenceInterval(1000, 100, 100)
    expect(ci.half).toBeCloseTo(19.6, 6)
    expect(indistinguishable({ mean: 1000, sd: 100, iterations: 100 }, { mean: 1030, sd: 100, iterations: 100 })).toBe(true)
    expect(indistinguishable({ mean: 1000, sd: 100, iterations: 1000 }, { mean: 1030, sd: 100, iterations: 1000 })).toBe(false)
  })
})

/** A fake engine: DPS = the number in the config ± noise that depends only on the seed (common random numbers). */
function fakeEngine(log: { config: string; opts: RunOptions | undefined }[], failOn?: string): SimEngine {
  return {
    ready: async () => {},
    version: () => 'fake',
    validate: async () => ({ ok: true }),
    sample: async () => ({}),
    async run(config: string, opts?: RunOptions): Promise<RunOutput> {
      log.push({ config, opts })
      if (failOn && config === failOn) throw new Error('bad config')
      const base = Number(config.split(':')[1])
      const noise = (Number(opts?.seed ?? 0) % 97) - 48
      const iterations = opts?.iterations ?? 1
      return {
        result: {
          character_details: [{ name: 'raiden' }, { name: 'xiangling' }],
          statistics: { dps: { mean: base + noise, sd: 50 }, character_dps: [{ mean: base / 2, sd: 20 }, { mean: base / 4, sd: 10 }] },
        },
        seed: String(opts?.seed),
        iterations,
        wallMs: 1,
      }
    },
  }
}

describe('simulation stage', () => {
  test('rounds, survivors, common seeds per round, reference in every round', async () => {
    const log: { config: string; opts: RunOptions | undefined }[] = []
    const candidates = [...Array(40)].map((_, i) => ({ key: `c${i}`, config: () => ({ text: `cfg:${1000 + i * 10}`, customContent: null }) }))
    const rounds = halvingSchedule(candidates.length, 300)
    const updates: number[] = []
    const out = await runSimulationStage({
      engine: fakeEngine(log),
      candidates,
      reference: { key: 'current', config: () => ({ text: 'cfg:1100', customContent: null }) },
      rounds,
      seedBase: 12345,
      metrics: (r) => readSimMetrics(r, 'team_dps', { gcsimKey: 'raiden' }),
      concurrency: 3,
      onUpdate: (ranking) => updates.push(ranking.length),
    })
    // 40 + 1 runs, then 10 + 1, then 10 + 1
    expect(log.length).toBe(41 + 11 + 11)
    // every run of a round uses the same seed; rounds differ
    const seeds = rounds.map((_, r) => roundSeed(12345, r))
    expect(new Set(log.slice(0, 41).map((l) => l.opts?.seed))).toEqual(new Set([seeds[0]]))
    expect(new Set(log.slice(41, 52).map((l) => l.opts?.seed))).toEqual(new Set([seeds[1]]))
    expect(new Set(seeds).size).toBe(3)
    expect(log.every((l) => l.opts?.priority === 'optimizer')).toBe(true)
    // the best 10 by DPS reach the last round with 100 + 300 + 1000 iterations
    const finalists = out.ranking.filter((e) => e.round === 2)
    expect(finalists.map((e) => e.key)).toEqual([...Array(10)].map((_, i) => `c${39 - i}`))
    expect(finalists[0]!.pooled.n).toBe(1400)
    expect(out.ranking.length).toBe(40)
    expect(out.ranking[10]!.round).toBe(0) // eliminated in round 1 (10 kept, 25% of 40 = 10)
    expect(out.reference?.pooled.n).toBe(1400)
    // common random numbers: the noise is the same for everyone, so the gap is exact
    expect(finalists[0]!.pooled.mean - finalists[1]!.pooled.mean).toBeCloseTo(10, 6)
    expect(updates.length).toBe(63)
  })

  test('character DPS goal and per-member figures', () => {
    const r = { character_details: [{ name: 'raiden' }, { name: 'xiangling' }], statistics: { dps: { mean: 100, sd: 1 }, character_dps: [{ mean: 60, sd: 2 }, { mean: 40, sd: 3 }], failed_actions: [{ insufficient_energy: { mean: 0.4 } }] } }
    const m = readSimMetrics(r, 'character_dps', { gcsimKey: 'raiden' })
    expect(m.goal).toEqual({ mean: 60, sd: 2 })
    expect(m.team).toEqual({ mean: 100, sd: 1 })
    expect(m.members).toEqual({ raiden: 60, xiangling: 40 })
    expect(m.energyWaitS).toBe(0.4)
    expect(() => readSimMetrics(r, 'character_dps', { gcsimKey: 'nahida' })).toThrow()
    // canonical result names (raidenshogun) and the slot-order fallback
    const r2 = { ...r, character_details: [{ name: 'raidenshogun' }, { name: 'xiangling' }] }
    expect(readSimMetrics(r2, 'character_dps', { gcsimKey: 'raiden' }).goal.mean).toBe(60)
    expect(readSimMetrics(r2, 'character_dps', { gcsimKey: 'xl', index: 1 }).goal.mean).toBe(40)
    expect(readSimMetrics(r2, 'team_dps', { keyOf: (_n, i) => ['RaidenShogun', 'Xiangling'][i]! }).members).toEqual({ RaidenShogun: 60, Xiangling: 40 })
  })

  test('a failing candidate drops out; a failing reference fails the stage; abort stops', async () => {
    const log: { config: string; opts: RunOptions | undefined }[] = []
    const candidates = [1, 2, 3].map((i) => ({ key: `c${i}`, config: () => ({ text: `cfg:${i * 100}`, customContent: null }) }))
    const out = await runSimulationStage({
      engine: fakeEngine(log, 'cfg:300'),
      candidates,
      rounds: [{ iterations: 10 }],
      seedBase: 1,
      metrics: (r) => readSimMetrics(r, 'team_dps'),
    })
    expect(out.ranking.map((e) => e.key)).toEqual(['c2', 'c1'])
    await expect(
      runSimulationStage({
        engine: fakeEngine([], 'cfg:5'),
        candidates,
        reference: { key: 'cur', config: () => ({ text: 'cfg:5', customContent: null }) },
        rounds: [{ iterations: 10 }],
        seedBase: 1,
        metrics: (r) => readSimMetrics(r, 'team_dps'),
      })
    ).rejects.toThrow('bad config')
    const ac = new AbortController()
    ac.abort()
    await expect(
      runSimulationStage({ engine: fakeEngine([]), candidates, rounds: [{ iterations: 10 }], seedBase: 1, metrics: (r) => readSimMetrics(r, 'team_dps'), signal: ac.signal })
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})
