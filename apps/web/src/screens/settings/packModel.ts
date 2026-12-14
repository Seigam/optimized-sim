// Packs in Settings › Import & export and the Workshop sidebar: what the export dialog shows (Workshop items grouped
// like the Workshop list, teams, the items a chosen team or item pulls in; Workshop mode: items only) and how the
// import review shows a plan (@osim/workshop planPackImport, scope 'all' or 'workshop'). No React.
import type { Team, WorkshopItem } from '@osim/core'
import { type CharacterKey, characterName } from '@osim/inventory'
import type { BadgeTone } from '@osim/ui'
import {
  type PackChange,
  type PackImportPlan,
  type PackImportScope,
  type PackImportSummary,
  packClosure,
} from '@osim/workshop'

const INT = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
/** "1 team" / "3 teams" */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${INT.format(n)} ${n === 1 ? one : many}`
}

const CUSTOM = 'custom:'
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en')

// ---------------------------------------------------------------------------
// Export: choosing what goes into the pack
// ---------------------------------------------------------------------------

/** The Workshop list's groups (WorkshopLayout), in its order. */
export const PACK_ITEM_GROUPS: readonly { key: string; title: string; match: (i: WorkshopItem) => boolean }[] = [
  { key: 'character', title: 'Characters', match: (i) => i.kind === 'character' },
  { key: 'correction', title: 'Character fixes', match: (i) => i.kind === 'correction' },
  { key: 'artifactSet', title: 'Artifact sets', match: (i) => i.kind === 'artifactSet' },
  { key: 'weapon', title: 'Weapons', match: (i) => i.kind === 'weapon' },
  { key: 'buff', title: 'Buffs', match: (i) => i.kind === 'buff' && i.scope !== 'team' },
  { key: 'teambuff', title: 'Team buffs', match: (i) => i.kind === 'buff' && i.scope === 'team' },
  { key: 'enemy', title: 'Enemies', match: (i) => i.kind === 'enemy' },
  { key: 'target', title: 'Target formulas', match: (i) => i.kind === 'target' },
]

export interface ExportItemRow {
  id: string
  name: string
  /** in the pack (chosen, or needed by a chosen team / item) */
  checked: boolean
  /** needed by a chosen team or item: shown checked and disabled */
  locked: boolean
  /** names of the chosen teams / items that need it */
  usedBy: string[]
}
export interface ExportItemGroup {
  key: string
  title: string
  rows: ExportItemRow[]
}
export interface ExportTeamRow {
  id: string
  name: string
  /** "Keqing · Pingmo · Bennett" */
  members: string
  checked: boolean
  /** Workshop items the team brings into the pack */
  items: number
}
export interface ExportSelection {
  groups: ExportItemGroup[]
  teams: ExportTeamRow[]
  /** what to pass to createPackFile */
  workshopIds: string[]
  teamIds: string[]
}

/** A team's members by name (custom members by their Workshop item's name). */
export function memberNames(team: Pick<Team, 'members'>, items: readonly WorkshopItem[]): string {
  return team.members
    .map((m) => {
      if (!m.startsWith(CUSTOM)) return characterName(m as CharacterKey)
      const id = m.slice(CUSTOM.length)
      return items.find((i) => i.id === id)?.name ?? 'Custom character'
    })
    .join(' · ')
}

/** "used by Keqing team", "used by A and B", "used by A, B and 2 more" */
export function usedByText(names: readonly string[]): string {
  const list = [...new Set(names)]
  if (list.length <= 2) return `used by ${list.join(' and ')}`
  return `used by ${list.slice(0, 2).join(', ')} and ${list.length - 2} more`
}

/**
 * The export dialog's rows for the chosen items and teams. A chosen team pulls in every Workshop item it uses
 * (core packClosure: its references, the fixes of its characters and what those items reference), a chosen item what
 * it references; those are checked and locked with the names of who needs them. Same closure as createPack.
 */
export function exportSelection(
  items: readonly WorkshopItem[],
  teams: readonly Team[],
  chosen: { items: ReadonlySet<string>; teams: ReadonlySet<string> },
): ExportSelection {
  const byId = new Map(items.map((i) => [i.id, i]))
  const usedBy = new Map<string, string[]>()
  const need = (id: string, by: string) => {
    if (!byId.has(id)) return
    const list = usedBy.get(id) ?? []
    list.push(by)
    usedBy.set(id, list)
  }
  const chosenTeams = teams.filter((t) => chosen.teams.has(t.id))
  for (const t of chosenTeams) for (const id of packClosure([], [t], items)) need(id, t.name)
  for (const id of chosen.items) {
    const item = byId.get(id)
    if (!item) continue
    for (const ref of packClosure([id], [], items)) if (ref !== id) need(ref, item.name)
  }
  const groups: ExportItemGroup[] = []
  for (const g of PACK_ITEM_GROUPS) {
    const rows = items
      .filter(g.match)
      .slice()
      .sort(byName)
      .map((i): ExportItemRow => {
        const by = usedBy.get(i.id) ?? []
        const locked = by.length > 0
        return { id: i.id, name: i.name, checked: chosen.items.has(i.id) || locked, locked, usedBy: by }
      })
    if (rows.length) groups.push({ key: g.key, title: g.title, rows })
  }
  const teamRows = teams
    .slice()
    .sort(byName)
    .map(
      (t): ExportTeamRow => ({
        id: t.id,
        name: t.name,
        members: memberNames(t, items),
        checked: chosen.teams.has(t.id),
        items: [...packClosure([], [t], items)].filter((id) => byId.has(id)).length,
      }),
    )
  return {
    groups,
    teams: teamRows,
    workshopIds: groups.flatMap((g) => g.rows.filter((r) => r.checked).map((r) => r.id)),
    teamIds: teamRows.filter((t) => t.checked).map((t) => t.id),
  }
}

/** A copy of `set` with `id` added (on) or removed. */
export function toggled(set: ReadonlySet<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set)
  if (on) next.add(id)
  else next.delete(id)
  return next
}

/** "Pack downloaded: gi-7-4-beta-2026-12-14.osim-pack.json (7 Workshop items, 2 teams)." */
export function packDownloadedText(fileName: string, counts: { workshop: number; teams: number }): string {
  return `Pack downloaded: ${fileName} (${plural(counts.workshop, 'Workshop item')}, ${plural(counts.teams, 'team')}).`
}

/** 'all': Settings (Workshop items and teams) · 'workshop': the Workshop sidebar (items only, nothing pre-chosen). */
export type PackExportMode = 'all' | 'workshop'

/** Default pack name of the Workshop's export. */
export const WORKSHOP_PACK_NAME = 'Workshop items'

/** Title and description of the export dialog. */
export function exportDialogText(mode: PackExportMode): { title: string; description: string } {
  if (mode === 'workshop')
    return {
      title: 'Export Workshop items',
      description:
        'The chosen items and everything they use, as a pack someone else can import in their Workshop. No teams, no inventory.',
    }
  return {
    title: 'Export a pack',
    description: 'Workshop items and teams with their scripts and saved builds. No inventory.',
  }
}

// ---------------------------------------------------------------------------
// Import: the review of a plan
// ---------------------------------------------------------------------------

export const CHANGE_BADGE: Record<PackChange, { label: string; tone: BadgeTone }> = {
  new: { label: 'New', tone: 'jade' },
  copy: { label: 'Copy', tone: 'outline' },
  same: { label: 'Same', tone: 'neutral' },
  kept: { label: 'Kept', tone: 'neutral' },
}

/** The review dialog's title and the text that says what an import does (also the Settings tile's text). */
export function importDialogText(scope: PackImportScope, slot: string): { title: string; text: string } {
  if (scope === 'workshop')
    return {
      title: 'Import Workshop items',
      text: `Adds the pack's Workshop items to ${slot}. Nothing you already have is changed: items that clash with yours come in as copies named “(imported)”, and character fixes or set / weapon stand-ins arrive switched off.`,
    }
  return {
    title: 'Import this pack?',
    text: `Adds a pack's Workshop items and teams to ${slot}. Nothing you already have is changed: clashing items and teams come in as copies; character fixes and set / weapon stand-ins arrive switched off when this database already has teams.`,
  }
}

