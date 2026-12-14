// Hit breakdown of the debug iteration (sample): every damage line with the calc line that computed it, the buffs
// gcsim logged for it (attacker stat mods, attack mods, enemy DEF / RES mods, flat damage additions, reaction bonuses)
// and, per buff, the expected damage it added — the hit recomputed without that one buff, everything else unchanged.
//
// The formula mirrors engine/pkg/enemy/damage.go (`calc` / `calcDirectReaction`). Each hit is first recomputed with
// every buff kept; when that does not reproduce the logged numbers (0.1 %), the hit is `approximate` and gets no
// effects. Anything the log cannot settle (a capped CRIT Rate, EM baked into reaction damage, an unknown stat) is an
// unknown effect (`null`), never a guess.
import { gcsimDisplayName } from './characters'
import { elementName, isReactionKey } from './labels'
import { isRecord, num } from './read'
import { FPS, sampleLines } from './sample'
import type { SampleLogLine, SimulationSample } from './types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Where a buff comes from in the log: `stat` mods on the attacker (snapshot), `attack` mods (pre_damage_mods),
 * enemy `enemyDef` / `enemyRes` mods, `flat` damage additions (pre_damage_mods events) and `reactBonus` mods
 * ("<abil> [React Bonus]" lines).
 */
export type BuffKind = 'stat' | 'attack' | 'enemyDef' | 'enemyRes' | 'flat' | 'reactBonus'

/**
 * The part of one hit's damage formula a stat changes. `none`: not in this hit's formula (Pyro DMG on an Electro
 * hit, ER, ATK on a reaction); `other`: a stat this breakdown does not know.
 */
export type BuffGroup = 'atk' | 'dmg' | 'crit' | 'reaction' | 'enemyDef' | 'enemyRes' | 'flat' | 'other' | 'none'

export interface BuffStat {
  /**
   * gcsim stat of stat / attack mods ("atk%", "atk", "electro%", "cd" …; fractions: 0.24 = 24 %); `enemy_def` /
   * `enemy_res` for enemy mods (fractions, negative = shred); `flat` (damage); `react` (reaction bonus, fraction)
   */
  stat: string
  value: number
  /** RES mods: the element */
  element?: string
  /** formula part of this stat on this hit */
  group: BuffGroup
}

export interface HitBuff {
  /** mod key ("nicole-c2", "pathfinders-light"); flat additions: the log message ("Nicole c4 proc dmg add") */
  key: string
  kind: BuffKind
  /** what it gives (empty when rejected) */
  stats: BuffStat[]
  /** frame the mod expires; null = no expiry */
  expiry: number | null
  /** present but not applied, with the engine's reason ("conditions not met") */
  rejected?: string
  /** log line of a flat addition / reaction bonus */
  lineId?: number
  /** formula part (first stat in this order: atk, dmg, crit, reaction, enemyDef, enemyRes, flat, other); 'none' = no stat of it is in this hit's formula */
  group: BuffGroup
  /**
   * Expected damage of the hit minus the same hit without this buff. 0: no effect on this hit (also rejected buffs);
   * null: unknown (see `unknown`; approximate hits and hits without a calc line).
   */
  effect: number | null
  /** why `effect` is null */
  unknown?: string
}

export interface FlatAddition {
  /** log message, e.g. "Durin C1 proc dmg add" */
  key: string
  amount: number
  lineId: number
}

/** standard: talent damage (amplifying too) · transformative: reaction damage (no DMG%) · direct: lunar / stellar direct */
export type HitPath = 'standard' | 'transformative' | 'direct'
export type ScalingStat = 'atk' | 'hp' | 'def' | 'em'

/** The calc line of a hit (gcsim fractions: 0.25 = 25 %). */
export interface HitFormula {
  /** log line of the calc */
  lineId: number
  path: HitPath
  /** talent multiplier */
  talent: number
  scaling: ScalingStat
  /** base / percent / flat of the scaling stat (EM: em, 0, 0) */
  base: number
  percent: number
  flat: number
  /** total of the scaling stat */
  total: number
  baseDmgBonus: number
  /** flat damage (flat additions, reaction base of transformative hits, catalyze bonus) */
  flatDmg: number
  baseDmg: number
  /** DMG bonus: hit element % + DMG % */
  bonusDmg: number
  elePer: number
  cr: number
  cd: number
  charLvl: number
  targetLvl: number
  /** sum of the enemy DEF mods (negative = shred), capped at 0.9 */
  defAdj: number
  ignoreDef: number
  defMod: number
  /** enemy RES for the hit element after RES mods */
  res: number
  resMod: number
  groupMult: number
  elevation: number
  /** melt / vaporize */
  amped: boolean
  reactMult: number
  em: number
  emBonus: number
  reactBonus: number
  /** reactMult × (1 + emBonus + reactBonus) */
  ampTotal: number
  catalyzed: boolean
  preCrit: number
  /** calc avg_crit_dmg (before the reaction multiplier on amplifying hits) */
  avgCrit: number
  damage: number
  isCrit: boolean
}

export interface Hit {
  /** log line index (= LogEvent.id) */
  id: number
  frame: number
  timeS: number
  charIndex: number
  abil: string
  /** hit element ("electro", "physical") */
  element: string
  attackTag: number | null
  /** "vaporize" / "melt" / "" */
  amp: string
  /** "aggravate" / "spread" / "" */
  cata: string
  crit: boolean
  damage: number
  formula: HitFormula | null
  /**
   * Expected damage from the calc line: average over crits (amplifying: with the reaction), × damage group multiplier ×
   * elevation; null without a calc line.
   */
  expected: number | null
  /** the formula did not reproduce the logged numbers: effects are left unknown */
  approximate: boolean
  /** flat damage added to this hit by pre_damage_mods events (also in `buffs`, kind 'flat') */
  additions: FlatAddition[]
  buffs: HitBuff[]
}

// ---------------------------------------------------------------------------
// Log parsing
// ---------------------------------------------------------------------------

/** Damage line fields that are not mods. */
const DAMAGE_FIELDS = new Set([
  'abil',
  'amp',
  'attack-tag',
  'cata',
  'crit',
  'damage',
  'damage_pre_shield',
  'ele',
  'pre_damage_mods',
  'def_mods',
  'resist_mods',
  'source_frame',
  'target',
])

