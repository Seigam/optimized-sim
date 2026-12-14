// Team members as they appear in a result: index ↔ gcsim key ↔ app member key ↔ display name.
import { fromGcsimCharacter, isUnsupported, toGcsimCharacter } from '@osim/keymap'
import { asResult, num } from './read'
import { addedStatsOf, type StartStats, startStatsOf } from './startStats'
import type { ResultCharacter } from './types'

const withStart = (c: ResultCharacter): Pick<ResultMember, 'start' | 'addedStats'> => {
  const start = startStatsOf(c)
  const addedStats = addedStatsOf(c)
  return { ...(start ? { start } : {}), ...(addedStats ? { addedStats } : {}) }
}

/** What the app knows about the run's team (all optional; more context = better names). */
export interface ResultContext {
  /** member → gcsim key used in the config (GeneratedConfig.gcsimKeys), e.g. { RaidenShogun: "raidenshogun", "custom:abc": "osimcustom1" } */
  gcsimKeys?: Readonly<Partial<Record<string, string>>> | undefined
  /** team members in slot order (= the order of the characters in the config) */
  members?: readonly string[] | undefined
  /** display names by member key or gcsim key ("Raiden Shogun", or a Workshop character's name) */
  names?: Readonly<Partial<Record<string, string>>> | undefined
}

export interface ResultMember {
  index: number
  /** canonical gcsim key from the result ("raidenshogun", "osimcustom1") */
  key: string
  /** app member key (GO CharacterKey or "custom:<id>") when it could be resolved */
  member?: string
  name: string
  element: string
  level: number
  maxLevel: number
  cons: number
  weapon: { key: string; refine: number; level: number }
  talents: { attack: number; skill: number; burst: number }
  sets: Record<string, number>
  /** stats when the simulation starts (gcsim's snapshot; startStats.ts), absent when the result has none */
  start?: StartStats
  /** the character's `add stats` lines summed (gcsim keys, fractions), absent when the result does not say */
  addedStats?: Record<string, number>
}

const CUSTOM = /^osimcustom(\d)$/

/** Alias or canonical gcsim key → canonical key ("raiden" → "raidenshogun"). Unknown keys are returned lowercased. */
export function canonicalCharacterKey(key: string): string {
  const k = key.toLowerCase()
  if (CUSTOM.test(k)) return k
  const go = fromGcsimCharacter(k)
  if (!go) return k
  // Travelers: keep the gendered key the config used when it is already canonical.
  if (k.startsWith('aether') || k.startsWith('lumine')) return k
  const back = toGcsimCharacter(go)
  return isUnsupported(back) ? k : back
}

function humanize(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
}

/** A readable name for a gcsim key without app context ("raidenshogun" → "Raiden Shogun"). */
export function gcsimDisplayName(key: string): string {
  const m = CUSTOM.exec(key)
  if (m) return `Custom character ${m[1]}`
  const go = fromGcsimCharacter(key)
  if (go) return humanize(go).replace(/^Traveler (\w+)$/, 'Traveler ($1)')
  return key ? key[0]?.toUpperCase() + key.slice(1) : '?'
}

/** The member whose config gcsim key is `key` (exactly one), or undefined. */
function memberByKey(key: string, ctx: ResultContext | undefined): string | undefined {
  const keys = ctx?.gcsimKeys
  if (!keys) return undefined
  const hits = Object.entries(keys).filter(([, v]) => v !== undefined && canonicalCharacterKey(v) === key)
  return hits.length === 1 ? hits[0]?.[0] : undefined
}

/**
 * The member of result character `index`: by gcsim key, else by position — but only when no character of the result
 * matched by key (the result's order is the config's character order, which is not the team order when a script or
 * a Workshop character puts `char` lines elsewhere; a positional guess would then name the wrong member).
 */
function resolveMember(
  index: number,
  key: string,
  count: number,
  ctx: ResultContext | undefined,
  anyKeyMatch: boolean,
): string | undefined {
  const byKey = memberByKey(key, ctx)
  if (byKey !== undefined || anyKeyMatch) return byKey
  const members = ctx?.members
  if (members && members.length === count) return members[index]
  const keys = ctx?.gcsimKeys
  if (keys) {
    const ordered = Object.keys(keys)
    if (ordered.length === count) return ordered[index]
  }
  return undefined
}

/** The team of a result, in team order, with app member keys and display names where possible. */
export function resultMembers(result: unknown, ctx?: ResultContext): ResultMember[] {
  const details = asResult(result).character_details ?? []
  const anyKeyMatch = details.some((c) => memberByKey((c.name ?? '').toLowerCase(), ctx) !== undefined)
  return details.map((c, index) => {
    const key = (c.name ?? '').toLowerCase()
    const member = resolveMember(index, key, details.length, ctx, anyKeyMatch)
    const name = (member !== undefined ? ctx?.names?.[member] : undefined) ?? ctx?.names?.[key] ?? gcsimDisplayName(key)
    return {
      index,
      key,
      ...(member !== undefined ? { member } : {}),
      name,
      element: c.element ?? 'physical',
      level: num(c.level),
      maxLevel: num(c.max_level),
      cons: num(c.cons),
      weapon: { key: c.weapon?.name ?? '', refine: num(c.weapon?.refine, 1), level: num(c.weapon?.level) },
      talents: { attack: num(c.talents?.attack), skill: num(c.talents?.skill), burst: num(c.talents?.burst) },
      sets: { ...(c.sets ?? {}) },
      ...withStart(c),
    }
  })
}
