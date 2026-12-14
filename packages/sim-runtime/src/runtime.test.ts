import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ENERGY_DEFAULT_ITERATIONS, EnergyCollector, parseEnergyIteration } from './energy'
import { abortError, EngineError, guessLine, isAbortError, parseContentError, parseEngineError } from './errors'
import { nodeEnergy } from './nodeEngine'
import { type FromWorker, NO_ENERGY_RUN, type ToWorker } from './protocol'
import { type JobPriority, JobQueue } from './queue'
import { isSeed, iterationSeed, randomSeedBase, seedPlan } from './seeds'
import { WasmEngine } from './wasmEngine'

describe('JobQueue', () => {
  const job = (name: string, priority: JobPriority) =>
    ({ name, priority }) as { name: string; priority: JobPriority; seq?: number }

  it('runs manual jobs before optimizer jobs, FIFO within a priority', () => {
    const q = new JobQueue<ReturnType<typeof job>>()
    q.push(job('o1', 'optimizer'))
    q.push(job('m1', 'manual'))
    q.push(job('o2', 'optimizer'))
    q.push(job('m2', 'manual'))
    expect([q.shift(), q.shift(), q.shift(), q.shift()].map((j) => j?.name)).toEqual(['m1', 'm2', 'o1', 'o2'])
    expect(q.shift()).toBeUndefined()
  })

  it('a preempted job keeps its place in line', () => {
    const q = new JobQueue<ReturnType<typeof job>>()
    const o1 = job('o1', 'optimizer')
    q.push(o1)
    q.push(job('o2', 'optimizer'))
    expect(q.shift()).toBe(o1) // o1 starts
    q.push(job('m1', 'manual')) // a manual run arrives …
    expect(JobQueue.preempts({ priority: 'manual' }, o1)).toBe(true)
    q.push(o1) // … o1 is interrupted and goes back
    expect([q.shift(), q.shift(), q.shift()].map((j) => j?.name)).toEqual(['m1', 'o1', 'o2'])
  })

  it('never preempts for an equal or lower priority', () => {
    expect(JobQueue.preempts({ priority: 'optimizer' }, { priority: 'manual' })).toBe(false)
    expect(JobQueue.preempts({ priority: 'manual' }, { priority: 'manual' })).toBe(false)
  })

  it('removes queued jobs (cancellation)', () => {
    const q = new JobQueue<ReturnType<typeof job>>()
    const a = job('a', 'manual')
    q.push(a)
    q.push(job('b', 'manual'))
    expect(q.remove(a)).toBe(true)
    expect(q.remove(a)).toBe(false)
    expect(q.size).toBe(1)
    expect(q.peek()?.name).toBe('b')
  })
})

describe('seeds', () => {
  it('uses base+1 … base+N', () => {
    expect(seedPlan('100', 3)).toEqual(['101', '102', '103'])
    expect(iterationSeed('100', 0)).toBe('101')
    expect(iterationSeed('100', 999)).toBe('1100')
  })

  it('handles uint64 bases exactly and wraps at 2^64', () => {
    expect(iterationSeed('9007199254740993', 0)).toBe('9007199254740994')
    expect(iterationSeed('18446744073709551615', 0)).toBe('0')
  })

  it('makes random bases below 2^63', () => {
    for (let i = 0; i < 20; i++) {
      const s = randomSeedBase()
      expect(isSeed(s)).toBe(true)
      expect(BigInt(s) < 1n << 63n).toBe(true)
    }
    expect(randomSeedBase()).not.toBe(randomSeedBase())
  })

  it('rejects non-numeric seeds', () => {
    expect(() => iterationSeed('abc', 0)).toThrow(RangeError)
    expect(isSeed('-1')).toBe(false)
    expect(isSeed('18446744073709551616')).toBe(false)
  })
})

