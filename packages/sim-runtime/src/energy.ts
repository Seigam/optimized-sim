// Energy run results (engine/OSIM.md, energy run; osim ≥ 0.7.0): every iteration's
// osimEnergySeeded JSON (`{ characters: [{ key, energyMax, er, erNeeded, additional, bursts }] }`)
// collected into SimEngine's EnergyOutput, per character in the config's order, per iteration in
// iteration order (iteration i ran with seed base + i + 1, whichever worker ran it).
import type { EnergyCharacterSamples, EnergyOutput } from '@osim/core'

/** One character of one energy iteration, as the engine returns it. */
export interface EnergyIterationCharacter {
  key: string
  energyMax: number
  er: number
  erNeeded: number | null
  additional: number | null
  bursts: number
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isNumberOrNull = (v: unknown): v is number | null => v === null || isNumber(v)

/** Parses one osimEnergySeeded result; throws on anything else. */
export function parseEnergyIteration(json: string): EnergyIterationCharacter[] {
  let v: unknown
  try {
    v = JSON.parse(json)
  } catch {
    throw new Error(`energy run: the engine returned no JSON (${json.slice(0, 80)})`)
  }
  const chars = (v as { characters?: unknown } | null)?.characters
  if (!Array.isArray(chars)) throw new Error('energy run: the engine result has no characters')
  return chars.map((c: unknown, i) => {
    const o = (c ?? {}) as Record<string, unknown>
    const { key, energyMax, er, erNeeded, additional, bursts } = o
    if (
      typeof key !== 'string' ||
      !isNumber(energyMax) ||
      !isNumber(er) ||
      !isNumberOrNull(erNeeded) ||
      !isNumberOrNull(additional) ||
      !Number.isInteger(bursts)
    )
      throw new Error(`energy run: invalid character ${i} in the engine result: ${JSON.stringify(c)}`)
    return { key, energyMax, er, erNeeded, additional, bursts: bursts as number }
  })
}

/** Collects the iterations of one energy run (they may arrive in any order). */
export class EnergyCollector {
  private characters: EnergyCharacterSamples[] | undefined
  private seen: boolean[]
  private count = 0

  constructor(readonly iterations: number) {
    this.seen = new Array<boolean>(iterations).fill(false)
  }

  /** Iterations added so far. */
  get done(): number {
    return this.count
  }

  /** Adds iteration `itr` (0-based) from its osimEnergySeeded JSON; throws on a malformed or inconsistent result. */
  add(itr: number, json: string): void {
    if (!Number.isInteger(itr) || itr < 0 || itr >= this.iterations)
      throw new Error(`energy run: iteration ${itr} out of range`)
    if (this.seen[itr]) throw new Error(`energy run: iteration ${itr} arrived twice`)
    const chars = parseEnergyIteration(json)
    if (!this.characters) {
      this.characters = chars.map((c) => ({
        key: c.key,
        energyMax: c.energyMax,
        er: c.er,
        erNeeded: new Array<number | null>(this.iterations).fill(null),
        additional: new Array<number | null>(this.iterations).fill(null),
        bursts: new Array<number>(this.iterations).fill(0),
      }))
    }
    const out = this.characters
    if (chars.length !== out.length || chars.some((c, i) => c.key !== out[i]?.key))
      throw new Error(
        `energy run: iteration ${itr} has characters ${chars.map((c) => c.key).join(', ')}, the run ${out.map((c) => c.key).join(', ')}`,
      )
    chars.forEach((c, i) => {
      const s = out[i]
      if (!s) return
      s.erNeeded[itr] = c.erNeeded
      s.additional[itr] = c.additional
      s.bursts[itr] = c.bursts
    })
    this.seen[itr] = true
    this.count++
  }

  /** The run's output; every iteration must have been added. */
  output(meta: { seed: string; wallMs: number }): EnergyOutput {
    if (this.count < this.iterations)
      throw new Error(`energy run: ${this.iterations - this.count} of ${this.iterations} iterations missing`)
    return { characters: this.characters ?? [], seed: meta.seed, iterations: this.iterations, wallMs: meta.wallMs }
  }
}

/** Default iteration count of an energy run (EnergyRunOptions.iterations). */
export const ENERGY_DEFAULT_ITERATIONS = 500
