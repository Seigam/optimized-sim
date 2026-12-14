import { type CharacterKey, isCharacterKey } from '@genshin-optimizer/gi/consts'
import { getCharStat } from '@genshin-optimizer/gi/stats'
import {
  defaultScriptOptions,
  type LoadoutRef,
  type MemberKey,
  newId,
  type Script,
  type ScriptOptions,
  type SetOverride,
  type Team,
  type TeamWorkshopSelection,
  type WeaponOverride,
  type WorkshopItem,
} from '@osim/core'
import type { SlotDB } from '../schema'
import { monotonicNow, stripUndefined } from '../util'
import { normalizeScriptOptions } from './scripts'

export interface NewTeamInput {
  name: string
  members?: MemberKey[]
  tags?: string[]
  workshop?: Partial<TeamWorkshopSelection>
  loadouts?: Team['loadouts']
  /** per member: set bonus override (only members' entries are kept) */
  setOverrides?: Team['setOverrides']
  /** per member: weapon override (only members' entries whose weapon type matches are kept) */
  weaponOverrides?: Team['weaponOverrides']
  /** First script version (defaults: empty rotation, default options). */
  rotation?: string
  options?: Partial<ScriptOptions>
}

export type TeamPatch = Partial<Omit<Team, 'id' | 'createdAt' | 'scriptId'>>

export const MAX_TEAM_MEMBERS = 4

function checkMembers(members: readonly MemberKey[]): void {
  if (members.length > MAX_TEAM_MEMBERS) throw new Error(`A team has at most ${MAX_TEAM_MEMBERS} members`)
  if (new Set(members).size !== members.length) throw new Error('A team cannot have the same member twice')
}

/** Loadouts for `members`: keep the given ones, `equipped` for the rest, drop non-members. */
export function normalizeLoadouts(members: readonly MemberKey[], loadouts: Team['loadouts'] = {}): Team['loadouts'] {
  const out: Team['loadouts'] = {}
  for (const m of members) out[m] = loadouts[m] ?? ({ kind: 'equipped' } satisfies LoadoutRef)
  return out
}

/** Set overrides of `members` only (copied); undefined when none is left. */
export function normalizeSetOverrides(members: readonly MemberKey[], overrides: Team['setOverrides']): Team['setOverrides'] {
  if (!overrides) return undefined
  const out: NonNullable<Team['setOverrides']> = {}
  for (const m of members) {
    const ov = overrides[m]
    if (ov) out[m] = structuredClone(ov)
  }
  return Object.keys(out).length ? out : undefined
}

/** Whether a set override uses the Workshop (beta) set `setId`. */
export function setOverrideUses(ov: SetOverride | undefined, setId: string): boolean {
  if (!ov || ov.kind === 'none') return false
  const picks = ov.kind === '4pc' ? [ov.set] : ov.sets
  return picks.some((p) => p.kind === 'beta' && p.setId === setId)
}

/** A team's set overrides without the ones that use the beta set `setId` (undefined = unchanged). */
export function setOverridesWithout(team: Pick<Team, 'setOverrides'>, setId: string): { setOverrides: Team['setOverrides']; cleared: MemberKey[] } | undefined {
  const all = team.setOverrides
  if (!all) return undefined
  const cleared = (Object.keys(all) as MemberKey[]).filter((m) => setOverrideUses(all[m], setId))
  if (!cleared.length) return undefined
  const next: NonNullable<Team['setOverrides']> = { ...all }
  for (const m of cleared) delete next[m]
  return { setOverrides: Object.keys(next).length ? next : undefined, cleared }
}

/** Weapon type of a member: GO's data for real characters, the Workshop item for custom ones (undefined = unknown). */
export function memberWeaponTypeOf(member: MemberKey, items: readonly WorkshopItem[]): string | undefined {
  if (member.startsWith('custom:')) {
    const id = member.slice('custom:'.length)
    const c = items.find((i) => i.kind === 'character' && i.id === id)
    return c?.kind === 'character' ? c.base.weapon : undefined
  }
  if (!isCharacterKey(member)) return undefined
  try {
    return getCharStat(member as CharacterKey).weaponType
  } catch {
    return undefined
  }
}

/**
 * Weapon overrides of `members` only (copied, refinement a whole number 1–5); an override whose beta weapon has another
 * type than the member's weapon is dropped (when both are known). Undefined when none is left.
 */
export function normalizeWeaponOverrides(
  members: readonly MemberKey[],
  overrides: Team['weaponOverrides'],
  items: readonly WorkshopItem[] = [],
): Team['weaponOverrides'] {
  if (!overrides) return undefined
  const out: NonNullable<Team['weaponOverrides']> = {}
  for (const m of members) {
    const ov = overrides[m]
    if (!ov || typeof ov.weaponId !== 'string' || !ov.weaponId) continue
    const w = items.find((i) => i.kind === 'weapon' && i.id === ov.weaponId)
    const type = memberWeaponTypeOf(m, items)
    if (w?.kind === 'weapon' && type && w.weaponType !== type) continue
    const r = Math.min(5, Math.max(1, Math.round(Number(ov.refinement) || 1))) as WeaponOverride['refinement']
    out[m] = { weaponId: ov.weaponId, refinement: r }
  }
  return Object.keys(out).length ? out : undefined
}

/** A team's weapon overrides without the ones that use the beta weapon `weaponId` (undefined = unchanged). */
export function weaponOverridesWithout(
  team: Pick<Team, 'weaponOverrides'>,
  weaponId: string,
): { weaponOverrides: Team['weaponOverrides']; cleared: MemberKey[] } | undefined {
  const all = team.weaponOverrides
  if (!all) return undefined
  const cleared = (Object.keys(all) as MemberKey[]).filter((m) => all[m]?.weaponId === weaponId)
  if (!cleared.length) return undefined
  const next: NonNullable<Team['weaponOverrides']> = { ...all }
  for (const m of cleared) delete next[m]
  return { weaponOverrides: Object.keys(next).length ? next : undefined, cleared }
}

