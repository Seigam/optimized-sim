// Builds GO formula (Pando) calculator entries for one character in a team,
// the same way GO's CharCalcProvider does (gi/formula-ui), from our inventory.
import { toDecimal } from '@genshin-optimizer/common/util'
import {
  allArtifactSetKeys,
  allElementWithPhyKeys,
  allMoveKeys,
  allTravelerKeys,
  type ArtifactSetKey,
  type CharacterKey,
  type ElementWithPhyKey,
  isCharacterKey,
  type SubstatKey,
  type TravelerKey,
} from '@genshin-optimizer/gi/consts'
import {
  artifactsData,
  charData,
  conditionalEntries,
  enemyDebuff,
  getConditional,
  isSheet,
  type Member,
  ownBuff,
  pandoContextEntries,
  readStat,
  type TagMapNodeEntries,
  teamData,
  userBuff,
  weaponData,
  withMember,
  withPreset,
} from '@genshin-optimizer/gi/formula'
import type { CharacterEquipment } from '../inventory'
import { correctionEntries } from './corrections'
import type { FormulaConditional, FormulaOptions, FormulaWeapon, StatBuff } from './types'

export const MEMBERS: readonly Member[] = ['0', '1', '2', '3']

/** critMode presets: one calculator computes avg / crit / non-crit. */
export const CRIT_PRESETS = { avg: 'preset0', crit: 'preset1', nonCrit: 'preset2' } as const

export const DEFAULT_ENEMY_LEVEL = 100
export const DEFAULT_ENEMY_RES = 0.1

export interface MemberSlot {
  src: Member
  key: CharacterKey
  equipment: CharacterEquipment
  /** set bonuses to use instead of the pieces' own sets (FormulaOptions.setCounts) */
  setCounts?: Partial<Record<ArtifactSetKey, number>> | undefined
  /** a weapon to use instead of the equipped one (FormulaOptions.weapons) */
  weapon?: FormulaWeapon | undefined
}

const artSetKeys = new Set<string>(allArtifactSetKeys)
/** A set count entry of artifactsData (`own.common.count`, sheet = set key). */
const isSetCount = (e: TagMapNodeEntries[number]) => e.tag['q'] === 'count' && artSetKeys.has(e.tag['sheet'] as string)

/**
 * Artifact entries: the pieces' stats, and set counts from the pieces — or, with `setCounts`, from that record
 * instead (a set override: the pieces' own sets no longer count; their main stats and substats do).
 */
export function artifactEntries(
  eq: CharacterEquipment,
  setCounts?: Partial<Record<ArtifactSetKey, number>>
): TagMapNodeEntries {
  const artList = Object.values(eq.artifacts)
    .filter((a) => !!a)
    .map((art) => ({
      set: art.setKey,
      stats: [
        { key: art.mainStatKey, value: toDecimal(art.mainStatVal, art.mainStatKey) },
        ...art.substats
          .filter((s): s is typeof s & { key: SubstatKey } => !!s.key)
          .map((s) => ({ key: s.key, value: toDecimal(s.accurateValue || s.value, s.key) })),
      ],
    }))
  const entries = artifactsData(artList)
  if (!setCounts) return entries
  // the override's counts, written by GO's own artifactsData (pieces without stats); its reread entries are dropped
  const pieces = Object.entries(setCounts).flatMap(([set, n]) =>
    Array.from({ length: Math.max(0, Math.min(5, Math.round(n ?? 0))) }, () => ({ set: set as ArtifactSetKey, stats: [] }))
  )
  return [...entries.filter((e) => !isSetCount(e)), ...artifactsData(pieces).filter(isSetCount)]
}

/**
 * A weapon given by its stats (FormulaOptions.weapons): base ATK and the secondary stat as the member's own entries,
 * in the user-buff sheet like character corrections; no weapon sheet, so no passive and no weapon conditionals.
 */
export function betaWeaponEntries(w: FormulaWeapon): TagMapNodeEntries {
  const out: TagMapNodeEntries = [userBuff.base.atk.add(w.baseAtk)]
  if (w.substat && w.substat.value) {
    const premod = userBuff.premod as unknown as Parameters<typeof readStat>[0]
    out.push(readStat(premod, w.substat.key as never).add(toDecimal(w.substat.value, w.substat.key)))
  }
  return out
}

/**
 * Character + weapon + artifact entries for one member (GO's memberAndEquipmentEntries). With `weapon`, that weapon
 * replaces the equipped one (a weapon override).
 */