describe('engine errors', () => {
  const config = [
    '# Setup',
    'raidenshogun char lvl=90/90 cons=0 talent=9,9,9;',
    'raidenshogun add weapon="nope" refine=1 lvl=90/90;',
    'active raidenshogun;',
    'raidenshogun skill;',
  ].join('\n')

  it('keeps line and column of parse errors', () => {
    expect(parseEngineError('ln6:1: expecting ; at end of char action statement, got }')).toEqual([
      { line: 6, column: 1, message: 'expecting ; at end of char action statement, got }' },
    ])
  })

  it('finds the line of position-less errors', () => {
    expect(parseEngineError('invalid weapon nope', config)).toEqual([{ line: 3, message: 'invalid weapon nope' }])
    expect(guessLine('osimcustom2: no custom character registered in slot 2', 'a\nosimcustom2 skill;')).toBe(2)
    expect(parseEngineError('something odd', config)).toEqual([{ line: 0, message: 'something odd' }])
  })

  it('turns upstream byte offsets into lines', () => {
    const cfg = 'a;\nbb;\nosim_buff("x");'
    const off = cfg.indexOf('osim_buff') + 1
    expect(parseEngineError(`ln1:${off}: osim_buff: unknown buff id "x"`, cfg)).toEqual([
      { line: 3, column: 1, message: 'osim_buff: unknown buff id "x"' },
    ])
  })

  it('lists invalid Workshop items', () => {
    const json = JSON.stringify({
      error: 'invalid custom content: …',
      items: [
        { kind: 'buff', id: 'x', message: 'unknown stat key "atk%"' },
        { kind: 'content', id: '', message: 'invalid JSON' },
        { kind: 'correction', id: 'raidenshogun', message: 'unknown table "nope"' },
      ],
    })
    expect(parseContentError(json)).toEqual([
      { line: 0, message: 'Workshop buff "x": unknown stat key "atk%"' },
      { line: 0, message: 'Workshop content: invalid JSON' },
      { line: 0, message: 'Workshop fix for "raidenshogun": unknown table "nope"' },
    ])
    expect(parseContentError('{oops')[0]?.line).toBe(0)
  })

  it('EngineError carries issues; abort errors are recognised', () => {
    const e = new EngineError('bad', [{ line: 2, message: 'bad' }])
    expect(e.issues[0]?.line).toBe(2)
    expect(isAbortError(abortError())).toBe(true)
    expect(isAbortError(new Error('x'))).toBe(false)
  })
})

// ---------- energy run (osim ≥ 0.7.0) ----------

const iterationJson = (chars: Record<string, unknown>[]) => JSON.stringify({ characters: chars })
const keqing = (erNeeded: number | null, bursts = 2) => ({
  key: 'keqing',
  energyMax: 40,
  er: 1.2,
  erNeeded,
  additional: erNeeded === null ? null : erNeeded - 1.25,
  bursts,
})
const pingmo = { key: 'pingmo', energyMax: 55, er: 1.5, erNeeded: 1, additional: -0.5, bursts: 0 }

describe('energy iterations', () => {
  it('parses the engine JSON (numbers or null)', () => {
    expect(
      parseEnergyIteration(iterationJson([keqing(1.75), { ...pingmo, erNeeded: null, additional: null }])),
    ).toEqual([
      { key: 'keqing', energyMax: 40, er: 1.2, erNeeded: 1.75, additional: 0.5, bursts: 2 },
      { key: 'pingmo', energyMax: 55, er: 1.5, erNeeded: null, additional: null, bursts: 0 },
    ])
    expect(parseEnergyIteration('{"characters":[]}')).toEqual([])
  })

  it('rejects anything else', () => {
    expect(() => parseEnergyIteration('nope')).toThrow(/no JSON/)
    expect(() => parseEnergyIteration('{"error":"x"}')).toThrow(/no characters/)
    expect(() => parseEnergyIteration(iterationJson([{ ...keqing(1), bursts: 1.5 }]))).toThrow(/invalid character 0/)
    expect(() => parseEnergyIteration(iterationJson([{ ...keqing(1), er: '1.2' }]))).toThrow(/invalid character 0/)
    expect(() => parseEnergyIteration(iterationJson([keqing(1), { ...pingmo, erNeeded: undefined }]))).toThrow(
      /invalid character 1/,
    )
  })

  it('collects iterations arriving in any order, in iteration order', () => {
    const c = new EnergyCollector(3)
    c.add(2, iterationJson([keqing(3), pingmo]))
    c.add(0, iterationJson([keqing(1, 1), pingmo]))
    expect(c.done).toBe(2)
    expect(() => c.output({ seed: '5', wallMs: 1 })).toThrow(/1 of 3 iterations missing/)
    c.add(1, iterationJson([keqing(null, 3), pingmo]))
    expect(c.output({ seed: '5', wallMs: 1 })).toEqual({
      seed: '5',
      iterations: 3,
      wallMs: 1,
      characters: [
        {
          key: 'keqing',
          energyMax: 40,
          er: 1.2,
          erNeeded: [1, null, 3],
          additional: [1 - 1.25, null, 3 - 1.25],
          bursts: [1, 3, 2],
        },
        {
          key: 'pingmo',
          energyMax: 55,
          er: 1.5,
          erNeeded: [1, 1, 1],
          additional: [-0.5, -0.5, -0.5],
          bursts: [0, 0, 0],
        },
      ],
    })
  })

  it('refuses duplicates, out-of-range iterations and a different team', () => {
    const c = new EnergyCollector(2)
    c.add(0, iterationJson([keqing(1), pingmo]))
    expect(() => c.add(0, iterationJson([keqing(1), pingmo]))).toThrow(/twice/)
    expect(() => c.add(2, iterationJson([keqing(1), pingmo]))).toThrow(/out of range/)
    expect(() => c.add(1, iterationJson([pingmo, keqing(1)]))).toThrow(
      /characters pingmo, keqing, the run keqing, pingmo/,
    )
  })
})

