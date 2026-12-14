// Set combinations ("Emblem 4", "Emblem 2 + Gladiator 2", "Emblem 2", "rainbow"):
// matching, labels, and the solver's set filter — a disjoint cover of the matching
// builds as per-slot set lists, so every matching build is scored exactly once.
import { allArtifactSlotKeys, type ArtifactSetKey, type ArtifactSlotKey } from '@genshin-optimizer/gi/consts'
import type { SetCombo } from '@osim/core'

/** set key → number of pieces in a build */
export type SetCounts = Readonly<Partial<Record<string, number>>>

export function setCountsOf(setKeys: Iterable<string | null | undefined>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const s of setKeys) if (s) out[s] = (out[s] ?? 0) + 1
  return out
}

const n = (counts: SetCounts, set: string) => counts[set] ?? 0

export function matchesSetCombo(counts: SetCounts, combo: SetCombo): boolean {
  switch (combo.kind) {
    case 'four':
      return n(counts, combo.set) >= 4
    case 'two':
      return n(counts, combo.set) >= 2
    case 'twoTwo':
      return combo.a === combo.b ? n(counts, combo.a) >= 4 : n(counts, combo.a) >= 2 && n(counts, combo.b) >= 2
    case 'rainbow':
      return true
  }
}

/** True if the build matches any of `combos` (an empty list matches everything). */
export function matchesSetCombos(counts: SetCounts, combos: readonly SetCombo[]): boolean {
  return !combos.length || combos.some((c) => matchesSetCombo(counts, c))
}

/** Sets a combo names. */
export function setComboSets(combo: SetCombo): ArtifactSetKey[] {
  switch (combo.kind) {
    case 'four':
    case 'two':
      return [combo.set]
    case 'twoTwo':
      return combo.a === combo.b ? [combo.a] : [combo.a, combo.b]
    case 'rainbow':
      return []
  }
}

/** Stable key ("four:EmblemOfSeveredFate", "twoTwo:A+B", "rainbow"); 2+2 is order-independent. */
export function setComboKey(combo: SetCombo): string {
  switch (combo.kind) {
    case 'four':
      return `four:${combo.set}`
    case 'two':
      return `two:${combo.set}`
    case 'twoTwo': {
      const [a, b] = [combo.a, combo.b].sort()
      return `twoTwo:${a}+${b}`
    }
    case 'rainbow':
      return 'rainbow'
  }
}

export function sameSetCombo(a: SetCombo, b: SetCombo): boolean {
  return setComboKey(a) === setComboKey(b)
}

/** "Emblem 4", "Emblem 2 + Gladiator 2", "Rainbow" with `name` giving a set's (short) name. */
export function setComboLabel(combo: SetCombo, name: (set: ArtifactSetKey) => string): string {
  switch (combo.kind) {
    case 'four':
      return `${name(combo.set)} 4`
    case 'two':
      return `${name(combo.set)} 2`
    case 'twoTwo':
      return `${name(combo.a)} 2 + ${name(combo.b)} 2`
    case 'rainbow':
      return 'Rainbow'
  }
}

/** Active set bonuses of a build, largest first: [{ set, pieces: 4 }, { set, pieces: 2 }]. */
export function activeSetBonuses(counts: SetCounts): { set: ArtifactSetKey; pieces: 2 | 4 }[] {
  const out: { set: ArtifactSetKey; pieces: 2 | 4 }[] = []
  for (const [set, c] of Object.entries(counts)) {
    if ((c ?? 0) >= 4) out.push({ set: set as ArtifactSetKey, pieces: 4 })
    else if ((c ?? 0) >= 2) out.push({ set: set as ArtifactSetKey, pieces: 2 })
  }
  return out.sort((a, b) => b.pieces - a.pieces || a.set.localeCompare(b.set))
}

/** One slot of a set group: these sets, plus (if `other`) every set not named by the combos. */
export interface SlotSetChoice {
  sets: ArtifactSetKey[]
  other: boolean
}
/** A product of per-slot set choices; the groups of one filter are pairwise disjoint. */
export type SetGroup = Record<ArtifactSlotKey, SlotSetChoice>

