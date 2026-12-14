// The "Set bonus" popover of a member card (EN-Team): its form ↔ Team.setOverrides values, the set options
// (Workshop beta sets first, then the game sets the engine implements) and the line shown on the card.
import type { ArtifactSetKey } from '@genshin-optimizer/gi/consts'
import type { CustomArtifactSet, MemberKey, SetOverride, SetPick, Team, WorkshopItem } from '@osim/core'
import { overrideParts, resolveSetOverride, setOverrideLabel } from '@osim/workshop'

export type SetMode = 'equipped' | 'none' | '4pc' | '2+2'

export interface SetOverrideForm {
  mode: SetMode
  /** pick values ("beta:<id>" / "game:<GO key>") of the 4-piece set or the first 2+2 set */
  a: string | undefined
  /** the second 2+2 set */
  b: string | undefined
}

export const pickValue = (p: SetPick): string => (p.kind === 'beta' ? `beta:${p.setId}` : `game:${p.set}`)

export function pickOf(value: string | undefined): SetPick | undefined {
  if (!value) return undefined
  if (value.startsWith('beta:') && value.length > 5) return { kind: 'beta', setId: value.slice(5) }
  if (value.startsWith('game:') && value.length > 5) return { kind: 'game', set: value.slice(5) as ArtifactSetKey }
  return undefined
}

/** The form for a member: its override, or "as equipped" with `defaults` preselected for 4-piece / 2+2. */
export function formOf(ov: SetOverride | undefined, defaults: { a?: string | undefined; b?: string | undefined } = {}): SetOverrideForm {
  if (!ov) return { mode: 'equipped', a: defaults.a, b: defaults.b }
  if (ov.kind === 'none') return { mode: 'none', a: defaults.a, b: defaults.b }
  if (ov.kind === '4pc') return { mode: '4pc', a: pickValue(ov.set), b: defaults.b }
  return { mode: '2+2', a: pickValue(ov.sets[0]), b: pickValue(ov.sets[1]) }
}

/** The override the form stands for: undefined = as equipped, null = incomplete (a set is missing, or 2+2 twice the same). */
export function overrideOf(form: SetOverrideForm): SetOverride | undefined | null {
  if (form.mode === 'equipped') return undefined
  if (form.mode === 'none') return { kind: 'none' }
  const a = pickOf(form.a)
  if (form.mode === '4pc') return a ? { kind: '4pc', set: a } : null
  const b = pickOf(form.b)
  if (!a || !b || form.a === form.b) return null
  return { kind: '2+2', sets: [a, b] }
}

/** The team's set overrides with `member`'s replaced (undefined = removed); `{}` when none is left (clears them). */
export function withMemberOverride(
  team: Partial<Pick<Team, 'setOverrides'>>,
  member: MemberKey,
  ov: SetOverride | undefined,
): NonNullable<Team['setOverrides']> {
  const next: NonNullable<Team['setOverrides']> = { ...(team.setOverrides ?? {}) }
  if (ov) next[member] = ov
  else delete next[member]
  return next
}

/** Workshop beta sets that can be picked (not switched off), newest first as stored. */
export function pickableBetaSets(items: readonly WorkshopItem[]): CustomArtifactSet[] {
  return items.filter((i): i is CustomArtifactSet => i.kind === 'artifactSet' && i.status !== 'off')
}

export interface SetLine {
  /** "Thundersoother ×4", "Beta · new set ×4" */
  text: string
  /** badge on the card: a beta set is used, another override, or a broken override */
  badge?: { text: string; tone: 'warn' | 'jade' | 'danger'; title?: string }
}

/** What the member card shows for a member's set bonus. `equipped` is the line of the pieces' own sets. */
export function setLine(ov: SetOverride | undefined, equipped: string | undefined, items: readonly WorkshopItem[], nameOf: (k: ArtifactSetKey) => string): SetLine {
  if (!ov) return { text: equipped ?? 'No set bonus' }
  const r = resolveSetOverride(ov, items)
  const text = setOverrideLabel(ov, items, nameOf)
  if (r.problems.length) return { text, badge: { text: 'Set override · problem', tone: 'danger', title: r.problems.join('\n') } }
  const beta = overrideParts(ov).some((p) => p.pick.kind === 'beta')
  return { text, badge: beta ? { text: 'Beta set', tone: 'warn' } : { text: 'Set override', tone: 'jade' } }
}
