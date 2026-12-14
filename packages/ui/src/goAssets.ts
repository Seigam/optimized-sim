// Lazy access to Genshin Optimizer's image assets (@genshin-optimizer/gi/assets).
// The module statically imports every character / weapon / artifact image (thousands of files),
// so it is loaded on first use in its own chunk instead of blocking the first render.
// Avatars show initials until it has loaded.
import { useEffect, useSyncExternalStore } from 'react'

type GoAssetsModule = typeof import('@genshin-optimizer/gi/assets')

let mod: GoAssetsModule | null = null
let pending: Promise<GoAssetsModule> | null = null
const listeners = new Set<() => void>()

/** Starts loading the GO asset module (idempotent). */
export function loadGoAssets(): Promise<GoAssetsModule> {
  if (!pending) {
    pending = import('@genshin-optimizer/gi/assets').then((m) => {
      mod = m
      for (const l of listeners) l()
      return m
    })
    pending.catch((err: unknown) => {
      // Keep the initials fallback; allow a retry on the next use.
      console.warn('[@osim/ui] Genshin Optimizer image assets failed to load', err)
      pending = null
    })
  }
  return pending
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

/** The GO asset module once loaded, else null (and triggers the load). */
export function useGoAssets(): GoAssetsModule | null {
  const m = useSyncExternalStore(
    subscribe,
    () => mod,
    () => null,
  )
  useEffect(() => {
    if (!mod) void loadGoAssets().catch(() => undefined)
  }, [])
  return m
}

/** Runs a GO asset lookup; unknown keys (custom / Workshop items) return undefined instead of throwing. */
export function safeAsset(fn: () => string | undefined): string | undefined {
  try {
    const v = fn()
    return typeof v === 'string' && v ? v : undefined
  } catch {
    return undefined
  }
}
