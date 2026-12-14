// Test helpers (not exported from the package index).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SandboxStorage } from '@genshin-optimizer/common/database'
import { ArtCharDatabase } from '@genshin-optimizer/gi/db'
import { applyGood } from './good'
import { Inventory } from './inventory'

let fixture: unknown
/** The user's GO export (private: tests only, never print it). */
export function loadFixtureGood(): Record<string, unknown> {
  fixture ??= JSON.parse(readFileSync(resolve(process.cwd(), 'fixtures/user-go-database.json'), 'utf8'))
  return structuredClone(fixture) as Record<string, unknown>
}

/** An in-memory inventory with the fixture imported. */
export function fixtureInventory(): Inventory {
  const inv = new Inventory(new ArtCharDatabase(1, new SandboxStorage()))
  const res = applyGood(inv.db, loadFixtureGood())
  if (!res.ok) throw new Error(res.errors.join('\n'))
  return inv
}
