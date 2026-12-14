// Workshop items → gcsim config lines and registerCustomContent JSON (engine/OSIM.md §5, §6).
import { type CharacterKey, isCharacterKey } from '@genshin-optimizer/gi/consts'
import {
  type BuffTiming,
  type BuffTrigger,
  type CharacterCorrection,
  type CustomBuff,
  type CustomCharacter,
  type CustomEnemy,
  EFFECT_EXTRAS_MIN_OSIM,
  type Element,
  type MemberKey,
  osimVersionAtLeast,
  type Region,
  type SetBonusEffect,
  TEAM_CONDITIONS_MIN_OSIM,
  type TeamRequirement,
  type WorkshopItem,
} from '@osim/core'
import { characterElement, characterRegions } from '@osim/inventory'
import { engineCharacterFacts } from '@osim/keymap'
import { correctionToEngine } from './corrections'
import { setupStatsLines } from './customStats'
import {
  addStatsKey,
  ELEMENTS_WITH_PHYSICAL,
  elementLabel,
  fmtNum,
  isExtraEffectKey,
  moveFilter,
  regionLabel,
  toEngineUnits,
} from './keys'
import { validateWorkshopItem } from './schema'
import type { EngineBetaWeapon } from './weapons'

export interface ConfigLine {
  text: string
  /** label for the line's origin, e.g. "Enemy: Abyss 12-3 twins", "Buff: Beta · Electro resonance ×2" */
  source: string
}

export interface WorkshopLinesContext {
  /** team members in slot order */
  members: MemberKey[]
  engineHasOsim: boolean
  /**
   * member → key used in the config (config-gen's `gcsimKeys`). Optional: without it GO keys
   * are lowercased (`RaidenShogun` → `raidenshogun`, a gcsim alias) and custom members get
   * `osimcustom1`, `osimcustom2` … in team order.
   */
  gcsimKeys?: Partial<Record<MemberKey, string>> | undefined
  /**
   * The engine's extension version (version.json `osim`); undefined = not known (assume current). Buffs with team
   * conditions on an engine older than TEAM_CONDITIONS_MIN_OSIM, or effect extras (energy, All Elemental DMG, several
   * moves) older than EFFECT_EXTRAS_MIN_OSIM, become comments (and stay out of the content JSON).
   */
  engineOsim?: string | null | undefined
}

const SOURCE_KIND: Record<WorkshopItem['kind'], string> = {
  enemy: 'Enemy',
  buff: 'Buff',
  character: 'Character',
  target: 'Target',
  correction: 'Fix',
  artifactSet: 'Beta set',
  weapon: 'Beta weapon',
}
export const sourceLabel = (item: WorkshopItem): string => `${SOURCE_KIND[item.kind]}: ${item.name}`

const customId = (m: MemberKey): string | undefined => (m.startsWith('custom:') ? m.slice('custom:'.length) : undefined)

/** Default config key of a member (see WorkshopLinesContext.gcsimKeys). */
export function defaultGcsimKey(member: MemberKey, members: readonly MemberKey[]): string {
  const cid = customId(member)
  if (cid !== undefined) {
    const slot = members.filter((m) => m.startsWith('custom:')).indexOf(member) + 1
    return `osimcustom${Math.max(1, slot)}`
  }
  const trav = /^Traveler([A-Z][a-z]+)$/.exec(member)?.[1]
  if (trav) return `aether${trav.toLowerCase()}`
  return member.toLowerCase()
}

/** Element of a team member (custom members: from their Workshop item, when given). */
export function memberElement(member: MemberKey, items: readonly WorkshopItem[]): string | undefined {
  const cid = customId(member)
  if (cid !== undefined) {
    const c = items.find((i): i is CustomCharacter => i.kind === 'character' && i.id === cid)
    return c?.base.element
  }
  return isCharacterKey(member) ? characterElement(member) : undefined
}

/** The engine character a custom character is simulated by (`engineCharacter`), else undefined. */
export function engineCharacterOf(item: Pick<CustomCharacter, 'engineCharacter'>): string | undefined {
  return item.engineCharacter || undefined
}

/**
 * The engine character (gcsim key, e.g. "pingmo") a team member is simulated by when it is a Workshop custom character
 * bound to one (`CustomCharacter.engineCharacter`); undefined for real characters, generic custom characters and
 * unknown ids.
 */
