// @osim/sim-runtime — the gcsim WASM engine behind the SimEngine interface (@osim/core):
// a helper worker compiles /engine/main.wasm once and shares it with N simulation workers and
// one aggregator; runs go through a priority queue (manual before optimizer). See wasmEngine.ts.
import {
  CORRECTIONS_MIN_OSIM,
  ENERGY_NEEDED_MIN_OSIM,
  osimVersionAtLeast,
  type SimEngine,
  type TalentsManifest,
} from '@osim/core'
import { WasmEngine } from './wasmEngine'

export {
  ENERGY_DEFAULT_ITERATIONS,
  EnergyCollector,
  type EnergyIterationCharacter,
  parseEnergyIteration,
} from './energy'
export { abortError, EngineError, guessLine, isAbortError, parseContentError, parseEngineError } from './errors'
export { NO_ENERGY_RUN } from './protocol'
export { type JobPriority, JobQueue } from './queue'
export { isSeed, iterationSeed, randomSeedBase, seedPlan } from './seeds'
export { WasmEngine } from './wasmEngine'

/** /engine/version.json (tools/wasm-build). */
export interface EngineInfo {
  /** sha256(main.wasm), 12 hex: the engine version stored with runs */
  hash: string
  go: string
  /** optimized-sim extension version, null in a plain gcsim build */
  osim: string | null
  builtAt: string
}

let info: EngineInfo | undefined
let infoPromise: Promise<EngineInfo> | undefined

function baseUrl(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/'
  const origin = typeof location !== 'undefined' ? location.href : 'http://localhost/'
  return new URL(base, origin).href
}

/** Engine file URLs (absolute, so workers resolve them the same way). */
export function engineUrls(): { wasmUrl: string; glueUrl: string; versionUrl: string } {
  const base = baseUrl()
  return {
    wasmUrl: new URL('engine/main.wasm', base).href,
    glueUrl: new URL('engine/wasm_exec.js', base).href,
    versionUrl: new URL('engine/version.json', base).href,
  }
}

/** Loads /engine/version.json once (engineVersion / engineHasOsim are valid afterwards). */
export function loadEngineInfo(): Promise<EngineInfo> {
  infoPromise ??= fetch(engineUrls().versionUrl, { cache: 'no-cache' })
    .then((r) => {
      if (!r.ok) throw new Error(`engine/version.json: HTTP ${r.status}`)
      return r.json() as Promise<EngineInfo>
    })
    .then((v) => {
      info = {
        hash: String(v.hash ?? ''),
        go: String(v.go ?? ''),
        osim: v.osim ?? null,
        builtAt: String(v.builtAt ?? ''),
      }
      return info
    })
  infoPromise.catch(() => {
    infoPromise = undefined
  })
  return infoPromise
}

/** The loaded engine info, undefined before loadEngineInfo() resolved. */
export function engineInfo(): EngineInfo | undefined {
  return info
}

/** Engine version (version.json hash); '' until loadEngineInfo() / getEngine().ready() resolved. */
export function engineVersion(): string {
  return info?.hash ?? ''
}

/**
 * Whether the engine has the optimized-sim extension (version.json `osim`). False until the
 * info is loaded: await getEngine().ready() (or loadEngineInfo()) before building a config.
 */
export function engineHasOsim(): boolean {
  return info ? info.osim !== null : false
}

/**
 * Whether the engine applies Workshop character corrections (extension ≥ 0.2.0, engine/OSIM.md §5.5). False until
 * the info is loaded.
 */
export function engineHasCorrections(): boolean {
  return osimVersionAtLeast(info?.osim, CORRECTIONS_MIN_OSIM)
}

/**
 * Whether the engine has the energy run (`SimEngine.energy`, extension ≥ 0.7.0, engine/OSIM.md). False until the info
 * is loaded.
 */
export function engineHasEnergyRun(): boolean {
  return osimVersionAtLeast(info?.osim, ENERGY_NEEDED_MIN_OSIM)
}

/** The optimized-sim extension version of the loaded engine (null: plain gcsim or not loaded yet). */
export function engineOsimVersion(): string | null {
  return info?.osim ?? null
}

let talents: Promise<TalentsManifest | null> | undefined

/**
 * /engine/talents.json (the engine's talent tables, engine/OSIM.md §5.5), loaded once. null when the engine build
 * has none (older than 0.2.0). Failed loads are retried on the next call.
 */
export function loadTalentsManifest(): Promise<TalentsManifest | null> {
  talents ??= fetch(new URL('engine/talents.json', baseUrl()).href, { cache: 'no-cache' }).then(async (r) => {
    if (r.status === 404) return null
    if (!r.ok) throw new Error(`engine/talents.json: HTTP ${r.status}`)
    if (!(r.headers.get('content-type') ?? '').includes('json')) return null // dev server's index.html fallback
    const m = (await r.json()) as TalentsManifest
    return m && typeof m === 'object' && m.characters && typeof m.characters === 'object' ? m : null
  })
  talents.catch(() => {
    talents = undefined
  })
  return talents
}

let engine: WasmEngine | undefined

/** The engine singleton (workers start lazily on the first ready/validate/sample/run). */
export function getEngine(): SimEngine & Pick<WasmEngine, 'setWorkerCount' | 'getWorkerCount' | 'warmUp' | 'pending'> {
  engine ??= new WasmEngine(
    () => engineUrls(),
    () => engineVersion(),
    () => loadEngineInfo(),
  )
  return engine
}

/** Applies settings (engine.workers). */
export function configureEngine(opts: { workers?: number }): void {
  if (opts.workers !== undefined) {
    if (engine) engine.setWorkerCount(opts.workers)
    else getEngine().setWorkerCount(opts.workers)
  }
}

// Start fetching version.json early in the browser so engineHasOsim() is right by the time a
// config is built (the run glue still awaits ready()).
if (typeof window !== 'undefined' && typeof fetch === 'function') loadEngineInfo().catch(() => {})
