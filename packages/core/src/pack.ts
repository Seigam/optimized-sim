// Packs (`.osim-pack.json`): chosen Workshop items and teams (with their scripts and saved builds), no inventory,
// imported by adding records only (never changes, replaces or deletes one). The file format and the pure "what does
// this reference" helpers live here so that @osim/storage (createPack) and @osim/workshop (import planning) share them
// without depending on each other.
import type { Script } from './script'
import type { Build, MemberKey, SetOverride, SetPick, Team } from './team'
import type { CharacterCorrection, WorkshopItem } from './workshop'

export interface OsimPack {
  format: 'osim-pack'
  version: 1
  /** 'optimized-sim' */
  app: string
  createdAt: number
  /** user-given, e.g. "GI 7.4 beta (v7.3.50)" */
  name: string
  note?: string
  workshop: WorkshopItem[]
  teams: Team[]
  /** exactly the included teams' scripts, all versions */
  scripts: Script[]
  /** saved builds the included teams' loadouts point to (`{ kind: 'saved', buildId }`) */
  builds: Build[]
}

/** The records a pack import writes (new records only: nothing that exists is overwritten or deleted). */
export interface PackImportWrites {
  workshop: WorkshopItem[]
  teams: Team[]
  scripts: Script[]
  builds: Build[]
}

type TeamRefs = Pick<Team, 'members' | 'workshop'> &
  Partial<Pick<Team, 'setOverrides' | 'weaponOverrides' | 'loadouts'>>

const CUSTOM = 'custom:'

// ---------------------------------------------------------------------------
// One walk over every Workshop id a team / item holds. packReferences / itemReferences collect what these walks visit
// and remapTeamWorkshopIds / remapWorkshopIds rewrite it: one field list, so finding and rewiring cannot drift apart.
// ---------------------------------------------------------------------------

/** `id` → the id to use instead. `inTeam` false: an override / loadout entry of someone who is not a member. */
type TeamIdFn = (id: string, inTeam: boolean) => string

function mapPick(p: SetPick, fn: (id: string) => string): SetPick {
  return p.kind === 'beta' ? { ...p, setId: fn(p.setId) } : p
}

function mapSetOverride(ov: SetOverride, fn: (id: string) => string): SetOverride {
  if (ov.kind === 'none') return ov
  if (ov.kind === '4pc') return { ...ov, set: mapPick(ov.set, fn) }
  return { ...ov, sets: [mapPick(ov.sets[0], fn), mapPick(ov.sets[1], fn)] }
}

/** A member-keyed record with `custom:<id>` keys (and values) rewritten, in its own key order. */
function mapMemberRecord<V>(
  rec: Partial<Record<MemberKey, V>>,
  key: (m: MemberKey) => MemberKey,
  isMember: ReadonlySet<string>,
  value: (v: V, inTeam: boolean) => V,
): Partial<Record<MemberKey, V>> {
  const out: Partial<Record<MemberKey, V>> = {}
  for (const [k, v] of Object.entries(rec) as [MemberKey, V | undefined][])
    if (v !== undefined) out[key(k)] = value(v, isMember.has(k))
  return out
}

/**
 * Calls `fn` for every Workshop id of a team — its enemy, buffs, selected custom characters, `custom:<id>` members, then
 * the beta sets of the members' set overrides (4pc and both 2+2 picks) and the beta weapons of their weapon overrides,
 * in member order — and returns the team with the ids `fn` returned (also `custom:` keys of `loadouts`, `setOverrides`,
 * `weaponOverrides`; entries of non-members are passed with `inTeam` false). Key order is kept.
 */
