// The engine worker: one WebAssembly instance of the gcsim engine (engine/OSIM.md). The same
// script runs as the helper, a simulation worker or the aggregator (see protocol.ts).
//
// Loading wasm_exec.js: this is a module worker (Vite builds workers as ES modules), which has no
// importScripts. The glue is fetched from /engine/wasm_exec.js (always the copy built with
// main.wasm) and evaluated with the Function constructor; it only defines globalThis.Go.
import { type FromWorker, NO_ENERGY_RUN, type ToWorker } from './protocol'

interface GoRuntime {
  importObject: WebAssembly.Imports
  exited: boolean
  run(instance: WebAssembly.Instance): Promise<void>
}
interface EngineGlobals {
  Go?: new () => GoRuntime
  validateConfig(cfg: string): string
  sample(cfg: string, seed: string): string
  initializeWorker(cfg: string): string | null
  simulateSeeded(seed: string): Uint8Array | string
  initializeAggregator(cfg: string): string
  aggregate(buf: Uint8Array): string | null
  flush(): { result: string; hash: string } | string
  registerCustomContent?: (json: string) => string
  /** osim ≥ 0.7.0: one energy iteration (engine/OSIM.md, energy run) */
  osimEnergySeeded?: (seed: string, includeFirstBurst: boolean) => string
}

const scope = self as unknown as DedicatedWorkerGlobalScope
const g = globalThis as unknown as EngineGlobals

let go: GoRuntime | undefined
let compiled: Promise<WebAssembly.Module> | undefined
/** content currently registered in this instance (null = nothing registered yet) */
let registered: string | null = null

function post(msg: FromWorker, transfer: Transferable[] = []) {
  scope.postMessage(msg, transfer)
}

let glueLoaded: Promise<void> | undefined
function loadGlue(url: string): Promise<void> {
  glueLoaded ??= fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`wasm_exec.js: HTTP ${r.status}`)
      return r.text()
    })
    .then((src) => {
      new Function(src)()
      if (typeof g.Go !== 'function') throw new Error('wasm_exec.js did not define Go')
    })
  return glueLoaded
}

async function compile(url: string): Promise<WebAssembly.Module> {
  if (typeof WebAssembly.compileStreaming === 'function') {
    try {
      return await WebAssembly.compileStreaming(fetch(url))
    } catch {
      // wrong MIME type in some servers: fall back to bytes
    }
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`main.wasm: HTTP ${res.status}`)
  return WebAssembly.compile(await res.arrayBuffer())
}

