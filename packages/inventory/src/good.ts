// GOOD import preview / import / export over GO's database.
//
// The preview runs GO's real import on a sandbox copy of the database and
// compares the result with the current state by id. That way the preview
// matches exactly what the import will do (GO's duplicate/upgrade matching,
// id resolution, default weapons for new characters).
import { SandboxStorage } from '@genshin-optimizer/common/database'
import { type ArtifactSlotKey, allGenderKeys, type GenderKey, type LocationCharacterKey } from '@genshin-optimizer/gi/consts'
import {
  ArtCharDatabase,
  type ICachedArtifact,
  type ICachedCharacter,
  type ICachedWeapon,
  type ImportResult,
} from '@genshin-optimizer/gi/db'
import { type IGOOD, validateGOODImport } from '@genshin-optimizer/gi/good'
import { artifactSetName, artifactSlotName, characterName, weaponName } from './display'
import { formatStat, statName } from './stats'

const GO_SOURCE = 'Genshin Optimizer'
/** `source` of our own GOOD exports. Treated like GO's (ids are kept on import). */
export const OSIM_GOOD_SOURCE = 'optimized-sim'

export type GoodItemKind = 'character' | 'weapon' | 'artifact'

export interface ApplyGoodOptions {
  /** keep the current lock state of items that exist already */
  keepLocks?: boolean
  /** keep the current owner (equipped by) of items that exist already */
  keepLocations?: boolean
  /** delete characters/weapons/artifacts that are not in the file (irreversible) */
  deleteMissing?: boolean
}
/** The preview takes the same options as the import. */
export type GoodDiffOptions = ApplyGoodOptions

export interface FieldChange {
  /** e.g. "level", "substat 2", "location", "talent.burst" */
  field: string
  from: string | number | boolean
  to: string | number | boolean
  /** "Level 16 → 20", "CRIT Rate 3.5% → 7.0%", "Equipped by Raiden Shogun → (not equipped)" */
  text: string
}
export interface ItemChange {
  kind: GoodItemKind
  /** GO id (artifacts/weapons) or character key */
  id: string
  /** "Emblem of Severed Fate · Sands", "Engulfing Lightning", "Raiden Shogun" */
  name: string
  changes: FieldChange[]
}
export interface KindCounts {
  /** items in the file */
  inFile: number
  new: number
  changed: number
  unchanged: number
  /** in the inventory but not in the file (deleted only with deleteMissing) */
  missing: number
  /** rejected by GO's validation */
  invalid: number
}
export interface GoodDiff {
  ok: true
  source: string
  version: number
  /** the file is a full GO database export (teams/builds/… are ignored) */
  isGoDatabase: boolean
  /** problems reported by GO's GOOD schema (items failing it are counted as invalid) */
  schemaIssues: { path: string; message: string }[]
  counts: Record<GoodItemKind, KindCounts>
  /** per changed item, what changed */
  changes: ItemChange[]
  /** ids/keys of new and missing items, per kind */
  newIds: Record<GoodItemKind, string[]>
  missingIds: Record<GoodItemKind, string[]>
}
export type GoodDiffResult = GoodDiff | { ok: false; errors: string[] }

export interface ApplyGoodResult {
  ok: boolean
  errors: string[]
  counts: Record<GoodItemKind, KindCounts>
}

// ---------- file handling ----------

type InventoryGood = IGOOD & { dbVersion?: number; dbMeta?: { gender: GenderKey }; [k: string]: unknown }

interface ExtractedGood {
  good: InventoryGood
  source: string
  version: number
  isGoDatabase: boolean
  schemaIssues: { path: string; message: string }[]
}

const goDatabaseKeys = ['teams', 'teamchars', 'builds', 'buildTcs', 'optConfigs', 'charMetas', 'dbMeta', 'pandoTeams']