const CAP = 4

/**
 * Disjoint cover of the builds matching `combos`, as products of per-slot set
 * choices. Built like a reduced decision diagram over the slots: the state is
 * the (capped) count of every named set so far; at each slot the set choices
 * leading to the same remaining products are merged. An empty list or a
 * "rainbow" entry gives one group that allows everything.
 */
export function setFilterGroups(combos: readonly SetCombo[]): { named: ArtifactSetKey[]; groups: SetGroup[] } {
  const any = (): SetGroup => {
    const g = {} as SetGroup
    for (const s of allArtifactSlotKeys) g[s] = { sets: [], other: true }
    return g
  }
  if (!combos.length || combos.some((c) => c.kind === 'rainbow')) return { named: [], groups: [any()] }

  const named = [...new Set(combos.flatMap(setComboSets))].sort()
  const OTHER = named.length
  const buckets = [...Array(named.length + 1).keys()]
  const slots = allArtifactSlotKeys.length

  // products: per remaining slot, the sorted bucket list
  type Product = number[][]
  const memo = new Map<string, { products: Product[]; sig: string }>()

  const matches = (state: number[]) => {
    const counts: Record<string, number> = {}
    named.forEach((s, i) => {
      counts[s] = state[i]!
    })
    return matchesSetCombos(counts, combos)
  }

  function F(i: number, state: number[]): { products: Product[]; sig: string } {
    const key = `${i}|${state.join(',')}`
    const hit = memo.get(key)
    if (hit) return hit
    let products: Product[]
    if (i === slots) products = matches(state) ? [[]] : []
    else {
      // group buckets by the products of the remaining slots
      const bySig = new Map<string, { buckets: number[]; products: Product[] }>()
      for (const b of buckets) {
        const next = b === OTHER ? state : state.map((c, j) => (j === b ? Math.min(CAP, c + 1) : c))
        const sub = F(i + 1, next)
        if (!sub.products.length) continue
        const g = bySig.get(sub.sig)
        if (g) g.buckets.push(b)
        else bySig.set(sub.sig, { buckets: [b], products: sub.products })
      }
      products = []
      for (const g of bySig.values()) for (const p of g.products) products.push([g.buckets, ...p])
    }
    const out = { products, sig: JSON.stringify(products) }
    memo.set(key, out)
    return out
  }

  const root = F(
    0,
    named.map(() => 0)
  )
  const groups = mergeProducts(root.products).map((p) => {
    const g = {} as SetGroup
    allArtifactSlotKeys.forEach((slot, i) => {
      const bs = p[i]!
      g[slot] = { sets: bs.filter((b) => b !== OTHER).map((b) => named[b]!), other: bs.includes(OTHER) }
    })
    return g
  })
  return { named, groups }
}

/**
 * Merges products that differ in one slot only (their choices there are
 * disjoint, so the union keeps the cover exact and disjoint), until stable.
 */
function mergeProducts(products: number[][][]): number[][][] {
  let list = products.map((p) => p.map((b) => [...b].sort((x, y) => x - y)))
  let changed = true
  while (changed) {
    changed = false
    for (let i = 0; i < (list[0]?.length ?? 0); i++) {
      const byRest = new Map<string, number[][]>()
      const next: number[][][] = []
      for (const p of list) {
        const key = p.map((b, j) => (j === i ? '*' : b.join(','))).join('|')
        const hit = byRest.get(key)
        if (hit) {
          hit[i] = [...hit[i]!, ...p[i]!].sort((x, y) => x - y)
          changed = true
        } else {
          const copy = [...p]
          byRest.set(key, copy)
          next.push(copy)
        }
      }
      list = next
    }
  }
  return list
}

/** Does `set` fall in a slot choice (given the sets the combos name)? */
export function slotChoiceAllows(choice: SlotSetChoice, set: string, named: readonly string[]): boolean {
  return choice.sets.includes(set as ArtifactSetKey) || (choice.other && !named.includes(set))
}
