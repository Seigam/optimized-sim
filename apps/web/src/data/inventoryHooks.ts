// React hooks over the GO inventory (useSyncExternalStore over GO's
// subscriptions). The inventory is ready before the app renders (bootstrapData).
import {
  type ArtifactFilter,
  type CharacterEquipment,
  type CharacterKey,
  type CharacterStats,
  type ConditionalInfo,
  type FormulaOptions,
  type FormulaTarget,
  filterArtifacts,
  getInventory,
  type ICachedArtifact,
  type ICachedCharacter,
  type ICachedWeapon,
  type Inventory,
  type TargetValue,
} from '@osim/inventory'
import { getStorage, type GoWriteState } from '@osim/storage'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

/** The inventory (stable for the app's lifetime). */
export function useInventory(): Inventory {
  return getInventory()
}

/** Increments on every character/weapon/artifact change. */
export function useInventoryVersion(): number {
  const inv = getInventory()
  return useSyncExternalStore(
    useCallback((cb) => inv.subscribe(cb), [inv]),
    () => inv.version
  )
}

export function useCharacters(): readonly ICachedCharacter[] {
  const inv = getInventory()
  return useSyncExternalStore(
    useCallback((cb) => inv.subscribeCharacters(cb), [inv]),
    () => inv.characters()
  )
}

export function useCharacter(key: CharacterKey | undefined): ICachedCharacter | undefined {
  const inv = getInventory()
  return useSyncExternalStore(
    useCallback((cb) => (key ? inv.subscribeCharacter(key, cb) : () => {}), [inv, key]),
    () => inv.character(key)
  )
}

/** A character's weapon + 5 artifacts (undefined if the character is not owned). */
export function useEquipment(key: CharacterKey | undefined): CharacterEquipment | undefined {
  const inv = getInventory()
  return useSyncExternalStore(
    useCallback((cb) => (key ? inv.subscribeEquipment(key, cb) : () => {}), [inv, key]),
    () => (key ? inv.equipment(key) : undefined)
  )
}

/** Artifacts, optionally filtered/sorted (GO filter options, see ArtifactFilter). */
export function useArtifacts(filter?: ArtifactFilter): readonly ICachedArtifact[] {
  const inv = getInventory()
  const all = useSyncExternalStore(
    useCallback((cb) => inv.subscribeArtifacts(cb), [inv]),
    () => inv.artifacts()
  )
  const key = filter ? JSON.stringify(filter) : ''
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `filter`
  return useMemo(() => (filter ? filterArtifacts(all, filter) : all), [all, key])
}

export function useArtifact(id: string | undefined): ICachedArtifact | undefined {
  const inv = getInventory()
  return useSyncExternalStore(
    useCallback((cb) => (id ? inv.subscribeArtifact(id, cb) : () => {}), [inv, id]),
    () => inv.artifact(id)
  )
}

/** Weapons, optionally filtered by a predicate (keep it stable or pass deps). */
export function useWeapons(filter?: (w: ICachedWeapon) => boolean, deps: unknown[] = []): readonly ICachedWeapon[] {
  const inv = getInventory()
  const all = useSyncExternalStore(
    useCallback((cb) => inv.subscribeWeapons(cb), [inv]),
    () => inv.weapons()
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: caller-provided deps
  return useMemo(() => (filter ? all.filter(filter) : all), [all, ...deps])
}

export function useWeapon(id: string | undefined): ICachedWeapon | undefined {
  const inv = getInventory()
  return useSyncExternalStore(
    useCallback((cb) => (id ? inv.subscribeWeapon(id, cb) : () => {}), [inv, id]),
    () => inv.weapon(id)
  )
}

// ---------- formula ----------

/** Recomputes when the inventory or the options change. Undefined if the character is not owned. */
function useFormula<T>(
  charKey: CharacterKey | undefined,
  opts: FormulaOptions | undefined,
  fn: (inv: Inventory, key: CharacterKey, o: FormulaOptions) => T,
  extraKey = ''
): T | undefined {
  const inv = getInventory()
  const version = useInventoryVersion()
  const optsKey = (opts ? JSON.stringify(opts) : '') + extraKey
  // biome-ignore lint/correctness/useExhaustiveDependencies: version/optsKey stand for inventory/opts content
  return useMemo(() => {
    if (!charKey || !inv.character(charKey)) return undefined
    return fn(inv, charKey, opts ?? {})
  }, [inv, version, charKey, optsKey])
}

/** Final stats (GO keys/units) of a character in a team context. */
export function useCharacterStats(charKey: CharacterKey | undefined, opts?: FormulaOptions): CharacterStats | undefined {
  return useFormula(charKey, opts, (inv, k, o) => inv.formula.computeCharacterStats(k, o))
}

/** Formula targets of a character (damage, heals, shields, stats). */
export function useFormulaTargets(charKey: CharacterKey | undefined, opts?: FormulaOptions): FormulaTarget[] | undefined {
  return useFormula(charKey, opts, (inv, k, o) => inv.formula.listFormulaTargets(k, o))
}

/** Value of one formula target. */
export function useTargetValue(charKey: CharacterKey | undefined, targetId: string | undefined, opts?: FormulaOptions): TargetValue | undefined {
  return useFormula(
    charKey,
    opts,
    (inv, k, o) => (targetId ? inv.formula.computeTarget(k, targetId, o) : undefined),
    `|${targetId ?? ''}`
  )
}

/** Conditionals affecting a character's formulas in a team context. */
export function useFormulaConditionals(charKey: CharacterKey | undefined, opts?: FormulaOptions): ConditionalInfo[] | undefined {
  return useFormula(charKey, opts, (inv, k, o) => inv.formula.listConditionals(k, o))
}

// ---------- persistence state ----------

/** 'idle' | 'pending' | 'writing' | 'error' — for a "Saving…" indicator. */
export function useInventorySaveState(): GoWriteState {
  const go = getStorage().go
  return useSyncExternalStore(
    useCallback((cb) => go.onWriteState(cb), [go]),
    () => go.writeState
  )
}