/**
 * A fake engine worker for WasmEngine: answers the protocol like engine.worker.ts with a made-up energy result
 * (keqing's erNeeded = seed / 100, bursts 3 when the first burst counts, else 2), replies in a seed-dependent order.
 */
class FakeWorker {
  static mode: 'ok' | 'error' | 'missing' | 'content' = 'ok'
  static energyRequests: Extract<ToWorker, { type: 'energy' }>[] = []
  onmessage: ((ev: { data: FromWorker }) => void) | null = null
  onerror: ((ev: { message: string }) => void) | null = null
  onmessageerror: (() => void) | null = null
  private terminated = false

  postMessage(msg: ToWorker) {
    const reply = (m: FromWorker, delay = 0) =>
      setTimeout(() => {
        if (!this.terminated) this.onmessage?.({ data: m })
      }, delay)
    switch (msg.type) {
      case 'load':
        reply({ type: 'compiled' })
        reply({ type: 'ready' })
        return
      case 'attach':
        reply({ type: 'ready' })
        return
      case 'init':
        reply(
          FakeWorker.mode === 'content'
            ? {
                type: 'initialized',
                run: msg.run,
                contentError: '{"error":"bad","items":[{"kind":"buff","id":"x","message":"bad"}]}',
              }
            : { type: 'initialized', run: msg.run },
        )
        return
      case 'energy': {
        FakeWorker.energyRequests.push(msg)
        const { run, itr, seed, first } = msg
        const mode = FakeWorker.mode
        if (mode === 'missing') reply({ type: 'energized', run, itr, error: NO_ENERGY_RUN })
        else if (mode === 'error' && itr === 3)
          reply({ type: 'energized', run, itr, error: 'ln2:5: osim_buff: unknown buff id "x"' })
        else {
          const json = iterationJson([keqing(Number(seed) / 100, first ? 3 : 2), pingmo])
          reply({ type: 'energized', run, itr, json }, Number(seed) % 3)
        }
        return
      }
      default:
    }
  }

  terminate() {
    this.terminated = true
  }
}

