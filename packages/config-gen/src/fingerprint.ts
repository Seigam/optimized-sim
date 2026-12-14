// Input fingerprint of a run (docs/analysis/03-data-model.md §1.2) and the human reasons a run is
// out of date. A member digest is seven short hashes joined by "." — character, weapon, flower,
// plume, sands, goblet, circlet — so the reasons can say what changed ("Bennett's goblet changed").
import { type ArtifactSlotKey, allArtifactSlotKeys, type CharacterKey } from '@genshin-optimizer/gi/consts'
import {
  hashString,
  type InputFingerprint,
  type MemberKey,
  type Run,
  type ScriptVersion,
  type StaleReason,
} from '@osim/core'
import { artifactSlotName, type CharacterEquipment, characterName } from '@osim/inventory'

const PARTS = ['character', 'weapon', ...allArtifactSlotKeys] as const
type Part = (typeof PARTS)[number]

/** Member digest when the script writes the member's build (`<name> char …;`): the script hash covers it. */
export const SCRIPT_BUILD_DIGEST = 'script'

/** Digest of what a member's simulation depends on (location/lock are ignored). */
export function equipmentDigest(eq: CharacterEquipment | undefined): string {
  if (!eq) return 'missing'
  const c = eq.character
  const w = eq.weapon
  const parts = [
    hashString(
      JSON.stringify([c.key, c.level, c.ascension, c.constellation, c.talent.auto, c.talent.skill, c.talent.burst]),
    ),
    w ? hashString(JSON.stringify([w.key, w.level, w.ascension, w.refinement])) : '-',
    ...allArtifactSlotKeys.map((slot) => {
      const a = eq.artifacts[slot]
      if (!a) return '-'
      return hashString(
        JSON.stringify([
          a.setKey,
          a.slotKey,
          a.rarity,
          a.level,
          a.mainStatKey,
          a.substats.map((s) => [s.key, s.value]),
        ]),
      )
    }),
  ]
  return parts.join('.')
}

/**
 * Hash of what a version runs with. Options added later enter it only when they differ from their default (starting
 * energy: only `'empty'`), so the hash of every existing run stays the same.
 */
export function scriptHash(version: Pick<ScriptVersion, 'rotation' | 'options'>): string {
  const o = version.options
  const startEnergy = o.startEnergy === 'empty' ? '|start_energy=0' : ''
  return hashString(`${version.rotation}\n${o.iterations}|${o.swapDelay}|${o.extraOptions ?? ''}${startEnergy}`)
}

export interface StaleNames {
  /** display name of a member (default: GO character name; custom members: "Custom character") */
  member?: (m: MemberKey) => string
  /** display name of a Workshop item */
  workshop?: (id: string) => string | undefined
  /** current script version number, for "Script changed (v3 → v4)" */
  currentScriptVersion?: number
}

function defaultMemberName(m: MemberKey): string {
  if (m.startsWith('custom:')) return 'Custom character'
  try {
    return characterName(m as CharacterKey)
  } catch {
    return m
  }
}

