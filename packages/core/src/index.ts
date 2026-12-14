// @osim/core — pure domain model. No React, no storage, no engine code.
import { nanoid } from 'nanoid'

export * from './engine'
export * from './optimize'
export * from './pack'
export * from './run'
export * from './script'
export * from './settings'
export * from './team'
export * from './workshop'

export function newId(prefix: string): string {
  return `${prefix}_${nanoid(10)}`
}

/** Small, stable, non-cryptographic hash (FNV-1a, hex) for fingerprints. */
export function hashString(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}
