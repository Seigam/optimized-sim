// Version history of Workshop items (WorkshopBase.history): every save pushes the state it replaces,
// restoring an old state saves it as a new version, and each version gets a short "what changed" summary.
import type { CharacterCorrection, WorkshopItem, WorkshopRevision } from '@osim/core'
import { correctionDiff } from './corrections'
import type { WorkshopItemDraft } from './templates'

/** Most earlier versions kept per item (oldest dropped first). */
export const HISTORY_LIMIT = 50

const META = new Set(['id', 'version', 'createdAt', 'updatedAt', 'history'])

/** An item as a history snapshot: everything but `history`. */
export function revisionSnapshot(item: WorkshopItem): Record<string, unknown> {
  const { history: _h, ...rest } = item
  return JSON.parse(JSON.stringify(rest)) as Record<string, unknown>
}

/** The saved content of an item or snapshot (no id, version, timestamps, history) as JSON, for comparisons. */
function contentKey(x: Record<string, unknown>): string {
  return JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k, v]) => !META.has(k) && v !== undefined)))
}

/** Whether two states of an item have the same content (ignores id, version, timestamps, history). */
export function sameContent(a: object, b: object): boolean {
  return contentKey(a as Record<string, unknown>) === contentKey(b as Record<string, unknown>)
}

/**
 * The draft to store when `existing` is replaced by `draft`: `history` = the existing history plus the existing
 * state (unless the content did not change), capped at `limit`. A new item (no `existing`) starts without history;
 * whatever `history` the draft carries is ignored (storage owns it, like `version`).
 */
export function withHistory<T extends WorkshopItemDraft>(
  draft: T,
  existing: WorkshopItem | undefined,
  limit = HISTORY_LIMIT,
): T {
  const { history: _ignored, ...rest } = draft as T & { history?: unknown }
  if (!existing) return rest as T
  const prev = existing.history ?? []
  if (sameContent(existing, draft)) return (prev.length ? { ...rest, history: prev } : rest) as T
  const entry: WorkshopRevision = {
    version: existing.version,
    savedAt: existing.updatedAt,
    snapshot: revisionSnapshot(existing),
  }
  return { ...rest, history: [...prev, entry].slice(-Math.max(1, limit)) } as T
}

/**
 * The draft that restores `revision` of `item` as a new version: the snapshot's content with the item's id
 * (the current state goes into the history when it is saved). Throws when the snapshot is of another kind.
 */
export function restoreDraft(item: WorkshopItem, revision: WorkshopRevision): WorkshopItemDraft {
  const snap = revision.snapshot
  if (snap['kind'] !== item.kind) throw new Error(`Version ${revision.version} is not a ${item.kind}`)
  const content = Object.fromEntries(Object.entries(snap).filter(([k]) => !META.has(k)))
  return { ...content, id: item.id } as unknown as WorkshopItemDraft
}

export interface HistoryEntry {
  version: number
  savedAt: number
  current: boolean
  /** what this version changed compared with the one before it */
  changes: string[]
  /** the state (current item or snapshot) */
  state: Record<string, unknown>
  revision?: WorkshopRevision
}

/** Every version of an item, newest first (the current one first), with its changes. */
export function historyEntries(item: WorkshopItem): HistoryEntry[] {
  const revs = item.history ?? []
  const states: { version: number; savedAt: number; state: Record<string, unknown>; revision?: WorkshopRevision }[] = [
    ...revs.map((r) => ({ version: r.version, savedAt: r.savedAt, state: r.snapshot, revision: r })),
    { version: item.version, savedAt: item.updatedAt, state: revisionSnapshot(item) },
  ]
  const out: HistoryEntry[] = states.map((s, i) => {
    const prev = states[i - 1]?.state
    const changes = prev ? revisionChanges(prev, s.state) : s.version <= 1 ? ['Created'] : ['Oldest kept version']
    const e: HistoryEntry = {
      version: s.version,
      savedAt: s.savedAt,
      current: i === states.length - 1,
      changes,
      state: s.state,
    }
    if (s.revision) e.revision = s.revision
    return e
  })
  return out.reverse()
}

const FIELD_LABEL: Record<string, string> = {
  name: 'Name',
  source: 'Source',
  verified: 'Verified',
  notes: 'Note',
  status: 'Status',
  // enemy
  level: 'Level',
  hp: 'HP',
  targets: 'Targets',
  resist: 'Resistances',
  freezeResist: 'Freeze resistance',
  particles: 'Particles',
  endWhenDead: 'End when dead',
  // buff
  scope: 'Scope',
  appliesTo: 'Who gets it',
  effects: 'Effects',
  timing: 'Timing',
  requires: 'Team condition',
  stackKey: 'Stack key',
  // target
  character: 'Character',
  terms: 'Terms',
  assumptions: 'Assumptions',
  // custom character
  base: 'Basics',
  stats: 'Base stats',
  talents: 'Talent multipliers',
  passives: 'Passives',
  simulation: 'Simulation values',
  // artifact set
  rarity: 'Rarity',
  bonuses: 'Set bonuses',
  goSetKey: 'Stands in for',
  // weapon
  weaponType: 'Weapon type',
  baseAtk: 'Base ATK',
  substat: 'Secondary stat',
  passiveName: 'Passive name',
  passive: 'Passive',
  goWeaponKey: 'Stands in for',
}

/** What changed from `before` to `after` (two states of the same item): short readable parts. */
export function revisionChanges(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const out: string[] = []
  if (before['name'] !== after['name']) out.push(`Renamed to "${String(after['name'] ?? '')}"`)
  if (before['status'] !== after['status']) out.push(`Status ${String(before['status'])} → ${String(after['status'])}`)
  if (after['kind'] === 'correction') {
    out.push(...correctionDiff(before as Partial<CharacterCorrection>, after as Partial<CharacterCorrection>))
  } else {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    for (const k of keys) {
      if (META.has(k) || k === 'kind' || k === 'name' || k === 'status') continue
      if (JSON.stringify(before[k]) === JSON.stringify(after[k])) continue
      if (after['kind'] === 'character' && k === 'simulation') out.push(...characterSimulationChanges(before[k], after[k]))
      else out.push(`${FIELD_LABEL[k] ?? k} changed`)
    }
  }
  for (const k of ['source', 'verified', 'notes'])
    if (after['kind'] === 'correction' && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      out.push(`${FIELD_LABEL[k]} changed`)
  return out.length ? out : ['No changes']
}

const asRecord = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * A custom character's `simulation` changes in parts: the stats setting ("Stats: typical → custom", "Custom stats
 * changed"), the other team defaults (level, constellation, talents, weapon, set) and the simulation values (frames,
 * particles, energy, cooldowns).
 */
function characterSimulationChanges(before: unknown, after: unknown): string[] {
  const { setup: bSetup, ...bRest } = asRecord(before)
  const { setup: aSetup, ...aRest } = asRecord(after)
  const { stats: bMode, customStats: bCustom, ...bDefaults } = asRecord(bSetup)
  const { stats: aMode, customStats: aCustom, ...aDefaults } = asRecord(aSetup)
  const out: string[] = []
  const from = typeof bMode === 'string' ? bMode : 'typical'
  const to = typeof aMode === 'string' ? aMode : 'typical'
  if (from !== to) out.push(`Stats: ${from} → ${to}`)
  else if (!same(bCustom, aCustom)) out.push('Custom stats changed')
  if (!same(bDefaults, aDefaults)) out.push('Team defaults changed')
  if (!same(bRest, aRest)) out.push('Simulation values changed')
  return out.length ? out : ['Simulation values changed']
}