const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`)

/** Why `run` no longer matches the current inputs; empty = up to date. */
export function staleReasons(
  run: Pick<Run, 'fingerprint' | 'scriptVersion'>,
  current: InputFingerprint,
  names: StaleNames = {},
): StaleReason[] {
  const out: StaleReason[] = []
  const name = names.member ?? defaultMemberName
  const before = run.fingerprint
  const was = before.characters ?? {}
  const now = current.characters

  for (const m of Object.keys(now) as MemberKey[]) {
    const a = was[m]
    const b = now[m]
    if (a === undefined) {
      out.push({ kind: 'character', member: m, text: `${name(m)} was added to the team` })
      continue
    }
    if (a === b || b === undefined) continue
    if (m.startsWith('custom:')) continue // custom members change through their Workshop item
    if (a === SCRIPT_BUILD_DIGEST || b === SCRIPT_BUILD_DIGEST) continue // build moved into / out of the script: "Script changed"
    out.push({ kind: 'character', member: m, text: memberChange(name(m), a, b) })
  }
  for (const m of Object.keys(was) as MemberKey[]) {
    if (!(m in now)) out.push({ kind: 'character', member: m, text: `${name(m)} was removed from the team` })
  }
  // set overrides (missing in older runs = none)
  const ovWas = before.setOverrides ?? {}
  const ovNow = current.setOverrides ?? {}
  for (const m of new Set([...Object.keys(ovWas), ...Object.keys(ovNow)]) as Set<MemberKey>) {
    if (!(m in now) || was[m] === undefined) continue // added / removed members are reported above
    const a = ovWas[m]
    const b = ovNow[m]
    if (a === b) continue
    out.push({
      kind: 'character',
      member: m,
      text: a === undefined ? `${name(m)} got a set bonus override` : b === undefined ? `${possessive(name(m))} set bonus override was removed` : `${possessive(name(m))} set bonus override changed`,
    })
  }
  // weapon overrides (missing in older runs = none)
  const wWas = before.weaponOverrides ?? {}
  const wNow = current.weaponOverrides ?? {}
  for (const m of new Set([...Object.keys(wWas), ...Object.keys(wNow)]) as Set<MemberKey>) {
    if (!(m in now) || was[m] === undefined) continue
    const a = wWas[m]
    const b = wNow[m]
    if (a === b) continue
    out.push({
      kind: 'character',
      member: m,
      text: a === undefined ? `${name(m)} got a beta weapon` : b === undefined ? `${possessive(name(m))} beta weapon was removed` : `${possessive(name(m))} beta weapon changed`,
    })
  }

  if (before.scriptHash !== current.scriptHash) {
    const cur = names.currentScriptVersion
    out.push({
      kind: 'script',
      text:
        cur !== undefined && cur !== run.scriptVersion
          ? `Script changed (v${run.scriptVersion} → v${cur})`
          : 'Script changed',
    })
  }

  const wsBefore = before.workshop ?? {}
  const wsNow = current.workshop
  const wsName = (id: string) => names.workshop?.(id) ?? 'A Workshop item'
  for (const id of Object.keys(wsNow)) {
    if (wsBefore[id] === undefined) out.push({ kind: 'workshop', itemId: id, text: `${wsName(id)} was added` })
    else if (wsBefore[id] !== wsNow[id]) out.push({ kind: 'workshop', itemId: id, text: `${wsName(id)} changed` })
  }
  for (const id of Object.keys(wsBefore)) {
    if (wsNow[id] === undefined) out.push({ kind: 'workshop', itemId: id, text: `${wsName(id)} was removed` })
  }

  if (before.engineVersion && current.engineVersion && before.engineVersion !== current.engineVersion)
    out.push({ kind: 'engine', text: 'The simulation engine was updated' })
  return out
}

function memberChange(name: string, a: string, b: string): string {
  const pa = a.split('.')
  const pb = b.split('.')
  if (a === 'missing' || b === 'missing')
    return b === 'missing' ? `${name} is no longer in the inventory` : `${name} changed`
  if (pa.length !== PARTS.length || pb.length !== PARTS.length) return `${possessive(name)} equipment changed`
  const changed = PARTS.filter((_, i) => pa[i] !== pb[i]) as Part[]
  const slots = changed.filter((p): p is ArtifactSlotKey => p !== 'character' && p !== 'weapon')
  const bits: string[] = []
  if (changed.includes('character')) bits.push('level, constellation or talents')
  if (changed.includes('weapon')) bits.push('weapon')
  if (slots.length === 1 && slots[0]) bits.push(`artifact (${artifactSlotName(slots[0], true).toLowerCase()})`)
  else if (slots.length > 1) bits.push(`artifacts (${slots.length})`)
  if (bits.length === 0) return `${name} changed`
  if (bits.length === 1 && bits[0] === 'level, constellation or talents')
    return `${name} changed (level, constellation or talents)`
  return `${possessive(name)} ${joinAnd(bits)} changed`
}

function joinAnd(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? ''
  return `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
}

/** One line for warnings: the first reason, plus how many more. */
export function staleSummary(reasons: readonly StaleReason[]): string | undefined {
  const first = reasons[0]
  if (!first) return undefined
  return reasons.length === 1 ? first.text : `${first.text} (+${reasons.length - 1} more)`
}