function mapTeamRefs<T extends TeamRefs>(team: T, fn: TeamIdFn): T {
  const isMember = new Set<string>(team.members)
  const key = (m: MemberKey): MemberKey =>
    m.startsWith(CUSTOM) ? `${CUSTOM}${fn(m.slice(CUSTOM.length), isMember.has(m))}` : m
  const ws = team.workshop
  const workshop = {
    ...ws,
    ...(ws.enemyId ? { enemyId: fn(ws.enemyId, true) } : {}),
    buffIds: ws.buffIds.map((b) => fn(b, true)),
    customCharacterIds: ws.customCharacterIds.map((c) => fn(c, true)),
  }
  const members = team.members.map(key)
  // the members' overrides first, in member order (the order packReferences reports them in) …
  for (const m of team.members) {
    const ov = team.setOverrides?.[m]
    if (ov) mapSetOverride(ov, (id) => fn(id, true))
  }
  for (const m of team.members) {
    const w = team.weaponOverrides?.[m]
    if (w?.weaponId) fn(w.weaponId, true)
  }
  // … then the records rebuilt in their own key order (`fn` is asked again for the same ids)
  const out: TeamRefs = { ...team, workshop, members }
  if (team.setOverrides)
    out.setOverrides = mapMemberRecord(team.setOverrides, key, isMember, (ov, inTeam) =>
      mapSetOverride(ov, (id) => fn(id, inTeam)),
    )
  if (team.weaponOverrides)
    out.weaponOverrides = mapMemberRecord(team.weaponOverrides, key, isMember, (w, inTeam) =>
      w.weaponId ? { ...w, weaponId: fn(w.weaponId, inTeam) } : w,
    )
  if (team.loadouts) out.loadouts = mapMemberRecord(team.loadouts, key, isMember, (l) => l)
  return out as T
}

/** `ref` → the ref to use instead. `character`: a `{ character }` ref (a GO key or a Workshop character id); `item`: a Workshop id. */
export type ItemRefFn = (ref: string, what: 'character' | 'item') => string

function mapCharacterRef<X>(x: X, fn: ItemRefFn): X {
  if (typeof x !== 'object' || x === null || !('character' in x)) return x
  const c = (x as { character: unknown }).character
  return typeof c === 'string' ? ({ ...x, character: fn(c, 'character') } as X) : x
}

/** A buff, set bonus group or weapon passive group: `{ character }` refs in `appliesTo`, trigger `by`, `refreshOn.by`. */
interface GroupShape {
  appliesTo: unknown
  timing:
    | { kind: 'permanent' }
    | { kind: 'triggered'; trigger: { by: unknown }; refreshOn?: { by: unknown } | undefined }
}

function mapGroup<G extends GroupShape>(g: G, fn: ItemRefFn): G {
  const appliesTo = mapCharacterRef(g.appliesTo, fn)
  const t: GroupShape['timing'] = g.timing
  if (t.kind !== 'triggered') return { ...g, appliesTo }
  // hand-made (unvalidated) items may lack a trigger: nothing to visit there
  const trigger = t.trigger ? { ...t.trigger, by: mapCharacterRef(t.trigger.by, fn) } : t.trigger
  const timing = t.refreshOn
    ? { ...t, trigger, refreshOn: { ...t.refreshOn, by: mapCharacterRef(t.refreshOn.by, fn) } }
    : { ...t, trigger }
  return { ...g, appliesTo, timing }
}

type ConsKey = keyof NonNullable<CharacterCorrection['cons']>

/**
 * Calls `fn` for every reference an item holds, each position once and in a fixed order — a buff's / set bonus
 * group's / weapon passive group's `{ character }` refs (`appliesTo`, trigger `by`, `refreshOn.by`; GO keys included,
 * as `character`), a custom character's passive buffs, a character fix's constellation buffs (`cons[n].buffIds`), a
 * target formula's assumed buffs and enemy — and returns the item with the refs `fn` returned (its own id unchanged).
 */
export function mapItemReferences(item: WorkshopItem, fn: ItemRefFn): WorkshopItem {
  const id = (ref: string) => fn(ref, 'item')
  switch (item.kind) {
    case 'buff':
      return mapGroup(item, fn)
    case 'artifactSet':
      return {
        ...item,
        bonuses: {
          ...item.bonuses,
          2: item.bonuses[2].map((g) => mapGroup(g, fn)),
          4: item.bonuses[4].map((g) => mapGroup(g, fn)),
        },
      }
    case 'weapon':
      return { ...item, passive: item.passive.map((g) => mapGroup(g, fn)) }
    case 'character':
      return { ...item, passives: item.passives.map((p) => (p.buffId ? { ...p, buffId: id(p.buffId) } : p)) }
    case 'correction': {
      if (!item.cons) return item
      const cons: NonNullable<CharacterCorrection['cons']> = {}
      for (const [n, c] of Object.entries(item.cons)) if (c) cons[n as ConsKey] = { ...c, buffIds: c.buffIds.map(id) }
      return { ...item, cons }
    }
    case 'target': {
      const a = item.assumptions
      const buffIds = a.buffIds.map(id)
      return { ...item, assumptions: { ...a, buffIds, ...(a.enemyId ? { enemyId: id(a.enemyId) } : {}) } }
    }
    case 'enemy':
      return item
  }
}

