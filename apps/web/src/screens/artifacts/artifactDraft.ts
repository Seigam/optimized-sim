// Editor model for the artifact dialog: a draft (what the form holds), its conversion to
// GO's artifact format, GO's validation + roll decomposition for the preview, and the
// "looks like an artifact you already have" match. Pure functions (no React).
import { artMaxLevel, artSlotMainKeys, artSubstatRollData } from '@genshin-optimizer/gi/consts'
import { cachedArtifact } from '@genshin-optimizer/gi/db'
import { getMainStatDisplayValue } from '@genshin-optimizer/gi/util'
import {
  type ArtifactRarity,
  type ArtifactSetKey,
  type ArtifactSlotKey,
  artifactSetName,
  artifactSetRarities,
  artifactSetSlots,
  checkArtifact,
  type IArtifact,
  type ICachedArtifact,
  type LocationCharacterKey,
  type MainStatKey,
  type SubstatKey,
  statName,
} from '@osim/inventory'
import { ALL_SUBSTATS, SLOT_ORDER } from './artifactModel'

export interface DraftLine {
  key: SubstatKey | ''
  /** GO units (percent stats as percent numbers); null = not entered */
  value: number | null
}

export interface ArtifactDraft {
  setKey: ArtifactSetKey
  slotKey: ArtifactSlotKey
  rarity: ArtifactRarity
  level: number
  mainStatKey: MainStatKey
  /** always 4 lines */
  lines: DraftLine[]
  /** below +4 the 4th line is shown but not active yet (GO `unactivatedSubstats`) */
  fourthInactive: boolean
  location: LocationCharacterKey | ''
  lock: boolean
}

const EMPTY_LINE: DraftLine = { key: '', value: null }

export function maxArtifactLevel(rarity: number): number {
  return artMaxLevel[rarity as ArtifactRarity] ?? 20
}

/** Rarities the editor offers for a set (3–5★, highest first). */
export function rarityOptions(setKey: ArtifactSetKey): ArtifactRarity[] {
  return artifactSetRarities(setKey)
    .filter((r): r is ArtifactRarity => r === 3 || r === 4 || r === 5)
    .sort((a, b) => b - a)
}

export function slotOptions(setKey: ArtifactSetKey): readonly ArtifactSlotKey[] {
  const slots = artifactSetSlots(setKey)
  return SLOT_ORDER.filter((s) => slots.includes(s))
}

export function mainStatOptions(slot: ArtifactSlotKey): readonly MainStatKey[] {
  return artSlotMainKeys[slot]
}

/** Main stat value at a rarity and level (GO's table), e.g. CRIT Rate 5★ +20 → 31.1. */
export function mainStatValue(key: MainStatKey, rarity: ArtifactRarity, level: number): number {
  return getMainStatDisplayValue(key, rarity, Math.min(level, maxArtifactLevel(rarity)))
}

/** Substats a line can take: not the main stat, not a key used on another line. */
export function substatOptions(draft: ArtifactDraft, lineIndex: number): SubstatKey[] {
  const used = new Set(draft.lines.filter((_, i) => i !== lineIndex).map((l) => l.key))
  return ALL_SUBSTATS.filter((k) => k !== draft.mainStatKey && !used.has(k))
}

export function newDraft(setKey: ArtifactSetKey, slotKey: ArtifactSlotKey = 'flower'): ArtifactDraft {
  const rarity = rarityOptions(setKey)[0] ?? 5
  return normalizeDraft({
    setKey,
    slotKey,
    rarity,
    level: maxArtifactLevel(rarity),
    mainStatKey: mainStatOptions(slotKey)[0] ?? 'hp',
    lines: [EMPTY_LINE, EMPTY_LINE, EMPTY_LINE, EMPTY_LINE],
    fourthInactive: false,
    location: '',
    lock: false,
  })
}

export function draftFromArtifact(art: IArtifact): ArtifactDraft {
  const active = art.substats.filter((s) => s.key).map((s) => ({ key: s.key, value: s.value }))
  const inactive = (art.unactivatedSubstats ?? []).filter((s) => s.key).map((s) => ({ key: s.key, value: s.value }))
  const lines: DraftLine[] = [...active, ...inactive].slice(0, 4)
  while (lines.length < 4) lines.push(EMPTY_LINE)
  return {
    setKey: art.setKey,
    slotKey: art.slotKey,
    rarity: art.rarity,
    level: art.level,
    mainStatKey: art.mainStatKey,
    lines,
    fourthInactive: inactive.length > 0 && active.length < 4,
    location: art.location,
    lock: art.lock,
  }
}

/**
 * Keeps a draft consistent after a change: rarity and slot valid for the set, level within
 * the rarity's maximum, a main stat the slot can have, no substat equal to the main stat.
 */
export function normalizeDraft(d: ArtifactDraft): ArtifactDraft {
  const rarities = rarityOptions(d.setKey)
  const rarity = rarities.includes(d.rarity) ? d.rarity : (rarities[0] ?? 5)
  const slots = slotOptions(d.setKey)
  const slotKey = slots.includes(d.slotKey) ? d.slotKey : (slots[0] ?? 'flower')
  const mains = mainStatOptions(slotKey)
  const mainStatKey = mains.includes(d.mainStatKey) ? d.mainStatKey : (mains[0] ?? 'hp')
  const level = Math.max(0, Math.min(maxArtifactLevel(rarity), Math.round(d.level)))
  const lines = d.lines.map((l) => (l.key && l.key === mainStatKey ? EMPTY_LINE : l))
  return { ...d, rarity, slotKey, mainStatKey, level, lines, fourthInactive: d.fourthInactive && level < 4 }
}