export function memberEntries(
  src: Member,
  eq: CharacterEquipment,
  setCounts?: Partial<Record<ArtifactSetKey, number>>,
  weapon?: FormulaWeapon
): TagMapNodeEntries {
  return withMember(
    src,
    ...charData(eq.character),
    ...(weapon ? betaWeaponEntries(weapon) : eq.weapon ? weaponData(eq.weapon) : []),
    ...artifactEntries(eq, setCounts)
  )
}

const moveKeys = new Set<string>(allMoveKeys)
const eleKeys = new Set<string>(allElementWithPhyKeys)
/** `premod` stats of gi/formula (data/util listing `stats` + shield_), minus dmg_/res_ (need an element). */
const premodStats = new Set<string>([
  'hp',
  'hp_',
  'atk',
  'atk_',
  'def',
  'def_',
  'eleMas',
  'enerRech_',
  'critRate_',
  'critDMG_',
  'heal_',
  'incHeal_',
  'atkSPD_',
  'moveSPD_',
  'weakspotDMG_',
  'staminaChargedDec_',
  'shield_',
])

/** Entries for one extra stat; undefined if the stat key is unknown. */
function buffEntries(buff: StatBuff, members: readonly MemberSlot[], main: Member): TagMapNodeEntries | undefined {
  const { stat } = buff
  const value = toDecimal(buff.value, stat)
  // enemy debuffs
  if (stat === 'def_shred_') return [enemyDebuff.common.defRed_.add(value)]
  if (stat === 'res_shred_') return [enemyDebuff.common.preRes.add(-value)]
  const resEle = /^([a-z]+)_res_shred_$/.exec(stat)?.[1]
  if (resEle) return eleKeys.has(resEle) ? [enemyDebuff.common.preRes.with('ele', resEle as ElementWithPhyKey).add(-value)] : undefined

  const premod = userBuff.premod
  let entry: TagMapNodeEntries[number]
  const prefix = /^([a-z]+)_dmg_$/.exec(stat)?.[1]
  if (prefix && moveKeys.has(prefix)) entry = premod.dmg_.with('move', prefix as (typeof allMoveKeys)[number]).add(value)
  else if (prefix && eleKeys.has(prefix)) entry = readStat(premod, stat as never).add(value)
  else if (stat === 'dmg_') entry = premod.dmg_.add(value)
  else if (premodStats.has(stat))
    entry = (premod as unknown as Record<string, { add(v: number): TagMapNodeEntries[number] }>)[stat]!.add(value)
  else return undefined

  const target = buff.target ?? 'self'
  const srcs =
    target === 'self' ? [main] : target === 'team' ? members.map((m) => m.src) : members.filter((m) => m.key === target).map((m) => m.src)
  return srcs.flatMap((src) => withMember(src, entry))
}

/** Parses the record form `"<sheet>:<name>"` / `"<sheet>:<name>@<src>"`. */
export function conditionalsFromRecord(rec: Readonly<Record<string, number | boolean | string>>): FormulaConditional[] {
  const out: FormulaConditional[] = []
  for (const [k, value] of Object.entries(rec)) {
    const [left, src] = k.split('@')
    const i = left?.indexOf(':') ?? -1
    if (!left || i <= 0) continue
    const c: FormulaConditional = { sheet: left.slice(0, i), name: left.slice(i + 1), value }
    if (src && isCharacterKey(src)) c.src = src
    out.push(c)
  }
  return out
}

/** Record key for a conditional (inverse of conditionalsFromRecord). */
export function conditionalRecordKey(c: { sheet: string; name: string; src?: CharacterKey | undefined }): string {
  return c.src ? `${c.sheet}:${c.name}@${c.src}` : `${c.sheet}:${c.name}`
}

/** Member that provides a sheet's conditionals by default. */
function defaultSrc(sheet: string, members: readonly MemberSlot[]): Member {
  const byChar = members.find((m) => m.key === sheet || (sheet === 'Traveler' && (allTravelerKeys as readonly string[]).includes(m.key)))
  if (byChar) return byChar.src
  const byWeapon = members.find((m) => !m.weapon && m.equipment.weapon?.key === sheet)
  if (byWeapon) return byWeapon.src
  const bySet = members.find((m) =>
    m.setCounts ? (m.setCounts[sheet as ArtifactSetKey] ?? 0) > 0 : Object.values(m.equipment.artifacts).some((a) => a?.setKey === sheet)
  )
  if (bySet) return bySet.src
  return '0'
}

function conditionalValue(sheet: string, name: string, value: number | boolean | string): number | undefined {
  const meta = getConditional(sheet, name)
  if (!meta) return undefined
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    if (meta.type !== 'list') {
      const n = Number(value)
      return Number.isFinite(n) ? n : undefined
    }
    const i = meta.list.indexOf(value)
    return i >= 0 ? i + 1 : undefined
  }
  return Number.isFinite(value) ? value : undefined
}