/** The review's import button: "Import 5 items" (Workshop) / "Import" (Settings). */
export function importButtonText(plan: PackImportPlan): string {
  return plan.scope === 'workshop' ? `Import ${plural(plan.writes.workshop.length, 'item')}` : 'Import'
}

/** Workshop import: the pack's teams that it leaves out ('' when none). */
export function skippedTeamsText(n: number): string {
  if (n === 0) return ''
  return n === 1
    ? 'This pack also has 1 team; import it in Settings › Import & export.'
    : `This pack also has ${INT.format(n)} teams; import them in Settings › Import & export.`
}

/** What a Workshop item is, as the Workshop says it: "Artifact set", "Team buff", "Character fix · Keqing" … */
export function itemKindLabel(item: WorkshopItem): string {
  switch (item.kind) {
    case 'character':
      return item.engineCharacter ? 'Beta character from the engine' : 'Custom character'
    case 'correction':
      return `Character fix · ${characterName(item.character)}`
    case 'artifactSet':
      return 'Artifact set'
    case 'weapon':
      return 'Weapon'
    case 'buff':
      return item.scope === 'team' ? 'Team buff' : item.scope === 'enemy' ? 'Enemy debuff' : 'Buff'
    case 'enemy':
      return 'Enemy'
    case 'target':
      return 'Target formula'
  }
}