interface ModStatus {
  added: boolean
  expiry: number | null
  reason: string
  values: { name: string; value: number }[]
  text: Record<string, string>
}

/** `["status: added", "expiry_frame: 1209", "atk: 708"]` → status, expiry and values. Not a mod status → null. */
function parseStatus(x: unknown): ModStatus | null {
  if (!Array.isArray(x)) return null
  const lines = x.filter((l): l is string => typeof l === 'string')
  if (!lines[0]?.startsWith('status:')) return null
  const out: ModStatus = { added: false, expiry: null, reason: '', values: [], text: {} }
  for (const l of lines) {
    const i = l.indexOf(':')
    if (i < 0) continue
    const k = l.slice(0, i).trim()
    const v = l.slice(i + 1).trim()
    if (k === 'status') {
      out.added = v === 'added'
      if (!out.added) out.reason = v
    } else if (k === 'expiry_frame') {
      const n = Number(v)
      out.expiry = Number.isFinite(n) && n >= 0 ? n : null
    } else if (k === 'reason') {
      out.reason = v
    } else {
      const n = Number(v)
      if (v !== '' && Number.isFinite(n)) out.values.push({ name: k, value: n })
      else out.text[k] = v
    }
  }
  return out
}

/** `[key, [status…], key, [status…]]` (pre_damage_mods / def_mods / resist_mods; may be null). */
function modPairs(x: unknown): { key: string; status: ModStatus }[] {
  if (!Array.isArray(x)) return []
  const out: { key: string; status: ModStatus }[] = []
  for (let i = 0; i + 1 < x.length; i += 2) {
    const key = x[i]
    const status = parseStatus(x[i + 1])
    if (typeof key === 'string' && status) out.push({ key, status })
  }
  return out
}

const str = (x: unknown) => (typeof x === 'string' ? x : '')
const abilOf = (l: SampleLogLine) => str(l.logs?.['abil']) || l.msg

/** pre_damage_mods / artifact events that add flat damage: "… proc dmg add", "pingmo cleansing consumed", "echoes 4pc adding dmg". */
const FLAT_MSG = /\bdmg\b|\bdamage\b|consumed/i

function flatAmount(l: SampleLogLine): number | null {
  const d = l.logs ?? {}
  if (typeof d['dmg_added'] === 'number') return d['dmg_added']
  // "addition" is also used for CRIT added to reactions (Mona C4 "CR added to …"): only damage messages count
  if (typeof d['addition'] === 'number' && FLAT_MSG.test(l.msg)) return d['addition']
  return null
}

// gcsim attack tags (engine/pkg/core/attacks/attack.go): >= AttackTagNoneStat (16) are reactions; of those the
// direct lunar / stellar ones (32–34, 36, 37) take attacker stats and attack mods.
const REACTION_TAG_START = 16
const DIRECT_TAGS = new Set([32, 33, 34, 36, 37])

/**
 * Formula path of a hit from its attack tag; a reaction ability ("overload") without a talent multiplier is
 * transformative whatever its tag (older engines numbered the tags differently).
 */
function pathOf(tag: number | null, abil: string, talent?: number): HitPath {
  if (tag !== null && DIRECT_TAGS.has(tag)) return 'direct'
  if (tag !== null && tag >= REACTION_TAG_START) return 'transformative'
  return isReactionKey(abil) && (talent ?? 0) === 0 ? 'transformative' : 'standard'
}

function parseFormula(l: SampleLogLine, lineId: number, tag: number | null, abil: string): HitFormula {
  const d = l.logs ?? {}
  const b = (k: string) => d[k] === true
  const scaling: ScalingStat = b('use_hp') ? 'hp' : b('use_def') ? 'def' : b('use_em') ? 'em' : 'atk'
  const em = num(d['em'])
  const stat =
    scaling === 'hp'
      ? { base: num(d['base_hp']), percent: num(d['hp_per']), flat: num(d['flat_hp']) }
      : scaling === 'def'
        ? { base: num(d['base_def']), percent: num(d['def_per']), flat: num(d['flat_def']) }
        : scaling === 'em'
          ? { base: em, percent: 0, flat: 0 }
          : { base: num(d['base_atk']), percent: num(d['atk_per']), flat: num(d['flat_atk']) }
  return {
    lineId,
    path: pathOf(tag, abil, num(d['talent'])),
    talent: num(d['talent']),
    scaling,
    ...stat,
    total: num(d['total_scaling']),
    baseDmgBonus: num(d['react_base_dmg_bonus']),
    flatDmg: num(d['flat_dmg']),
    baseDmg: num(d['base_dmg']),
    bonusDmg: num(d['bonus_dmg']),
    elePer: num(d['ele_per']),
    cr: num(d['cr']),
    cd: num(d['cd']),
    charLvl: num(d['char_lvl']),
    targetLvl: num(d['target_lvl']),
    defAdj: num(d['def_adj']),
    ignoreDef: num(d['ignore_def']),
    defMod: num(d['def_mod'], 1),
    res: num(d['res']),
    resMod: num(d['res_mod'], 1),
    groupMult: num(d['damage_grp_mult'], 1),
    elevation: num(d['elevation_bonus']),
    amped: b('melt_vape'),
    reactMult: num(d['react_mult']),
    em,
    emBonus: num(d['em_bonus']),
    reactBonus: num(d['react_bonus']),
    ampTotal: num(d['amp_mult_total']),
    catalyzed: b('catalyzed'),
    preCrit: num(d['pre_crit_dmg']),
    avgCrit: num(d['avg_crit_dmg']),
    damage: num(d['damage']),
    isCrit: b('is_crit'),
    // avg_crit_dmg_react is read by calcExpected
  }
}

/** Expected damage the calc line logs (avg crit, amplifying: the react variant) × group multiplier × elevation. */
function calcExpected(f: HitFormula, calc: SampleLogLine): number {
  if (f.path === 'direct') return f.avgCrit
  const avg = f.amped ? num(calc.logs?.['avg_crit_dmg_react']) : f.avgCrit
  return avg * f.groupMult * (1 + f.elevation)
}

// ---------------------------------------------------------------------------
// The damage formula (engine/pkg/enemy/damage.go)
// ---------------------------------------------------------------------------