export function memberEngineCharacter(
  member: MemberKey,
  items: readonly WorkshopItem[] | undefined,
): string | undefined {
  const cid = customId(member)
  if (cid === undefined || !items) return undefined
  const c = items.find((i): i is CustomCharacter => i.kind === 'character' && i.id === cid)
  return c ? engineCharacterOf(c) : undefined
}

/** Engine keys of the team's members bound to an engine character (formula: they count for team requirements). */
export function engineBoundMembers(
  members: readonly MemberKey[],
  items: readonly WorkshopItem[] | undefined,
): string[] {
  return members.map((m) => memberEngineCharacter(m, items)).filter((k): k is string => k !== undefined)
}

/** Workshop regions of an engine character (the engine catalog's zone, @osim/keymap); [] when unknown. */
export function engineCharacterRegions(gcsimKey: string): Region[] {
  return [...(engineCharacterFacts(gcsimKey)?.regions ?? [])] as Region[]
}

/**
 * Regions of a team member (see @osim/inventory characterRegions). Custom members: none, except those bound to an
 * engine character (with `items`), which have that character's engine region (Pingmo = Liyue), as in the engine.
 */
export function memberRegions(member: MemberKey, items?: readonly WorkshopItem[]): Region[] {
  if (customId(member) !== undefined) {
    const engine = memberEngineCharacter(member, items)
    return engine ? engineCharacterRegions(engine) : []
  }
  return isCharacterKey(member) ? characterRegions(member) : []
}

/**
 * True when a buff cannot be written as gcsim's own `add stats` lines (it needs `osim_buff`). Team conditions (region
 * selector, `requires`, `stackKey`) always need it.
 */
export function buffNeedsExtension(
  buff: Pick<CustomBuff, 'scope' | 'appliesTo' | 'effects' | 'timing' | 'requires' | 'stackKey'>,
): boolean {
  if (buff.timing.kind !== 'permanent') return true
  if (buff.scope === 'enemy') return true
  if (buff.appliesTo === 'active') return true
  if (buff.requires !== undefined || buff.stackKey !== undefined) return true
  if (typeof buff.appliesTo === 'object' && 'region' in buff.appliesTo) return true
  if (
    typeof buff.appliesTo === 'object' &&
    'character' in buff.appliesTo &&
    buff.appliesTo.character.toLowerCase() === 'self'
  )
    return true
  return buff.effects.some((e) => e.window !== undefined || addStatsKey(e.stat) === undefined)
}

/** What usesTeamConditions reads: a Workshop buff, a set bonus group or a weapon passive group. */
export interface TeamConditionsShape {
  appliesTo: CustomBuff['appliesTo'] | SetBonusEffect['appliesTo']
  timing: BuffTiming | SetBonusEffect['timing']
  requires?: TeamRequirement | undefined
  stackKey?: string | undefined
  noStack?: boolean | undefined
}

const triggerUsesTeamConditions = (
  t: { by: unknown; alsoOn?: readonly unknown[] | undefined; move?: unknown } | undefined,
): boolean =>
  !!t &&
  ((typeof t.by === 'object' && t.by !== null && 'region' in t.by) ||
    (t.alsoOn?.length ?? 0) > 0 ||
    t.move !== undefined)

/**
 * True when a buff / set bonus group / weapon passive group uses team conditions (engine extension ≥ 0.5.0,
 * TEAM_CONDITIONS_MIN_OSIM): a `{ region }` selector or trigger, a team requirement, a stack key / "does not stack",
 * extra trigger events (`alsoOn`), a move filter or a refresh trigger (`refreshOn`).
 */
export function usesTeamConditions(x: TeamConditionsShape): boolean {
  if (typeof x.appliesTo === 'object' && 'region' in x.appliesTo) return true
  if (x.requires !== undefined || x.stackKey !== undefined || x.noStack === true) return true
  if (x.timing.kind !== 'triggered') return false
  return triggerUsesTeamConditions(x.timing.trigger) || x.timing.refreshOn !== undefined
}

/** The "needs 0.5.0" reason for items with team conditions on an older engine; undefined when the engine can run them. */
export function teamConditionsEngineProblem(engineOsim: string | null | undefined): string | undefined {
  if (engineOsim === undefined || osimVersionAtLeast(engineOsim, TEAM_CONDITIONS_MIN_OSIM)) return undefined
  return `team conditions (region, team requirement, no-stack, extra trigger events, move filter or refresh) need the optimized-sim engine ${TEAM_CONDITIONS_MIN_OSIM} or newer (this engine: ${engineOsim ?? 'older'})`
}