/** The draft in GO's artifact format (what the inventory validates and stores). */
export function draftToArtifact(d: ArtifactDraft): IArtifact {
  const filled = d.lines.filter((l) => l.key).map((l) => ({ key: l.key, value: l.value ?? 0 }))
  const inactive = d.fourthInactive && d.level < 4 && filled.length === 4 ? filled.splice(3, 1) : []
  const substats = [...filled]
  while (substats.length < 4) substats.push({ key: '', value: 0 })
  return {
    setKey: d.setKey,
    slotKey: d.slotKey,
    rarity: d.rarity,
    level: d.level,
    mainStatKey: d.mainStatKey,
    location: d.location,
    lock: d.lock,
    substats,
    ...(inactive.length ? { unactivatedSubstats: inactive } : {}),
  } as IArtifact
}

export interface DraftCheck {
  /** GO's view of the draft (main stat value, substat rolls); undefined when invalid */
  preview: ICachedArtifact | undefined
  /** blocks saving */
  errors: string[]
  /** GO's roll-consistency notes; saving is still allowed */
  warnings: string[]
  /** total substat rolls and the number of starting lines (3 or 4) when consistent */
  rolls: { total: number; startLines: number | null }
}

/** Validates a draft with GO and decomposes the substat rolls. */
export function checkDraft(d: ArtifactDraft, id = 'preview'): DraftCheck {
  const errors: string[] = []
  for (const l of d.lines) if (l.key && (l.value == null || !(l.value > 0))) errors.push(`Enter a value for ${statName(l.key)}`)
  const check = checkArtifact(draftToArtifact(d))
  if (!check.ok) return { preview: undefined, errors: [...errors, ...check.errors], warnings: [], rolls: { total: 0, startLines: null } }
  const { artifact } = cachedArtifact(check.artifact, id)
  const total = artifact.substats.reduce((s, x) => s + (x.key ? x.rolls.length : 0), 0)
  const upgrades = Math.floor(artifact.level / 4)
  const { low, high } = artSubstatRollData[artifact.rarity]
  const start = total - upgrades
  const startLines = start >= low && start <= high ? start : null
  return {
    preview: artifact,
    errors,
    warnings: check.warnings,
    rolls: { total, startLines },
  }
}

// ---------------------------------------------------------------------------
// Duplicate detection
// ---------------------------------------------------------------------------

/**
 * How alike two artifacts are, 0–1. Different set, slot, rarity or main stat → 0. Otherwise the
 * average closeness of the substat lines (same stat, close value), lowered a little by a level gap.
 */
export function artifactSimilarity(a: IArtifact, b: IArtifact): number {
  if (a.setKey !== b.setKey || a.slotKey !== b.slotKey || a.rarity !== b.rarity || a.mainStatKey !== b.mainStatKey) return 0
  const lines = (x: IArtifact) => {
    const m = new Map<string, number>()
    for (const s of [...x.substats, ...(x.unactivatedSubstats ?? [])]) if (s.key) m.set(s.key, s.value)
    return m
  }
  const la = lines(a)
  const lb = lines(b)
  const keys = new Set([...la.keys(), ...lb.keys()])
  if (keys.size === 0) return a.level === b.level ? 1 : 0.9
  let sum = 0
  for (const k of keys) {
    const va = la.get(k)
    const vb = lb.get(k)
    if (va === undefined || vb === undefined) continue
    const max = Math.max(Math.abs(va), Math.abs(vb))
    sum += max === 0 ? 1 : 1 - Math.min(1, Math.abs(va - vb) / max)
  }
  const levelFactor = 1 - Math.min(20, Math.abs(a.level - b.level)) / 40
  return (sum / keys.size) * levelFactor
}

export interface DuplicateMatch {
  artifact: ICachedArtifact
  /** 0–1 */
  score: number
  /** GO's exact duplicate, GO's "upgraded version of", or only similar */
  kind: 'duplicate' | 'upgrade' | 'similar'
}

/**
 * The closest existing artifact: GO's duplicate / upgrade detection first, then the most
 * similar artifact at or above `threshold`.
 */
export function findDuplicate(
  draft: IArtifact,
  candidates: readonly ICachedArtifact[],
  goDups: { duplicated: readonly ICachedArtifact[]; upgraded: readonly ICachedArtifact[] },
  excludeId?: string,
  threshold = 0.9,
): DuplicateMatch | undefined {
  const dup = goDups.duplicated.find((a) => a.id !== excludeId)
  if (dup) return { artifact: dup, score: 1, kind: 'duplicate' }
  const up = goDups.upgraded.find((a) => a.id !== excludeId)
  if (up) return { artifact: up, score: artifactSimilarity(draft, up), kind: 'upgrade' }
  let best: DuplicateMatch | undefined
  for (const c of candidates) {
    if (c.id === excludeId) continue
    const score = artifactSimilarity(draft, c)
    if (score >= threshold && (!best || score > best.score)) best = { artifact: c, score, kind: 'similar' }
  }
  return best
}

/** Sets for the Set dropdown, by name. */
export function setOptionsByName(keys: readonly ArtifactSetKey[]): ArtifactSetKey[] {
  return [...keys].sort((a, b) => artifactSetName(a).localeCompare(artifactSetName(b), 'en'))
}