async function instantiate(module: WebAssembly.Module): Promise<void> {
  const Go = g.Go
  if (!Go) throw new Error('wasm_exec.js is not loaded')
  go = new Go()
  const instance = await WebAssembly.instantiate(module, go.importObject)
  void go.run(instance) // main() blocks forever; the exports are set before it does
  await new Promise((r) => setTimeout(r, 0))
  if (typeof g.validateConfig !== 'function') throw new Error('the engine did not register its functions')
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Error text of an engine error JSON string, or undefined when `s` is not one. */
function engineError(s: unknown): string | undefined {
  if (typeof s !== 'string' || !s.startsWith('{')) return undefined
  try {
    const v = JSON.parse(s) as { error?: unknown }
    return typeof v.error === 'string' ? v.error : undefined
  } catch {
    return undefined
  }
}

/**
 * Calls into Go. If the call throws or the Go program exits during it (e.g. out of memory), the
 * instance is unusable: report fatal so the engine replaces this worker.
 */
function callGo<T>(ids: { run?: number; id?: number }, fn: () => T): T | undefined {
  try {
    const r = fn()
    if (!go?.exited) return r
    post({ type: 'fatal', reason: 'the engine exited (see the console, e.g. out of memory)', ...ids })
  } catch (e) {
    console.error(e)
    post({ type: 'fatal', reason: `the engine crashed: ${reasonOf(e)}`, ...ids })
  }
  return undefined
}

/** registerCustomContent when the content changed; returns the error JSON text, if any. */
function register(content: string): string | undefined {
  if (registered === content) return undefined
  if (typeof g.registerCustomContent !== 'function') {
    if (content === '') return undefined
    return JSON.stringify({ error: 'this engine build has no optimized-sim extension (registerCustomContent)' })
  }
  const r = g.registerCustomContent(content)
  if (r) {
    registered = null
    return r
  }
  registered = content
  return undefined
}

function handle(msg: ToWorker): void {
  switch (msg.type) {
    case 'load': {
      compiled = loadGlue(msg.glueUrl).then(() => compile(msg.wasmUrl))
      compiled
        .then((m) => {
          post({ type: 'compiled' })
          return instantiate(m)
        })
        .then(
          () => post({ type: 'ready' }),
          (e: unknown) => post({ type: 'fatal', reason: `loading the engine failed: ${reasonOf(e)}` }),
        )
      return
    }
    case 'share': {
      const port = msg.port
      port.onmessage = () => {
        compiled?.then(
          (m) => port.postMessage(m),
          () => port.close(),
        )
      }
      return
    }
    case 'attach': {
      const port = msg.port
      port.onmessage = (ev: MessageEvent<WebAssembly.Module>) => {
        port.close()
        loadGlue(msg.glueUrl)
          .then(() => instantiate(ev.data))
          .then(
            () => post({ type: 'ready' }),
            (e: unknown) => post({ type: 'fatal', reason: `loading the engine failed: ${reasonOf(e)}` }),
          )
      }
      port.onmessageerror = () => post({ type: 'fatal', reason: 'could not receive the compiled engine module' })
      port.postMessage(null)
      return
    }
    case 'validate': {
      const r = callGo({ id: msg.id }, (): FromWorker => {
        const contentError = register(msg.content)
        if (contentError) return { type: 'validated', id: msg.id, contentError }
        const err = engineError(g.validateConfig(msg.cfg))
        return err === undefined ? { type: 'validated', id: msg.id } : { type: 'validated', id: msg.id, error: err }
      })
      if (r) post(r)
      return
    }
    case 'sample': {
      const r = callGo({ id: msg.id }, (): FromWorker => {
        const contentError = register(msg.content)
        if (contentError) return { type: 'sampled', id: msg.id, contentError }
        const out = g.sample(msg.cfg, msg.seed)
        const err = engineError(out)
        return err === undefined
          ? { type: 'sampled', id: msg.id, sample: out }
          : { type: 'sampled', id: msg.id, error: err }
      })
      if (r) post(r)
      return
    }
    case 'init': {
      const run = msg.run
      const r = callGo({ run }, (): FromWorker => {
        const contentError = register(msg.content)
        if (contentError) return { type: 'initialized', run, contentError }
        if (msg.role === 'worker') {
          const err = engineError(g.initializeWorker(msg.cfg) ?? '')
          return err === undefined ? { type: 'initialized', run } : { type: 'initialized', run, error: err }
        }
        const out = g.initializeAggregator(msg.cfg)
        const err = engineError(out)
        if (err !== undefined) return { type: 'initialized', run, error: err }
        const settings = (JSON.parse(out) as { simulator_settings?: { iterations?: number } }).simulator_settings
        return settings?.iterations
          ? { type: 'initialized', run, iterations: settings.iterations }
          : { type: 'initialized', run }
      })
      if (r) post(r)
      return
    }
    case 'sim': {
      const r = callGo({ run: msg.run }, () => g.simulateSeeded(msg.seed))
      if (r === undefined) return
      if (typeof r === 'string') {
        post({ type: 'simulated', run: msg.run, itr: msg.itr, error: engineError(r) ?? r })
        return
      }
      post({ type: 'simulated', run: msg.run, itr: msg.itr, buf: r }, [r.buffer])
      return
    }
    case 'energy': {
      const energy = g.osimEnergySeeded
      if (typeof energy !== 'function') {
        post({ type: 'energized', run: msg.run, itr: msg.itr, error: NO_ENERGY_RUN })
        return
      }
      const r = callGo({ run: msg.run }, () => energy(msg.seed, msg.first))
      if (r === undefined) return
      const err = typeof r === 'string' ? engineError(r) : 'osimEnergySeeded did not return a string'
      post(
        err === undefined
          ? { type: 'energized', run: msg.run, itr: msg.itr, json: r }
          : { type: 'energized', run: msg.run, itr: msg.itr, error: err },
      )
      return
    }
    case 'add': {
      const r = callGo({ run: msg.run }, () => g.aggregate(msg.buf))
      if (r === undefined) return
      const err = r ? (engineError(r) ?? r) : undefined
      post(err === undefined ? { type: 'added', run: msg.run } : { type: 'added', run: msg.run, error: err })
      return
    }
    case 'flush': {
      const t0 = performance.now()
      const r = callGo({ run: msg.run }, () => g.flush())
      if (r === undefined) return
      const ms = performance.now() - t0
      if (typeof r === 'string') {
        post({ type: 'flushed', run: msg.run, final: msg.final, ms, error: engineError(r) ?? r })
        return
      }
      if (msg.final) {
        post({ type: 'flushed', run: msg.run, final: true, ms, result: r.result })
        return
      }
      // interim: only what the progress shows (parsing here keeps the page thread free)
      try {
        const st = (JSON.parse(r.result) as { statistics?: { dps?: { mean?: number }; iterations?: number } })
          .statistics
        const extra: { dpsMean?: number; iterations?: number } = {}
        if (st?.dps?.mean !== undefined) extra.dpsMean = st.dps.mean
        if (st?.iterations !== undefined) extra.iterations = st.iterations
        post({ type: 'flushed', run: msg.run, final: false, ms, ...extra })
      } catch (e) {
        post({ type: 'flushed', run: msg.run, final: false, ms, error: reasonOf(e) })
      }
      return
    }
  }
}

scope.onmessage = (ev: MessageEvent<ToWorker>) => handle(ev.data)