export class TeamsRepo {
  constructor(private readonly db: SlotDB) {}

  /** All teams, most recently changed first. */
  list(): Promise<Team[]> {
    return this.db.teams.orderBy('updatedAt').reverse().toArray()
  }

  get(id: string): Promise<Team | undefined> {
    return this.db.teams.get(id)
  }

  /** Creates a team together with its script (version 1). */
  async create(input: NewTeamInput): Promise<{ team: Team; script: Script }> {
    const members = [...(input.members ?? [])]
    checkMembers(members)
    const now = monotonicNow()
    const teamId = newId('team')
    const scriptId = newId('script')
    const overrides = normalizeSetOverrides(members, input.setOverrides)
    const weaponOverrides = input.weaponOverrides
      ? normalizeWeaponOverrides(members, input.weaponOverrides, await this.db.workshop.toArray())
      : undefined
    const team: Team = {
      id: teamId,
      name: input.name.trim() || 'New team',
      members,
      loadouts: normalizeLoadouts(members, input.loadouts),
      scriptId,
      workshop: {
        buffIds: [...(input.workshop?.buffIds ?? [])],
        customCharacterIds: [...(input.workshop?.customCharacterIds ?? [])],
        ...(input.workshop?.enemyId ? { enemyId: input.workshop.enemyId } : {}),
      },
      ...(overrides ? { setOverrides: overrides } : {}),
      ...(weaponOverrides ? { weaponOverrides } : {}),
      tags: [...(input.tags ?? [])],
      createdAt: now,
      updatedAt: now,
    }
    const script: Script = {
      id: scriptId,
      teamId,
      versions: [
        {
          n: 1,
          rotation: input.rotation ?? '',
          options: normalizeScriptOptions({ ...defaultScriptOptions, ...stripUndefined(input.options ?? {}) }),
          createdAt: now,
        },
      ],
    }
    await this.db.transaction('rw', this.db.teams, this.db.scripts, async () => {
      await this.db.teams.add(team)
      await this.db.scripts.add(script)
    })
    return { team, script }
  }

  /** Applies `patch` (or the result of `fn`) and bumps `updatedAt`. */
  async update(id: string, patch: TeamPatch | ((team: Team) => TeamPatch)): Promise<Team> {
    return this.db.transaction('rw', this.db.teams, this.db.workshop, async () => {
      const team = await this.db.teams.get(id)
      if (!team) throw new Error(`Team ${id} not found`)
      const p = typeof patch === 'function' ? patch(team) : patch
      const members = p.members ?? team.members
      checkMembers(members)
      const next: Team = {
        ...team,
        ...stripUndefined(p),
        members,
        loadouts: normalizeLoadouts(members, p.loadouts ?? team.loadouts),
        updatedAt: Math.max(monotonicNow(), team.updatedAt + 1),
      }
      // set overrides: `setOverrides: {}` clears them all; members that left the team lose theirs
      const overrides = normalizeSetOverrides(members, 'setOverrides' in p ? p.setOverrides : team.setOverrides)
      if (overrides) next.setOverrides = overrides
      else delete next.setOverrides
      // weapon overrides: the same, and a beta weapon of another type than the member's is dropped
      const wSource = 'weaponOverrides' in p ? p.weaponOverrides : team.weaponOverrides
      const weaponOverrides = wSource ? normalizeWeaponOverrides(members, wSource, await this.db.workshop.toArray()) : undefined
      if (weaponOverrides) next.weaponOverrides = weaponOverrides
      else delete next.weaponOverrides
      await this.db.teams.put(next)
      return next
    })
  }

  /** Marks the team as changed (e.g. a new script version was saved). */
  async touch(id: string): Promise<void> {
    await this.db.teams.update(id, { updatedAt: monotonicNow() })
  }

  /** Deletes the team and everything that belongs to it (script, runs, results, optimizer jobs, energy run). */
  async delete(id: string): Promise<void> {
    const db = this.db
    await db.transaction(
      'rw',
      [db.teams, db.scripts, db.runs, db.run_results, db.run_samples, db.optimize_jobs, db.energy_needs],
      async () => {
        await db.teams.delete(id)
        await db.scripts.where('teamId').equals(id).delete()
        await db.runs.where('teamId').equals(id).delete()
        await db.run_results.where('teamId').equals(id).delete()
        await db.run_samples.where('teamId').equals(id).delete()
        await db.optimize_jobs.where('teamId').equals(id).delete()
        await db.energy_needs.delete(id)
      }
    )
  }

  /** Copies a team and its current script version (not its runs). */
  async duplicate(id: string, name?: string): Promise<{ team: Team; script: Script }> {
    const team = await this.db.teams.get(id)
    if (!team) throw new Error(`Team ${id} not found`)
    const script = await this.db.scripts.get(team.scriptId)
    const current = script?.versions[script.versions.length - 1]
    return this.create({
      name: name ?? `${team.name} (copy)`,
      members: team.members,
      tags: team.tags,
      workshop: team.workshop,
      loadouts: team.loadouts,
      ...(team.setOverrides ? { setOverrides: team.setOverrides } : {}),
      ...(team.weaponOverrides ? { weaponOverrides: team.weaponOverrides } : {}),
      ...(current ? { rotation: current.rotation, options: current.options } : {}),
    })
  }
}
