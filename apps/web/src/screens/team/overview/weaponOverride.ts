// The "Weapon" popover of a member card (EN-Team): Team.weaponOverrides values, the beta weapons a member can wield
// (Workshop weapons of the member's weapon type that are not switched off) and the line shown on the card.
import type { WeaponTypeKey } from '@genshin-optimizer/gi/consts'
import type { CustomWeapon, MemberKey, Team, WeaponOverride, WorkshopItem } from '@osim/core'
import { clampRefinement, resolveWeaponOverride, weaponOverrideLabel } from '@osim/workshop'

/** The form of the popover: "" = as equipped, else a beta weapon id; refinement 1–5. */
export interface WeaponOverrideForm {
  weaponId: string
  refinement: WeaponOverride['refinement']
}

/** The form for a member: its override, or "as equipped" (refinement R1 preselected). */
export function weaponFormOf(ov: WeaponOverride | undefined): WeaponOverrideForm {
  return ov ? { weaponId: ov.weaponId, refinement: clampRefinement(ov.refinement) } : { weaponId: '', refinement: 1 }
}

/** The override the form stands for: undefined = as equipped. */
export function weaponOverrideOf(form: WeaponOverrideForm): WeaponOverride | undefined {
  return form.weaponId ? { weaponId: form.weaponId, refinement: clampRefinement(form.refinement) } : undefined
}

/** The team's weapon overrides with `member`'s replaced (undefined = removed); `{}` when none is left (clears them). */
export function withMemberWeaponOverride(
  team: Partial<Pick<Team, 'weaponOverrides'>>,
  member: MemberKey,
  ov: WeaponOverride | undefined,
): NonNullable<Team['weaponOverrides']> {
  const next: NonNullable<Team['weaponOverrides']> = { ...(team.weaponOverrides ?? {}) }
  if (ov) next[member] = ov
  else delete next[member]
  return next
}

/** Workshop beta weapons a member of `type` can wield (same type, not switched off), as stored. */
export function pickableBetaWeapons(items: readonly WorkshopItem[], type: WeaponTypeKey | undefined): CustomWeapon[] {
  return items.filter(
    (i): i is CustomWeapon =>
      i.kind === 'weapon' && i.status !== 'off' && (type === undefined || i.weaponType === type),
  )
}

export interface WeaponLine {
  /** "Beyond the Chrysalis R5", "Beta · new sword R5" */
  text: string
  /** badge on the card: a beta weapon is used, or a broken override */
  badge?: { text: string; tone: 'warn' | 'danger'; title?: string }
}

/** What the member card shows for a member's weapon. `equipped` is the line of the equipped weapon. */
export function weaponLine(
  ov: WeaponOverride | undefined,
  equipped: string,
  items: readonly WorkshopItem[],
  member?: MemberKey,
): WeaponLine {
  if (!ov) return { text: equipped }
  const r = resolveWeaponOverride(ov, items, member)
  const text = weaponOverrideLabel(ov, items)
  if (r.problem) return { text, badge: { text: 'Beta weapon · problem', tone: 'danger', title: r.problem } }
  return {
    text,
    badge: { text: 'Beta weapon', tone: 'warn', title: `Instead of ${equipped} (Lv 90/90; artifacts stay)` },
  }
}