/** Takes characters/weapons/artifacts out of a GOOD file (or full GO export). */
function extractGood(raw: unknown): ExtractedGood | { errors: string[] } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { errors: ['Not a JSON object'] }
  const obj = raw as Record<string, unknown>
  if (obj['format'] !== 'GOOD') return { errors: ['Not a GOOD file (format is not "GOOD")'] }
  const version = obj['version']
  if (version !== 1 && version !== 2 && version !== 3) return { errors: [`Unsupported GOOD version ${String(version)}`] }
  const source = typeof obj['source'] === 'string' ? obj['source'] : 'Unknown'
  for (const k of ['characters', 'weapons', 'artifacts'])
    if (obj[k] !== undefined && !Array.isArray(obj[k])) return { errors: [`"${k}" is not a list`] }

  // GO's GOOD schema (informational: GO's import itself is lenient and
  // validates item by item; its per-item rejections are counted as invalid).
  const validation = validateGOODImport(raw)
  const schemaIssues = validation.success ? [] : validation.errors.slice(0, 50)

  // Structured clone: GO's import mutates the object it is given.
  const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v))
  const good: InventoryGood = {
    format: 'GOOD',
    version,
    // Our own exports carry GO ids; GO keeps ids only for its own source.
    source: source === OSIM_GOOD_SOURCE ? GO_SOURCE : source,
  }
  if (typeof obj['dbVersion'] === 'number') good.dbVersion = obj['dbVersion']
  const chars = clone(obj['characters']) as IGOOD['characters']
  const weapons = clone(obj['weapons']) as IGOOD['weapons']
  const arts = clone(obj['artifacts']) as IGOOD['artifacts']
  if (chars) good.characters = chars
  if (weapons) good.weapons = weapons
  if (arts) good.artifacts = arts
  const gender = (obj['dbMeta'] as { gender?: unknown } | undefined)?.gender
  if (typeof gender === 'string' && (allGenderKeys as readonly string[]).includes(gender))
    good.dbMeta = { gender: gender as GenderKey }
  return {
    good,
    source,
    version,
    isGoDatabase: goDatabaseKeys.some((k) => k in obj),
    schemaIssues,
  }
}

// ---------- snapshots and comparison ----------

interface Snapshot {
  chars: ReadonlyMap<string, ICachedCharacter>
  weapons: ReadonlyMap<string, ICachedWeapon>
  arts: ReadonlyMap<string, ICachedArtifact>
}
function snapshot(db: ArtCharDatabase): Snapshot {
  return {
    chars: new Map(db.chars.entries),
    weapons: new Map(db.weapons.entries),
    arts: new Map(db.arts.entries),
  }
}

function locName(loc: LocationCharacterKey | ''): string {
  return loc ? characterName(loc) : '(not equipped)'
}
function change(field: string, label: string, from: string | number | boolean, to: string | number | boolean, show = (v: typeof from) => String(v)): FieldChange {
  return { field, from, to, text: `${label} ${show(from)} → ${show(to)}` }
}

function charChanges(a: ICachedCharacter, b: ICachedCharacter): FieldChange[] {
  const out: FieldChange[] = []
  if (a.level !== b.level) out.push(change('level', 'Level', a.level, b.level))
  if (a.ascension !== b.ascension) out.push(change('ascension', 'Ascension', a.ascension, b.ascension))
  if (a.constellation !== b.constellation) out.push(change('constellation', 'Constellation', a.constellation, b.constellation, (v) => `C${v}`))
  for (const t of ['auto', 'skill', 'burst'] as const)
    if (a.talent[t] !== b.talent[t])
      out.push(change(`talent.${t}`, { auto: 'Normal Attack', skill: 'Elemental Skill', burst: 'Elemental Burst' }[t], a.talent[t], b.talent[t]))
  return out
}

function weaponChanges(a: ICachedWeapon, b: ICachedWeapon): FieldChange[] {
  const out: FieldChange[] = []
  if (a.level !== b.level) out.push(change('level', 'Level', a.level, b.level))
  if (a.ascension !== b.ascension) out.push(change('ascension', 'Ascension', a.ascension, b.ascension))
  if (a.refinement !== b.refinement) out.push(change('refinement', 'Refinement', a.refinement, b.refinement, (v) => `R${v}`))
  if (a.location !== b.location) out.push(change('location', 'Equipped by', a.location, b.location, (v) => locName(v as LocationCharacterKey | '')))
  if (a.lock !== b.lock) out.push(change('lock', 'Lock', a.lock, b.lock, (v) => (v ? 'locked' : 'unlocked')))
  return out
}

