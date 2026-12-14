// Where a team member's artifact stats come from in a team's config: the Workshop item's stats setting (Workshop
// characters), the team script's own `<name> add stats …;` statement (adds up with the Workshop's), or the script's
// `<name> char` line (the script writes the whole build). Shared by the team Overview member card and the Workshop
// character page ("Stats in teams"). Pure: no React, no storage.
import type { CustomCharacter, MemberKey, Team, WorkshopItem } from '@osim/core'
import { canonicalGcsimName, memberGcsimKeys, scanScriptSetup, scriptSetupOf } from '@osim/config-gen'
import type { Inventory } from '@osim/inventory'
import { findScriptStatsLine, type ScriptStatsLine } from '@osim/optimizer'
import { customIdOf } from '../teams/members'

export type WorkshopStatsMode = 'typical' | 'custom' | 'none'

export interface MemberStatSource {
  /** the member's gcsim key in this team's config (`pingmo`, `osimcustom1`, `keqing`); undefined = not simulated */
  gcsimKey: string | undefined
  /** Workshop characters: the item's stats setting (absent = "typical"); undefined for inventory members / no item */
  workshop: WorkshopStatsMode | undefined
  /** the script writes the member's build (`<name> char …;`): for an inventory member the inventory is not used */
  scriptBuilt: boolean
  /**
   * The script's `<name> add stats …;` statement for the member: the statement, its first line (1-based) and the
   * values (gcsim keys, fractions) — or why it cannot be read (several statements, a value that is not a number …).
   * undefined: the script has none.
   */
  script: { line: ScriptStatsLine; lineNumber: number } | { problem: string } | undefined
}

const ADD_STATS = /^\S+\s+add\s+stats\b/

/** The Workshop character of a `custom:<id>` member, if it is there. */
export function customItemOf(member: MemberKey, items: readonly WorkshopItem[]): CustomCharacter | undefined {
  const id = customIdOf(member)
  return id === undefined
    ? undefined
    : items.find((i): i is CustomCharacter => i.kind === 'character' && i.id === id)
}

/** The Workshop stats setting of a custom character ("typical" when unset). */
export function workshopStatsMode(item: Pick<CustomCharacter, 'simulation'>): WorkshopStatsMode {
  return item.simulation.setup?.stats ?? 'typical'
}

/**
 * Where `member`'s artifact stats come from in `team` with script text `rotation`. `gender` is the inventory's
 * Traveler gender (only matters for Travelers).
 */
export function memberStatSource(args: {
  team: Pick<Team, 'members'>
  member: MemberKey
  rotation: string
  items: readonly WorkshopItem[]
  gender?: Inventory['gender']
}): MemberStatSource {
  const { team, member, rotation, items } = args
  const item = customItemOf(member, items)
  const workshop = item ? workshopStatsMode(item) : undefined
  const scan = scanScriptSetup(rotation)
  const setup = scriptSetupOf(team, rotation, scan, items)
  const gcsimKey =
    setup.keys[member] ?? memberGcsimKeys(team.members, { gender: args.gender ?? 'F' }, items)[member] ?? undefined
  const scriptBuilt = setup.members.includes(member)
  if (gcsimKey === undefined) return { gcsimKey, workshop, scriptBuilt, script: undefined }
  const want = canonicalGcsimName(gcsimKey) ?? gcsimKey
  const statsStatements = scan.statements.filter(
    (s) =>
      s.kind === 'add' &&
      s.name !== undefined &&
      (canonicalGcsimName(s.name) ?? s.name) === want &&
      ADD_STATS.test(rotation.slice(s.from, s.to)),
  )
  if (statsStatements.length === 0) return { gcsimKey, workshop, scriptBuilt, script: undefined }
  const found = findScriptStatsLine(rotation, gcsimKey)
  const first = statsStatements[0]
  return {
    gcsimKey,
    workshop,
    scriptBuilt,
    script: 'line' in found ? { line: found.line, lineNumber: first?.line ?? 1 } : { problem: found.problem },
  }
}

/** Whether a Workshop setting puts artifact stats into the config ("typical" / "custom" with at least one value). */
export function workshopAddsStats(item: Pick<CustomCharacter, 'simulation'>): boolean {
  const mode = workshopStatsMode(item)
  if (mode === 'typical') return true
  if (mode === 'none') return false
  return Object.values(item.simulation.setup?.customStats ?? {}).some((v) => v !== undefined && v !== 0)
}
