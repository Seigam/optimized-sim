// Display helpers for the Optimize screen: set colors and short names, stat
// labels, number formats, and the selected build's breakdown model (pure).
import {
  type ArtifactSetKey,
  type ArtifactSlotKey,
  allArtifactSlotKeys,
  type CharacterKey,
} from '@genshin-optimizer/gi/consts'
import type { OptimizeCandidate } from '@osim/core'
import {
  artifactSetName,
  characterName,
  type ICachedArtifact,
  type Inventory,
  isPercentStat,
  weaponName,
} from '@osim/inventory'
import {
  activeSetBonuses,
  type PieceSource,
  pieceSource,
  setCountsOf,
  type TakenPiece,
  takenPieces,
} from '@osim/optimizer'
import { useEffect, useState } from 'react'

export const nf0 = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
export const nf1 = new Intl.NumberFormat('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export function fmtInt(n: number | undefined): string {
  return n === undefined || !Number.isFinite(n) ? '—' : nf0.format(n)
}

/** +6.1% / −2.0% */
export function fmtDelta(ratio: number): string {
  const pct = ratio * 100
  const s = nf1.format(Math.abs(pct))
  return `${pct >= 0 ? '+' : '−'}${s}%`
}

export function ordinal(n: number): string {
  const s = n % 100
  if (s >= 11 && s <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

// ---------- sets ----------

// Categorical colors for artifact sets (data colors, like element colors). The three
// sets of the design keep their design colors; others get a stable color from the key.
const PINNED: Partial<Record<string, string>> = {
  EmblemOfSeveredFate: '#E26D5C',
  GladiatorsFinale: '#B9BEC8',
  NoblesseOblige: '#E8B04B',
}
const PALETTE = [
  '#5FA8D3',
  '#9BD14B',
  '#A982E0',
  '#4CC3B5',
  '#F2C04D',
  '#E58FB6',
  '#8FD6F0',
  '#D9895B',
  '#7FB2FF',
  '#C7B37E',
  '#6FB28A',
  '#B27FD9',
]

export function setColor(set: string | undefined): string {
  if (!set) return 'var(--color-dim)'
  const pinned = PINNED[set]
  if (pinned) return pinned
  let h = 0
  for (let i = 0; i < set.length; i++) h = (h * 31 + set.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]!
}

const SHORT_OVERRIDES: Partial<Record<string, string>> = {
  PaleFlame: 'Pale Flame',
  HeartOfDepth: 'Heart of Depth',
  ShimenawasReminiscence: 'Shimenawa',
  GoldenTroupe: 'Golden Troupe',
  WanderersTroupe: 'Wanderer',
}

/** "Emblem", "Gladiator", "Noblesse" … */
export function setShortName(set: ArtifactSetKey): string {
  const o = SHORT_OVERRIDES[set]
  if (o) return o
  const full = artifactSetName(set)
  const first = full.split(/\s+/)[0]?.replace(/['’]s$/, '') ?? full
  return first.length >= 5 ? first : full
}

// ---------- stats ----------

const ELE = /^([a-z]+)_dmg_$/
const MAIN_SHORT: Record<string, string> = {
  hp: 'HP',
  atk: 'ATK',
  hp_: 'HP%',
  atk_: 'ATK%',
  def_: 'DEF%',
  eleMas: 'EM',
  enerRech_: 'ER',
  critRate_: 'Crit Rate',
  critDMG_: 'Crit DMG',
  heal_: 'Healing',
}

/** Main stat in the results table: "ER", "ATK%", "Electro", "Crit DMG". */
export function mainStatShort(key: string | undefined): string {
  if (!key) return '—'
  const ele = ELE.exec(key)?.[1]
  if (ele) return ele[0]!.toUpperCase() + ele.slice(1)
  return MAIN_SHORT[key] ?? key
}

const TILE_LABEL: Record<string, string> = { ...MAIN_SHORT, hp_: 'HP', atk_: 'ATK', def_: 'DEF', def: 'DEF' }
/** Main stat on a slot tile: "HP 4,780", "ER 51.8%", "Electro 46.6%". */
export function mainStatTile(key: string, value: number): string {
  const ele = ELE.exec(key)?.[1]
  const label = ele ? ele[0]!.toUpperCase() + ele.slice(1) : (TILE_LABEL[key] ?? key)
  return `${label} ${isPercentStat(key) ? `${nf1.format(value)}%` : nf0.format(value)}`
}

const SUB_SHORT: Record<string, string> = {
  hp: 'HP',
  hp_: 'HP%',
  atk: 'ATK',
  atk_: 'ATK%',
  def: 'DEF',
  def_: 'DEF%',
  eleMas: 'EM',
  enerRech_: 'ER',
  critRate_: 'CR',
  critDMG_: 'CD',
}
/** The two best substats ("CR 7.0 · CD 21.0"), by roll efficiency. */
export function keySubstats(art: ICachedArtifact): string {
  return [...art.substats]
    .filter((s) => s.key)
    .sort((a, b) => (b.efficiency ?? 0) - (a.efficiency ?? 0))
    .slice(0, 2)
    .map((s) => `${SUB_SHORT[s.key] ?? s.key} ${isPercentStat(s.key) ? nf1.format(s.value) : nf0.format(s.value)}`)
    .join(' · ')
}

/** Stats compared current → candidate, in this order. */
export const DIFF_STATS = ['enerRech_', 'critRate_', 'critDMG_', 'atk', 'hp', 'def', 'eleMas'] as const
/** Shown only when they change by at least this fraction (secondary stats). */
const DIFF_MIN_REL: Partial<Record<string, number>> = { hp: 0.05, def: 0.05, eleMas: 0.1 }
const DIFF_LABEL: Record<string, string> = {
  enerRech_: 'ER',
  critRate_: 'Crit Rate',
  critDMG_: 'Crit DMG',
  atk: 'ATK',
  hp: 'HP',
  def: 'DEF',
  eleMas: 'EM',
}

export function statValueText(key: string, v: number | undefined): string {
  if (v === undefined) return '—'
  return isPercentStat(key) ? `${nf1.format(v)}%` : nf0.format(v)
}

// ---------- names ----------

const FAMILY = new Set(['Kamisato', 'Kaedehara', 'Sangonomiya', 'Kujou', 'Arataki', 'Shikanoin', 'Kuki', 'Yumemizuki'])
/** "Raiden", "Ayaka", "Hu Tao", "Xiangling". */
export function shortCharName(key: CharacterKey, gender?: 'F' | 'M'): string {
  const full = characterName(key, gender)
  if (full.length <= 9) return full
  const words = full.split(/\s+/)
  if (words.length > 1 && FAMILY.has(words[0]!)) return words[words.length - 1]!
  return words[0] ?? full
}

// ---------- selected build breakdown ----------

export interface SourceChip {
  label: string
  tone: 'own' | 'idle' | 'other' | 'missing'
}

export function sourceChip(src: PieceSource, gender: 'F' | 'M', owner: CharacterKey): SourceChip {
  switch (src.kind) {
    case 'own':
      return { label: `On ${shortCharName(owner, gender)}`, tone: 'own' }
    case 'idle':
      return { label: 'Idle in inventory', tone: 'idle' }
    case 'other':
      return { label: `From ${shortCharName(src.from, gender)}`, tone: 'other' }
    case 'missing':
      return { label: 'Not in inventory', tone: 'missing' }
  }
}

export interface SlotTile {
  slot: ArtifactSlotKey | 'weapon'
  label: string
  /** set or weapon name */
  name: string
  color: string
  main: string
  subs: string
  source: SourceChip
  changes: boolean
}

export interface Breakdown {
  /** per slot set (flower … circlet) for the 5-color strip */
  strip: { slot: ArtifactSlotKey; set: ArtifactSetKey | undefined }[]
  /** "Emblem of Severed Fate · 4-piece" or "Emblem 2 + Gladiator 2" */
  headline: string
  headlineColor: string
  bonuses: { set: ArtifactSetKey; pieces: 2 | 4 }[]
  /** "Goblet off-set: Gladiator, for the Electro DMG main stat" */
  offSet?: string
  tiles: SlotTile[]
  /** pieces that differ from the current build */
  changedCount: number
  diffs: { label: string; from: string; to: string; better: boolean | undefined }[]
  taken: TakenPiece[]
}

const SLOT_LABEL: Record<ArtifactSlotKey, string> = {
  flower: 'Flower',
  plume: 'Plume',
  sands: 'Sands',
  goblet: 'Goblet',
  circlet: 'Circlet',
}
const MAIN_LONG: Record<string, string> = {
  enerRech_: 'Energy Recharge',
  atk_: 'ATK%',
  hp_: 'HP%',
  def_: 'DEF%',
  eleMas: 'Elemental Mastery',
  critRate_: 'Crit Rate',
  critDMG_: 'Crit DMG',
  heal_: 'Healing Bonus',
}

export function slotLabel(slot: ArtifactSlotKey): string {
  return SLOT_LABEL[slot]
}

function mainLong(key: string): string {
  const ele = ELE.exec(key)?.[1]
  if (ele) return `${ele[0]!.toUpperCase()}${ele.slice(1)} DMG`
  return MAIN_LONG[key] ?? key
}

/**
 * `current` is the job's snapshot of the build it compared against (stat differences);
 * `liveIds` the character's pieces now (which tiles "change" on Equip; default: the snapshot).
 */
export function candidateBreakdown(
  inv: Inventory,
  charKey: CharacterKey,
  cand: OptimizeCandidate,
  current: OptimizeCandidate | undefined,
  liveIds?: Partial<Record<ArtifactSlotKey, string>>,
): Breakdown {
  const gender = inv.gender
  const arts = allArtifactSlotKeys.map(
    (s) => [s, cand.artifactIds[s] ? inv.artifact(cand.artifactIds[s]) : undefined] as const,
  )
  const counts = setCountsOf(arts.map(([, a]) => a?.setKey))
  const bonuses = activeSetBonuses(counts)
  const four = bonuses.find((b) => b.pieces === 4)
  let headline: string
  let headlineColor: string
  if (four) {
    headline = `${artifactSetName(four.set)} · 4-piece`
    headlineColor = setColor(four.set)
  } else if (bonuses.length) {
    headline = bonuses.map((b) => `${setShortName(b.set)} ${b.pieces}`).join(' + ')
    headlineColor = setColor(bonuses[0]!.set)
  } else {
    headline = 'Rainbow · no set bonus'
    headlineColor = 'var(--color-dim)'
  }
  let offSet: string | undefined
  if (four) {
    const off = arts.filter(([, a]) => a && a.setKey !== four.set)
    if (off.length === 1) {
      const [slot, a] = off[0]!
      offSet = `${SLOT_LABEL[slot]} off-set: ${setShortName(a!.setKey)}${slot === 'sands' || slot === 'goblet' || slot === 'circlet' ? `, for the ${mainLong(a!.mainStatKey)} main stat` : ''}`
    }
  }

  const weapon = inv.weapon(cand.weaponId)
  const curIds = liveIds ?? current?.artifactIds
  const tiles: SlotTile[] = []
  if (weapon) {
    const wsrc: PieceSource = weapon.location
      ? inv.locationToCharacterKey(weapon.location) === charKey
        ? { kind: 'own' }
        : { kind: 'other', from: inv.locationToCharacterKey(weapon.location) }
      : { kind: 'idle' }
    tiles.push({
      slot: 'weapon',
      label: 'Weapon',
      name: weaponName(weapon.key),
      color: 'var(--color-r5)',
      main: `R${weapon.refinement} · Lv. ${weapon.level}`,
      subs: '',
      source: sourceChip(wsrc, gender, charKey),
      changes: !!current && current.weaponId !== cand.weaponId,
    })
  }
  let changedCount = 0
  for (const [slot, a] of arts) {
    const changes = !!curIds && curIds[slot] !== cand.artifactIds[slot]
    if (changes) changedCount++
    tiles.push({
      slot,
      label: SLOT_LABEL[slot],
      name: a ? setShortName(a.setKey) : 'Empty',
      color: setColor(a?.setKey),
      main: a ? mainStatTile(a.mainStatKey, a.mainStatVal) : '—',
      subs: a ? keySubstats(a) : '',
      source: a ? sourceChip(pieceSource(inv, charKey, a.id), gender, charKey) : { label: 'Empty', tone: 'missing' },
      changes,
    })
  }

  const diffs: Breakdown['diffs'] = []
  if (current) {
    for (const k of DIFF_STATS) {
      const from = current.stats[k]
      const to = cand.stats[k]
      if (from === undefined || to === undefined) continue
      const eps = isPercentStat(k) ? 0.05 : 0.5
      if (Math.abs(to - from) < eps) continue
      const rel = DIFF_MIN_REL[k]
      if (rel !== undefined && Math.abs(to - from) < rel * Math.max(1, Math.abs(from))) continue
      if (k === 'eleMas' && Math.max(from, to) < 100) continue
      diffs.push({
        label: DIFF_LABEL[k] ?? k,
        from: statValueText(k, from),
        to: statValueText(k, to),
        better: to > from,
      })
    }
    const ele = Object.keys(cand.stats).filter(
      (k) => ELE.test(k) && Math.abs((cand.stats[k] ?? 0) - (current.stats[k] ?? 0)) >= 0.05,
    )
    for (const k of ele)
      diffs.push({
        label: mainLong(k),
        from: statValueText(k, current.stats[k]),
        to: statValueText(k, cand.stats[k]),
        better: (cand.stats[k] ?? 0) > (current.stats[k] ?? 0),
      })
    for (const slot of ['sands', 'goblet', 'circlet'] as const) {
      const a = inv.artifact(current.artifactIds[slot])
      const b = inv.artifact(cand.artifactIds[slot])
      if (a && b && a.mainStatKey !== b.mainStatKey)
        diffs.push({
          label: SLOT_LABEL[slot],
          from: mainStatShort(a.mainStatKey),
          to: mainStatShort(b.mainStatKey),
          better: undefined,
        })
    }
  }

  return {
    strip: arts.map(([slot, a]) => ({ slot, set: a?.setKey })),
    headline,
    headlineColor,
    bonuses,
    ...(offSet ? { offSet } : {}),
    tiles,
    changedCount,
    diffs,
    taken: takenPieces(inv, charKey, cand.artifactIds),
  }
}

/** Set chips of a results row: "Emblem 4" or "Emblem 2" + "Gladiator 2" (or "Rainbow"). */
export function rowSetChips(inv: Inventory, cand: OptimizeCandidate): { label: string; color: string }[] {
  const counts = setCountsOf(allArtifactSlotKeys.map((s) => inv.artifact(cand.artifactIds[s])?.setKey))
  const b = activeSetBonuses(counts)
  if (!b.length) return [{ label: 'Rainbow', color: 'var(--color-dim)' }]
  return b.map((x) => ({ label: `${setShortName(x.set)} ${x.pieces}`, color: setColor(x.set) }))
}

/** "ER / Electro / Crit DMG" */
export function rowMainStats(inv: Inventory, cand: OptimizeCandidate): string {
  return (['sands', 'goblet', 'circlet'] as const)
    .map((s) => mainStatShort(inv.artifact(cand.artifactIds[s])?.mainStatKey))
    .join(' / ')
}

// ---------- set effect text (GO's generated English locale) ----------

type SetEffects = Partial<Record<'1' | '2' | '4', string>>
const effectLoaders = import.meta.glob<SetEffects>(
  '../../../../../../genshin-optimizer-master/libs/gi/dm-localization/assets/locales/en/artifact_*_gen.json',
  {
    import: 'setEffects',
  },
)
const effectCache = new Map<string, SetEffects | null>()

/** Plain text (GO's locale strings may carry color tags). */
const plain = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** 2-/4-piece effect text of a set (undefined while loading or unknown). */
export function useSetEffects(set: ArtifactSetKey | undefined): SetEffects | undefined {
  const [, setTick] = useState(0)
  const cached = set ? effectCache.get(set) : undefined
  useEffect(() => {
    if (!set || effectCache.has(set)) return
    const key = Object.keys(effectLoaders).find((p) => p.endsWith(`/artifact_${set}_gen.json`))
    if (!key) {
      effectCache.set(set, null)
      setTick((t) => t + 1)
      return
    }
    let alive = true
    effectLoaders[key]!()
      .then((fx) => {
        const out: SetEffects = {}
        for (const [k, v] of Object.entries(fx ?? {})) if (typeof v === 'string') out[k as '2' | '4'] = plain(v)
        effectCache.set(set, out)
      })
      .catch(() => effectCache.set(set, null))
      .finally(() => {
        if (alive) setTick((t) => t + 1)
      })
    return () => {
      alive = false
    }
  }, [set])
  return cached ?? undefined
}
