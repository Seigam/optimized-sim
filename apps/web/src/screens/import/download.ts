// Saving app-made files (GOOD exports, backups) through the browser's download.
import { getInventory } from '@osim/inventory'

/** Starts a download of `text` as `fileName`. */
export function downloadText(fileName: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** `optimized-sim-GOOD-2026-12-12.json` */
export function goodFileName(date: Date = new Date()): string {
  return `optimized-sim-GOOD-${date.toISOString().slice(0, 10)}.json`
}

/** Downloads the inventory as GOOD v3. Returns the item counts. */
export function exportGoodFile(): { characters: number; weapons: number; artifacts: number } {
  const good = getInventory().exportGood()
  downloadText(goodFileName(), JSON.stringify(good))
  return { characters: good.characters.length, weapons: good.weapons.length, artifacts: good.artifacts.length }
}
