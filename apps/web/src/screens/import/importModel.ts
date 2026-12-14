// Import screen logic: reading the chosen file, describing new / missing items, shaping the
// change table (grouped rows) and working out which teams go out of date. No React.
import { sandboxCopy } from '@osim/inventory'
import type { MemberKey, Team } from '@osim/core'
import {
  type ArtifactSlotKey,
  artifactSetName,
  artifactSlotName,
  type CharacterKey,
  characterName,
  type GoodDiff,
  type GoodDiffOptions,
  type GoodItemKind,
  type ICachedArtifact,
  type ICachedCharacter,
  type ICachedWeapon,
  type Inventory,
  type ItemChange,
  type LocationCharacterKey,
  OSIM_GOOD_SOURCE,
  statName,
  weaponName,
} from '@osim/inventory'

// ---------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------

export type ParsedFile =
  | { kind: 'good'; fileName: string; size: number; readAt: number; raw: Record<string, unknown> }
  | { kind: 'backup'; fileName: string }
  | { kind: 'pack'; fileName: string }
  | { kind: 'error'; fileName: string; message: string }

/** Largest file we read (a full GO database export is a few MB). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024

/** Parses an (untrusted) file's text. Only decides what kind of file it is; GO validates the content. */
export function parseImportText(text: string, fileName: string, readAt = Date.now()): ParsedFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { kind: 'error', fileName, message: 'The file is not valid JSON.' }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { kind: 'error', fileName, message: 'The file is not a JSON object.' }
  const format = (raw as { format?: unknown }).format
  if (format === 'osim-backup') return { kind: 'backup', fileName }
  if (format === 'osim-pack') return { kind: 'pack', fileName }
  if (format !== 'GOOD')
    return {
      kind: 'error',
      fileName,
      message: 'This is not a GOOD file. Export "GOOD" (or the full database) from Genshin Optimizer or a scanner app.',
    }
  return { kind: 'good', fileName, size: text.length, readAt, raw: raw as Record<string, unknown> }
}

/** "GOOD v3 · exported by Genshin Optimizer" */
export function describeSource(diff: Pick<GoodDiff, 'version' | 'source' | 'isGoDatabase'>): string {
  const src = diff.source === OSIM_GOOD_SOURCE ? 'optimized-sim' : diff.source
  const what = diff.isGoDatabase ? 'full GO database' : `GOOD v${diff.version}`
  return `${what} · exported by ${src || 'an unknown app'}`
}

// ---------------------------------------------------------------------------
// New and missing items
// ---------------------------------------------------------------------------

export interface NewItems {
  characters: Pick<ICachedCharacter, 'key' | 'level' | 'constellation'>[]
  weapons: Pick<ICachedWeapon, 'id' | 'key' | 'level' | 'refinement' | 'location'>[]
  artifacts: Pick<ICachedArtifact, 'id' | 'setKey' | 'slotKey' | 'rarity' | 'level' | 'mainStatKey' | 'location'>[]
}

/**
 * The new items as they will be after the import. Runs GO's import once more on a sandbox copy
 * (same input → same ids as the preview); items it cannot find are left out.
 */
export function describeNewItems(inv: Inventory, raw: Record<string, unknown>, diff: GoodDiff, opts: GoodDiffOptions): NewItems {
  const out: NewItems = { characters: [], weapons: [], artifacts: [] }
  const total = diff.newIds.character.length + diff.newIds.weapon.length + diff.newIds.artifact.length
  if (total === 0) return out
  const db = sandboxCopy(inv.db)
  const good = structuredClone(raw) as Record<string, unknown>
  // Same source handling as the inventory's import (our exports keep GO ids).
  if (good['source'] === OSIM_GOOD_SOURCE) good['source'] = 'Genshin Optimizer'
  const keep = !opts.deleteMissing
  try {
    db.importGOOD(good as Parameters<typeof db.importGOOD>[0], keep, keep, false)
  } catch {
    return out
  }
  for (const key of diff.newIds.character) {
    const c = db.chars.get(key as CharacterKey)
    if (c) out.characters.push(c)
  }
  for (const id of diff.newIds.weapon) {
    const w = db.weapons.get(id)
    if (w) out.weapons.push(w)
  }
  for (const id of diff.newIds.artifact) {
    const a = db.arts.get(id)
    if (a) out.artifacts.push(a)
  }
  return out
}