/**
 * The Workshop ids a team uses directly: its enemy, buffs, selected custom characters, `custom:<id>` members, the beta
 * sets of its members' set overrides (4pc and both 2+2 picks) and the beta weapons of their weapon overrides. Each id
 * once, in that order. (Character fixes are global by character, not by id: see `packClosure`.)
 */
export function packReferences(team: TeamRefs): string[] {
  const out = new Set<string>()
  mapTeamRefs(team, (id, inTeam) => {
    if (inTeam) out.add(id)
    return id
  })
  return [...out]
}

/**
 * The Workshop ids an item points to: a buff's / set bonus group's / weapon passive group's `{ character }` refs
 * (`appliesTo`, trigger `by`, `refreshOn.by`) that are Workshop characters (a `wsc_` id, or the id of a character in
 * `items`), a custom character's passive buffs, a character fix's constellation buffs (`cons[n].buffIds`) and a target
 * formula's assumed buffs and enemy. Each id once.
 */
export function itemReferences(item: WorkshopItem, items?: readonly WorkshopItem[]): string[] {
  const isCharacter = (ref: string) =>
    ref.startsWith('wsc_') || (items?.some((i) => i.kind === 'character' && i.id === ref) ?? false)
  const out = new Set<string>()
  mapItemReferences(item, (ref, what) => {
    if (what === 'item' || isCharacter(ref)) out.add(ref)
    return ref
  })
  return [...out]
}

/**
 * The item with every reference in `map` (old Workshop id → new one) rewritten: the fields of `itemReferences`
 * (`{ character }` refs of buffs / set bonus groups / weapon passive groups, custom character passive buffs, fix
 * constellation buffs, target buffs and enemy). The item's own id is not changed; without a hit the same object.
 */
export function remapWorkshopIds<T extends WorkshopItem>(item: T, map: ReadonlyMap<string, string>): T {
  if (map.size === 0) return item
  let hit = false
  const out = mapItemReferences(item, (ref) => {
    const to = map.get(ref)
    if (to === undefined) return ref
    hit = true
    return to
  })
  return hit ? (out as T) : item
}

/**
 * The team with every Workshop id in `map` (old → new) rewritten: the fields of `packReferences` (`workshop.enemyId`,
 * `workshop.buffIds`, `workshop.customCharacterIds`, `custom:<id>` members, beta set picks, beta weapon overrides) and
 * the `custom:<id>` keys of `loadouts`, `setOverrides` and `weaponOverrides`. Without a hit the same object.
 */
export function remapTeamWorkshopIds<T extends TeamRefs>(team: T, map: ReadonlyMap<string, string>): T {
  if (map.size === 0) return team
  let hit = false
  const out = mapTeamRefs(team, (id) => {
    const to = map.get(id)
    if (to === undefined) return id
    hit = true
    return to
  })
  return hit ? out : team
}

/**
 * The character fix that applies to each real (inventory) member: the most recently saved active one (as
 * @osim/workshop `activeCorrection`). Fixes are global by character, so a team "uses" them without naming their id.
 */
function memberCorrectionIds(team: Pick<Team, 'members'>, items: readonly WorkshopItem[]): string[] {
  const out: string[] = []
  for (const m of team.members) {
    if (m.startsWith(CUSTOM)) continue
    let best: CharacterCorrection | undefined
    for (const i of items)
      if (
        i.kind === 'correction' &&
        i.status === 'active' &&
        i.character === m &&
        (!best || i.updatedAt > best.updatedAt)
      )
        best = i
    if (best) out.push(best.id)
  }
  return out
}

/**
 * Everything a pack of `ids` (Workshop items) and `teams` needs: the ids, every id the teams reference
 * (`packReferences`), the active character fix of each real member, and — transitively — every id those items
 * reference (`itemReferences`). Ids not in `items` stay in the set (callers look them up).
 */
export function packClosure(
  ids: Iterable<string>,
  teams: readonly TeamRefs[],
  items: readonly WorkshopItem[],
): Set<string> {
  const byId = new Map(items.map((i) => [i.id, i]))
  const out = new Set<string>()
  const queue: string[] = [...ids]
  for (const t of teams) queue.push(...packReferences(t), ...memberCorrectionIds(t, items))
  while (queue.length) {
    const id = queue.shift() as string
    if (out.has(id)) continue
    out.add(id)
    const item = byId.get(id)
    if (item) queue.push(...itemReferences(item, items))
  }
  return out
}