function subText(s: { key: string; value: number } | undefined): string {
  return s?.key ? `${statName(s.key)} ${formatStat(s.key, s.value)}` : '(none)'
}
function artChanges(a: ICachedArtifact, b: ICachedArtifact): FieldChange[] {
  const out: FieldChange[] = []
  if (a.level !== b.level) out.push(change('level', 'Level', a.level, b.level, (v) => `+${v}`))
  if (a.mainStatKey !== b.mainStatKey) out.push(change('mainStat', 'Main stat', a.mainStatKey, b.mainStatKey, (v) => statName(String(v))))
  for (let i = 0; i < 4; i++) {
    const sa = a.substats[i]
    const sb = b.substats[i]
    if ((sa?.key ?? '') === (sb?.key ?? '') && (sa?.value ?? 0) === (sb?.value ?? 0)) continue
    const from = subText(sa)
    const to = subText(sb)
    out.push({ field: `substat ${i + 1}`, from, to, text: `Substat ${i + 1}: ${from} → ${to}` })
  }
  const ua = a.unactivatedSubstats?.find((s) => s.key)
  const ub = b.unactivatedSubstats?.find((s) => s.key)
  if ((ua?.key ?? '') !== (ub?.key ?? '') || (ua?.value ?? 0) !== (ub?.value ?? 0))
    out.push({ field: 'unactivated', from: subText(ua), to: subText(ub), text: `Inactive substat: ${subText(ua)} → ${subText(ub)}` })
  if (a.location !== b.location) out.push(change('location', 'Equipped by', a.location, b.location, (v) => locName(v as LocationCharacterKey | '')))
  if (a.lock !== b.lock) out.push(change('lock', 'Lock', a.lock, b.lock, (v) => (v ? 'locked' : 'unlocked')))
  return out
}

function artName(a: ICachedArtifact): string {
  return `${artifactSetName(a.setKey)} · ${artifactSlotName(a.slotKey as ArtifactSlotKey, true)}`
}

function emptyCounts(): KindCounts {
  return { inFile: 0, new: 0, changed: 0, unchanged: 0, missing: 0, invalid: 0 }
}

interface Comparison {
  counts: Record<GoodItemKind, KindCounts>
  changes: ItemChange[]
  newIds: Record<GoodItemKind, string[]>
  missingIds: Record<GoodItemKind, string[]>
}

/**
 * Compares two snapshots by id. Items whose identity changed count as
 * missing + new. `forcedMissing` ids count as missing even if still present
 * (items not in the file that an import without deletion keeps).
 */
function compare(before: Snapshot, after: Snapshot, forcedMissing?: Record<GoodItemKind, string[]>): Comparison {
  const counts = { character: emptyCounts(), weapon: emptyCounts(), artifact: emptyCounts() }
  const newIds: Record<GoodItemKind, string[]> = { character: [], weapon: [], artifact: [] }
  const missingIds: Record<GoodItemKind, string[]> = { character: [], weapon: [], artifact: [] }
  const changes: ItemChange[] = []

  function run<T>(
    kind: GoodItemKind,
    a: ReadonlyMap<string, T>,
    b: ReadonlyMap<string, T>,
    same: (x: T, y: T) => boolean,
    diff: (x: T, y: T) => FieldChange[],
    name: (x: T) => string
  ) {
    const c = counts[kind]
    const forced = new Set(forcedMissing?.[kind] ?? [])
    for (const [id, y] of b) {
      if (forced.has(id)) continue
      const x = a.get(id)
      if (!x || !same(x, y)) {
        c.new++
        newIds[kind].push(id)
        continue
      }
      const fields = diff(x, y)
      if (fields.length) {
        c.changed++
        changes.push({ kind, id, name: name(y), changes: fields })
      } else c.unchanged++
    }
    for (const [id, x] of a) {
      const y = b.get(id)
      if (forced.has(id) || !y || !same(x, y)) {
        c.missing++
        missingIds[kind].push(id)
      }
    }
  }
  run('character', before.chars, after.chars, () => true, charChanges, (c) => characterName(c.key))
  run('weapon', before.weapons, after.weapons, (x, y) => x.key === y.key, weaponChanges, (w) => weaponName(w.key))
  run(
    'artifact',
    before.arts,
    after.arts,
    (x, y) => x.setKey === y.setKey && x.slotKey === y.slotKey && x.rarity === y.rarity,
    artChanges,
    artName
  )
  return { counts, changes, newIds, missingIds }
}

// ---------- import ----------

/**
 * GO's import plus our options. keepLocks / keepLocations restore the state
 * of items that existed before (matched by id) after GO's import.
 */
