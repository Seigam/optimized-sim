// App-side names for the characters of a result: team members → gcsim keys, GO keys for portraits,
// readable weapon names. Shared by the Results and Script screens.

import { memberGcsimKeys as configMemberGcsimKeys } from '@osim/config-gen'
import type { MemberKey, Team, WorkshopItem } from '@osim/core'
import { characterName, getInventory, weaponName } from '@osim/inventory'
import { fromGcsimCharacter, fromGcsimWeapon } from '@osim/keymap'
import { gcsimCharacterAliases } from '@osim/keymap/gcsim.gen'
import { canonicalCharacterKey, type ResultContext } from '@osim/results'

export function isCustomMember(m: MemberKey): m is `custom:${string}` {
  return m.startsWith('custom:')
}

/** Display name of a team member (GO character name or the Workshop character's name). */
export function memberName(m: MemberKey, workshop: readonly WorkshopItem[] | undefined): string {
  if (isCustomMember(m)) {
    const id = m.slice('custom:'.length)
    return workshop?.find((w) => w.id === id)?.name ?? 'Custom character'
  }
  return characterName(m)
}

/**
 * gcsim key of every member as config-gen writes them: canonical gcsim keys for real characters,
 * `osimcustom1…4` for Workshop characters in team order (CLAUDE.md "Cross-package contracts"), and the engine key
 * ("pingmo") for Workshop characters bound to an engine character (needs `workshop`).
 */
export function memberGcsimKeys(
  team: Team,
  workshop?: readonly WorkshopItem[] | undefined,
): Partial<Record<MemberKey, string>> {
  return configMemberGcsimKeys(team.members, getInventory(), workshop)
}

/** Context for @osim/results selectors: member mapping by gcsim key and display names. */
export function resultContextFor(
  team: Team | null | undefined,
  workshop: readonly WorkshopItem[] | undefined,
): ResultContext {
  if (!team) return {}
  const gcsimKeys = memberGcsimKeys(team, workshop)
  const names: Record<string, string> = {}
  for (const m of team.members) {
    names[m] = memberName(m, workshop)
    const k = gcsimKeys[m]
    if (k) names[k] = names[m]
  }
  return { gcsimKeys, names }
}

let aliasIndex: Map<string, string[]> | undefined

/** Every key gcsim accepts for a character besides `key` (canonical + parser aliases, e.g. raiden ↔ raidenshogun). */
export function characterAliases(key: string): string[] {
  if (!aliasIndex) {
    aliasIndex = new Map()
    for (const [alias, canonical] of Object.entries(gcsimCharacterAliases)) {
      const list = aliasIndex.get(canonical) ?? []
      list.push(alias)
      aliasIndex.set(canonical, list)
    }
  }
  const canonical = canonicalCharacterKey(key)
  // long joke aliases ("herexcellency…") are not worth matching
  const aliases = (aliasIndex.get(canonical) ?? []).filter((a) => a.length <= 16)
  return [...new Set([canonical, ...aliases])].filter((k) => k !== key)
}

/** GO character key of a result key (for portraits); undefined for Workshop characters. */
export function goCharacterKey(gcsimKey: string): string | undefined {
  return fromGcsimCharacter(gcsimKey)
}

/** "engulfinglightning" → "Engulfing Lightning". */
export function weaponDisplayName(gcsimKey: string): string {
  const go = fromGcsimWeapon(gcsimKey)
  if (go) return weaponName(go)
  // the engine's generic weapon a Workshop beta weapon runs as (engine/OSIM.md §5.6)
  const beta = /^osimweapon(sword|claymore|polearm|bow|catalyst)$/.exec(gcsimKey)?.[1]
  if (beta) return `Beta ${beta}`
  return gcsimKey ? gcsimKey[0]?.toUpperCase() + gcsimKey.slice(1) : ''
}

/** Name of a result character when no team context is known (GO name if the key maps to one). */
export function resultCharacterName(gcsimKey: string): string {
  const go = fromGcsimCharacter(gcsimKey)
  return go ? characterName(go) : gcsimKey
}