export interface ReviewRow {
  key: string
  name: string
  detail: string
  change: PackChange
  badge: { label: string; tone: BadgeTone }
  /** a Workshop item written switched off (a fix or a stand-in) */
  switchedOff: boolean
  notes: string[]
  warnings: string[]
}
export interface ReviewGroup {
  /** `w-<Workshop list group>` (characters, fixes, sets …), `teams`, `builds` */
  key: string
  title: string
  rows: ReviewRow[]
}

/**
 * The review dialog's rows: the Workshop items grouped like the Workshop list (Characters, Character fixes, Artifact
 * sets …), then Teams and Builds; empty groups left out, rows in the pack's order.
 */
export function reviewGroups(plan: PackImportPlan, known: readonly WorkshopItem[] = []): ReviewGroup[] {
  const names = [...plan.workshop.map((r) => r.item), ...known]
  type PlanRow = { change: PackChange; notes: string[]; warnings: string[]; switchedOff?: boolean }
  const row = (key: string, name: string, detail: string, r: PlanRow): ReviewRow => ({
    key,
    name,
    detail,
    change: r.change,
    badge: CHANGE_BADGE[r.change],
    switchedOff: r.switchedOff ?? false,
    notes: r.notes,
    warnings: r.warnings,
  })
  const groups: ReviewGroup[] = [
    ...PACK_ITEM_GROUPS.map(
      (g): ReviewGroup => ({
        key: `w-${g.key}`,
        title: g.title,
        rows: plan.workshop
          .filter((r) => g.match(r.item))
          .map((r) => row(`w-${r.item.id}`, r.item.name, itemKindLabel(r.item), r)),
      }),
    ),
    {
      key: 'teams',
      title: 'Teams',
      rows: plan.teams.map((r) =>
        row(
          `t-${r.team.id}`,
          r.team.name,
          `${memberNames(r.team, names) || 'No members'} · ${plural(r.script.versions.length, 'script version')}`,
          r,
        ),
      ),
    },
    {
      key: 'builds',
      title: 'Builds',
      rows: plan.builds.map((r) =>
        row(
          `b-${r.build.id}`,
          r.build.name || 'Saved build',
          `${characterName(r.build.characterKey)} · saved build`,
          r,
        ),
      ),
    },
  ]
  return groups.filter((g) => g.rows.length > 0)
}

function summaryParts(s: PackImportSummary): string[] {
  const parts: string[] = []
  if (s.new) parts.push(`${INT.format(s.new)} new`)
  if (s.copied) parts.push(plural(s.copied, 'copy', 'copies'))
  if (s.kept) parts.push(`${INT.format(s.kept)} kept`)
  if (s.same) parts.push(`${INT.format(s.same)} already here`)
  return parts
}

/** The review's summary line: "3 new · 1 copy · 4 already here · 2 arrive switched off · 2 warnings". */
export function planSummaryText(s: PackImportSummary): string {
  const parts = summaryParts(s)
  if (s.records === 0)
    return parts.length ? `Nothing to import (${parts.join(', ')}).` : 'Nothing to import: the pack is empty.'
  if (s.switchedOff)
    parts.push(`${INT.format(s.switchedOff)} ${s.switchedOff === 1 ? 'arrives' : 'arrive'} switched off`)
  if (s.warnings) parts.push(plural(s.warnings, 'warning'))
  return parts.join(' · ')
}

/** Whether the review's Import button does anything. */
export function canImport(plan: PackImportPlan): boolean {
  return plan.summary.records > 0
}

/** How to switch on what an import wrote switched off ('' when nothing). */
export function switchedOffText(n: number): string {
  if (n === 0) return ''
  return n === 1
    ? '1 item arrived switched off: to use it, open it in the Workshop, set its status to Active and save.'
    : `${INT.format(n)} items arrived switched off: to use one, open it in the Workshop, set its status to Active and save.`
}

/**
 * Status line after an import: "Pack imported into Database 1: 3 new, 1 copy, 4 already here." (Workshop: "Workshop
 * items imported into …"), then how to switch on the items that arrived switched off.
 */
export function importedText(s: PackImportSummary, slot: string, scope: PackImportScope = 'all'): string {
  if (s.records === 0)
    return scope === 'workshop'
      ? `Nothing imported: the pack's Workshop items are already in ${slot}.`
      : `Nothing imported: everything in the pack is already in ${slot}.`
  const what = scope === 'workshop' ? 'Workshop items imported' : 'Pack imported'
  const off = switchedOffText(s.switchedOff)
  return `${what} into ${slot}: ${summaryParts(s).join(', ')}.${off ? ` ${off}` : ''}`
}
