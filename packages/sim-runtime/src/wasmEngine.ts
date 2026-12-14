// SimEngine over a pool of Web Workers, each with its own instance of the gcsim WASM engine
// (the engine keeps package-level state, so one instance per thread). Layout as in gcsim's own
// WasmExecutor: a helper compiles main.wasm once and shares the module with N simulation
// workers and one aggregator; the helper also answers validate/sample.
//
// One run uses the whole pool at a time. Runs wait in a priority queue (manual before optimizer);
// a manual run that arrives while an optimizer run is going interrupts it, and the optimizer run
// starts over afterwards (its seeds are fixed, so the result is the same). Energy runs
// (`energy()`, osim ≥ 0.7.0) share the queue and the simulation workers; they need no aggregator.
import type {
  EnergyOutput,
  EnergyRunOptions,
  RunOptions,
  RunOutput,
  SimEngine,
  ValidateIssue,
  ValidateResult,
} from '@osim/core'
import { ENERGY_DEFAULT_ITERATIONS, EnergyCollector } from './energy'
import { abortError, EngineError, parseContentError, parseEngineError } from './errors'
import { type FromWorker, NO_ENERGY_RUN, type ToWorker } from './protocol'
import { type JobPriority, JobQueue } from './queue'
import { iterationSeed, randomSeedBase } from './seeds'

/** Iteration requests queued per worker (keeps workers busy without a main-thread round trip). */
const PIPELINE_DEPTH = 2
/** Cap on iterations requested but not yet aggregated, per worker. */
const MAX_OUTSTANDING_PER_WORKER = 4
/** Interim flush interval: 10 × the last flush's cost, clamped. */
const MIN_FLUSH_MS = 100
const MAX_FLUSH_MS = 1000
const FLUSH_COST_RATIO = 10
/** onProgress at most this often (plus the final call). */
const PROGRESS_MS = 50

export interface EngineUrls {
  wasmUrl: string
  glueUrl: string
}

type Listener = (msg: FromWorker) => void

/** One engine worker. `ready` resolves once its instance runs; a fatal message kills it. */
class EngineWorker {
  readonly ready: Promise<void>
  dead = false
  deathReason = ''
  private readonly worker: Worker
  private listener: Listener = () => {}
  private onDeath: ((reason: string) => void) | undefined

  constructor(first: ToWorker, transfer: Transferable[] = []) {
    this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'osim-engine' })
    let resolve = () => {}
    let reject = (_: Error) => {}
    this.ready = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    this.ready.catch(() => {})
    const die = (reason: string) => {
      if (this.dead) return
      this.dead = true
      this.deathReason = reason
      this.worker.terminate()
      reject(new Error(reason))
      this.onDeath?.(reason)
    }
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      const msg = ev.data
      if (msg.type === 'ready') resolve()
      else if (msg.type === 'fatal') die(msg.reason)
      else this.listener(msg)
    }
    this.worker.onerror = (ev) => die(`an engine worker stopped${ev.message ? `: ${ev.message}` : ''}`)
    this.worker.onmessageerror = () => die('an engine worker sent a message that could not be read')
    this.worker.postMessage(first, transfer)
  }

  listen(listener: Listener, onDeath?: (reason: string) => void) {
    this.listener = listener
    this.onDeath = onDeath
  }

  post(msg: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(msg, transfer)
  }

  terminate() {
    this.dead = true
    this.worker.terminate()
  }
}

interface PoolJob {
  priority: JobPriority
  seq?: number
  config: string
  content: string
  seed: string
  signal: AbortSignal | undefined
  reject: (e: unknown) => void
  /** set while the job is on the pool; stops it without settling (preemption) or with an error */
  stop?: (reason?: unknown) => void
  started?: number
}

interface RunJob extends PoolJob {
  kind: 'run'
  iterations: number | undefined
  onProgress: RunOptions['onProgress']
  resolve: (out: RunOutput) => void
}

interface EnergyJob extends PoolJob {
  kind: 'energy'
  iterations: number
  first: boolean
  onProgress: EnergyRunOptions['onProgress']
  resolve: (out: EnergyOutput) => void
}

type Job = RunJob | EnergyJob

export class WasmEngine implements SimEngine {
  private helper: EngineWorker | undefined
  private compiled: Promise<void> | undefined
  private helperRequests = new Map<number, (msg: FromWorker) => void>()
  private nextId = 1
  private aggregator: EngineWorker | undefined
  private workers: EngineWorker[] = []
  private readonly queue = new JobQueue<Job>()
  private current: Job | undefined
  private runCounter = 0
  private workerCount = 8