describe('WasmEngine.energy', () => {
  let engine: WasmEngine
  beforeEach(() => {
    vi.stubGlobal('Worker', FakeWorker)
    FakeWorker.mode = 'ok'
    FakeWorker.energyRequests = []
    engine = new WasmEngine(
      () => ({ wasmUrl: 'main.wasm', glueUrl: 'wasm_exec.js' }),
      () => 'test',
    )
    engine.setWorkerCount(3)
  })
  afterEach(() => {
    engine.dispose()
    vi.unstubAllGlobals()
  })

  it('runs every iteration once with its seed and collects them in iteration order', async () => {
    const progress: { done: number; total: number }[] = []
    const out = await engine.energy('cfg', {
      iterations: 10,
      seed: '100',
      includeFirstBurst: true,
      onProgress: (p) => progress.push(p),
    })
    expect(out.seed).toBe('100')
    expect(out.iterations).toBe(10)
    expect(out.wallMs).toBeGreaterThanOrEqual(0)
    expect(out.characters.map((c) => c.key)).toEqual(['keqing', 'pingmo'])
    expect(out.characters[0]?.erNeeded).toEqual(seedPlan('100', 10).map((s) => Number(s) / 100))
    expect(out.characters[0]?.bursts).toEqual(Array(10).fill(3))
    expect(out.characters[1]?.erNeeded).toEqual(Array(10).fill(1))
    const reqs = FakeWorker.energyRequests
    expect(reqs.map((r) => r.itr).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(reqs.every((r) => r.first && r.seed === iterationSeed('100', r.itr))).toBe(true)
    expect(progress[0]).toEqual({ done: 0, total: 10 })
    expect(progress.at(-1)).toEqual({ done: 10, total: 10 })
  })

  it(`runs ${ENERGY_DEFAULT_ITERATIONS} iterations by default, first burst not counted`, async () => {
    const out = await engine.energy('cfg', { seed: '0' })
    expect(out.iterations).toBe(ENERGY_DEFAULT_ITERATIONS)
    expect(out.characters[0]?.erNeeded).toHaveLength(ENERGY_DEFAULT_ITERATIONS)
    expect(FakeWorker.energyRequests.every((r) => !r.first)).toBe(true)
    expect(out.characters[0]?.bursts.every((b) => b === 2)).toBe(true)
  })

  it('engine errors are EngineErrors with the config position', async () => {
    FakeWorker.mode = 'error'
    const err = await engine.energy('a;\nbb;', { iterations: 8, seed: '1' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(EngineError)
    expect((err as EngineError).issues).toEqual([{ line: 2, column: 5, message: 'osim_buff: unknown buff id "x"' }])
  })

  it('an engine without osimEnergySeeded says it needs 0.7.0', async () => {
    FakeWorker.mode = 'missing'
    const err = await engine.energy('cfg', { iterations: 4, seed: '1' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(EngineError)
    expect((err as EngineError).message).toContain('0.7.0')
    expect((err as EngineError).issues).toEqual([{ line: 0, message: NO_ENERGY_RUN }])
  })

  it('rejected Workshop content fails at init', async () => {
    FakeWorker.mode = 'content'
    const err = await engine.energy('cfg', { iterations: 4, seed: '1' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(EngineError)
    expect((err as EngineError).issues[0]?.message).toBe('Workshop buff "x": bad')
    expect(FakeWorker.energyRequests).toHaveLength(0)
  })

  it('can be aborted, queued or running', async () => {
    const queued = new AbortController()
    queued.abort()
    await expect(engine.energy('cfg', { iterations: 4, signal: queued.signal })).rejects.toSatisfy(isAbortError)
    const running = new AbortController()
    const p = engine.energy('cfg', {
      iterations: 200,
      seed: '1',
      signal: running.signal,
      onProgress: (pr) => {
        if (pr.done > 5) running.abort()
      },
    })
    await expect(p).rejects.toSatisfy(isAbortError)
    expect(FakeWorker.energyRequests.length).toBeLessThan(200)
    // the pool is free again
    expect((await engine.energy('cfg', { iterations: 3, seed: '7' })).iterations).toBe(3)
  })

  it('a manual run preempts an optimizer energy run, which starts over with the same seeds', async () => {
    let manual: Promise<unknown> | undefined
    const optimizer = engine.energy('cfg', {
      iterations: 30,
      seed: '200',
      priority: 'optimizer',
      onProgress: (pr) => {
        if (pr.done >= 3 && !manual) manual = engine.energy('cfg', { iterations: 5, seed: '9' })
      },
    })
    const out = await optimizer
    expect(manual).toBeDefined()
    expect(((await manual) as { iterations: number }).iterations).toBe(5)
    expect(out.characters[0]?.erNeeded).toEqual(seedPlan('200', 30).map((s) => Number(s) / 100))
    // the optimizer run's first iterations ran twice (before and after the manual one)
    expect(FakeWorker.energyRequests.filter((r) => r.seed === iterationSeed('200', 0))).toHaveLength(2)
  })

  it('refuses a seed that is not a decimal integer', async () => {
    await expect(engine.energy('cfg', { seed: 'abc' })).rejects.toThrow(RangeError)
  })
})

describe('energy run on the built engine (nodeEnergy)', () => {
  it('collects osimEnergySeeded iterations of the sample config', async () => {
    const cfg = readFileSync(resolve(process.cwd(), 'fixtures/sample-config.txt'), 'utf8')
    const out = await nodeEnergy(cfg, 3)
    expect(out.iterations).toBe(3)
    expect(out.characters.map((c) => [c.key, c.energyMax])).toEqual([
      ['raidenshogun', 90],
      ['xingqiu', 80],
      ['xiangling', 80],
      ['bennett', 60],
    ])
    const raiden = out.characters[0]
    // seed 1 (base 0 + 1): the same number as the engine's native Go test (energy_test.go, seed 1)
    expect(raiden?.erNeeded[0]).toBeCloseTo(1.8667, 4)
    expect(raiden?.er).toBeCloseTo(2.7773, 4)
    for (const c of out.characters) {
      expect(c.erNeeded.every((v) => v === null || v >= 1)).toBe(true)
      expect(c.bursts.every((b) => Number.isInteger(b) && b > 0)).toBe(true)
    }
    const first = await nodeEnergy(cfg, 3, { includeFirstBurst: true })
    first.characters.forEach((c, i) => {
      expect(c.bursts).toEqual(out.characters[i]?.bursts.map((b) => b + 1))
    })
  }, 120_000)
})
