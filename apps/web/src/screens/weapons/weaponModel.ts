// Weapon list logic (EN-Weapons): filter, sort, safe stat lookup and level helpers. Pure.
import { ascensionMaxLevel, validateLevelAsc } from '@genshin-optimizer/gi/consts'
import {
  characterName,
  type ICachedWeapon,
  type WeaponStats,
  type WeaponTypeKey,
  weaponName,
  weaponRarity,
  weaponStats,
  weaponType,
} from '@osim/inventory'
import { matchesSearch } from '../characters/common'

export type WeaponEquipFilter = 'all' | 'equipped' | 'unequipped'

export interface WeaponListFilter {
  search: string
  type: WeaponTypeKey | 'all'
  /** selected rarities; empty = all */
  rarities: number[]
  equipped: WeaponEquipFilter
}

export const defaultWeaponFilter: WeaponListFilter = { search: '', type: 'all', rarities: [], equipped: 'all' }

export type WeaponSort = 'rarity' | 'level' | 'name' | 'type' | 'refinement' | 'newest'

export const WEAPON_SORTS: readonly { value: WeaponSort; label: string }[] = [
  { value: 'rarity', label: 'rarity' },
  { value: 'level', label: 'level' },
  { value: 'name', label: 'name' },
  { value: 'type', label: 'type' },
  { value: 'refinement', label: 'refinement' },
  { value: 'newest', label: 'recently added' },
]

const TYPE_ORDER: readonly WeaponTypeKey[] = ['sword', 'claymore', 'polearm', 'catalyst', 'bow']

function idNumber(id: string): number {
  const m = /_(\d+)$/.exec(id)
  return m ? Number(m[1]) : 0
}

export function filterWeapons(weapons: readonly ICachedWeapon[], f: WeaponListFilter): ICachedWeapon[] {
  const rar = f.rarities.length ? new Set(f.rarities) : null
  const q = f.search.trim()
  return weapons.filter((w) => {
    if (f.type !== 'all' && weaponType(w.key) !== f.type) return false
    if (rar && !rar.has(weaponRarity(w.key))) return false
    if (f.equipped === 'equipped' && !w.location) return false
    if (f.equipped === 'unequipped' && w.location) return false
    if (q) {
      const text = `${weaponName(w.key)} ${w.location ? characterName(w.location) : ''}`.toLowerCase()
      if (!matchesSearch(text, q)) return false
    }
    return true
  })
}

/** Sorts in place. Ties: rarity, level, refinement, name. */
export function sortWeapons(weapons: ICachedWeapon[], sort: WeaponSort): ICachedWeapon[] {
  // GO writes some names in quotes ("The Catch"); sort by the letters.
  const name = (w: ICachedWeapon) => weaponName(w.key).replace(/^[^\p{L}\p{N}]+/u, '')
  const tie = (a: ICachedWeapon, b: ICachedWeapon) =>
    weaponRarity(b.key) - weaponRarity(a.key) || b.level - a.level || b.refinement - a.refinement || name(a).localeCompare(name(b), 'en')
  const cmp: Record<WeaponSort, (a: ICachedWeapon, b: ICachedWeapon) => number> = {
    rarity: tie,
    level: (a, b) => b.level - a.level || tie(a, b),
    name: (a, b) => name(a).localeCompare(name(b), 'en') || tie(a, b),
    type: (a, b) => TYPE_ORDER.indexOf(weaponType(a.key)) - TYPE_ORDER.indexOf(weaponType(b.key)) || tie(a, b),
    refinement: (a, b) => b.refinement - a.refinement || tie(a, b),
    newest: (a, b) => idNumber(b.id) - idNumber(a.id),
  }
  return weapons.sort(cmp[sort])
}

/** weaponStats, or undefined when GO's formula cannot evaluate the weapon. */
export function safeWeaponStats(w: Pick<ICachedWeapon, 'key' | 'level' | 'ascension' | 'refinement'>): WeaponStats | undefined {
  try {
    return weaponStats(w)
  } catch {
    return undefined
  }
}

/** "90/90" style level text (level / max level of the ascension). */
export function levelText(level: number, ascension: number): string {
  return `${level}/${ascensionMaxLevel[ascension] ?? 90}`
}

/** Levels that end an ascension phase (20, 40 … 80): the same level exists before and after ascending. */
export function isAmbiguousLevel(level: number): boolean {
  return level < 90 && (ascensionMaxLevel as readonly number[]).includes(level)
}

/**
 * Ascension for a level as typed in the editor. At an ambiguous level (e.g. 80) `ascended`
 * picks the higher phase (80/90 instead of 80/80).
 */
export function ascensionFor(level: number, ascended: boolean, maxLevel = 90): { level: number; ascension: number } {
  const lv = Math.max(1, Math.min(maxLevel, Math.round(level)))
  const base = validateLevelAsc(lv, 0, maxLevel)
  const asc = isAmbiguousLevel(lv) && ascended ? Math.min(6, base.ascension + 1) : base.ascension
  return { level: lv, ascension: asc }
}