  constructor(
    private readonly urls: () => EngineUrls,
    private readonly versionOf: () => string,
    private readonly beforeReady: () => Promise<unknown> = () => Promise.resolve(),
  ) {}

  /** Number of simulation workers for the next runs (1–30). */
  setWorkerCount(n: number) {
    this.workerCount = Math.max(1, Math.min(30, Math.floor(n) || 1))
  }

  getWorkerCount(): number {
    return this.workerCount
  }

  version(): string {
    return this.versionOf()
  }

  /** Loads version info, compiles the module and starts the helper. */
  async ready(): Promise<void> {
    await this.beforeReady()
    await this.loadHelper()
  }

  // ---------- helper: compile once, validate, sample ----------

  private loadHelper(): Promise<void> {
    if (this.compiled && this.helper && !this.helper.dead) return this.compiled
    const { wasmUrl, glueUrl } = this.urls()
    const helper = new EngineWorker({ type: 'load', wasmUrl, glueUrl })
    this.helper = helper
    let compiledResolve = () => {}
    let compiledReject = (_: Error) => {}
    const compiled = new Promise<void>((res, rej) => {
      compiledResolve = res
      compiledReject = rej
    })
    compiled.catch(() => {})
    helper.listen(
      (msg) => {
        if (msg.type === 'compiled') {
          compiledResolve()
          return
        }
        if ('id' in msg && typeof msg.id === 'number') {
          const cb = this.helperRequests.get(msg.id)
          this.helperRequests.delete(msg.id)
          cb?.(msg)
        }
      },
      (reason) => {
        compiledReject(new Error(reason))
        if (this.helper === helper) {
          this.helper = undefined
          this.compiled = undefined
        }
        for (const [id, cb] of this.helperRequests) cb({ type: 'fatal', reason, id })
        this.helperRequests.clear()
      },
    )
    // validate/sample need the helper's own instance; pool workers only need the module
    this.compiled = compiled.then(() => helper.ready)
    this.moduleCompiled = compiled
    return this.compiled
  }

  private moduleCompiled: Promise<void> | undefined

  private helperCall(msg: (id: number) => ToWorker): Promise<FromWorker> {
    return this.loadHelper().then(
      () =>
        new Promise<FromWorker>((resolve) => {
          const id = this.nextId++
          this.helperRequests.set(id, resolve)
          this.helper?.post(msg(id))
        }),
    )
  }

  async validate(config: string, opts: { customContent?: string | null } = {}): Promise<ValidateResult> {
    const msg = await this.helperCall((id) => ({
      type: 'validate',
      id,
      cfg: config,
      content: opts.customContent ?? '',
    }))
    if (msg.type === 'fatal') throw new Error(msg.reason)
    if (msg.type !== 'validated') throw new Error(`unexpected helper response ${msg.type}`)
    if (msg.contentError) return { ok: false, issues: parseContentError(msg.contentError) }
    if (msg.error !== undefined) return { ok: false, issues: parseEngineError(msg.error, config) }
    return { ok: true }
  }

  async sample(config: string, seed: string, opts: { customContent?: string | null } = {}): Promise<unknown> {
    const msg = await this.helperCall((id) => ({
      type: 'sample',
      id,
      cfg: config,
      seed,
      content: opts.customContent ?? '',
    }))
    if (msg.type === 'fatal') throw new Error(msg.reason)
    if (msg.type !== 'sampled') throw new Error(`unexpected helper response ${msg.type}`)
    if (msg.contentError)
      throw new EngineError('The Workshop content was rejected by the engine', parseContentError(msg.contentError))
    if (msg.error !== undefined) throw new EngineError(msg.error, parseEngineError(msg.error, config))
    return JSON.parse(msg.sample ?? 'null')
  }

  // ---------- pool ----------

  private newPoolWorker(): EngineWorker {
    const channel = new MessageChannel()
    const w = new EngineWorker({ type: 'attach', port: channel.port2, glueUrl: this.urls().glueUrl }, [channel.port2])
    this.helper?.post({ type: 'share', port: channel.port1 }, [channel.port1])
    return w
  }

