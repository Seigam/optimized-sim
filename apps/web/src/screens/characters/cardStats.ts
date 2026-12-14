// Final stats for character cards, computed in small idle-time batches so a list of 80+
// characters renders at once (GO's formula takes ~7 ms per character). Results are cached
// per equipment snapshot: `inventory.equipment(key)` returns the same object until the
// character, its weapon or an artifact it wears changes.
import { type CharacterEquipment, type CharacterKey, type CharacterStats, getInventory } from '@osim/inventory'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useEquipment } from '../../data'

interface Entry {
  eq: CharacterEquipment
  stats: CharacterStats | null
}

const cache = new Map<CharacterKey, Entry>()
const listeners = new Map<CharacterKey, Set<() => void>>()
const queue = new Set<CharacterKey>()
let scheduled = false

function notify(key: CharacterKey) {
  for (const l of listeners.get(key) ?? []) l()
}

function schedule() {
  if (scheduled) return
  scheduled = true
  const run = () => {
    scheduled = false
    const inv = getInventory()
    const until = performance.now() + 12
    for (const key of queue) {
      queue.delete(key)
      const eq = inv.equipment(key)
      if (!eq) continue
      const hit = cache.get(key)
      if (hit?.eq !== eq) {
        let stats: CharacterStats | null = null
        try {
          stats = inv.formula.computeCharacterStats(key)
        } catch (e) {
          console.warn(`Stats for ${key} failed`, e)
        }
        cache.set(key, { eq, stats })
        notify(key)
      }
      if (performance.now() > until) break
    }
    if (queue.size) schedule()
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 200 })
  else setTimeout(run, 0)
}

function request(key: CharacterKey) {
  queue.add(key)
  schedule()
}

/**
 * The character's final stats (GO formula, no team) for a card. Undefined until computed;
 * while a changed build is recomputed the previous stats stay visible.
 */
export function useCardStats(key: CharacterKey | undefined): CharacterStats | undefined {
  const eq = useEquipment(key)
  const subscribe = useCallback(
    (cb: () => void) => {
      if (!key) return () => {}
      let set = listeners.get(key)
      if (!set) {
        set = new Set()
        listeners.set(key, set)
      }
      set.add(cb)
      return () => set.delete(cb)
    },
    [key],
  )
  const entry = useSyncExternalStore(subscribe, () => (key ? cache.get(key) : undefined))
  useEffect(() => {
    if (key && eq && entry?.eq !== eq) request(key)
  }, [key, eq, entry])
  return entry?.stats ?? undefined
}