/** What usesEffectExtras reads: a Workshop buff, a set bonus group or a weapon passive group (effects: any stat key). */
export interface EffectExtrasShape {
  effects: readonly { stat: string }[]
  timing: BuffTiming | SetBonusEffect['timing']
}

const severalMoves = (t: { move?: unknown } | undefined): boolean => !!t && Array.isArray(t.move) && t.move.length > 1

/**
 * True when a buff / set bonus group / weapon passive group uses the effect extras of engine ≥ 0.6.0
 * (EFFECT_EXTRAS_MIN_OSIM): an `energy` or `elemental_dmg_` effect, or a move filter of several moves (trigger or refresh
 * trigger).
 */
export function usesEffectExtras(x: EffectExtrasShape): boolean {
  if (x.effects.some((e) => isExtraEffectKey(e.stat))) return true
  if (x.timing.kind !== 'triggered') return false
  return severalMoves(x.timing.trigger) || severalMoves(x.timing.refreshOn)
}

/** The "needs 0.6.0" reason for items with effect extras on an older engine; undefined when the engine can run them. */
export function effectExtrasEngineProblem(engineOsim: string | null | undefined): string | undefined {
  if (engineOsim === undefined || osimVersionAtLeast(engineOsim, EFFECT_EXTRAS_MIN_OSIM)) return undefined
  return `energy, All Elemental DMG Bonus and multi-move filters need the optimized-sim engine ${EFFECT_EXTRAS_MIN_OSIM} or newer (this engine: ${engineOsim ?? 'older'})`
}

/**
 * Why the engine cannot run a buff-like item (team conditions on < 0.5.0, effect extras on < 0.6.0); undefined when it
 * can (or the engine version is not known).
 */
export function buffEngineProblem(
  x: TeamConditionsShape & EffectExtrasShape,
  engineOsim: string | null | undefined,
): string | undefined {
  return (
    (usesEffectExtras(x) ? effectExtrasEngineProblem(engineOsim) : undefined) ??
    (usesTeamConditions(x) ? teamConditionsEngineProblem(engineOsim) : undefined)
  )
}

// ---------------------------------------------------------------------------
// enemy
// ---------------------------------------------------------------------------

