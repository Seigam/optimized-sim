// Messages between the main thread (WasmEngine) and engine.worker.ts. One worker script serves
// three roles: the helper (compiles main.wasm once, shares the module, validate/sample), the
// simulation workers (initializeWorker → simulateSeeded × N, or osimEnergySeeded × N for an
// energy run, which has no aggregator) and the aggregator (initializeAggregator → aggregate × N →
// flush). Requests of a run carry its id and responses echo it, so responses of a cancelled run
// are dropped.

/** Error of an energy request on an engine without osimEnergySeeded. */
export const NO_ENERGY_RUN =
  'this engine build has no energy run (osimEnergySeeded): it needs the optimized-sim extension 0.7.0 or later'

export type ToWorker =
  /** helper: load wasm_exec.js, compile + instantiate main.wasm */
  | { type: 'load'; wasmUrl: string; glueUrl: string }
  /** helper: send the compiled module over `port` once the other end asks */
  | { type: 'share'; port: MessagePort }
  /** simulation worker / aggregator: get the module from the helper over `port` and instantiate it */
  | { type: 'attach'; port: MessagePort; glueUrl: string }
  | { type: 'validate'; id: number; cfg: string; content: string }
  | { type: 'sample'; id: number; cfg: string; seed: string; content: string }
  | { type: 'init'; run: number; role: 'worker' | 'aggregator'; cfg: string; content: string }
  | { type: 'sim'; run: number; itr: number; seed: string }
  /** simulation worker (after init role 'worker'): one energy iteration, osimEnergySeeded(seed, first) (osim ≥ 0.7.0) */
  | { type: 'energy'; run: number; itr: number; seed: string; first: boolean }
  | { type: 'add'; run: number; buf: Uint8Array }
  | { type: 'flush'; run: number; final: boolean }

export type FromWorker =
  /** helper: the module is compiled (pool workers can attach) */
  | { type: 'compiled' }
  /** the instance is running (exports available) */
  | { type: 'ready' }
  /** the instance cannot be used anymore (failed to load, Go exited, a call threw) */
  | { type: 'fatal'; reason: string; run?: number; id?: number }
  | { type: 'validated'; id: number; error?: string; contentError?: string }
  | { type: 'sampled'; id: number; sample?: string; error?: string; contentError?: string }
  /** iterations: the config's options iteration (aggregator only) */
  | { type: 'initialized'; run: number; iterations?: number; error?: string; contentError?: string }
  | { type: 'simulated'; run: number; itr: number; buf?: Uint8Array; error?: string }
  /** json: the iteration's `{ characters: [...] }` (engine/OSIM.md, energy run) */
  | { type: 'energized'; run: number; itr: number; json?: string; error?: string }
  | { type: 'added'; run: number; error?: string }
  /** interim flush: only the numbers the progress needs; final flush: the full result JSON */
  | {
      type: 'flushed'
      run: number
      final: boolean
      ms: number
      dpsMean?: number
      iterations?: number
      result?: string
      error?: string
    }
