/** Recursive partial, for settings patches. Arrays are replaced, not merged. */
export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Deep-merges `patch` into `base` (both untouched). Only keys present in
 * `base` are taken from `patch`, and only when the value has the same kind
 * (object / array / primitive type) — unknown or mistyped keys from stored
 * data are dropped.
 */
export function mergeKnown<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return base
  const out: Record<string, unknown> = { ...base }
  for (const [k, baseVal] of Object.entries(base)) {
    if (!(k in patch)) continue
    const v = patch[k]
    if (isPlainObject(baseVal)) out[k] = mergeKnown(baseVal, v)
    else if (Array.isArray(baseVal)) out[k] = Array.isArray(v) ? v : baseVal
    else if (typeof v === typeof baseVal) out[k] = v
  }
  return out as T
}

/** Removes keys whose value is `undefined` (for exactOptionalPropertyTypes). */
export function stripUndefined<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v
  return out as T
}

let lastNow = 0
/** Date.now(), but strictly increasing within this page (stable "newest first" order). */
export function monotonicNow(): number {
  const n = Date.now()
  lastNow = n > lastNow ? n : lastNow + 1
  return lastNow
}