/** The most common resistance (ties → the lowest): written once as `resist=`. */
export function baseResist(resist: Record<Element, number>): number {
  const counts = new Map<number, number>()
  for (const e of ELEMENTS_WITH_PHYSICAL) {
    const v = Math.round((resist[e] ?? 0.1) * 1e6) / 1e6
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  let best = 0.1
  let bestN = -1
  for (const [v, n] of counts) if (n > bestN || (n === bestN && v < best)) [best, bestN] = [v, n]
  return best
}

/**
 * gcsim `target` lines, one per target. The base resistance goes in `resist=`; elements that
 * differ get the difference on top (gcsim adds them): Electro 20% on a 10% base → `electro=0.1`.
 */
export function enemyTargetLines(
  enemy: Pick<CustomEnemy, 'level' | 'hp' | 'targets' | 'resist' | 'freezeResist' | 'particles' | 'endWhenDead'>,
): string[] {
  const resist = { ...enemy.resist }
  const base = baseResist(resist)
  const extras = ELEMENTS_WITH_PHYSICAL.map((e) => [e, (resist[e] ?? 0.1) - base] as const)
    .filter(([, d]) => Math.abs(d) > 1e-9)
    .map(([e, d]) => `${e}=${fmtNum(d)}`)
  const hp = enemy.hp !== 'infinite' && enemy.endWhenDead ? ` hp=${fmtNum(enemy.hp)}` : ''
  const freeze = enemy.freezeResist > 0 ? ` freeze_resist=${fmtNum(enemy.freezeResist)}` : ''
  const p = enemy.particles
  const particles = p
    ? ` particle_threshold=${fmtNum(p.threshold)} particle_drop_count=${fmtNum(p.dropEnergy ?? 1)} particle_element=${p.element ?? 'none'}`
    : ''
  return enemy.targets.map(
    (t) =>
      `target lvl=${fmtNum(enemy.level)}${hp} resist=${fmtNum(base)}${extras.length ? ` ${extras.join(' ')}` : ''} pos=${fmtNum(t.x)},${fmtNum(t.y)} radius=${fmtNum(t.radius)}${freeze}${particles};`,
  )
}

/** Permanent enemy RES changes of a buff as resistance deltas (for folding into `target` lines). */
function permanentResDelta(buff: CustomBuff): Partial<Record<Element, number>> | undefined {
  if (buff.timing.kind !== 'permanent' || buff.scope !== 'enemy') return undefined
  const out: Partial<Record<Element, number>> = {}
  for (const e of buff.effects) {
    if (e.window) return undefined
    if (e.stat === 'res_shred_') for (const el of ELEMENTS_WITH_PHYSICAL) out[el] = (out[el] ?? 0) - e.value / 100
    else {
      const m = /^([a-z]+)_(res_shred_|enemyRes_)$/.exec(e.stat)
      const el = m?.[1] as Element | undefined
      if (!m || !el || !(ELEMENTS_WITH_PHYSICAL as readonly string[]).includes(el)) return undefined
      out[el] = (out[el] ?? 0) + (m[2] === 'res_shred_' ? -e.value : e.value) / 100
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// buffs
// ---------------------------------------------------------------------------

/** Members a buff's `appliesTo` reaches (for `add stats`). */
export function buffTargets(
  buff: CustomBuff,
  members: readonly MemberKey[],
  items: readonly WorkshopItem[],
): MemberKey[] {
  const a = buff.appliesTo
  if (a === 'all' || a === 'active') return [...members]
  if ('element' in a) return members.filter((m) => memberElement(m, items) === a.element)
  if ('region' in a) return members.filter((m) => memberRegions(m, items).includes(a.region))
  const ref = a.character
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  return members.filter((m) => {
    const cid = customId(m)
    if (cid !== undefined) {
      const engine = memberEngineCharacter(m, items)
      return cid === ref || (engine !== undefined && norm(engine) === norm(ref))
    }
    return norm(m) === norm(ref)
  })
}

/** The `osim_buff` call for a buff (second argument "team" / "enemy" as in the design). */
export function osimBuffLine(buff: Pick<CustomBuff, 'id' | 'scope'>): string {
  const target = buff.scope === 'team' ? ', "team"' : buff.scope === 'enemy' ? ', "enemy"' : ''
  return `osim_buff(${JSON.stringify(buff.id)}${target});`
}

/** `add stats` key=value pairs of a plain permanent buff (values in gcsim units). */
export function addStatsPairs(buff: Pick<CustomBuff, 'effects'>): string[] {
  const sums = new Map<string, number>()
  for (const e of buff.effects) {
    const k = addStatsKey(e.stat)
    if (!k) continue
    sums.set(k, (sums.get(k) ?? 0) + toEngineUnits(e.stat, e.value))
  }
  return [...sums].map(([k, v]) => `${k}=${fmtNum(v)}`)
}

const usable = (item: WorkshopItem) => item.status !== 'off'

/**
 * Buff ids attached automatically by custom characters' passives (in `items`). Characters bound to an engine character
 * attach nothing (the engine character has its own passives).
 */
function passiveBuffs(items: readonly WorkshopItem[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const c of items)
    if (c.kind === 'character' && !engineCharacterOf(c))
      for (const p of c.passives) if (p.buffId) out.set(p.buffId, `${c.name} (${p.key})`)
  return out
}

/**
 * Config lines for the experiment region: enemy `target` lines, `add stats` for plain permanent
 * buffs, `osim_buff(...)` for the rest (needs the extension). Items that are off, invalid, or
 * not expressible get a `#` comment line instead, so the config says why they are missing.
 * Custom characters and target formulas produce no lines here.
 */
export function workshopConfigLines(items: WorkshopItem[], ctx: WorkshopLinesContext): ConfigLine[] {
  const out: ConfigLine[] = []
  const keyOf = (m: MemberKey) => ctx.gcsimKeys?.[m] ?? defaultGcsimKey(m, ctx.members)
  const attached = passiveBuffs(items)
  const valid = (i: WorkshopItem) => validateWorkshopItem(i).ok

  // enemy RES reductions folded into the target lines when the engine has no osim_buff
  const folded = new Set<string>()
  const resDelta: Partial<Record<Element, number>> = {}
  if (!ctx.engineHasOsim)
    for (const b of items)
      if (b.kind === 'buff' && usable(b) && valid(b)) {
        const d = permanentResDelta(b)
        if (!d) continue
        folded.add(b.id)
        for (const [el, v] of Object.entries(d)) resDelta[el as Element] = (resDelta[el as Element] ?? 0) + v
      }

  for (const e of items) {
    if (e.kind !== 'enemy') continue
    const source = sourceLabel(e)
    if (!usable(e)) {
      out.push({ text: `# ${source} is off`, source })
      continue
    }
    if (!valid(e)) {
      out.push({ text: `# ${source} is invalid and was left out`, source })
      continue
    }
    const resist = { ...e.resist }
    for (const [el, v] of Object.entries(resDelta)) resist[el as Element] = (resist[el as Element] ?? 0.1) + v
    for (const text of enemyTargetLines({ ...e, resist })) out.push({ text, source })
  }

  for (const b of items) {
    if (b.kind !== 'buff') continue
    const source = sourceLabel(b)
    if (!usable(b)) {
      out.push({ text: `# ${source} is off`, source })
      continue
    }
    if (!valid(b)) {
      out.push({ text: `# ${source} is invalid and was left out`, source })
      continue
    }
    const by = attached.get(b.id)
    if (by) {
      out.push({ text: `# ${source} is attached by ${by}`, source })
      continue
    }
    if (folded.has(b.id)) {
      if (items.some((i) => i.kind === 'enemy' && usable(i)))
        out.push({ text: `# ${source} is written into the target lines (enemy RES)`, source })
      else out.push({ text: `# ${source} needs a Workshop enemy or the optimized-sim engine extension`, source })
      continue
    }
    if (!buffNeedsExtension(b)) {
      const targets = buffTargets(b, ctx.members, items)
      const pairs = addStatsPairs(b)
      if (targets.length === 0) {
        out.push({ text: `# ${source} applies to no member of this team`, source })
        continue
      }
      for (const m of targets) out.push({ text: `${keyOf(m)} add stats ${pairs.join(' ')};`, source })
      continue
    }
    if (
      typeof b.appliesTo === 'object' &&
      'character' in b.appliesTo &&
      b.appliesTo.character.toLowerCase() === 'self'
    ) {
      out.push({ text: `# ${source} is a passive ("self") and only works through a custom character`, source })
      continue
    }
    if (!ctx.engineHasOsim) {
      out.push({ text: `# ${source} needs the optimized-sim engine extension`, source })
      continue
    }
    const old = buffEngineProblem(b, ctx.engineOsim)
    if (old) {
      out.push({ text: `# ${source} was left out: its ${old}`, source })
      continue
    }
    out.push({ text: osimBuffLine(b), source })
  }
  return out
}

// ---------------------------------------------------------------------------
// custom characters
// ---------------------------------------------------------------------------

const DEFAULT_WEAPON: Record<string, string> = {
  sword: 'favoniussword',
  claymore: 'favoniusgreatsword',
  polearm: 'favoniuslance',
  bow: 'favoniuswarbow',
  catalyst: 'favoniuscodex',
}
export function defaultWeaponFor(weaponType: string): string {
  return DEFAULT_WEAPON[weaponType] ?? 'favoniussword'
}

/** Ascension level caps of a character (Lv 95 / 100 are the caps past 90). */
const LEVEL_CAPS = [20, 40, 50, 60, 70, 80, 90, 95, 100] as const

/** A custom character's setup level (default 90, clamped to 1–100) and the max level written with it (`lvl=95/95`). */
export function customCharacterLevel(setup: { level?: number } | undefined): { level: number; max: number } {
  const raw = setup?.level
  const level = raw === undefined || !Number.isFinite(raw) ? 90 : Math.min(100, Math.max(1, Math.round(raw)))
  return { level, max: LEVEL_CAPS.find((c) => c >= level) ?? 100 }
}

/**
 * Setup lines of a custom character in slot 1–4 (`osimcustom<slot>`): char line, weapon, set, and the artifact stats of
 * `simulation.setup.stats` (customStats.ts): "typical" (default) = typical main stats + substats as two `add stats`
 * lines, "custom" = `customStats` as one line (none when every value is 0), "none" = nothing. A character bound to an
 * engine character (`engineCharacter`) uses that key instead (`pingmo char …`, plain gcsim, no slot: `slot` is ignored).
 */
export function customCharacterSetup(item: CustomCharacter, slot?: number): { lines: string[]; gcsimKey: string } {
  const engine = engineCharacterOf(item)
  if (engine === undefined && (slot === undefined || !Number.isInteger(slot) || slot < 1 || slot > 4))
    throw new RangeError(`custom character slot must be 1-4, got ${slot}`)
  const key = engine ?? `osimcustom${slot}`
  const s = item.simulation.setup ?? {}
  const [na, sk, bu] = s.talents ?? [9, 9, 9]
  const { level, max } = customCharacterLevel(s)
  const lines = [
    `${key} char lvl=${level}/${max} cons=${s.cons ?? 0} talent=${na},${sk},${bu};`,
    `${key} add weapon=${JSON.stringify(s.weapon || defaultWeaponFor(item.base.weapon))} refine=${s.refine ?? 3} lvl=90/90;`,
  ]
  if (s.set) lines.push(`${key} add set=${JSON.stringify(s.set)} count=4;`)
  lines.push(...setupStatsLines(item, key))
  return { lines, gcsimKey: key }
}

// ---------------------------------------------------------------------------
// registerCustomContent JSON
// ---------------------------------------------------------------------------

/** Character references (appliesTo, trigger / refresh `by`) rewritten with `ref` (unchanged objects when nothing maps). */
function mapBuffRefs(b: CustomBuff, ref: (character: string) => string): CustomBuff {
  const trig = (t: BuffTrigger): BuffTrigger =>
    typeof t.by === 'object' && 'character' in t.by
      ? { ...t, by: { character: ref(t.by.character) as CharacterKey } }
      : t
  const a = b.appliesTo
  const appliesTo: CustomBuff['appliesTo'] =
    typeof a === 'object' && 'character' in a ? { character: ref(a.character) as CharacterKey } : a
  const timing: BuffTiming =
    b.timing.kind === 'triggered'
      ? {
          ...b.timing,
          trigger: trig(b.timing.trigger),
          ...(b.timing.refreshOn ? { refreshOn: trig(b.timing.refreshOn) } : {}),
        }
      : b.timing
  return { ...b, appliesTo, timing }
}

/** A trigger with its move filter in the engine's form (a one-move list → the plain string, as engines < 0.6.0 read it). */
const engineTrigger = (t: BuffTrigger): BuffTrigger => {
  if (!Array.isArray(t.move)) return t
  const { move: _m, ...rest } = t
  const m = moveFilter(t.move)
  return m === undefined ? rest : { ...rest, move: m }
}
const engineTiming = (t: BuffTiming): BuffTiming =>
  t.kind === 'triggered' && (Array.isArray(t.trigger.move) || Array.isArray(t.refreshOn?.move))
    ? {
        ...t,
        trigger: engineTrigger(t.trigger),
        ...(t.refreshOn ? { refreshOn: engineTrigger(t.refreshOn) } : {}),
      }
    : t

// requires / stackKey only when set: the JSON of buffs without them stays as it was
const cleanBuff = (b: CustomBuff) => ({
  id: b.id,
  name: b.name,
  scope: b.scope,
  appliesTo: b.appliesTo,
  effects: b.effects,
  timing: engineTiming(b.timing),
  ...(b.requires !== undefined ? { requires: b.requires } : {}),
  ...(b.stackKey !== undefined ? { stackKey: b.stackKey } : {}),
})

/**
 * The registerCustomContent document (engine/OSIM.md §5) for `items`: every usable, valid buff
 * and the custom characters that have a slot in `customSlots` (Workshop id → 1–4). Buffs that
 * point at a custom character outside the document are left out (registration would fail);
 * passive links to buffs that are not in the document are dropped. Custom characters bound to an engine character
 * (`engineCharacter`) are never registered (they are the engine's own character): references to their Workshop id
 * (`appliesTo`, trigger / refresh `by`) are written as the engine key ("pingmo"). Active, valid character
 * corrections in `items` become `corrections` (§5.5; the caller picks which ones, e.g. config-gen
 * only the team members' when the engine supports them), keyed by `gcsimKeys[character]` when given. `ctx.weapons`
 * (beta weapons per wielder) go in as `weapons` (§5.6).
 * null when there is nothing.
 */
export function workshopCustomContent(
  items: WorkshopItem[],
  ctx: {
    customSlots: Record<string, number>
    gcsimKeys?: Partial<Record<MemberKey, string>> | undefined
    /** beta weapons per wielder (engine/OSIM.md §5.6, extension ≥ 0.4.0), built by config-gen */
    weapons?: readonly EngineBetaWeapon[] | undefined
    /**
     * the engine's extension version; buffs with team conditions are left out below 0.5.0, buffs with effect extras below
     * 0.6.0 (undefined = current)
     */
    engineOsim?: string | null | undefined
  },
): string | null {
  const customIds = new Set(items.filter((i) => i.kind === 'character').map((i) => i.id))
  // Workshop id → engine key of characters bound to an engine character
  const engineBound = new Map<string, string>()
  for (const i of items) {
    const engine = i.kind === 'character' ? engineCharacterOf(i) : undefined
    if (engine) engineBound.set(i.id, engine)
  }
  const chars = items.filter(
    (i): i is CustomCharacter =>
      i.kind === 'character' &&
      !engineBound.has(i.id) &&
      usable(i) &&
      ctx.customSlots[i.id] !== undefined &&
      validateWorkshopItem(i).ok,
  )
  const included = new Set(chars.map((c) => c.id))
  const refOk = (ref: string | undefined) => {
    if (ref === undefined || engineBound.has(ref)) return true
    if (customIds.has(ref) || ref.startsWith('wsc_')) return included.has(ref)
    return true
  }
  const toEngineRef = (ref: string) => engineBound.get(ref) ?? ref
  const byRef = (t: BuffTrigger | undefined) =>
    t && typeof t.by === 'object' && 'character' in t.by ? t.by.character : undefined
  const buffs = items.filter((i): i is CustomBuff => {
    if (i.kind !== 'buff' || !usable(i) || !validateWorkshopItem(i).ok) return false
    if (buffEngineProblem(i, ctx.engineOsim)) return false
    const a = typeof i.appliesTo === 'object' && 'character' in i.appliesTo ? i.appliesTo.character : undefined
    const t = i.timing.kind === 'triggered' ? i.timing : undefined
    return refOk(a) && refOk(byRef(t?.trigger)) && refOk(byRef(t?.refreshOn))
  })
  const corrections = items
    .filter(
      (i): i is CharacterCorrection => i.kind === 'correction' && i.status === 'active' && validateWorkshopItem(i).ok,
    )
    .map((c) => correctionToEngine(c, { character: ctx.gcsimKeys?.[c.character] }))
    .filter((c): c is NonNullable<typeof c> => c !== null)
  const weapons = ctx.weapons ?? []
  if (buffs.length === 0 && chars.length === 0 && corrections.length === 0 && weapons.length === 0) return null
  const buffIds = new Set(buffs.map((b) => b.id))
  const characters = chars.map((c) => ({
    slot: ctx.customSlots[c.id],
    id: c.id,
    name: c.name,
    base: c.base,
    stats: c.stats,
    talents: c.talents,
    passives: c.passives.map((p) =>
      p.buffId && !buffIds.has(p.buffId)
        ? { key: p.key, text: p.text }
        : { key: p.key, text: p.text, ...(p.buffId ? { buffId: p.buffId } : {}) },
    ),
    simulation: {
      frames: c.simulation.frames,
      particles: c.simulation.particles,
      burstCost: c.simulation.burstCost,
      skillCooldownS: c.simulation.skillCooldownS,
      burstCooldownS: c.simulation.burstCooldownS,
    },
  }))
  const doc: Record<string, unknown> = { version: 1 }
  if (buffs.length) doc['buffs'] = buffs.map((b) => cleanBuff(engineBound.size ? mapBuffRefs(b, toEngineRef) : b))
  if (characters.length) doc['characters'] = characters
  if (corrections.length) doc['corrections'] = corrections
  if (weapons.length) doc['weapons'] = weapons
  return JSON.stringify(doc)
}

/** Human summary of who gets a buff ("Electro members only", "Liyue members", "Raiden Shogun" …). */
export function appliesToLabel(a: CustomBuff['appliesTo'], nameOf: (ref: string) => string = (r) => r): string {
  if (a === 'all') return 'Whole team'
  if (a === 'active') return 'On-field character'
  if ('element' in a) return `${elementLabel(a.element)} members only`
  if ('region' in a) return `${regionLabel(a.region)} members`
  return a.character.toLowerCase() === 'self' ? 'The character itself' : nameOf(a.character)
}

/** "needs 2 Liyue members" (a team condition in words). */
export function requirementLabel(r: TeamRequirement): string {
  return `needs ${r.atLeast} ${regionLabel(r.region)} ${r.atLeast === 1 ? 'member' : 'members'}`
}