  private pool(): { aggregator: EngineWorker; workers: EngineWorker[] } {
    if (!this.aggregator || this.aggregator.dead) this.aggregator = this.newPoolWorker()
    this.workers = this.workers.filter((w) => !w.dead)
    for (const w of this.workers.splice(this.workerCount)) w.terminate()
    while (this.workers.length < this.workerCount) this.workers.push(this.newPoolWorker())
    return { aggregator: this.aggregator, workers: [...this.workers] }
  }

  /** Pre-starts the pool (optional; the first run does it anyway). */
  async warmUp(): Promise<void> {
    await this.ready()
    await this.moduleCompiled
    const { aggregator, workers } = this.pool()
    await Promise.all([aggregator.ready, ...workers.map((w) => w.ready)])
  }

  // ---------- runs ----------

  run(config: string, opts: RunOptions = {}): Promise<RunOutput> {
    return new Promise<RunOutput>((resolve, reject) => {
      this.enqueue({
        kind: 'run',
        priority: opts.priority ?? 'manual',
        config,
        content: opts.customContent ?? '',
        iterations: opts.iterations,
        seed: opts.seed ?? randomSeedBase(),
        onProgress: opts.onProgress,
        signal: opts.signal,
        resolve,
        reject,
      })
    })
  }

  /**
   * The ER the rotation needs (engine/OSIM.md, energy run; osim ≥ 0.7.0): `iterations` (default 500) iterations of the
   * config with burst energy ignored, iteration i with seed `iterationSeed(seed, i)`, each through the engine's
   * osimEnergySeeded. Queued like run() (priority, preemption, abort); no aggregator.
   */
  energy(config: string, opts: EnergyRunOptions = {}): Promise<EnergyOutput> {
    return new Promise<EnergyOutput>((resolve, reject) => {
      const seed = opts.seed ?? randomSeedBase()
      try {
        iterationSeed(seed, 0)
      } catch (e) {
        reject(e)
        return
      }
      const n = opts.iterations
      this.enqueue({
        kind: 'energy',
        priority: opts.priority ?? 'manual',
        config,
        content: opts.customContent ?? '',
        iterations: n !== undefined && n >= 1 ? Math.floor(n) : ENERGY_DEFAULT_ITERATIONS,
        first: opts.includeFirstBurst ?? false,
        seed,
        onProgress: opts.onProgress,
        signal: opts.signal,
        resolve,
        reject,
      })
    })
  }

  private enqueue(job: Job) {
    const signal = job.signal
    if (signal?.aborted) {
      job.reject(abortError())
      return
    }
    signal?.addEventListener(
      'abort',
      () => {
        if (this.queue.remove(job)) job.reject(abortError())
        else if (this.current === job) job.stop?.(abortError())
      },
      { once: true },
    )
    this.queue.push(job)
    const running = this.current
    if (running && JobQueue.preempts(job, running)) running.stop?.() // re-queued by stop()
    this.pump()
  }

  /** Jobs waiting (not counting the running one). */
  get pending(): number {
    return this.queue.size
  }

  private pump() {
    if (this.current) return
    const job = this.queue.shift()
    if (!job) return
    this.current = job
    const started = job.kind === 'run' ? this.start(job) : this.startEnergy(job)
    started.catch((e: unknown) => job.stop?.(e))
  }

  private finish(job: Job) {
    if (this.current === job) this.current = undefined
    delete job.stop
    queueMicrotask(() => this.pump())
  }

