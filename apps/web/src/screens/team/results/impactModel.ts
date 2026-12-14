// View model of the Buff impact table (card and stint dialog): buffs grouped by the team member they come from (kit,
// weapon, set) or listed one by one, top rows first. No React.
import type { BuffImpactRow, BuffKind, BuffSourceInfo } from '@osim/results'
import type { ResolvedBuff } from './buffUi'

export type ImpactView = 'source' | 'buff'

/** Buffs shown in the "By buff" view before "Show all". */
export const TOP_BUFFS = 10

/** Group of buffs without a team member (resonance, enemy, unknown sources). */
export const OTHER_GROUP = 'other'

/** Rows with an effect (or an unknown one) first; the rest behind "Show … without effect". */
export const hasImpact = (r: BuffImpactRow) => r.hits > 0 || r.unknown > 0

/** Group of a buff: the team member it belongs to (a weapon's / set's holder) or `OTHER_GROUP`. */
export function sourceGroupId(source: BuffSourceInfo | undefined): string {
  return source?.charIndex !== undefined ? `m${source.charIndex}` : OTHER_GROUP
}

/** Team index of a `sourceGroupId` group; undefined for `OTHER_GROUP`. */
export function groupMember(group: string): number | undefined {
  const m = /^m(\d+)$/.exec(group)
  return m ? Number(m[1]) : undefined
}

/** "Celestial Gift · Nicole" → "Celestial Gift" (weapon / set labels carry the holder). */
const ownName = (label: string) => label.split(' · ')[0] ?? label

/**
 * What one buff is within its group, short: "kit" for the character's own buffs, else the weapon / set / resonance
 * name; "unknown source" when no resolver knows it.
 */
export function buffPartLabel(source: BuffSourceInfo | undefined): string {
  if (!source || source.owner === 'unknown') return 'unknown source'
  if (source.owner === 'character') return 'kit'
  return ownName(source.label)
}

/** Distinct parts of a group in the order of its keys: ["kit", "Pingmo's polearm (beta, unnamed)", "Empyrean Sojourn"]. */
export function groupParts(
  keys: readonly string[],
  kindOf: (key: string) => BuffKind,
  resolve: (key: string, kind: BuffKind) => ResolvedBuff,
): string[] {
  const out: string[] = []
  for (const k of keys) {
    const p = buffPartLabel(resolve(k, kindOf(k)).source)
    if (!out.includes(p)) out.push(p)
  }
  return out
}

/**
 * The source text of a buff row, short. In the "By source" view the group already names the member, so only the part
 * is left ("C6", "4pc · Celestial Gift", "Pingmo's polearm"); "By buff" shows the label too ("Pingmo · C6").
 */
export function shortSource(source: BuffSourceInfo | undefined, inGroup: boolean): string {
  if (!source) return inGroup ? 'unknown source' : '—'
  if (!inGroup) return source.detail ? `${source.label} · ${source.detail}` : source.label
  if (source.owner === 'character') return source.detail ?? 'kit'
  // "Workshop" says where a beta item is defined; inside a member's group the item name is enough
  const detail = (source.detail ?? '')
    .split(' · ')
    .filter((p) => p && p !== 'Workshop')
    .join(' · ')
  const name = ownName(source.label)
  return detail ? `${name} · ${detail}` : name
}

/** Rows up to `limit` unless `showAll`, and how many are left out. */
export function topRows<T>(rows: readonly T[], showAll: boolean, limit = TOP_BUFFS): { shown: T[]; hidden: number } {
  if (showAll || rows.length <= limit) return { shown: [...rows], hidden: 0 }
  return { shown: rows.slice(0, limit), hidden: rows.length - limit }
}

/** "Everyone" when every damage dealer of the range received it (and there are several), else the indexes. */
export function receiversText(receivers: readonly number[], dealers: readonly number[]): 'everyone' | 'none' | number[] {
  if (receivers.length === 0) return 'none'
  if (dealers.length > 1 && dealers.every((d) => receivers.includes(d))) return 'everyone'
  return [...receivers]
}
