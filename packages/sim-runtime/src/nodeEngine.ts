// Test helper (Node only, not exported from the package index): one engine instance in the
// current thread, called directly like engine.worker.ts does. Used by config-gen / sim-runtime
// tests to validate and run generated configs.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import type { EnergyOutput } from '@osim/core'
import { EnergyCollector } from './energy'
import { iterationSeed } from './seeds'

interface Exports {
  Go: new () => { importObject: WebAssembly.Imports; run(i: WebAssembly.Instance): Promise<void> }
  validateConfig(cfg: string): string
  sample(cfg: string, seed: string): string
  initializeWorker(cfg: string): string | null
  simulateSeeded(seed: string): Uint8Array | string
  initializeAggregator(cfg: string): string
  aggregate(buf: Uint8Array): string | null
  flush(): { result: string; hash: string } | string
  registerCustomContent(json: string): string
  /** osim ≥ 0.7.0 */
  osimEnergySeeded?: (seed: string, includeFirstBurst: boolean) => string
}

let loaded: Promise<Exports> | undefined

const engineDir = () => resolve(process.cwd(), 'apps/web/public/engine')

export function loadNodeEngine(): Promise<Exports> {
  loaded ??= (async () => {
    const g = globalThis as unknown as Exports
    if (typeof g.Go !== 'function')
      vm.runInThisContext(readFileSync(resolve(engineDir(), 'wasm_exec.js'), 'utf8'), { filename: 'wasm_exec.js' })
    const go = new g.Go()
    const { instance } = await WebAssembly.instantiate(readFileSync(resolve(engineDir(), 'main.wasm')), go.importObject)
    void go.run(instance)
    await new Promise((r) => setTimeout(r, 0))
    return g
  })()
  return loaded
}

const errorOf = (s: unknown): string | undefined => {
  if (typeof s !== 'string' || !s.startsWith('{')) return undefined
  const v = JSON.parse(s) as { error?: string }
  return v.error
}

/** validateConfig → error text or undefined. */
export async function nodeValidate(cfg: string, content = ''): Promise<string | undefined> {
  const e = await loadNodeEngine()
  const r = e.registerCustomContent(content)
  if (r) return r
  return errorOf(e.validateConfig(cfg))
}

/** Runs `n` seeded iterations (seeds base+1 …) and returns the parsed SimulationResult. */
export async function nodeRun(cfg: string, n: number, base = '0', content = ''): Promise<Record<string, unknown>> {
  const e = await loadNodeEngine()
  const reg = e.registerCustomContent(content)
  if (reg) throw new Error(reg)
  const w = e.initializeWorker(cfg)
  if (w) throw new Error(w)
  const a = e.initializeAggregator(cfg)
  if (errorOf(a)) throw new Error(a)
  for (let i = 0; i < n; i++) {
    const buf = e.simulateSeeded(iterationSeed(base, i))
    if (typeof buf === 'string') throw new Error(buf)
    const err = e.aggregate(buf)
    if (err) throw new Error(err)
  }
  const out = e.flush()
  if (typeof out === 'string') throw new Error(out)
  return JSON.parse(out.result) as Record<string, unknown>
}

/** An energy run like WasmEngine.energy: `n` iterations (seeds base+1 …) of osimEnergySeeded, collected. */
export async function nodeEnergy(
  cfg: string,
  n: number,
  opts: { base?: string; content?: string; includeFirstBurst?: boolean } = {},
): Promise<EnergyOutput> {
  const e = await loadNodeEngine()
  const energy = e.osimEnergySeeded
  if (typeof energy !== 'function') throw new Error('the built engine has no osimEnergySeeded (osim < 0.7.0)')
  const reg = e.registerCustomContent(opts.content ?? '')
  if (reg) throw new Error(reg)
  const w = e.initializeWorker(cfg)
  if (w) throw new Error(w)
  const base = opts.base ?? '0'
  const collected = new EnergyCollector(n)
  const t0 = performance.now()
  for (let i = 0; i < n; i++) {
    const json = energy(iterationSeed(base, i), opts.includeFirstBurst ?? false)
    const err = errorOf(json)
    if (err !== undefined) throw new Error(err)
    collected.add(i, json)
  }
  return collected.output({ seed: base, wallMs: performance.now() - t0 })
}