interface Inputs {
  path: HitPath
  talent: number
  scaling: ScalingStat
  base: number
  percent: number
  flat: number
  em: number
  baseDmgBonus: number
  flatDmg: number
  /** direct reactions: the logged base damage (talent × total × (1 + base bonus) × reaction multiplier) and its total */
  directBase: number
  directTotal: number
  bonus: number
  dmgApplies: boolean
  cr: number
  cd: number
  charLvl: number
  targetLvl: number
  defAdj: number
  ignoreDef: number
  res: number
  amped: boolean
  reactMult: number
  emBonus: number
  reactBonus: number
  groupMult: number
  elevation: number
}

/** Enemy DEF multiplier: (lvl + 100) / ((lvl + 100) + (enemy lvl + 100) × (1 + DEF change, max 0.9) × (1 − ignore, max 1)). */
export function defMultiplier(charLvl: number, targetLvl: number, defAdj: number, ignoreDef: number): number {
  const adj = Math.min(defAdj, 0.9)
  const ign = Math.min(ignoreDef, 1)
  return (charLvl + 100) / (charLvl + 100 + (targetLvl + 100) * (1 + adj) * (1 - ign))
}

/** Enemy RES multiplier: below 0 halved, 0–75 % linear, from 75 % 1 / (4 RES + 1). */
export function resMultiplier(res: number): number {
  if (res < 0) return 1 - res / 2
  if (res < 0.75) return 1 - res
  return 1 / (4 * res + 1)
}

