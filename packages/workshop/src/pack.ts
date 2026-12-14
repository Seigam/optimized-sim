// Importing a pack (`.osim-pack.json`, core OsimPack) only ever ADDS records: nothing that is here is changed, replaced
// or deleted. What clashes with an existing record comes in as a copy under a new id (references inside the imported
// records rewired to it), and items with a global effect (character fixes, set / weapon stand-ins) arrive switched off
// so nothing the user has behaves differently until they switch them on.
// Pure planning (review rows + the records to write); @osim/storage `writePackImport` stores the writes.
// The reference helpers (packReferences, itemReferences, packClosure, remapWorkshopIds, remapTeamWorkshopIds) live in
// @osim/core so that @osim/storage's createPack can use them too (storage cannot import this package).
import type { ArtifactSetKey, WeaponKey } from '@genshin-optimizer/gi/consts'
import {
  type Build,
  itemReferences,
  type MemberKey,
  mapItemReferences,
  type OsimPack,
  type PackImportWrites,
  packReferences,
  remapTeamWorkshopIds,
  remapWorkshopIds,
  type Script,
  type Team,
  type WorkshopItem,
  type WorkshopKind,
  type WorkshopRevision,
  workshopIdPrefix,
} from '@osim/core'
import { artifactSetName, type CharacterKey, characterName, weaponName } from '@osim/inventory'
import { activeCorrection } from './corrections'

export { itemReferences, packClosure, packReferences, remapTeamWorkshopIds, remapWorkshopIds } from '@osim/core'

/**
 * new: added (under its own id) · same: already here, nothing written (its own id, or a copy an earlier import added) ·
 * copy: something here has its id (another version, another kind, or it uses items that come in as copies), so it is
 * added under a new id · kept: a different build with this id is here and stays
 */
export type PackChange = 'new' | 'same' | 'copy' | 'kept'

/** 'all': Workshop items, teams (with scripts) and builds (Settings) · 'workshop': only the Workshop items (Workshop) */
export type PackImportScope = 'all' | 'workshop'

interface PackRowBase {
  change: PackChange
  /** what happens (informational) */
  notes: string[]
  /** what will not work after the import */
  warnings: string[]
}
export interface PackItemRow extends PackRowBase {
  /** the item as it is in the pack */
  item: WorkshopItem
  /** the record that is written (new / copy) */
  written?: WorkshopItem
  /** written switched off although the pack has it active (a global effect: fix, set / weapon stand-in) */
  switchedOff: boolean
}
export interface PackTeamRow extends PackRowBase {
  /** the team and its script as they are in the pack */
  team: Team
  script: Script
  /** the team that is written (new; copy: new ids and name), Workshop references rewired */
  written?: Team
}
export interface PackBuildRow extends PackRowBase {
  build: Build
}

export interface PackImportSummary {
  new: number
  copied: number
  same: number
  kept: number
  warnings: number
  /** Workshop items written switched off */
  switchedOff: number
  /** teams in the pack that this import leaves out (scope 'workshop': all of them) */
  skippedTeams: number
  /** records written (Workshop items + teams + scripts + builds); 0 = nothing to import */
  records: number
}

export interface PackImportPlan {
  scope: PackImportScope
  workshop: PackItemRow[]
  teams: PackTeamRow[]
  builds: PackBuildRow[]
  /** teams in the pack that are not imported (scope 'workshop': all of them; import them in Settings) */
  skippedTeams: number
  writes: PackImportWrites
  summary: PackImportSummary
}

/** The slot a pack is imported into. */
export interface PackImportState {
  workshop: readonly WorkshopItem[]
  teams: readonly Team[]
  scripts: readonly Script[]
  builds: readonly Build[]
  /** GO keys of the inventory's characters */
  inventoryCharacters: ReadonlySet<string>
  /** ids of the inventory's weapons and artifacts (optional: saved builds are checked against them) */
  inventoryItemIds?: ReadonlySet<string> | undefined
}

export interface PackPlanOptions {
  now: number
  /** core `newId` (copies get `team_…` / `script_…` / Workshop-kind ids, core `workshopIdPrefix`) */
  newId: (prefix: string) => string
  /** default 'all' */
  scope?: PackImportScope | undefined
}

/** Suffix of a Workshop item that comes in as a copy. */
export const IMPORTED_SUFFIX = ' (imported)'
/** Suffix of a team that comes in as a copy. */
export const TEAM_COPY_SUFFIX = ' (from pack)'

