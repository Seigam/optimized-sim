// `.osim-pack.json` packs: chosen Workshop items and teams (with their scripts and the saved builds their loadouts
// use), no inventory. Unlike a backup a pack is imported by adding records: what the import writes is planned by
// @osim/workshop `planPackImport` and stored here by `writePackImport`, which only ever adds new records.
import {
  type Build,
  type OsimPack,
  type PackImportWrites,
  packClosure,
  type Script,
  type Team,
  type WorkshopItem,
} from '@osim/core'
import { packEnvelopeSchema } from './backupSchemas'
import type { SlotStorage } from './slotStorage'

export const PACK_FORMAT = 'osim-pack' as const
export const PACK_VERSION = 1 as const
export const PACK_EXTENSION = '.osim-pack.json'
/** Name of a pack when the user gives none. */
export const DEFAULT_PACK_NAME = 'optimized-sim pack'

const SLUG_MAX = 60

/**
 * "GI 7.4 beta (v7.3.50)" → "gi-7-4-beta-v7-3-50": lowercase ascii letters, digits and single dashes, at most 60
 * characters; `optimized-sim-pack` when nothing is left.
 */
export function packSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '')
  return slug || 'optimized-sim-pack'
}

/** `gi-7-4-beta-v7-3-50-2026-12-14.osim-pack.json` */
export function packFileName(name: string, date: Date = new Date()): string {
  return `${packSlug(name)}-${date.toISOString().slice(0, 10)}${PACK_EXTENSION}`
}

export type ParsePackResult = { ok: true; pack: OsimPack } | { ok: false; errors: string[] }

/** Checks that teams and scripts point at each other and that no id appears twice. */
function packConsistency(pack: OsimPack): string[] {
  const errors: string[] = []
  const dupes = (what: string, ids: readonly string[]) => {
    const seen = new Set<string>()
    for (const id of ids) {
      if (seen.has(id)) errors.push(`The pack has two ${what} with the id ${id}`)
      seen.add(id)
    }
  }
  dupes(
    'Workshop items',
    pack.workshop.map((i) => i.id),
  )
  dupes(
    'teams',
    pack.teams.map((t) => t.id),
  )
  dupes(
    'scripts',
    pack.scripts.map((s) => s.id),
  )
  dupes(
    'builds',
    pack.builds.map((b) => b.id),
  )
  const scripts = new Map(pack.scripts.map((s) => [s.id, s]))
  const teams = new Map(pack.teams.map((t) => [t.id, t]))
  for (const t of pack.teams) {
    const s = scripts.get(t.scriptId)
    if (!s) errors.push(`Team "${t.name}" has no script in the pack`)
    else if (s.teamId !== t.id) errors.push(`The script of team "${t.name}" belongs to another team`)
    if (new Set(t.members).size !== t.members.length) errors.push(`Team "${t.name}" has the same member twice`)
  }
  for (const s of pack.scripts) {
    const t = teams.get(s.teamId)
    if (!t || t.scriptId !== s.id) errors.push(`Script ${s.id} does not belong to a team in the pack`)
  }
  return errors
}

/** Checks an (untrusted) parsed JSON value. Unknown keys are dropped. */
export function parsePack(raw: unknown): ParsePackResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, errors: ['Not a JSON object'] }
  const format = (raw as { format?: unknown }).format
  if (format !== PACK_FORMAT) return { ok: false, errors: ['Not an optimized-sim pack (format is not "osim-pack")'] }
  const version = (raw as { version?: unknown }).version
  if (typeof version === 'number' && version > PACK_VERSION)
    return { ok: false, errors: [`Pack version ${version} is newer than this app supports (${PACK_VERSION})`] }
  const res = packEnvelopeSchema.safeParse(raw)
  if (!res.success)
    return {
      ok: false,
      errors: res.error.issues.slice(0, 20).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    }
  // The schema checked every field; the cast only bridges zod's optional typing.
  const pack = res.data as unknown as OsimPack
  const errors = packConsistency(pack)
  if (errors.length) return { ok: false, errors: errors.slice(0, 20) }
  return { ok: true, pack }
}

/** Parses a pack file's text (untrusted). */
export function parsePackText(text: string): ParsePackResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['The file is not valid JSON'] }
  }
  return parsePack(raw)
}