/** EM bonus of amplifying (2.78 EM / (1400 + EM)) and direct reaction hits (6 EM / (2000 + EM)). */
function emBonusOf(path: HitPath, em: number): number {
  return path === 'direct' ? (6 * em) / (2000 + em) : (2.78 * em) / (1400 + em)
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

function scalingTotal(x: Inputs): number {
  return x.scaling === 'em' ? x.em : x.base * (1 + x.percent) + x.flat
}

function preCritOf(x: Inputs): number {
  const total = scalingTotal(x)
  const dm = defMultiplier(x.charLvl, x.targetLvl, x.defAdj, x.ignoreDef)
  const rm = resMultiplier(x.res)
  if (x.path === 'direct') {
    const base = x.directTotal !== 0 ? (x.directBase * total) / x.directTotal : x.directBase
    return (base * (1 + x.emBonus + x.reactBonus) + x.flatDmg) * dm * rm * x.groupMult * (1 + x.elevation)
  }
  const baseDmg = x.talent * total * (1 + x.baseDmgBonus) + x.flatDmg
  return baseDmg * (1 + (x.dmgApplies ? x.bonus : 0)) * dm * rm
}

/** Multiplier after the crit roll: reaction × group × elevation (direct reactions have them before the crit). */
function postCrit(x: Inputs): number {
  if (x.path === 'direct') return 1
  const amp = x.amped ? x.reactMult * (1 + x.emBonus + x.reactBonus) : 1
  return amp * x.groupMult * (1 + x.elevation)
}

function expectedOf(x: Inputs): number {
  return preCritOf(x) * (1 + clamp01(x.cr) * x.cd) * postCrit(x)
}

function actualOf(x: Inputs, crit: boolean): number {
  return preCritOf(x) * (crit ? 1 + x.cd : 1) * postCrit(x)
}

/** Within 0.1 % (absolute 1e-6 near zero). */
function close(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-3 * Math.max(Math.abs(a), Math.abs(b)) + 1e-6
}

// ---------------------------------------------------------------------------
// Stats → formula groups, buff removal
// ---------------------------------------------------------------------------

const ELEMENT_STATS: Record<string, string> = {
  'pyro%': 'pyro',
  'hydro%': 'hydro',
  'cryo%': 'cryo',
  'electro%': 'electro',
  'anemo%': 'anemo',
  'geo%': 'geo',
  'dendro%': 'dendro',
  'phys%': 'physical',
}
const SCALING_STATS: Record<string, { scaling: ScalingStat; part: 'base' | 'percent' | 'flat' }> = {
  'atk%': { scaling: 'atk', part: 'percent' },
  atk: { scaling: 'atk', part: 'flat' },
  base_atk: { scaling: 'atk', part: 'base' },
  'hp%': { scaling: 'hp', part: 'percent' },
  hp: { scaling: 'hp', part: 'flat' },
  base_hp: { scaling: 'hp', part: 'base' },
  'def%': { scaling: 'def', part: 'percent' },
  def: { scaling: 'def', part: 'flat' },
  base_def: { scaling: 'def', part: 'base' },
}
/** Stats that never change the damage of a hit already on its way (ER, healing, attack speed). */
const NO_DAMAGE_STATS = new Set(['er', 'heal', 'atkspd%', 'n/a'])

const GROUP_ORDER: readonly BuffGroup[] = ['atk', 'dmg', 'crit', 'reaction', 'enemyDef', 'enemyRes', 'flat', 'other']

interface HitContext {
  path: HitPath
  scaling: ScalingStat
  element: string
  /** the talent multiplier is not 0 (unknown without a calc line: assume it is not) */
  talent: boolean
  amped: boolean
  catalyzed: boolean
  dmgApplies: boolean
  /** calc CRIT Rate (clamped to 0–1 by the engine); null without a calc line */
  cr: number | null
}

/** EM is part of the flat reaction damage (transformative, catalyze): its effect cannot be recomputed. */
const emInFlat = (c: HitContext) => c.path === 'transformative' || c.catalyzed
const emInBonus = (c: HitContext) => c.amped || c.path === 'direct'
const emInTotal = (c: HitContext) => c.scaling === 'em' && c.talent

function statGroup(stat: string, kind: BuffKind, c: HitContext): BuffGroup {
  if (kind === 'enemyDef') return 'enemyDef'
  if (kind === 'enemyRes') return 'enemyRes'
  if (kind === 'flat') return 'flat'
  if (kind === 'reactBonus') return 'reaction'
  const sc = SCALING_STATS[stat]
  if (sc) return sc.scaling === c.scaling && c.talent ? 'atk' : 'none'
  const el = ELEMENT_STATS[stat]
  if (el !== undefined) return el === c.element && c.dmgApplies ? 'dmg' : 'none'
  switch (stat) {
    case 'em':
      if (emInTotal(c)) return 'atk'
      return emInBonus(c) || emInFlat(c) ? 'reaction' : 'none'
    case 'dmg%':
      return c.dmgApplies ? 'dmg' : 'none'
    case 'cr':
    case 'cd':
      return 'crit'
  }
  return NO_DAMAGE_STATS.has(stat) ? 'none' : 'other'
}

function buffGroup(stats: readonly BuffStat[]): BuffGroup {
  for (const g of GROUP_ORDER) if (stats.some((s) => s.group === g)) return g
  return 'none'
}

interface Consistency {
  /** sum of the DEF mods when it matches the calc's def_adj (else null) */
  def: number | null
  flat: boolean
  react: boolean
  em: boolean
}

type Removal = 'ok' | 'none' | { unknown: string }

/** Takes one stat of a buff out of the inputs. */
function removeStat(x: Inputs, s: BuffStat, c: HitContext, ok: Consistency): Removal {
  if (s.group === 'none') return 'none'
  if (s.group === 'other') return { unknown: `"${s.stat}" is not a stat the breakdown knows` }
  if (s.stat === 'em') {
    if (emInFlat(c)) return { unknown: 'Elemental Mastery is part of the reaction damage' }
    if (emInBonus(c) && !ok.em) return { unknown: 'the EM bonus of this hit could not be recomputed' }
    x.em -= s.value
    if (emInBonus(c)) x.emBonus = emBonusOf(x.path, x.em)
    return 'ok'
  }
  switch (s.group) {
    case 'atk': {
      const sc = SCALING_STATS[s.stat]
      if (!sc) return 'none'
      x[sc.part] -= s.value
      return 'ok'
    }
    case 'dmg':
      x.bonus -= s.value
      return 'ok'
    case 'crit':
      if (s.stat === 'cd') {
        x.cd -= s.value
        return 'ok'
      }
      // the log has the CRIT Rate after clamping to 0–100 %: at a bound the real value is not known
      if (c.cr === null || c.cr <= 0 || c.cr >= 1) return { unknown: 'CRIT Rate is at 0 % or 100 % on this hit' }
      x.cr -= s.value
      return 'ok'
    case 'enemyDef':
      if (ok.def === null) return { unknown: 'the DEF mods do not add up to the logged DEF change' }
      x.defAdj -= s.value
      return 'ok'
    case 'enemyRes':
      x.res -= s.value
      return 'ok'
    case 'flat':
      if (!ok.flat) return { unknown: 'the flat additions exceed the logged flat damage' }
      x.flatDmg -= s.value
      return 'ok'
    case 'reaction':
      if (!emInBonus(c)) return { unknown: 'the reaction bonus is part of the reaction damage' }
      if (!ok.react) return { unknown: 'the reaction bonuses do not add up to the logged one' }
      x.reactBonus -= s.value
      return 'ok'
  }
  return 'none'
}

function effectOf(
  buff: HitBuff,
  x0: Inputs,
  e0: number,
  c: HitContext,
  ok: Consistency,
): Pick<HitBuff, 'effect' | 'unknown'> {
  const x = { ...x0 }
  let touched = false
  for (const s of buff.stats) {
    const r = removeStat(x, s, c, ok)
    if (r === 'none') continue
    if (r !== 'ok') return { effect: null, unknown: r.unknown }
    touched = true
  }
  if (!touched) return { effect: 0 }
  const e = e0 - expectedOf(x)
  return { effect: Math.abs(e) <= 1e-9 * Math.max(1, Math.abs(e0)) ? 0 : e }
}

// ---------------------------------------------------------------------------
// sampleHits
// ---------------------------------------------------------------------------

function statList(values: { name: string; value: number }[], kind: BuffKind, c: HitContext): BuffStat[] {
  return values
    .filter((v) => v.value !== 0)
    .map((v) => ({ stat: v.name, value: v.value, group: statGroup(v.name, kind, c) }))
}

/** A damage line whose target is the player (gcsim avatar) is not a hit on an enemy. */
const isEnemyHit = (l: SampleLogLine) =>
  l.event === 'damage' && num(l.char_index, -1) >= 0 && !Object.hasOwn(l.logs ?? {}, 'damage_pre_shield')

/** Every damage line of a sample on an enemy, in log order, with its calc line, buffs and per-buff effects. */
export function sampleHits(sample: unknown): Hit[] {
  const lines = sampleLines(sample)
  const out: Hit[] = []
  lines.forEach((line, id) => {
    if (isEnemyHit(line)) out.push(parseHit(lines, id))
  })
  return out
}

function parseHit(lines: readonly SampleLogLine[], id: number): Hit {
  const line = lines[id] as SampleLogLine
  const d = line.logs ?? {}
  const frame = line.frame
  const char = line.char_index
  const abil = abilOf(line)
  const tagRaw = d['attack-tag']
  const attackTag = typeof tagRaw === 'number' ? tagRaw : null
  const element = str(d['ele']).toLowerCase()
  const amp = str(d['amp'])
  const cata = str(d['cata'])

  // calc line: the next one of this attacker and ability on this frame, before a sibling hit
  let calc: { line: SampleLogLine; id: number } | null = null
  const reactLines: { line: SampleLogLine; id: number }[] = []
  for (let j = id + 1; j < lines.length; j++) {
    const l = lines[j] as SampleLogLine
    if (l.frame !== frame) break
    if (l.char_index !== char) continue
    if (l.event === 'damage' && abilOf(l) === abil) break
    if (l.event === 'pre_damage_mods' && l.msg === `${abil} [React Bonus]`) reactLines.push({ line: l, id: j })
    if (l.event === 'calc' && abilOf(l) === abil) {
      calc = { line: l, id: j }
      break
    }
  }

  // flat additions: pre_damage_mods events of this attacker on this frame since its previous damage line
  const additions: FlatAddition[] = []
  for (let j = id - 1; j >= 0; j--) {
    const l = lines[j] as SampleLogLine
    if (l.frame !== frame) break
    if (l.char_index !== char) continue
    if (l.event === 'damage') break
    const amount = flatAmount(l)
    if (amount === null) continue
    const forAbil = str(l.logs?.['abil'])
    if (forAbil && forAbil !== abil) continue
    additions.unshift({ key: l.msg, amount, lineId: j })
  }

  const formula = calc ? parseFormula(calc.line, calc.id, attackTag, abil) : null

  // mods as logged
  type RawBuff = { key: string; kind: BuffKind; status: ModStatus; lineId?: number }
  const raw: RawBuff[] = []
  const order = line.ordering ?? {}
  const statKeys = Object.keys(d)
    .filter((k) => !DAMAGE_FIELDS.has(k))
    .sort((a, b) => num(order[a], Number.MAX_SAFE_INTEGER) - num(order[b], Number.MAX_SAFE_INTEGER))
  for (const k of statKeys) {
    const status = parseStatus(d[k])
    if (status) raw.push({ key: k, kind: 'stat', status })
  }
  for (const p of modPairs(d['pre_damage_mods'])) raw.push({ key: p.key, kind: 'attack', status: p.status })
  for (const p of modPairs(d['def_mods'])) raw.push({ key: p.key, kind: 'enemyDef', status: p.status })
  for (const p of modPairs(d['resist_mods'])) raw.push({ key: p.key, kind: 'enemyRes', status: p.status })

  // DMG% only counts on talent hits; the log's bonus of 0 with DMG buffs present also says it was skipped
  const path = formula?.path ?? pathOf(attackTag, abil)
  const hasDmgBuffs = raw.some(
    (r) =>
      r.status.added &&
      (r.kind === 'stat' || r.kind === 'attack') &&
      r.status.values.some((v) => v.value !== 0 && (v.name === 'dmg%' || ELEMENT_STATS[v.name] === element)),
  )
  const ctx: HitContext = {
    path,
    scaling: formula?.scaling ?? 'atk',
    element,
    talent: formula ? formula.talent !== 0 : path !== 'transformative',
    amped: formula ? formula.amped : amp === 'melt' || amp === 'vaporize',
    catalyzed: formula ? formula.catalyzed : cata !== '',
    dmgApplies: path === 'standard' && !(formula && formula.bonusDmg === 0 && formula.elePer === 0 && hasDmgBuffs),
    cr: formula ? formula.cr : null,
  }

  const buffs: HitBuff[] = []
  for (const r of raw) {
    const base = { key: r.key, kind: r.kind, expiry: r.status.expiry }
    if (!r.status.added) {
      buffs.push({ ...base, stats: [], rejected: r.status.reason || 'not applied', group: 'none', effect: 0 })
      continue
    }
    let stats: BuffStat[]
    if (r.kind === 'enemyDef' || r.kind === 'enemyRes') {
      const amount = r.status.values.find((v) => v.name === 'amount')?.value ?? 0
      const ele = r.status.text['ele']
      stats = [
        {
          stat: r.kind === 'enemyDef' ? 'enemy_def' : 'enemy_res',
          value: amount,
          ...(r.kind === 'enemyRes' && ele ? { element: ele.toLowerCase() } : {}),
          group: r.kind,
        },
      ]
    } else {
      stats = statList(r.status.values, r.kind, ctx)
    }
    buffs.push({ ...base, stats, group: buffGroup(stats), effect: null })
  }
  for (const a of additions) {
    const stats: BuffStat[] = [{ stat: 'flat', value: a.amount, group: 'flat' }]
    buffs.push({ key: a.key, kind: 'flat', stats, expiry: null, lineId: a.lineId, group: 'flat', effect: null })
  }
  for (const rl of reactLines) {
    for (const [k, v] of Object.entries(rl.line.logs ?? {})) {
      if (typeof v !== 'number' || v === 0) continue
      const stats: BuffStat[] = [{ stat: 'react', value: v, group: 'reaction' }]
      buffs.push({ key: k, kind: 'reactBonus', stats, expiry: null, lineId: rl.id, group: 'reaction', effect: null })
    }
  }

  const hit: Hit = {
    id,
    frame,
    timeS: frame / FPS,
    charIndex: char,
    abil,
    element,
    attackTag,
    amp,
    cata,
    crit: d['crit'] === true,
    damage: num(d['damage']),
    formula,
    expected: formula && calc ? calcExpected(formula, calc.line) : null,
    approximate: false,
    additions,
    buffs,
  }
  if (!formula || !calc) return hit

  const model = hitModel(hit, ctx)
  if (!model) {
    hit.approximate = true
    for (const b of buffs) if (b.rejected === undefined) b.unknown = 'the hit could not be recomputed from its log'
    return hit
  }
  for (const b of buffs) {
    if (b.rejected !== undefined) continue
    const r = effectOf(b, model.x0, model.e0, ctx, model.ok)
    b.effect = r.effect
    if (r.unknown !== undefined) b.unknown = r.unknown
  }
  return hit
}

/** The formula context of a parsed hit with a calc line (the same one `parseHit` used); null without one. */
function contextOf(hit: Hit): HitContext | null {
  const f = hit.formula
  if (!f) return null
  const hasDmgBuffs = hit.buffs.some(
    (b) =>
      b.rejected === undefined &&
      (b.kind === 'stat' || b.kind === 'attack') &&
      b.stats.some((s) => s.value !== 0 && (s.stat === 'dmg%' || ELEMENT_STATS[s.stat] === hit.element)),
  )
  return {
    path: f.path,
    scaling: f.scaling,
    element: hit.element,
    talent: f.talent !== 0,
    amped: f.amped,
    catalyzed: f.catalyzed,
    dmgApplies: f.path === 'standard' && !(f.bonusDmg === 0 && f.elePer === 0 && hasDmgBuffs),
    cr: f.cr,
  }
}

/** The hit's formula inputs with every buff kept, when they reproduce the logged numbers (else null). */
function hitModel(hit: Hit, ctx: HitContext): { x0: Inputs; e0: number; ok: Consistency } | null {
  const formula = hit.formula
  if (!formula) return null
  const buffs = hit.buffs
  const x0: Inputs = {
    path: formula.path,
    talent: formula.talent,
    scaling: formula.scaling,
    base: formula.base,
    percent: formula.percent,
    flat: formula.flat,
    em: formula.em,
    baseDmgBonus: formula.baseDmgBonus,
    flatDmg: formula.flatDmg,
    directBase: formula.baseDmg,
    directTotal: formula.total,
    bonus: formula.bonusDmg,
    dmgApplies: ctx.dmgApplies,
    cr: formula.cr,
    cd: formula.cd,
    charLvl: formula.charLvl,
    targetLvl: formula.targetLvl,
    defAdj: formula.defAdj,
    ignoreDef: formula.ignoreDef,
    res: formula.res,
    amped: formula.amped,
    reactMult: formula.reactMult,
    emBonus: formula.emBonus,
    reactBonus: formula.reactBonus,
    groupMult: formula.groupMult,
    elevation: formula.elevation,
  }
  const e0 = expectedOf(x0)
  const reproduces =
    close(scalingTotal(x0), formula.total) &&
    close(e0, hit.expected ?? 0) &&
    close(actualOf(x0, formula.isCrit), formula.damage) &&
    close(formula.damage, hit.damage)
  if (!reproduces) return null

  const active = (k: BuffKind) => buffs.filter((b) => b.kind === k && b.rejected === undefined)
  const sumOf = (k: BuffKind) => active(k).reduce((s, b) => s + b.stats.reduce((t, x) => t + x.value, 0), 0)
  const defSum = sumOf('enemyDef')
  const ok: Consistency = {
    def: Math.abs(Math.min(defSum, 0.9) - formula.defAdj) <= 1e-6 ? defSum : null,
    flat: sumOf('flat') <= formula.flatDmg * (1 + 1e-6) + 1e-6,
    react: Math.abs(sumOf('reactBonus') - formula.reactBonus) <= 1e-6,
    em: Math.abs(emBonusOf(formula.path, formula.em) - formula.emBonus) <= 1e-6,
  }
  // remove DEF mods from the uncapped sum
  if (ok.def !== null) x0.defAdj = ok.def
  return { x0, e0, ok }
}

export interface GroupEffect {
  /** expected damage of the hit minus the same hit without the selected buffs (removed together); null: not computable */
  effect: number | null
  /** selected buffs active on the hit */
  buffs: number
  /** selected buffs left in because their effect on this hit is unknown (`effect` is without them) */
  unknown: number
}

/**
 * The damage several buffs added to one hit together: every active buff `drop` selects is removed at once, the rest
 * unchanged (buffs multiply, so this is not the sum of their own effects). A selected buff whose removal is unknown on
 * this hit stays in and is counted in `unknown`. Hits without a reproduced formula give `effect: null`.
 */
export function effectWithout(hit: Hit, drop: (b: HitBuff) => boolean): GroupEffect {
  const selected = hit.buffs.filter((b) => b.rejected === undefined && drop(b))
  if (selected.length === 0) return { effect: 0, buffs: 0, unknown: 0 }
  const ctx = hit.approximate ? null : contextOf(hit)
  const model = ctx ? hitModel(hit, ctx) : null
  if (!ctx || !model) return { effect: null, buffs: selected.length, unknown: selected.length }
  let x = { ...model.x0 }
  let touched = false
  let unknown = 0
  for (const b of selected) {
    const y = { ...x }
    let changed = false
    let failed = false
    for (const s of b.stats) {
      const r = removeStat(y, s, ctx, model.ok)
      if (r === 'none') continue
      if (r !== 'ok') {
        failed = true
        break
      }
      changed = true
    }
    if (failed) unknown++
    else if (changed) {
      x = y
      touched = true
    }
  }
  if (!touched) return { effect: 0, buffs: selected.length, unknown }
  const e = model.e0 - expectedOf(x)
  return {
    effect: Math.abs(e) <= 1e-9 * Math.max(1, Math.abs(model.e0)) ? 0 : e,
    buffs: selected.length,
    unknown,
  }
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

export interface BuffImpactFilter {
  /** first frame (inclusive) */
  fromFrame?: number | undefined
  /** end frame (exclusive) */
  toFrame?: number | undefined
  /** only hits of this team index (whose damage) */
  charIndex?: number | undefined
}

export interface BuffImpactRow {
  key: string
  kind: BuffKind
  /** team indexes whose hits had it active, ascending */
  receivers: number[]
  /** hits it was active on */
  present: number
  /** hits it changed the expected damage of */
  hits: number
  /** sum of the per-hit damage added (known effects only) */
  damage: number
  /** damage / expected damage of every hit in the range */
  share: number
  /** hits it was present on but rejected (conditions not met) */
  rejected: number
  /** hits it was active on with an unknown effect */
  unknown: number
}

export interface HitTotals {
  charIndex: number
  hits: number
  /** damage dealt (the iteration's hits) */
  damage: number
  /** expected damage (hits with a calc line) */
  expected: number
}

export interface BuffImpact {
  /** by damage added, largest first */
  rows: BuffImpactRow[]
  hits: number
  damage: number
  expected: number
  /** hits whose formula was not reproduced (their buffs have unknown effects) */
  approximate: number
  /** per damage dealer, team order */
  byCharacter: HitTotals[]
}

/**
 * Damage each buff added over a range of hits. Each per-hit effect removes that one buff with everything else unchanged;
 * buffs multiply, so the rows do not add up to the damage all buffs together added.
 */
export function buffImpact(hits: readonly Hit[], filter: BuffImpactFilter = {}): BuffImpact {
  const rows = new Map<string, BuffImpactRow & { who: Set<number> }>()
  const byChar = new Map<number, HitTotals>()
  const out: BuffImpact = { rows: [], hits: 0, damage: 0, expected: 0, approximate: 0, byCharacter: [] }
  for (const h of hits) {
    if (filter.fromFrame !== undefined && h.frame < filter.fromFrame) continue
    if (filter.toFrame !== undefined && h.frame >= filter.toFrame) continue
    if (filter.charIndex !== undefined && h.charIndex !== filter.charIndex) continue
    out.hits++
    out.damage += h.damage
    if (h.expected !== null) out.expected += h.expected
    if (h.approximate) out.approximate++
    const t = byChar.get(h.charIndex) ?? { charIndex: h.charIndex, hits: 0, damage: 0, expected: 0 }
    t.hits++
    t.damage += h.damage
    t.expected += h.expected ?? 0
    byChar.set(h.charIndex, t)
    for (const b of h.buffs) {
      let r = rows.get(b.key)
      if (!r) {
        r = {
          key: b.key,
          kind: b.kind,
          receivers: [],
          who: new Set(),
          present: 0,
          hits: 0,
          damage: 0,
          share: 0,
          rejected: 0,
          unknown: 0,
        }
        rows.set(b.key, r)
      }
      if (b.rejected !== undefined) {
        r.rejected++
        continue
      }
      r.present++
      r.who.add(h.charIndex)
      if (b.effect === null) r.unknown++
      else if (b.effect !== 0) {
        r.hits++
        r.damage += b.effect
      }
    }
  }
  out.rows = [...rows.values()]
    .map(({ who, ...r }) => ({
      ...r,
      receivers: [...who].sort((a, b) => a - b),
      share: out.expected > 0 ? r.damage / out.expected : 0,
    }))
    .sort((a, b) => b.damage - a.damage || b.present - a.present || a.key.localeCompare(b.key))
  out.byCharacter = [...byChar.values()].sort((a, b) => a.charIndex - b.charIndex)
  return out
}

export interface BuffGroupImpactRow {
  /** the id `groupOf` gave */
  group: string
  /** buff keys of the group active on at least one hit, by damage added (their own rows in `buffImpact`) */
  keys: string[]
  /** team indexes whose hits had one of its buffs active, ascending */
  receivers: number[]
  /** hits with one of its buffs active */
  present: number
  /** hits whose expected damage it changed */
  hits: number
  /** damage the group's buffs added together (each hit without all of them at once; known effects only) */
  damage: number
  /** damage / expected damage of every hit in the range */
  share: number
  /** hits where one of its buffs had an unknown effect (left in) or the hit could not be recomputed */
  unknown: number
}

export interface BuffGroupImpact {
  /** by damage added, largest first */
  rows: BuffGroupImpactRow[]
  hits: number
  expected: number
}

/**
 * Damage added by groups of buffs (e.g. everything one character brings: kit, weapon, set) over a range of hits: each
 * hit recomputed without all of a group's buffs at once (`effectWithout`). Buffs `groupOf` gives no group are left out.
 */
export function buffGroupImpact(
  hits: readonly Hit[],
  groupOf: (b: HitBuff) => string | undefined,
  filter: BuffImpactFilter = {},
): BuffGroupImpact {
  const own = buffImpact(hits, filter)
  // buffImpact's rows are per key (like these keys)
  const rank = new Map(own.rows.map((r, i) => [r.key, i]))
  const rows = new Map<string, BuffGroupImpactRow & { who: Set<number>; keySet: Set<string> }>()
  let count = 0
  for (const h of hits) {
    if (filter.fromFrame !== undefined && h.frame < filter.fromFrame) continue
    if (filter.toFrame !== undefined && h.frame >= filter.toFrame) continue
    if (filter.charIndex !== undefined && h.charIndex !== filter.charIndex) continue
    count++
    const groups = new Set<string>()
    for (const b of h.buffs) {
      if (b.rejected !== undefined) continue
      const g = groupOf(b)
      if (g === undefined) continue
      groups.add(g)
      let r = rows.get(g)
      if (!r) {
        r = { group: g, keys: [], receivers: [], who: new Set(), keySet: new Set(), present: 0, hits: 0, damage: 0, share: 0, unknown: 0 }
        rows.set(g, r)
      }
      r.keySet.add(b.key)
    }
    for (const g of groups) {
      const r = rows.get(g) as BuffGroupImpactRow & { who: Set<number> }
      r.present++
      r.who.add(h.charIndex)
      const e = effectWithout(h, (b) => groupOf(b) === g)
      if (e.effect === null || e.unknown > 0) r.unknown++
      if (e.effect !== null && e.effect !== 0) {
        r.hits++
        r.damage += e.effect
      }
    }
  }
  const out: BuffGroupImpact = { rows: [], hits: count, expected: own.expected }
  out.rows = [...rows.values()]
    .map(({ who, keySet, ...r }) => ({
      ...r,
      keys: [...keySet].sort(
        (a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER),
      ),
      receivers: [...who].sort((a, b) => a - b),
      share: own.expected > 0 ? r.damage / own.expected : 0,
    }))
    .sort((a, b) => b.damage - a.damage || b.present - a.present || a.group.localeCompare(b.group))
  return out
}

// ---------------------------------------------------------------------------
// Labels and sources
// ---------------------------------------------------------------------------

const SMALL_WORDS = new Set(['of', 'the', 'and', 'from', 'to', 'in', 'on', 'a', 'an', 'for', 'with', 'at', 'by', 'or'])
const PART = /^(?:c[1-6]|a[14])$/i
const PIECES = /^\d+pc$/i

/**
 * A readable buff name from its key: "grace-of-kenosis" → "Grace of Kenosis", "nicole-c2" → "Nicole C2";
 * flat additions keep their message ("Nicole C4 proc dmg add"). Workshop keys (`osim-…`) stay as they are.
 */
export function prettyBuffKey(key: string, kind?: BuffKind): string {
  if (key.startsWith('osim-')) return key
  if (kind === 'flat') {
    const t = key.replace(/\b([ca])([1-6])\b/gi, (_m, l: string, n: string) => `${l.toUpperCase()}${n}`)
    return t.charAt(0).toUpperCase() + t.slice(1)
  }
  return key
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w, i) => {
      if (PART.test(w)) return w.toUpperCase()
      if (PIECES.test(w)) return w.toLowerCase()
      if (i > 0 && SMALL_WORDS.has(w.toLowerCase())) return w.toLowerCase()
      return w.charAt(0).toUpperCase() + w.slice(1)
    })
    .join(' ')
}

