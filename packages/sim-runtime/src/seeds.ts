// Seed plan: a run with base seed B uses seeds B+1 … B+N for its N iterations (engine
// simulateSeeded, decimal uint64 strings). The same base gives the same iterations, natively
// and in WASM, which the optimizer uses for common random numbers.

const U64 = 1n << 64n

function parse(base: string): bigint {
  if (!/^\d+$/.test(base)) throw new RangeError(`seed must be a decimal integer, got "${base}"`)
  return BigInt(base) % U64
}

/** Seed of iteration `i` (0-based) of a run with base seed `base`. */
export function iterationSeed(base: string, i: number): string {
  return ((parse(base) + BigInt(i) + 1n) % U64).toString()
}

/** All seeds of a run (for tests and small runs). */
export function seedPlan(base: string, iterations: number): string[] {
  const b = parse(base)
  return Array.from({ length: iterations }, (_, i) => ((b + BigInt(i) + 1n) % U64).toString())
}

/** A random base seed (below 2^63, so base + iterations stays far from wrapping). */
export function randomSeedBase(): string {
  const a = new Uint32Array(2)
  crypto.getRandomValues(a)
  const hi = BigInt((a[0] ?? 0) & 0x7fffffff)
  const lo = BigInt(a[1] ?? 0)
  return ((hi << 32n) | lo).toString()
}

export function isSeed(s: string): boolean {
  return /^\d{1,20}$/.test(s) && BigInt(s) < U64
}