export interface CreatePackOptions {
  name: string
  note?: string | undefined
  /** Workshop items chosen; the items the teams and these items reference are added (core `packClosure`) */
  workshopIds: readonly string[]
  teamIds: readonly string[]
  /** keep the items' version history (default true) */
  includeHistory?: boolean | undefined
}

/** Kind order of the Workshop list (WorkshopLayout). */
const KIND_ORDER: readonly WorkshopItem['kind'][] = [
  'character',
  'correction',
  'artifactSet',
  'weapon',
  'buff',
  'enemy',
  'target',
]
const byName = (a: { name: string; id: string }, b: { name: string; id: string }) =>
  a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * A pack of the chosen Workshop items and teams of `storage`: the teams with their scripts (all versions) and the
 * saved builds their loadouts point at, plus every Workshop item the teams and items use (core `packClosure`:
 * references, transitively, and the active fixes of the teams' characters). Items by kind (Workshop order) then name,
 * teams by name. Unknown ids are skipped. Throws when a chosen team has no script.
 */
export async function createPack(storage: SlotStorage, opts: CreatePackOptions): Promise<OsimPack> {
  const db = storage.db
  const [allItems, allTeams, allScripts, allBuilds] = await Promise.all([
    db.workshop.toArray(),
    db.teams.toArray(),
    db.scripts.toArray(),
    db.builds.toArray(),
  ])
  const teamIds = new Set(opts.teamIds)
  const teams = allTeams.filter((t) => teamIds.has(t.id)).sort(byName)
  const ids = packClosure(opts.workshopIds, teams, allItems)
  const keepHistory = opts.includeHistory !== false
  const workshop = allItems
    .filter((i) => ids.has(i.id))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || byName(a, b))
    .map((i): WorkshopItem => {
      if (keepHistory) return i
      const { history: _h, ...rest } = i
      return rest as WorkshopItem
    })
  const scriptsById = new Map(allScripts.map((s) => [s.id, s]))
  const scripts: Script[] = teams.map((t) => {
    const s = scriptsById.get(t.scriptId)
    if (!s) throw new Error(`Team "${t.name}" has no script`)
    return s
  })
  const buildIds = new Set<string>()
  for (const t of teams) for (const l of Object.values(t.loadouts)) if (l?.kind === 'saved') buildIds.add(l.buildId)
  const builds: Build[] = allBuilds.filter((b) => buildIds.has(b.id)).sort((a, b) => a.createdAt - b.createdAt)
  const note = opts.note?.trim()
  return {
    format: PACK_FORMAT,
    version: PACK_VERSION,
    app: 'optimized-sim',
    createdAt: Date.now(),
    name: opts.name.trim().slice(0, 200) || DEFAULT_PACK_NAME,
    ...(note ? { note } : {}),
    workshop,
    teams,
    scripts,
    builds,
  }
}

/** What a pack import is planned against: the slot's Workshop items, teams, scripts and saved builds. */
export async function packImportState(
  storage: SlotStorage,
): Promise<{ workshop: WorkshopItem[]; teams: Team[]; scripts: Script[]; builds: Build[] }> {
  const db = storage.db
  const [workshop, teams, scripts, builds] = await Promise.all([
    db.workshop.toArray(),
    db.teams.toArray(),
    db.scripts.toArray(),
    db.builds.toArray(),
  ])
  return { workshop, teams, scripts, builds }
}

/**
 * Stores the records a pack import plan produced (@osim/workshop `planPackImport`), in one transaction over the
 * Workshop, teams, scripts and builds. Only adds: a record whose id is already here makes the whole import fail and
 * nothing is written (an import never changes an existing record, even when the slot changed after the plan was
 * made); nothing is deleted, and runs, results, optimizer jobs, energy runs, settings and the inventory are not
 * touched.
 */
export async function writePackImport(storage: SlotStorage, writes: PackImportWrites): Promise<void> {
  const db = storage.db
  await db.transaction('rw', [db.workshop, db.teams, db.scripts, db.builds], async () => {
    if (writes.workshop.length) await db.workshop.bulkAdd(writes.workshop)
    if (writes.teams.length) await db.teams.bulkAdd(writes.teams)
    if (writes.scripts.length) await db.scripts.bulkAdd(writes.scripts)
    if (writes.builds.length) await db.builds.bulkAdd(writes.builds)
  })
}
