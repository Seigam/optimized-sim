// Setup lines of one inventory character: char / weapon / set / main stats / substats
// (docs/analysis/04-simulation.md §3). Values follow GO's own formula inputs (inventory
// formula/entries.ts): main stats = the cached display value (getMainStatDisplayValue),
// substats = accurateValue, percent stats ÷ 100.
import {
  type ArtifactSlotKey,
  type AscensionKey,
  allArtifactSlotKeys,
  ascensionMaxLevel,
  getCharMaxLevel,
} from '@genshin-optimizer/gi/consts'
import type { CharacterEquipment, ICachedArtifact } from '@osim/inventory'
import { isUnsupported, toGcsimArtifactSet, toGcsimStat, toGcsimWeapon } from '@osim/keymap'

export interface SetupLine {
  text: string
  /** what the line is about, e.g. "weapon" → lineSources "Raiden Shogun · weapon" */
  part: 'character' | 'weapon' | 'weapon override' | 'sets' | 'set override' | 'main stats' | 'substats' | 'note'
}

export interface SetupResult {
  lines: SetupLine[]
  /** why the member cannot be simulated (blocks the run) */
  unsupported?: string
}

/** Order of `add stats` keys in generated lines (gcsim names). */
const STAT_ORDER = [
  'hp',
  'hp%',
  'atk',
  'atk%',
  'def',
  'def%',
  'er',
  'em',
  'cr',
  'cd',
  'heal',
  'pyro%',
  'hydro%',
  'electro%',
  'cryo%',
  'anemo%',
  'geo%',
  'dendro%',
  'phys%',
  'dmg%',
  'atkspd%',
]

/** Number as written in a config: fractions with up to 6 decimals, flat values with up to 3. */
export function formatStatValue(v: number, fraction: boolean): string {
  const s = v.toFixed(fraction ? 6 : 3)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

/** `add stats` arguments for summed GO stats (GO units → gcsim units); unknown keys are skipped. */
export function addStatsArgs(stats: ReadonlyMap<string, number>): { args: string; skipped: string[] } {
  const out = new Map<string, { value: number; fraction: boolean }>()
  const skipped: string[] = []
  for (const [goKey, value] of stats) {
    if (!value) continue
    const g = toGcsimStat(goKey)
    if (isUnsupported(g)) {
      skipped.push(goKey)
      continue
    }
    const prev = out.get(g.key)
    out.set(g.key, { value: (prev?.value ?? 0) + value * g.scale, fraction: g.scale !== 1 })
  }
  const keys = [...out.keys()].sort((a, b) => rank(a) - rank(b))
  return {
    args: keys
      .map((k) => {
        const s = out.get(k)
        return s ? `${k}=${formatStatValue(s.value, s.fraction)}` : ''
      })
      .filter(Boolean)
      .join(' '),
    skipped,
  }
}

function rank(k: string): number {
  const i = STAT_ORDER.indexOf(k)
  return i < 0 ? STAT_ORDER.length : i
}

/** 2–3 pieces → 2, 4–5 → 4 (gcsim clamps the same way); sets below 2 are left out. */
export function setCounts(artifacts: Record<ArtifactSlotKey, ICachedArtifact | undefined>): [string, number][] {
  const counts = new Map<string, number>()
  for (const slot of allArtifactSlotKeys) {
    const a = artifacts[slot]
    if (a) counts.set(a.setKey, (counts.get(a.setKey) ?? 0) + 1)
  }
  return [...counts]
    .filter(([, n]) => n >= 2)
    .map(([k, n]): [string, number] => [k, n >= 4 ? 4 : 2])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/** The set lines of a member's pieces: `add set` per set with ≥ 2 pieces, or a note when the engine lacks the set. */
export function pieceSetLines(gcsimKey: string, eq: Pick<CharacterEquipment, 'artifacts'>): SetupLine[] {
  const lines: SetupLine[] = []
  for (const [setKey, count] of setCounts(eq.artifacts)) {
    const s = toGcsimArtifactSet(setKey)
    if (isUnsupported(s))
      lines.push({ text: `# ${setKey} ${count}-piece bonus skipped: ${s.unsupported}`, part: 'note' })
    else lines.push({ text: `${gcsimKey} add set="${s}" count=${count};`, part: 'sets' })
  }
  return lines
}

/**
 * Setup lines of one inventory character. `opts.sets` replaces the lines of the pieces' own sets (a set override, or
 * a Workshop beta set standing in for a set the engine lacks); main stats and substats always come from the pieces.
 * `opts.weapon` replaces the equipped weapon's line (a weapon override, or a Workshop beta weapon standing in for a
 * weapon the engine lacks).
 */
export function characterSetup(
  gcsimKey: string,
  eq: CharacterEquipment,
  opts: { sets?: readonly SetupLine[]; weapon?: readonly SetupLine[] } = {},
): SetupResult {
  const lines: SetupLine[] = []
  const c = eq.character
  const lvl = c.level
  const maxLvl = getCharMaxLevel(lvl, c.ascension as AscensionKey)
  lines.push({
    text: `${gcsimKey} char lvl=${lvl}/${maxLvl} cons=${c.constellation} talent=${c.talent.auto},${c.talent.skill},${c.talent.burst};`,
    part: 'character',
  })

  if (opts.weapon) lines.push(...opts.weapon)
  else {
    const w = eq.weapon
    if (!w) return { lines, unsupported: 'has no weapon' }
    const wKey = toGcsimWeapon(w.key)
    if (isUnsupported(wKey)) return { lines, unsupported: wKey.unsupported }
    const wMax = w.level > 90 ? w.level : (ascensionMaxLevel[w.ascension as AscensionKey] ?? 90)
    lines.push({
      text: `${gcsimKey} add weapon="${wKey}" refine=${w.refinement} lvl=${w.level}/${wMax};`,
      part: 'weapon',
    })
  }

  lines.push(...(opts.sets ?? pieceSetLines(gcsimKey, eq)))

  const main = new Map<string, number>()
  const subs = new Map<string, number>()
  for (const slot of allArtifactSlotKeys) {
    const a = eq.artifacts[slot]
    if (!a) continue
    if (a.mainStatKey) main.set(a.mainStatKey, (main.get(a.mainStatKey) ?? 0) + a.mainStatVal)
    for (const s of a.substats) {
      if (!s.key) continue
      subs.set(s.key, (subs.get(s.key) ?? 0) + (s.accurateValue || s.value))
    }
  }
  const m = addStatsArgs(main)
  if (m.args) lines.push({ text: `${gcsimKey} add stats ${m.args}; # main stats`, part: 'main stats' })
  const s = addStatsArgs(subs)
  if (s.args) lines.push({ text: `${gcsimKey} add stats ${s.args}; # substats`, part: 'substats' })
  for (const k of [...m.skipped, ...s.skipped])
    lines.push({ text: `# stat ${k} has no engine equivalent and was skipped`, part: 'note' })
  return { lines }
}