export interface MissingItems {
  characters: Pick<ICachedCharacter, 'key'>[]
  weapons: Pick<ICachedWeapon, 'id' | 'key' | 'lock' | 'location'>[]
  artifacts: Pick<ICachedArtifact, 'id' | 'setKey' | 'slotKey' | 'rarity' | 'lock' | 'location'>[]
}

export function describeMissing(inv: Inventory, diff: GoodDiff): MissingItems {
  return {
    characters: diff.missingIds.character.map((k) => inv.character(k as CharacterKey)).filter((c): c is ICachedCharacter => !!c),
    weapons: diff.missingIds.weapon.map((id) => inv.weapon(id)).filter((w): w is ICachedWeapon => !!w),
    artifacts: diff.missingIds.artifact.map((id) => inv.artifact(id)).filter((a): a is ICachedArtifact => !!a),
  }
}

// ---------------------------------------------------------------------------
// Change table
// ---------------------------------------------------------------------------

export type ChangeKind = 'new' | 'changed' | 'missing'

export interface ChangeLine {
  item: string
  detail: string
}
export interface ChangeRow extends ChangeLine {
  id: string
  change: ChangeKind
  kind: GoodItemKind
  /** grouped rows: the items inside */
  children?: ChangeLine[]
}

const KIND_WORD: Record<GoodItemKind, [string, string]> = {
  character: ['character', 'characters'],
  weapon: ['weapon', 'weapons'],
  artifact: ['artifact', 'artifacts'],
}
function count(n: number, kind: GoodItemKind): string {
  return `${new Intl.NumberFormat('en').format(n)} ${KIND_WORD[kind][n === 1 ? 0 : 1]}`
}