  private async start(job: RunJob): Promise<void> {
    const run = ++this.runCounter
    let stopped = false
    let flushTimer: ReturnType<typeof setTimeout> | undefined
    const listeners: EngineWorker[] = []
    const detach = () => {
      clearTimeout(flushTimer)
      for (const w of listeners) w.listen(() => {})
    }
    job.stop = (reason?: unknown) => {
      if (stopped) return
      stopped = true
      detach()
      this.finish(job)
      if (reason === undefined)
        this.queue.push(job) // preempted: back in line, starts over later
      else job.reject(reason)
    }
    const fail = (e: unknown) => job.stop?.(e instanceof Error || e instanceof DOMException ? e : new Error(String(e)))

    await this.ready()
    await this.moduleCompiled
    if (stopped) return
    const { aggregator, workers } = this.pool()
    listeners.push(aggregator, ...workers)
    job.started ??= performance.now()
    const t0 = performance.now()

    const cfg = job.config
    let total = job.iterations ?? 0
    let initializing = workers.length + 1
    let requested = 0
    let forwarded = 0
    let completed = 0
    let flushed = 0
    let flushing = false
    let nextFlush = 0
    let dpsMean: number | undefined
    let lastProgress = 0
    const queued = workers.map(() => 0)
    const maxOutstanding = workers.length * MAX_OUTSTANDING_PER_WORKER

    const progress = (force = false) => {
      if (!job.onProgress) return
      const now = performance.now()
      if (!force && now - lastProgress < PROGRESS_MS) return
      lastProgress = now
      job.onProgress(dpsMean === undefined ? { done: completed, total } : { done: completed, total, dpsMean })
    }

    const dispatch = () => {
      const depth = total - requested > workers.length * PIPELINE_DEPTH ? PIPELINE_DEPTH : 1
      workers.forEach((w, i) => {
        while ((queued[i] ?? 0) < depth && requested < total && requested - completed < maxOutstanding) {
          const itr = requested++
          w.post({ type: 'sim', run, itr, seed: iterationSeed(job.seed, itr) })
          queued[i] = (queued[i] ?? 0) + 1
        }
      })
    }

    const scheduleFlush = () => {
      clearTimeout(flushTimer)
      flushTimer = undefined
      if (stopped || flushing || completed <= flushed || completed >= total) return
      const wait = nextFlush - performance.now()
      if (wait > 0) {
        flushTimer = setTimeout(scheduleFlush, wait)
        return
      }
      flushing = true
      flushed = forwarded
      aggregator.post({ type: 'flush', run, final: false })
    }

    const configError = (error: string | undefined, contentError: string | undefined): boolean => {
      if (contentError) {
        fail(new EngineError('The Workshop content was rejected by the engine', parseContentError(contentError)))
        return true
      }
      if (error !== undefined) {
        fail(new EngineError(error, parseEngineError(error, cfg)))
        return true
      }
      return false
    }

    const initialized = () => {
      initializing--
      if (initializing > 0) return
      if (total <= 0) total = 1000
      progress(true)
      dispatch()
    }

    const onDeath = (reason: string) => fail(new Error(`The simulation engine stopped: ${reason}`))

    aggregator.listen((msg) => {
      if (stopped || !('run' in msg) || msg.run !== run) return
      switch (msg.type) {
        case 'initialized':
          if (configError(msg.error, msg.contentError)) return
          if (!job.iterations && msg.iterations) total = msg.iterations
          initialized()
          return
        case 'added':
          if (msg.error !== undefined) {
            fail(new Error(msg.error))
            return
          }
          completed++
          if (completed >= total) {
            clearTimeout(flushTimer)
            progress(true)
            aggregator.post({ type: 'flush', run, final: true })
          } else {
            progress()
            if (flushTimer === undefined) scheduleFlush()
            dispatch()
          }
          return
        case 'flushed': {
          if (msg.error !== undefined) {
            fail(new Error(msg.error))
            return
          }
          if (msg.final) {
            stopped = true
            detach()
            this.finish(job)
            try {
              const result = JSON.parse(msg.result ?? 'null') as unknown
              job.resolve({ result, seed: job.seed, iterations: total, wallMs: performance.now() - t0 })
            } catch (e) {
              job.reject(e)
            }
            return
          }
          flushing = false
          if (msg.dpsMean !== undefined) dpsMean = msg.dpsMean
          progress(true)
          nextFlush = performance.now() + Math.min(Math.max(FLUSH_COST_RATIO * msg.ms, MIN_FLUSH_MS), MAX_FLUSH_MS)
          scheduleFlush()
          return
        }
        default:
      }
    }, onDeath)

    workers.forEach((w, i) => {
      w.listen((msg) => {
        if (stopped || !('run' in msg) || msg.run !== run) return
        switch (msg.type) {
          case 'initialized':
            if (configError(msg.error, msg.contentError)) return
            initialized()
            return
          case 'simulated':
            queued[i] = (queued[i] ?? 1) - 1
            if (msg.error !== undefined || !msg.buf) {
              const err = msg.error ?? 'an iteration failed'
              fail(new EngineError(err, parseEngineError(err, cfg)))
              return
            }
            aggregator.post({ type: 'add', run, buf: msg.buf }, [msg.buf.buffer])
            forwarded++
            dispatch()
            return
          default:
        }
      }, onDeath)
    })

    const init = (w: EngineWorker, role: 'worker' | 'aggregator') =>
      w.ready.then(
        () => {
          if (!stopped) w.post({ type: 'init', run, role, cfg, content: job.content })
        },
        (e: unknown) =>
          fail(new Error(`The simulation engine could not start: ${e instanceof Error ? e.message : String(e)}`)),
      )
    init(aggregator, 'aggregator')
    for (const w of workers) init(w, 'worker')
  }