/** Constellation / ascension passive / set part named in a key: "durin-c2-electro" → "C2", "ts-4pc" → "4pc". */
export function buffPart(key: string): string | undefined {
  for (const w of key.split(/[-_\s]+/)) {
    if (PART.test(w)) return w.toUpperCase()
    if (PIECES.test(w)) return w.toLowerCase()
  }
  return undefined
}

const PCT = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })
const INT = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })

const STAT_NAMES: Record<string, string> = {
  'atk%': 'ATK',
  atk: 'ATK',
  base_atk: 'Base ATK',
  'hp%': 'HP',
  hp: 'HP',
  base_hp: 'Base HP',
  'def%': 'DEF',
  def: 'DEF',
  base_def: 'Base DEF',
  em: 'Elemental Mastery',
  er: 'Energy Recharge',
  cr: 'CRIT Rate',
  cd: 'CRIT DMG',
  heal: 'Healing Bonus',
  'atkspd%': 'ATK SPD',
  'dmg%': 'DMG Bonus',
}
const FLAT_STATS = new Set(['atk', 'hp', 'def', 'em', 'base_atk', 'base_hp', 'base_def'])

/**
 * What one stat of a buff gives, for people: "+50% Electro DMG", "+708 ATK", "−30% DEF" (enemy), "−25% Electro RES",
 * "+4,142 flat DMG", "+15% reaction bonus". True minus sign.
 */
