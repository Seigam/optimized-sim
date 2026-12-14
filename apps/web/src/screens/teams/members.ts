// Display info for team members: real characters (GO keys) and Workshop custom characters
// (`custom:<workshopId>`), plus the live data the team screens share.
import type { CustomCharacter, MemberKey, Run, Script, Team, WorkshopItem } from '@osim/core'
import { type CharacterKey, characterElement, characterName, characterRarity } from '@osim/inventory'
import { getStorage, type StoredRun } from '@osim/storage'
import { elementColor, type ShareSegment } from '@osim/ui'
import { useLiveQuery } from 'dexie-react-hooks'
import { shortCharacterName } from './teamsModel'

export interface MemberInfo {
  member: MemberKey
  kind: 'character' | 'custom'
  /** GO key of a real character (undefined for custom members) */
  charKey: CharacterKey | undefined
  /** "Raiden Shogun" (custom: the Workshop item name) */
  name: string
  /** "Raiden" */
  short: string
  /** GO element key, e.g. 'electro' (undefined when unknown) */
  element: string | undefined
  rarity: number | undefined
  /** the Workshop item of a custom member (undefined when it was deleted) */
  custom: CustomCharacter | undefined
}

export function customIdOf(member: MemberKey): string | undefined {
  return member.startsWith('custom:') ? member.slice('custom:'.length) : undefined
}

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn()
  } catch {
    return undefined
  }
}

/** Name, element and rarity of a member. Custom members are looked up in `items`. */
export function memberInfo(member: MemberKey, items: readonly WorkshopItem[] | undefined): MemberInfo {
  const cid = customIdOf(member)
  if (cid !== undefined) {
    const item = items?.find((i): i is CustomCharacter => i.kind === 'character' && i.id === cid)
    const name = item?.name.trim() || 'Workshop character'
    return {
      member,
      kind: 'custom',
      charKey: undefined,
      name,
      short: name,
      element: item?.base.element,
      rarity: item?.base.rarity,
      custom: item,
    }
  }
  const key = member as CharacterKey
  const name = safe(() => characterName(key)) ?? key
  return {
    member,
    kind: 'character',
    charKey: key,
    name,
    short: shortCharacterName(name),
    element: safe(() => characterElement(key)),
    rarity: safe(() => characterRarity(key)),
    custom: undefined,
  }
}

/** Element color of a member (neutral grey when unknown). */
export function memberColor(info: Pick<MemberInfo, 'element'>): string {
  return elementColor(info.element)
}

/** DPS share segments of a run (team order), colored by element. Empty without a run. */
export function runShareSegments(
  run: Pick<Run, 'summary'> | null | undefined,
  members: readonly MemberInfo[],
  items: readonly WorkshopItem[] | undefined,
): ShareSegment[] {
  if (!run) return []
  return run.summary.characters.map((c) => {
    const info = c.member ? (members.find((m) => m.member === c.member) ?? memberInfo(c.member, items)) : undefined
    return {
      key: c.member ?? c.key,
      label: info?.short ?? c.key,
      value: Math.max(0, c.share),
      color: elementColor(info?.element),
    }
  })
}

// ---------------------------------------------------------------------------
// Live data
// ---------------------------------------------------------------------------

export interface TeamRow {
  team: Team
  /** manual / compare runs, newest first */
  runs: StoredRun[]
  script: Script | undefined
}

/** Every team with its runs (manual / compare) and script, in one live query. Undefined while loading. */
export function useTeamRows(): TeamRow[] | undefined {
  return useLiveQuery(async () => {
    const st = getStorage()
    const teams = await st.teams.list()
    return Promise.all(
      teams.map(async (team) => ({
        team,
        runs: await st.runs.byTeam(team.id, { origin: ['manual', 'compare'] }),
        script: await st.scripts.get(team.scriptId),
      })),
    )
  }, [])
}

/** Current script version number of a script (undefined without versions). */
export function currentVersion(script: Script | null | undefined): number | undefined {
  return script?.versions.at(-1)?.n
}