const KIND_WORD: Record<WorkshopKind, string> = {
  character: 'custom character',
  correction: 'character fix',
  artifactSet: 'artifact set',
  weapon: 'weapon',
  buff: 'buff',
  enemy: 'enemy',
  target: 'target formula',
}
const withArticle = (word: string) => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`

/** A deep copy with object keys sorted (and `undefined` values dropped): key order does not matter for equality. */
function canonical(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(canonical)
  if (typeof x !== 'object' || x === null) return x
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(x).sort()) {
    const v = (x as Record<string, unknown>)[k]
    if (v !== undefined) out[k] = canonical(v)
  }
  return out
}
const sameJson = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

/** Not content: the record's identity and bookkeeping, and `status` (the user's on / off choice; see the rules). */
const ITEM_META = ['id', 'version', 'createdAt', 'updatedAt', 'history', 'status'] as const

/** An item's content as a key (key order ignored): without id, version, timestamps, history, status (and the name). */
function contentKey(item: WorkshopItem, ignoreName: boolean): string {
  const c = canonical(item) as Record<string, unknown>
  for (const k of ITEM_META) delete c[k]
  if (ignoreName) delete c['name']
  return JSON.stringify(c)
}

/** The item's content with every reference masked, and its references in order (core `mapItemReferences`). */
function refShape(item: WorkshopItem, ignoreName: boolean): { content: string; refs: string[] } {
  const refs: string[] = []
  const masked = mapItemReferences(item, (ref) => {
    refs.push(ref)
    return ''
  })
  return { content: contentKey(masked, ignoreName), refs }
}

/**
 * Same team and script versions, ignoring the team's `updatedAt` and the script's id (an import may have given the
 * script a new id because its own was taken).
 */
function sameTeam(a: Team, aScript: Script | undefined, b: Team, bScript: Script): boolean {
  const { updatedAt: _a, scriptId: _as, ...ra } = a
  const { updatedAt: _b, scriptId: _bs, ...rb } = b
  return aScript !== undefined && sameJson(ra, rb) && sameJson(aScript.versions, bScript.versions)
}

/** `a` is a copy of `b` made by an earlier import: same team and script versions, whatever the ids, name and times. */
function isCopyOf(a: Team, aScript: Script | undefined, b: Team, bScript: Script): boolean {
  const strip = ({ id: _i, name: _n, scriptId: _s, createdAt: _c, updatedAt: _u, ...rest }: Team) => rest
  return aScript !== undefined && sameJson(strip(a), strip(b)) && sameJson(aScript.versions, bScript.versions)
}

/**
 * A fix (global for every team with its character) or a beta set / weapon that stands in for a GO set / weapon
 * everywhere: switching one on changes teams that never chose it.
 */
function hasGlobalEffect(i: WorkshopItem): boolean {
  return (
    i.kind === 'correction' || (i.kind === 'artifactSet' && !!i.goSetKey) || (i.kind === 'weapon' && !!i.goWeaponKey)
  )
}

function switchedOffNote(i: WorkshopItem): string {
  if (i.kind === 'correction')
    return `Arrives switched off: when on, it changes every team with ${characterName(i.character)}.`
  if (i.kind === 'artifactSet' && i.goSetKey)
    return `Arrives switched off: when on, it stands in for ${artifactSetName(i.goSetKey as ArtifactSetKey)} everywhere.`
  if (i.kind === 'weapon' && i.goWeaponKey)
    return `Arrives switched off: when on, it stands in for ${weaponName(i.goWeaponKey as WeaponKey)} everywhere.`
  return 'Arrives switched off.'
}

/** History snapshots of an item whose references were rewired, rewired the same way (a snapshot of an older shape stays). */
function remapHistory(history: WorkshopRevision[], map: ReadonlyMap<string, string>): WorkshopRevision[] {
  return history.map((r) => {
    try {
      const snapshot = remapWorkshopIds(r.snapshot as unknown as WorkshopItem, map) as unknown as Record<
        string,
        unknown
      >
      return snapshot === r.snapshot ? r : { ...r, snapshot }
    } catch {
      return r
    }
  })
}

type Candidate = { kind: 'same' | 'earlier'; target: WorkshopItem }
type Decision =
  | { kind: 'new' }
  | { kind: 'same'; target: WorkshopItem }
  | { kind: 'earlier'; target: WorkshopItem }
  | { kind: 'copy'; id: string }

const CUSTOM = 'custom:'

/**
 * Plans importing `pack` into a slot whose content is `current` (pure; `writes` are the records to store). Nothing
 * that is here is ever changed: every write is a record under an id the slot does not have.
 *
 * - Workshop item: id not here → new (written as it is, history included). Same id and kind, same content (key order,
 *   id, version, timestamps, history and `status` ignored) → same. Otherwise (another version, another kind under
 *   that id, or it refers to items that come in as copies) → copy: a new id of its kind (`workshopIdPrefix`), name
 *   "<name> (imported)", version 1, no history, timestamps `now` — unless an earlier import already added that copy
 *   (an item of the same kind named "<name>" or "<name> (imported)" with the same content, name and `status`
 *   ignored): then same, "Already imported as …". Matching is consistent across references (a copy's references
 *   point at copies too), so importing the same pack twice writes nothing the second time.
 * - Rewiring: every reference to an item that is written under a new id (or matched to an earlier copy) inside the
 *   records this import writes points to that id (core `remapWorkshopIds` / `remapTeamWorkshopIds`).
 * - Global effects (a character fix, a set with `goSetKey`, a weapon with `goWeaponKey`) that are active in the pack
 *   are written switched off: always in scope 'workshop', in scope 'all' when the slot already has a team (a restore
 *   into an empty database keeps the pack's status so its teams work as before).
 * - Team (scope 'all'): id not here → new (its script gets a new id when that id is taken); here with an equal team
 *   and script (`updatedAt` ignored) → same; different → copy (new `team_` / `script_` ids, "<name> (from pack)",
 *   timestamps now), or same when a copy from an earlier import is here. Compared and written with references rewired.
 * - Build (scope 'all'): id not here → new; here → same or kept (the build here stays).
 * - Scope 'workshop': only the Workshop items; `skippedTeams` = the pack's teams.
 * - Notes: another item of the same kind and name, another Workshop character bound to the same engine character, a
 *   second fix for a character (which one applies when both are on). Warnings: references missing after the import,
 *   members not in the inventory, saved builds missing / different / pointing at weapons or artifacts not in the
 *   inventory (with `inventoryItemIds`).
 */
export function planPackImport(pack: OsimPack, current: PackImportState, opts: PackPlanOptions): PackImportPlan {
  const { now, newId } = opts
  const scope: PackImportScope = opts.scope ?? 'all'
  const writes: PackImportWrites = { workshop: [], teams: [], scripts: [], builds: [] }
  const currentItems = new Map(current.workshop.map((i) => [i.id, i]))
  const packItems = new Map(pack.workshop.map((i) => [i.id, i]))
  const switchOff = scope === 'workshop' || current.teams.length > 0

  // ---------- which pack items are already here ----------
  // Candidates of an item whose id is taken: the item with that id (same kind) and earlier imports' copies. A candidate
  // stays while its content matches with every reference matching too (a reference to another pack item matches the
  // id that item may end up with): the greatest consistent matching, so copies that point at each other still match.
  const candidates = new Map<string, Candidate[]>()
  for (const p of pack.workshop) {
    const ex = currentItems.get(p.id)
    if (!ex) continue
    const list: Candidate[] = ex.kind === p.kind ? [{ kind: 'same', target: ex }] : []
    for (const e of current.workshop)
      if (e.id !== p.id && e.kind === p.kind && (e.name === p.name || e.name === `${p.name}${IMPORTED_SUFFIX}`))
        list.push({ kind: 'earlier', target: e })
    candidates.set(p.id, list)
  }
  const shapes = new Map<string, { content: string; refs: string[] }>()
  const shapeOf = (item: WorkshopItem, side: 'pack' | 'here', ignoreName: boolean) => {
    const key = `${side}\u0000${ignoreName ? 1 : 0}\u0000${item.id}`
    const known = shapes.get(key)
    if (known) return known
    const s = refShape(item, ignoreName)
    shapes.set(key, s)
    return s
  }
  /** whether a pack reference `ref` can be the reference `here` of an existing item */
  const refMatches = (ref: string, here: string | undefined): boolean => {
    const list = packItems.has(ref) ? candidates.get(ref) : undefined
    if (!list) return ref === here // not a pack item, or a new one: keeps its id
    return list.some((c) => (c.kind === 'same' ? ref : c.target.id) === here)
  }
  const viable = (p: WorkshopItem, c: Candidate): boolean => {
    const ignoreName = c.kind === 'earlier'
    const a = shapeOf(p, 'pack', ignoreName)
    const b = shapeOf(c.target, 'here', ignoreName)
    return (
      a.content === b.content && a.refs.length === b.refs.length && a.refs.every((r, i) => refMatches(r, b.refs[i]))
    )
  }
  for (let changed = true; changed; ) {
    changed = false
    for (const [id, list] of candidates) {
      const p = packItems.get(id) as WorkshopItem
      const keep = list.filter((c) => viable(p, c))
      if (keep.length !== list.length) {
        candidates.set(id, keep)
        changed = true
      }
    }
  }

  // ---------- decisions and the id map (pack id → id after the import, for ids that change) ----------
  const decisions = new Map<string, Decision>()
  const ids = new Map<string, string>()
  const claimed = new Set<string>()
  const copy = (p: WorkshopItem) => {
    const id = newId(workshopIdPrefix(p.kind))
    decisions.set(p.id, { kind: 'copy', id })
    ids.set(p.id, id)
  }
  for (const p of pack.workshop) {
    const list = candidates.get(p.id)
    if (!list) {
      decisions.set(p.id, { kind: 'new' })
      continue
    }
    const c = list.find((x) => !claimed.has(x.target.id))
    if (!c) {
      copy(p)
      continue
    }
    claimed.add(c.target.id)
    decisions.set(p.id, c)
    if (c.kind === 'earlier') ids.set(p.id, c.target.id)
  }
  // exact check with the final map (a matching is a relation, the choice a function): what does not hold is copied
  for (let changed = true; changed; ) {
    changed = false
    for (const p of pack.workshop) {
      const d = decisions.get(p.id)
      if (d?.kind !== 'same' && d?.kind !== 'earlier') continue
      const ignoreName = d.kind === 'earlier'
      if (contentKey(remapWorkshopIds(p, ids), ignoreName) === contentKey(d.target, ignoreName)) continue
      copy(p)
      changed = true
    }
  }

  // ---------- Workshop rows ----------
  const finalItems = new Map(currentItems)
  /** "Uses "X (imported)" for the pack's "X"." for each id the import points elsewhere */
  const rewiredNotes = (refIds: readonly string[]): string[] =>
    refIds.flatMap((id) => {
      const to = ids.get(id)
      if (to === undefined) return []
      return [`Uses "${finalItems.get(to)?.name ?? to}" for the pack's "${packItems.get(id)?.name ?? id}".`]
    })
  const workshop: PackItemRow[] = pack.workshop.map((p): PackItemRow => {
    const d = decisions.get(p.id) as Decision
    const switched = switchOff && hasGlobalEffect(p) && p.status === 'active'
    if (d.kind === 'same') return { item: p, change: 'same', notes: [], warnings: [], switchedOff: false }
    if (d.kind === 'earlier')
      return {
        item: p,
        change: 'same',
        notes: [`Already imported as "${d.target.name}".`],
        warnings: [],
        switchedOff: false,
      }
    let written: WorkshopItem
    const notes: string[] = []
    if (d.kind === 'new') {
      written = remapWorkshopIds(p, ids)
      if (written !== p && written.history) written = { ...written, history: remapHistory(written.history, ids) }
      if (switched) written = { ...written, status: 'off' }
    } else {
      const { history: _h, ...content } = remapWorkshopIds(p, ids)
      const name = `${p.name}${IMPORTED_SUFFIX}`
      written = {
        ...content,
        id: d.id,
        name,
        version: 1,
        createdAt: now,
        updatedAt: now,
        status: switched ? 'off' : p.status,
      } as WorkshopItem
      const ex = currentItems.get(p.id) as WorkshopItem
      if (ex.kind !== p.kind)
        notes.push(
          `This database has ${withArticle(KIND_WORD[ex.kind])} with the same id ("${ex.name}"); this ${KIND_WORD[p.kind]} is added as "${name}".`,
        )
      else if (contentKey(ex, false) === contentKey(p, false))
        notes.push(`It uses items that come in as copies, so it is added as "${name}"; the one here is not changed.`)
      else
        notes.push(
          `This database has another version of it${ex.name !== p.name ? ` ("${ex.name}")` : ''}; the pack's is added as "${name}".`,
        )
    }
    finalItems.set(written.id, written)
    writes.workshop.push(written)
    return { item: p, change: d.kind === 'new' ? 'new' : 'copy', written, notes, warnings: [], switchedOff: switched }
  })
  const finalList = [...finalItems.values()]

  for (const r of workshop) {
    const p = r.item
    const w = r.written
    if (w) {
      r.notes.push(...rewiredNotes(itemReferences(p, [...pack.workshop, ...current.workshop])))
      if (r.switchedOff) r.notes.push(switchedOffNote(p))
      const others = current.workshop.filter((i) => i.id !== p.id && i.kind === p.kind)
      if (others.some((i) => i.name === p.name)) r.notes.push(`Another ${p.name} already exists; both are kept.`)
      if (p.kind === 'character' && p.engineCharacter) {
        // a copy's same-id item counts too: it stays next to the copy
        const bound = current.workshop.find((i) => i.kind === 'character' && i.engineCharacter === p.engineCharacter)
        if (bound)
          r.notes.push(
            `Another Workshop character ("${bound.name}") is the same engine character (${p.engineCharacter}); both are kept, and each team uses one of them.`,
          )
      }
      if (p.kind === 'correction') {
        const fixes = current.workshop.filter((i) => i.kind === 'correction' && i.character === p.character)
        const first = fixes[0]
        if (first) {
          // as if every one of them were on: the most recently saved one applies
          const allOn = [...fixes, w].map((i) => ({ ...i, status: 'active' }) as WorkshopItem)
          const applies = activeCorrection(p.character, allOn)
          r.notes.push(
            `${characterName(p.character)} already has another fix ("${first.name}"); when both are on, only the most recently saved one applies (now "${applies?.name ?? first.name}").`,
          )
        }
      }
    }
    for (const id of itemReferences(w ?? remapWorkshopIds(p, ids), finalList))
      if (!finalItems.has(id))
        r.warnings.push(`Refers to a Workshop item that is not in the pack or this database (${id}).`)
  }

  // ---------- Builds ----------
  const builds: PackBuildRow[] = []
  const currentBuilds = new Map(current.builds.map((b) => [b.id, b]))
  if (scope === 'all')
    for (const b of pack.builds) {
      const ex = currentBuilds.get(b.id)
      if (ex && !sameJson(ex, b)) {
        builds.push({
          build: b,
          change: 'kept',
          notes: ['This database has a different build with the same id; that one is kept.'],
          warnings: [],
        })
        continue
      }
      const warnings: string[] = []
      const inv = current.inventoryItemIds
      if (inv) {
        const weapon = b.weaponId !== '' && !inv.has(b.weaponId)
        const arts = Object.values(b.artifactIds).filter((a): a is string => !!a && !inv.has(a)).length
        const parts = [
          ...(weapon ? ['its weapon'] : []),
          ...(arts ? [`${arts} ${arts === 1 ? 'artifact' : 'artifacts'}`] : []),
        ]
        if (parts.length) {
          const text = parts.join(' and ')
          const verb = parts.length > 1 || arts > 1 ? 'are' : 'is'
          warnings.push(`${text.charAt(0).toUpperCase()}${text.slice(1)} ${verb} not in this database's inventory.`)
        }
      }
      builds.push({ build: b, change: ex ? 'same' : 'new', notes: [], warnings })
    }
  for (const r of builds) if (r.change === 'new') writes.builds.push(r.build)
  const buildRows = new Map(builds.map((r) => [r.build.id, r]))

  // ---------- Teams ----------
  const teams: PackTeamRow[] = []
  const currentTeams = new Map(current.teams.map((t) => [t.id, t]))
  const currentScripts = new Map(current.scripts.map((s) => [s.id, s]))
  const packScripts = new Map(pack.scripts.map((s) => [s.id, s]))
  const memberLabel = (m: MemberKey): string => {
    if (!m.startsWith(CUSTOM)) return characterName(m as CharacterKey)
    const id = m.slice(CUSTOM.length)
    return finalItems.get(id)?.name ?? packItems.get(id)?.name ?? id
  }
  const switchedIds = new Set(workshop.flatMap((r) => (r.switchedOff && r.written ? [r.written.id] : [])))
  const earlierCopy = (t: Team, script: Script) =>
    current.teams.find((o) => o.id !== t.id && isCopyOf(o, currentScripts.get(o.scriptId), t, script))
  if (scope === 'all')
    for (const t of pack.teams) {
      // parsePack guarantees the script; a hand-made plan input without one is treated as an empty history
      const script = packScripts.get(t.scriptId) ?? { id: t.scriptId, teamId: t.id, versions: [] }
      const rt = remapTeamWorkshopIds(t, ids)
      const ex = currentTeams.get(t.id)
      const notes: string[] = []
      let row: PackTeamRow
      if (!ex) {
        // a script id that is taken gets a new id (never overwrite another record)
        const scriptId = currentScripts.has(script.id) ? newId('script') : script.id
        row = {
          team: t,
          script,
          change: 'new',
          written: scriptId === rt.scriptId ? rt : { ...rt, scriptId },
          notes,
          warnings: [],
        }
        writes.scripts.push(scriptId === script.id ? script : { ...script, id: scriptId })
        if (current.teams.some((o) => o.name === t.name))
          notes.push(`Another team named "${t.name}" already exists; both are kept.`)
      } else if (sameTeam(ex, currentScripts.get(ex.scriptId), rt, script)) {
        row = { team: t, script, change: 'same', notes, warnings: [] }
      } else {
        const copyOf = earlierCopy(rt, script)
        if (copyOf) {
          // imported before as a copy: not a second one
          notes.push(`Already imported as "${copyOf.name}".`)
          row = { team: t, script, change: 'same', notes, warnings: [] }
        } else {
          const teamId = newId('team')
          const scriptId = newId('script')
          const name = `${t.name}${TEAM_COPY_SUFFIX}`
          const written: Team = { ...rt, id: teamId, name, scriptId, createdAt: now, updatedAt: now }
          writes.scripts.push({ ...script, id: scriptId, teamId })
          notes.push(`This database has a different version of this team; the pack's is added as "${name}".`)
          row = { team: t, script, change: 'copy', written, notes, warnings: [] }
        }
      }
      if (row.written) {
        writes.teams.push(row.written)
        notes.push(...rewiredNotes(packReferences(t)))
        for (const id of packReferences(rt))
          if (switchedIds.has(id))
            notes.push(
              `Uses "${finalItems.get(id)?.name ?? id}", which arrives switched off; switch it on in the Workshop for this team to use it.`,
            )
        for (const m of rt.members) {
          if (m.startsWith(CUSTOM)) continue
          const fix = activeCorrection(m, pack.workshop)
          const w = fix && workshop.find((r) => r.item.id === fix.id)
          if (w?.switchedOff && w.written)
            notes.push(
              `${characterName(m as CharacterKey)}'s fix "${w.written.name}" arrives switched off; switch it on in the Workshop for this team to use it.`,
            )
        }
      }

      // warnings: what the team will miss after the import
      const warn = row.warnings
      for (const m of rt.members) {
        if (m.startsWith(CUSTOM)) {
          const id = m.slice(CUSTOM.length)
          const item = finalItems.get(id)
          if (item?.kind !== 'character')
            warn.push(`Custom character ${item ? `"${item.name}"` : id} is not in the pack or this database.`)
        } else if (!current.inventoryCharacters.has(m)) {
          warn.push(`${characterName(m as CharacterKey)} is not in this database's inventory.`)
        }
      }
      const customMembers = new Set(rt.members.filter((m) => m.startsWith(CUSTOM)).map((m) => m.slice(CUSTOM.length)))
      for (const id of packReferences(rt))
        if (!customMembers.has(id) && !finalItems.has(id))
          warn.push(`Uses a Workshop item that is not in the pack or this database (${id}).`)
      for (const m of rt.members) {
        const l = rt.loadouts[m]
        if (l?.kind !== 'saved') continue
        const b = buildRows.get(l.buildId)
        if (b?.change === 'kept')
          warn.push(
            `${memberLabel(m)}'s saved build "${b.build.name}" differs from the build with the same id here; the one here is used.`,
          )
        else if (!b && !currentBuilds.has(l.buildId))
          warn.push(`${memberLabel(m)}'s saved build is not in the pack or this database.`)
      }
      teams.push(row)
    }

  const skippedTeams = scope === 'all' ? 0 : pack.teams.length
  const all = [...workshop, ...teams, ...builds]
  const count = (c: PackChange) => all.filter((r) => r.change === c).length
  return {
    scope,
    workshop,
    teams,
    builds,
    skippedTeams,
    writes,
    summary: {
      new: count('new'),
      copied: count('copy'),
      same: count('same'),
      kept: count('kept'),
      warnings: all.reduce((n, r) => n + r.warnings.length, 0),
      switchedOff: workshop.filter((r) => r.switchedOff).length,
      skippedTeams,
      records: writes.workshop.length + writes.teams.length + writes.scripts.length + writes.builds.length,
    },
  }
}