export function buffStatText(s: Pick<BuffStat, 'stat' | 'value' | 'element'>): string {
  const sign = s.value < 0 ? '−' : '+'
  const abs = Math.abs(s.value)
  const pct = PCT.format(abs)
  if (s.stat === 'enemy_def') return `${sign}${pct} DEF`
  if (s.stat === 'enemy_res') return `${sign}${pct} ${s.element ? `${elementName(s.element)} ` : ''}RES`
  if (s.stat === 'flat') return `${sign}${INT.format(abs)} flat DMG`
  if (s.stat === 'react') return `${sign}${pct} reaction bonus`
  const el = ELEMENT_STATS[s.stat]
  if (el !== undefined) return `${sign}${pct} ${elementName(el)} DMG`
  const name = STAT_NAMES[s.stat] ?? s.stat
  return FLAT_STATS.has(s.stat) ? `${sign}${INT.format(abs)} ${name}` : `${sign}${pct} ${name}`
}

/** Who a buff belongs to. */
export type BuffOwner = 'character' | 'weapon' | 'set' | 'resonance' | 'workshop' | 'unknown'

export interface BuffSourceInfo {
  /** shown as the source: "Nicole", "Angelos Heptades · Nicole", "Pyro resonance" */
  label: string
  owner: BuffOwner
  /** team index of the character it belongs to (a weapon's / set's holder): colors the label */
  charIndex?: number
  /** "C2", "A4", "4pc" … */
  detail?: string
  /** a display name for the buff itself, better than the prettified key (Workshop items) */
  name?: string
}