function joinNames(names: string[], max = 3): string {
  if (names.length <= max) return names.join(', ')
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`
}

/**
 * Shows up to `max` lines one by one; beyond that the first `max - 1` stay and the rest
 * become one grouped row ("4 more characters") whose children list them.
 */
function grouped(
  lines: (ChangeLine & { id: string })[],
  change: ChangeKind,
  kind: GoodItemKind,
  max: number,
  groupDetail: (rest: ChangeLine[]) => string,
): ChangeRow[] {
  if (lines.length <= max) return lines.map((l) => ({ ...l, change, kind }))
  const head = lines.slice(0, max - 1).map((l) => ({ ...l, change, kind }))
  const rest = lines.slice(max - 1)
  return [
    ...head,
    {
      id: `${change}-${kind}-group`,
      change,
      kind,
      item: `${head.length ? `${rest.length} more` : rest.length} ${KIND_WORD[kind][rest.length === 1 ? 0 : 1]}`,
      detail: groupDetail(rest),
      children: rest.map(({ item, detail }) => ({ item, detail })),
    },
  ]
}

function changeLine(c: ItemChange, inv?: Inventory): ChangeLine & { id: string } {
  let item = c.name
  if (c.kind === 'artifact' && inv) {
    const a = inv.artifact(c.id)
    if (a?.location) item = `${characterName(a.location)} · ${artifactSlotName(a.slotKey as ArtifactSlotKey, true)}`
  }
  if (c.kind === 'weapon' && inv) {
    const w = inv.weapon(c.id)
    if (w?.location) item = `${characterName(w.location)} · ${c.name}`
  }
  return { id: `${c.kind}-${c.id}`, item, detail: c.changes.map((f) => f.text).join(' · ') }
}

function artLine(a: NewItems['artifacts'][number]): ChangeLine & { id: string } {
  return {
    id: `artifact-${a.id}`,
    item: `${artifactSetName(a.setKey)} · ${artifactSlotName(a.slotKey, true)}`,
    detail: `${a.rarity}★ +${a.level} · ${statName(a.mainStatKey)}${a.location ? ` · on ${characterName(a.location)}` : ''}`,
  }
}

function rarityBreakdown(arts: readonly { rarity: number }[]): string {
  const words: Record<number, string> = { 5: 'five-star', 4: 'four-star', 3: 'three-star' }
  const m = new Map<number, number>()
  for (const a of arts) m.set(a.rarity, (m.get(a.rarity) ?? 0) + 1)
  return [...m.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([r, n]) => `${n} ${words[r] ?? `${r}★`}`)
    .join(', ')
}

function equippedNote(items: readonly { location: string }[], newChars: ReadonlySet<string>): string {
  const eq = items.filter((i) => i.location)
  if (eq.length === 0) return 'none equipped'
  const onNew = eq.filter((i) => newChars.has(i.location)).length
  if (onNew === eq.length) return `${eq.length} equipped on the new characters`
  return `${eq.length} equipped`
}

export interface ChangeTableInput {
  diff: Pick<GoodDiff, 'changes' | 'counts'>
  newItems: NewItems
  missing: MissingItems
  deleteMissing: boolean
  /** current inventory, for "who wears it" on changed items */
  inventory?: Inventory | undefined
}

/** Rows of the change table, in display order. */
export function buildChangeRows({ diff, newItems, missing, deleteMissing, inventory }: ChangeTableInput): ChangeRow[] {
  const rows: ChangeRow[] = []
  const newCharLocs = new Set<string>(newItems.characters.map((c) => (c.key.startsWith('Traveler') ? 'Traveler' : c.key)))

  // New characters
  const nc = newItems.characters.map((c) => ({
    id: `character-${c.key}`,
    item: characterName(c.key),
    detail: `Character · Lv ${c.level} · C${c.constellation}`,
  }))
  rows.push(...grouped(nc, 'new', 'character', 3, (rest) => rest.map((r) => r.item).join(', ')))

  // Changed items
  for (const kind of ['character', 'weapon', 'artifact'] as const) {
    const lines = diff.changes.filter((c) => c.kind === kind).map((c) => changeLine(c, inventory))
    rows.push(...grouped(lines, 'changed', kind, kind === 'character' ? 4 : 3, (rest) => joinNames(rest.map((r) => r.item))))
  }

  // New artifacts: one grouped row (they are usually many)
  const na = newItems.artifacts
  if (na.length === 1 && na[0]) rows.push({ ...artLine(na[0]), change: 'new', kind: 'artifact' })
  else if (na.length > 1)
    rows.push({
      id: 'new-artifact-group',
      change: 'new',
      kind: 'artifact',
      item: count(na.length, 'artifact'),
      detail: `${rarityBreakdown(na)} · ${equippedNote(na, newCharLocs)}`,
      children: na.map((a) => {
        const { item, detail } = artLine(a)
        return { item, detail }
      }),
    })
  const nwCount = diff.counts.weapon.new
  const nw = newItems.weapons.map((w) => ({
    id: `weapon-${w.id}`,
    item: weaponName(w.key),
    detail: `Weapon · Lv ${w.level} · R${w.refinement}${w.location ? ` · on ${characterName(w.location)}` : ''}`,
  }))
  if (nw.length <= 2) rows.push(...nw.map((l) => ({ ...l, change: 'new' as const, kind: 'weapon' as const })))
  else
    rows.push({
      id: 'new-weapon-group',
      change: 'new',
      kind: 'weapon',
      item: count(nwCount || nw.length, 'weapon'),
      detail: joinNames(nw.map((w) => `${w.item} ${w.detail.split(' · ')[2] ?? ''}`.trim())),
      children: nw.map(({ item, detail }) => ({ item, detail })),
    })

  // Missing (not in file)
  const fate = deleteMissing ? 'deleted on import' : 'kept unless deletion is on'
  if (missing.characters.length)
    rows.push({
      id: 'missing-character-group',
      change: 'missing',
      kind: 'character',
      item: count(missing.characters.length, 'character'),
      detail: `${joinNames(missing.characters.map((c) => characterName(c.key)))} · ${fate}`,
      children: missing.characters.map((c) => ({ item: characterName(c.key), detail: 'Character not in file' })),
    })
  for (const kind of ['weapon', 'artifact'] as const) {
    const items: { lock: boolean; location: string; label: string; detail: string }[] =
      kind === 'weapon'
        ? missing.weapons.map((w) => ({ lock: w.lock, location: w.location, label: weaponName(w.key), detail: w.location ? `on ${characterName(w.location as LocationCharacterKey)}` : 'unequipped' }))
        : missing.artifacts.map((a) => ({
            lock: a.lock,
            location: a.location,
            label: `${artifactSetName(a.setKey)} · ${artifactSlotName(a.slotKey, true)}`,
            detail: `${a.rarity}★${a.location ? ` · on ${characterName(a.location)}` : ''}${a.lock ? ' · locked' : ''}`,
          }))
    if (!items.length) continue
    const locked = items.filter((i) => i.lock).length
    const equipped = items.filter((i) => i.location).length
    rows.push({
      id: `missing-${kind}-group`,
      change: 'missing',
      kind,
      item: count(items.length, kind),
      detail: `${count(items.length, kind)} not in file · ${locked ? `${locked} locked` : 'none locked'}, ${equipped ? `${equipped} equipped` : 'none equipped'} · ${fate}`,
      children: items.map((i) => ({ item: i.label, detail: i.detail })),
    })
  }
  return rows
}

// ---------------------------------------------------------------------------
// Impact on teams
// ---------------------------------------------------------------------------

/**
 * Characters whose stats change with the import: changed characters, owners (before and after)
 * of changed weapons/artifacts, owners of new items and — when deleting — owners of missing items.
 * Returned as character keys (travelers resolved by `resolve`).
 */
export function affectedCharacters(args: {
  changes: readonly ItemChange[]
  newLocations: readonly string[]
  missingLocations: readonly string[]
  deleteMissing: boolean
  currentLocation: (kind: GoodItemKind, id: string) => string
  resolve: (location: LocationCharacterKey) => string
}): Set<string> {
  const out = new Set<string>()
  const add = (loc: string) => {
    if (loc) out.add(args.resolve(loc as LocationCharacterKey))
  }
  for (const c of args.changes) {
    if (c.kind === 'character') {
      out.add(c.id)
      continue
    }
    add(args.currentLocation(c.kind, c.id))
    for (const f of c.changes) if (f.field === 'location') add(String(f.to))
  }
  for (const loc of args.newLocations) add(loc)
  if (args.deleteMissing) for (const loc of args.missingLocations) add(loc)
  return out
}

/** Teams with at least one affected member. */
export function impactedTeams(teams: readonly Team[], affected: ReadonlySet<string>): Team[] {
  return teams.filter((t) => t.members.some((m: MemberKey) => affected.has(m)))
}

/** Text of the primary button: "Import 52 artifacts and 6 changes". */
export function importButtonText(counts: GoodDiff['counts']): { label: string; also: string | null } {
  const changes = counts.character.changed + counts.weapon.changed + counts.artifact.changed
  const newArts = counts.artifact.new
  const parts: string[] = []
  if (newArts) parts.push(count(newArts, 'artifact'))
  if (changes) parts.push(`${changes} ${changes === 1 ? 'change' : 'changes'}`)
  const also: string[] = []
  if (counts.character.new) also.push(count(counts.character.new, 'character'))
  if (counts.weapon.new) also.push(count(counts.weapon.new, 'weapon'))
  if (!parts.length && also.length) return { label: `Import ${also.join(' and ')}`, also: null }
  if (!parts.length) return { label: 'Import', also: null }
  return { label: `Import ${parts.join(' and ')}`, also: also.length ? `Also adds ${also.join(' and ')}` : null }
}