  /** An energy run on the simulation workers: init → energy × N, results collected here. */
  private async startEnergy(job: EnergyJob): Promise<void> {
    const run = ++this.runCounter
    let stopped = false
    const listeners: EngineWorker[] = []
    const detach = () => {
      for (const w of listeners) w.listen(() => {})
    }
    job.stop = (reason?: unknown) => {
      if (stopped) return
      stopped = true
      detach()
      this.finish(job)
      if (reason === undefined)
        this.queue.push(job) // preempted: back in line, starts over later
      else job.reject(reason)
    }
    const fail = (e: unknown) => job.stop?.(e instanceof Error || e instanceof DOMException ? e : new Error(String(e)))

    await this.ready()
    await this.moduleCompiled
    if (stopped) return
    const { workers } = this.pool()
    listeners.push(...workers)
    job.started ??= performance.now()
    const t0 = performance.now()

    const cfg = job.config
    const total = job.iterations
    const collected = new EnergyCollector(total)
    let initializing = workers.length
    let requested = 0
    let lastProgress = 0
    const queued = workers.map(() => 0)

    const progress = (force = false) => {
      if (!job.onProgress) return
      const now = performance.now()
      if (!force && now - lastProgress < PROGRESS_MS) return
      lastProgress = now
      job.onProgress({ done: collected.done, total })
    }

    const dispatch = () => {
      const depth = total - requested > workers.length * PIPELINE_DEPTH ? PIPELINE_DEPTH : 1
      workers.forEach((w, i) => {
        while ((queued[i] ?? 0) < depth && requested < total) {
          const itr = requested++
          w.post({ type: 'energy', run, itr, seed: iterationSeed(job.seed, itr), first: job.first })
          queued[i] = (queued[i] ?? 0) + 1
        }
      })
    }

    const engineFailure = (error: string) => {
      const issues: ValidateIssue[] =
        error === NO_ENERGY_RUN ? [{ line: 0, message: error }] : parseEngineError(error, cfg)
      fail(new EngineError(error, issues))
    }

    const onDeath = (reason: string) => fail(new Error(`The simulation engine stopped: ${reason}`))

    workers.forEach((w, i) => {
      w.listen((msg) => {
        if (stopped || !('run' in msg) || msg.run !== run) return
        switch (msg.type) {
          case 'initialized':
            if (msg.contentError) {
              fail(
                new EngineError('The Workshop content was rejected by the engine', parseContentError(msg.contentError)),
              )
              return
            }
            if (msg.error !== undefined) {
              engineFailure(msg.error)
              return
            }
            initializing--
            if (initializing > 0) return
            progress(true)
            dispatch()
            return
          case 'energized':
            queued[i] = (queued[i] ?? 1) - 1
            if (msg.error !== undefined || msg.json === undefined) {
              engineFailure(msg.error ?? 'an energy iteration failed')
              return
            }
            try {
              collected.add(msg.itr, msg.json)
            } catch (e) {
              fail(e)
              return
            }
            if (collected.done < total) {
              progress()
              if (!stopped) dispatch() // onProgress may have aborted or preempted the run
              return
            }
            progress(true)
            stopped = true
            detach()
            this.finish(job)
            try {
              job.resolve(collected.output({ seed: job.seed, wallMs: performance.now() - t0 }))
            } catch (e) {
              job.reject(e)
            }
            return
          default:
        }
      }, onDeath)
    })

    for (const w of workers)
      w.ready.then(
        () => {
          if (!stopped) w.post({ type: 'init', run, role: 'worker', cfg, content: job.content })
        },
        (e: unknown) =>
          fail(new Error(`The simulation engine could not start: ${e instanceof Error ? e.message : String(e)}`)),
      )
  }

  /** Stops every worker (tests / settings change). Queued and running jobs fail. */
  dispose() {
    for (const job of [...this.queue.toArray()]) {
      this.queue.remove(job)
      job.reject(abortError())
    }
    this.current?.stop?.(abortError())
    this.helper?.terminate()
    this.aggregator?.terminate()
    for (const w of this.workers) w.terminate()
    this.helper = undefined
    this.aggregator = undefined
    this.workers = []
    this.compiled = undefined
    this.moduleCompiled = undefined
  }
}