/** Key (mod key, or a flat addition's message) → source; undefined = not known to this resolver. */
export type BuffSourceResolver = (key: string, kind: BuffKind) => BuffSourceInfo | undefined

/** The first resolver that knows a key. */
export function chainBuffSources(...resolvers: (BuffSourceResolver | undefined)[]): BuffSourceResolver {
  const list = resolvers.filter((r): r is BuffSourceResolver => r !== undefined)
  return (key, kind) => {
    for (const r of list) {
      const s = r(key, kind)
      if (s) return s
    }
    return undefined
  }
}

export interface SampleBuffSourceOptions {
  /** display name of a team index (default: from the gcsim key) */
  names?: ((index: number) => string) | undefined
  /** display name of a gcsim weapon key (default: the key) */
  weaponName?: ((gcsimKey: string) => string) | undefined
  /** display name of a gcsim artifact set key (default: the key) */
  setName?: ((gcsimKey: string) => string) | undefined
}

const RESONANCE = /^(pyro|hydro|electro|cryo|anemo|geo|dendro)-res(?:-|$)/
const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Built-in source heuristic from the sample's team: element resonances (`pyro-res`), keys and flat-addition messages
 * that start with a team character's key ("durin-c2-electro", "Nicole c4 proc dmg add" → that character, C1–C6 / A1 / A4
 * from the key), and keys that start with a team member's weapon or set key ("athameartis-team-buff",
 * "celestialgift-2pc" → the weapon / set and its holder).
 */
