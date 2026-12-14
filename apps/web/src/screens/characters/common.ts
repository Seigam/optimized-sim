// Small helpers shared by the inventory screens (characters, artifacts, weapons, import, settings).
import { useSettings, useSlotMeta } from '../../data'

const INT = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const ONE = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const PCT = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 })

/** 41280 → "41,280" */
export function fmtInt(n: number): string {
  return INT.format(n)
}
/** 4.14 → "4.1" */
export function fmtOne(n: number): string {
  return ONE.format(n)
}
/** 0.876 → "88%" */
export function fmtPct(fraction: number): string {
  return PCT.format(fraction)
}

/** "Database 1" or the slot's user-given name. */
export function slotLabel(slot: number, name: string | undefined): string {
  return name?.trim() ? name.trim() : `Database ${slot}`
}

/** Name of the open database slot ("Database 1" / user name). */
export function useDatabaseLabel(): string {
  const settings = useSettings()
  const meta = useSlotMeta()
  return slotLabel(settings.databaseSlot, meta?.name)
}

/** "1 artifact" / "3 artifacts" */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${fmtInt(n)} ${n === 1 ? one : many}`
}

/** Case-insensitive "contains" on a prepared lower-case haystack. */
export function matchesSearch(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return q.split(/\s+/).every((word) => haystack.includes(word))
}