function importInto(db: ArtCharDatabase, ex: ExtractedGood, opts: ApplyGoodOptions): ImportResult {
  const before = opts.keepLocks || opts.keepLocations ? snapshot(db) : undefined
  const keep = !opts.deleteMissing
  const result = db.importGOOD(ex.good as Parameters<ArtCharDatabase['importGOOD']>[0], keep, keep, false)
  if (!before) return result

  if (opts.keepLocations) {
    // Restoring one item swaps out the current holder of that slot; since
    // the old locations were consistent, processed items stay in place.
    for (const [id, old] of before.weapons) {
      const cur = db.weapons.get(id)
      // GO never unequips a weapon directly; an emptied character gets its
      // weapon back when the old weapon is restored.
      if (cur && cur.key === old.key && old.location && cur.location !== old.location) db.weapons.set(id, { location: old.location })
    }
    for (const [id, old] of before.arts) {
      const cur = db.arts.get(id)
      if (cur && cur.setKey === old.setKey && cur.slotKey === old.slotKey && cur.location !== old.location)
        db.arts.set(id, { location: old.location })
    }
  }
  if (opts.keepLocks) {
    for (const [id, old] of before.weapons) {
      const cur = db.weapons.get(id)
      if (cur && cur.key === old.key && cur.lock !== old.lock) db.weapons.set(id, { lock: old.lock })
    }
    for (const [id, old] of before.arts) {
      const cur = db.arts.get(id)
      if (cur && cur.setKey === old.setKey && cur.slotKey === old.slotKey && cur.lock !== old.lock) db.arts.set(id, { lock: old.lock })
    }
  }
  return result
}

function addFileCounts(counts: Record<GoodItemKind, KindCounts>, ex: ExtractedGood, result: ImportResult): void {
  counts.character.inFile = ex.good.characters?.length ?? 0
  counts.weapon.inFile = ex.good.weapons?.length ?? 0
  counts.artifact.inFile = ex.good.artifacts?.length ?? 0
  // items GO's per-item validation rejected (skipped by the import)
  counts.character.invalid = result.characters.invalid.length
  counts.weapon.invalid = result.weapons.invalid.length
  counts.artifact.invalid = result.artifacts.invalid.length
}

/** Copy of `db` on in-memory storage (for previews). */
export function sandboxCopy(db: ArtCharDatabase): ArtCharDatabase {
  const storage = new SandboxStorage(Object.fromEntries(db.storage.entries))
  return new ArtCharDatabase(db.dbIndex, storage)
}

/**
 * What importing `raw` would do: counts of new / changed / unchanged /
 * missing items per kind and a list of changes. Nothing is modified.
 */
export function diffGood(db: ArtCharDatabase, raw: unknown, opts: GoodDiffOptions = {}): GoodDiffResult {
  const ex = extractGood(raw)
  if ('errors' in ex) return { ok: false, errors: ex.errors }
  const sim = sandboxCopy(db)
  const before = snapshot(sim)
  let forcedMissing: Record<GoodItemKind, string[]> | undefined
  if (!opts.deleteMissing) {
    // Which items are not in the file: what an import with deletion removes.
    const probe = sandboxCopy(db)
    importInto(probe, { ...ex, good: structuredClone(ex.good) }, { ...opts, deleteMissing: true })
    forcedMissing = compare(before, snapshot(probe)).missingIds
  }
  const result = importInto(sim, ex, opts)
  const cmp = compare(before, snapshot(sim), forcedMissing)
  addFileCounts(cmp.counts, ex, result)
  return {
    ok: true,
    source: ex.source,
    version: ex.version,
    isGoDatabase: ex.isGoDatabase,
    schemaIssues: ex.schemaIssues,
    ...cmp,
  }
}

/** Imports `raw` into `db` (GO's import + options). */
export function applyGood(db: ArtCharDatabase, raw: unknown, opts: ApplyGoodOptions = {}): ApplyGoodResult {
  const ex = extractGood(raw)
  if ('errors' in ex) return { ok: false, errors: ex.errors, counts: { character: emptyCounts(), weapon: emptyCounts(), artifact: emptyCounts() } }
  const before = snapshot(db)
  const result = importInto(db, ex, opts)
  const cmp = compare(before, snapshot(db))
  addFileCounts(cmp.counts, ex, result)
  return { ok: true, errors: [], counts: cmp.counts }
}

export interface ExportedGood {
  format: 'GOOD'
  version: 3
  source: string
  /** GO database version of the data (GO skips its migrations up to here on import) */
  dbVersion: number
  characters: Record<string, unknown>[]
  weapons: Record<string, unknown>[]
  artifacts: Record<string, unknown>[]
}

/** GOOD v3, inventory only. Weapons and artifacts keep their GO `id`. */
export function exportGood(db: ArtCharDatabase): ExportedGood {
  const full = db.exportGOOD() as unknown as Record<string, unknown>
  const list = (k: string) => (Array.isArray(full[k]) ? (full[k] as Record<string, unknown>[]) : [])
  return {
    format: 'GOOD',
    version: 3,
    source: OSIM_GOOD_SOURCE,
    dbVersion: typeof full['dbVersion'] === 'number' ? full['dbVersion'] : db.storage.getDBVersion(),
    characters: list('characters'),
    weapons: list('weapons'),
    artifacts: list('artifacts'),
  }
}