export function sampleBuffSources(sample: unknown, opts: SampleBuffSourceOptions = {}): BuffSourceResolver {
  const details = isRecord(sample) ? ((sample as SimulationSample).character_details ?? []) : []
  const team = details.map((c) => (c.name ?? '').toLowerCase())
  const names = opts.names ?? ((i: number) => gcsimDisplayName(team[i] ?? ''))
  const chars = team
    .map((key, index) => ({ key, index }))
    .filter((c) => c.key !== '')
    .sort((a, b) => b.key.length - a.key.length)
  const holdersOf = (pick: (i: number) => boolean) => team.flatMap((_k, i) => (pick(i) ? [i] : []))
  const gear = (keys: string[], holders: (key: string) => number[]) =>
    [...new Set(keys)]
      .filter((k) => k !== '' && !k.startsWith('osimweapon'))
      .map((key) => ({ key, norm: alnum(key), holders: holders(key) }))
      .sort((a, b) => b.norm.length - a.norm.length)
  const weapons = gear(
    details.map((c) => c.weapon?.name ?? ''),
    (k) => holdersOf((i) => details[i]?.weapon?.name === k),
  )
  const sets = gear(
    details.flatMap((c) => Object.entries(c.sets ?? {}).flatMap(([k, n]) => (n >= 2 ? [k] : []))),
    (k) => holdersOf((i) => (details[i]?.sets?.[k] ?? 0) >= 2),
  )
  const withHolders = (name: string, holders: number[]) =>
    [name, holders.map((i) => names(i)).join(', ')].filter(Boolean).join(' · ')
  const one = (holders: number[]) => (holders.length === 1 && holders[0] !== undefined ? { charIndex: holders[0] } : {})

  return (key) => {
    const lower = key.toLowerCase()
    const res = RESONANCE.exec(lower)
    if (res?.[1]) return { owner: 'resonance', label: `${elementName(res[1])} resonance` }
    for (const c of chars) {
      if (lower === c.key || (lower.startsWith(c.key) && /[-_\s]/.test(lower.charAt(c.key.length)))) {
        const part = buffPart(key)
        return { owner: 'character', label: names(c.index), charIndex: c.index, ...(part ? { detail: part } : {}) }
      }
    }
    const norm = alnum(key)
    for (const w of weapons) {
      if (w.norm !== '' && norm.startsWith(w.norm))
        return { owner: 'weapon', label: withHolders(opts.weaponName?.(w.key) ?? w.key, w.holders), ...one(w.holders) }
    }
    for (const s of sets) {
      if (s.norm !== '' && norm.startsWith(s.norm)) {
        const part = buffPart(key)
        return {
          owner: 'set',
          label: withHolders(opts.setName?.(s.key) ?? s.key, s.holders),
          ...one(s.holders),
          ...(part ? { detail: part } : {}),
        }
      }
    }
    return undefined
  }
}