function conditionalEntriesFor(
  list: readonly FormulaConditional[],
  members: readonly MemberSlot[],
  warnings: string[]
): TagMapNodeEntries {
  const out: TagMapNodeEntries = []
  const srcOf = (key: CharacterKey) => members.find((m) => m.key === key)?.src
  for (const c of list) {
    if (!isSheet(c.sheet)) {
      warnings.push(`Unknown conditional sheet "${c.sheet}"`)
      continue
    }
    const value = conditionalValue(c.sheet, c.name, c.value)
    if (value === undefined) {
      warnings.push(`Unknown conditional or value: ${c.sheet}:${c.name}`)
      continue
    }
    const src = c.src ? srcOf(c.src) : defaultSrc(c.sheet, members)
    if (!src) {
      warnings.push(`Conditional ${c.sheet}:${c.name}: ${c.src} is not in the team`)
      continue
    }
    let dst: Member | null = null
    if (c.dst) {
      const d = srcOf(c.dst)
      if (!d) {
        warnings.push(`Conditional ${c.sheet}:${c.name}: ${c.dst} is not in the team`)
        continue
      }
      dst = d
    }
    out.push(conditionalEntries(c.sheet, src, dst)(c.name as never, value))
  }
  return out
}

function enemyEntries(opts: FormulaOptions): TagMapNodeEntries {
  const e = opts.enemy ?? {}
  const out: TagMapNodeEntries = [
    enemyDebuff.common.lvl.add(e.level ?? DEFAULT_ENEMY_LEVEL),
    enemyDebuff.common.defRed_.add(e.defRed_ ?? 0),
    enemyDebuff.common.defIgn.add(e.defIgn ?? 0),
    enemyDebuff.reaction.amp.add(opts.reaction?.amp ?? ''),
    enemyDebuff.reaction.cata.add(opts.reaction?.cata ?? ''),
  ]
  const res = e.resist
  if (res === undefined || typeof res === 'number') out.push(enemyDebuff.common.preRes.add(res ?? DEFAULT_ENEMY_RES))
  else
    for (const ele of allElementWithPhyKeys)
      out.push(enemyDebuff.common.preRes.with('ele', ele).add(res[ele] ?? DEFAULT_ENEMY_RES))
  return out
}

/** All calculator entries for `members[0]` in its team context. */
export function buildEntries(
  members: readonly MemberSlot[],
  opts: FormulaOptions,
  hasCharacter: (key: TravelerKey) => boolean,
  warnings: string[]
): TagMapNodeEntries {
  const memberKeys = members.map((m) => m.src)
  const active = opts.activeCharacter ? members.find((m) => m.key === opts.activeCharacter)?.src : '0'
  const conditionalList = Array.isArray(opts.conditionals)
    ? (opts.conditionals as readonly FormulaConditional[])
    : opts.conditionals
      ? conditionalsFromRecord(opts.conditionals as Readonly<Record<string, number | boolean | string>>)
      : []
  const buffs: TagMapNodeEntries = []
  for (const b of opts.buffs ?? []) {
    const e = buffEntries(b, members, '0')
    if (e) buffs.push(...e)
    else warnings.push(`Unknown buff stat "${b.stat}"`)
  }
  return [
    ...teamData(memberKeys),
    ...members.flatMap((m) => memberEntries(m.src, m.equipment, m.setCounts, m.weapon)),
    // Workshop character corrections (base stats, ascension stat); talent tables are patched in GO's data
    ...correctionEntries(
      members.map((m) => ({ src: m.src, key: m.key, level: m.equipment.character.level, ascension: m.equipment.character.ascension })),
    ),
    ...enemyEntries(opts),
    ...withPreset(CRIT_PRESETS.avg, ownBuff.common.critMode.add('avg')),
    ...withPreset(CRIT_PRESETS.crit, ownBuff.common.critMode.add('crit')),
    ...withPreset(CRIT_PRESETS.nonCrit, ownBuff.common.critMode.add('nonCrit')),
    ...pandoContextEntries({
      memberKeys,
      activeMember: active ?? '0',
      travelerSrcs: members.filter((m) => (allTravelerKeys as readonly string[]).includes(m.key)).map((m) => m.src),
      unlockedTravelers: allTravelerKeys.filter(hasCharacter),
    }),
    ...conditionalEntriesFor(conditionalList, members, warnings),
    ...buffs,
  ]
}
