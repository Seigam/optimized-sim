// Workshop items in the formula engine (GO / Pando through @osim/inventory): buffs → StatBuffs,
// enemies → EnemySettings, and the target formula value Σ term × multiplier.
import type { AmplifyingReactionKey, CatalyzeReactionKey, CharacterKey } from '@genshin-optimizer/gi/consts'
import { isCharacterKey } from '@genshin-optimizer/gi/consts'
import type { CustomBuff, CustomEnemy, TargetFormula, WorkshopItem } from '@osim/core'
import {
  characterElement,
  characterRegions,
  type EquipmentOverride,
  enemySettingsFromWorkshop,
  type FormulaOptions,
  computeTarget as inventoryComputeTarget,
  type StatBuff,
  type TargetValue,
} from '@osim/inventory'
import { formulaStats, isEnemyStatKey, statLabel } from './keys'
import { engineCharacterRegions, requirementLabel } from './lines'
import { validateWorkshopItem } from './schema'

export interface FormulaBuffContext {
  /** the character the formula is computed for (on-field) */
  character: CharacterKey
  /** the other team members (GO keys; custom members are ignored by the formula engine) */
  team?: readonly string[] | undefined
  /**
   * gcsim keys of members simulated by a built-in engine character Genshin Optimizer lacks (Workshop characters with
   * `engineCharacter`, e.g. "pingmo"; engineBoundMembers): the formula cannot compute them and they receive nothing, but
   * they count for team requirements (`requires`) by their engine region, as in the simulation.
   */
  engineMembers?: readonly string[] | undefined
  /** stacks assumed for a triggered buff; default its max stacks */
  stacks?: number | undefined
}

export interface FormulaBuffs {
  buffs: StatBuff[]
  /** effects the formula engine cannot use, as readable text */
  ignored: string[]
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * A Workshop buff as formula StatBuffs, "assumed active": triggered buffs count at full stacks
 * with every effect (time windows included). `elemental_dmg_` becomes each element's DMG bonus. Effects without a
 * formula counterpart (cooldowns, flat DMG, CRIT on one move or element, energy) are listed in `ignored`. Team conditions: a `{ region }` selector reaches the
 * members of that region; an unmet `requires` (counted over the formula character and `team`) gives no buffs and a note
 * in `ignored` ("needs 2 Liyue members, team has 1"). Stack keys are handled by the callers (stackOnce).
 */
export function buffToFormulaBuffs(buff: CustomBuff, ctx: FormulaBuffContext): FormulaBuffs {
  const members = [
    ctx.character,
    ...(ctx.team ?? []).filter((m): m is CharacterKey => isCharacterKey(m) && m !== ctx.character),
  ]
  if (buff.requires) {
    const r = buff.requires
    const have =
      members.filter((m) => characterRegions(m).includes(r.region)).length +
      [...new Set(ctx.engineMembers ?? [])].filter((k) => engineCharacterRegions(k).includes(r.region)).length
    if (have < r.atLeast) return { buffs: [], ignored: [`${requirementLabel(r)}, team has ${have}`] }
  }
  const stacks = buff.timing.kind === 'triggered' ? Math.max(1, ctx.stacks ?? buff.timing.maxStacks) : 1
  const ignored: string[] = []
  let targets: NonNullable<StatBuff['target']>[] = []
  const a = buff.appliesTo
  const self = (m: CharacterKey): NonNullable<StatBuff['target']> => (m === ctx.character ? 'self' : m)
  if (a === 'all') targets = ['team']
  else if (a === 'active') targets = ['self']
  else if ('element' in a) targets = members.filter((m) => characterElement(m) === a.element).map(self)
  else if ('region' in a) targets = members.filter((m) => characterRegions(m).includes(a.region)).map(self)
  else {
    const hit = members.find((m) => norm(m) === norm(a.character))
    if (hit) targets = [hit === ctx.character ? 'self' : hit]
  }
  const buffs: StatBuff[] = []
  for (const e of buff.effects) {
    const fs = formulaStats(e.stat, e.value * stacks)
    if (fs.length === 0) {
      ignored.push(`${statLabel(e.stat)} (simulation only)`)
      continue
    }
    for (const f of fs) {
      if (isEnemyStatKey(e.stat)) {
        buffs.push({ stat: f.stat, value: f.value })
        continue
      }
      if (buff.scope === 'enemy') continue
      for (const target of targets)
        buffs.push(target === 'self' ? { stat: f.stat, value: f.value } : { stat: f.stat, value: f.value, target })
    }
  }
  return { buffs, ignored }
}

/**
 * Stack keys in the formula ("bonuses of the same set do not stack"): returns a filter that keeps a buff's formula
 * buffs only for targets no earlier buff with the same `stackKey` reached, so several wearers of one set / wielders of
 * one weapon count once per receiving character (the first in call order; the engine keeps the most recent). Buffs
 * without a stack key pass unchanged.
 */
export function stackOnce(): (buff: Pick<CustomBuff, 'id' | 'stackKey'>, buffs: StatBuff[]) => StatBuff[] {
  const owner = new Map<string, string>()
  return (buff, buffs) => {
    const key = buff.stackKey
    if (key === undefined) return buffs
    return buffs.filter((b) => {
      const slot = `${key}\u0000${b.target ?? 'self'}`
      const o = owner.get(slot)
      if (o === undefined) owner.set(slot, buff.id)
      return o === undefined || o === buff.id
    })
  }
}

export interface TargetEvalOptions {
  /** Workshop items to resolve `assumptions.buffIds` / `enemyId` (all items is fine) */
  items?: readonly WorkshopItem[] | undefined
  /** other team members (GO keys) */
  team?: readonly string[] | undefined
  /** members bound to an engine character (see FormulaBuffContext.engineMembers) */
  engineMembers?: readonly string[] | undefined
  /** equipment of the formula's character (optimizer candidates); default: equipped */
  equipment?: EquipmentOverride | undefined
  teamEquipment?: FormulaOptions['teamEquipment']
  /** formula function; default @osim/inventory computeTarget over the current inventory */
  computeTarget?:
    | ((charKey: CharacterKey, targetId: string, opts: FormulaOptions) => TargetValue | undefined)
    | undefined
}

export interface TermEvaluation {
  index: number
  enabled: boolean
  /** hit value in the term's mode (before the multiplier); undefined when the hit is unknown */
  hitValue: number | undefined
  /** hitValue × multiplier × targets (0 when off) */
  value: number
  error?: string
}

export interface TargetEvaluation {
  /** Σ enabled terms (hit × multiplier) × targets counted */
  value: number
  /** the same sum in each mode: average / always crit / never crit */
  byMode: { avg: number; crit: number; noncrit: number }
  terms: TermEvaluation[]
  warnings: string[]
  /** every enabled term resolved and the formula is valid */
  ok: boolean
}

const AMP = new Set(['vaporize', 'melt'])
const CATA = new Set(['spread', 'aggravate'])

/** Formula options (enemy, buffs, conditionals, reaction) for one character under a target formula's assumptions. */
export function targetFormulaOptions(
  formula: TargetFormula,
  charKey: CharacterKey,
  opts: Pick<TargetEvalOptions, 'items' | 'team' | 'engineMembers' | 'equipment' | 'teamEquipment'> = {},
): { options: FormulaOptions; warnings: string[] } {
  const warnings: string[] = []
  const items = opts.items ?? []
  const team = [formula.character, ...(opts.team ?? [])].filter((m, i, all) => m !== charKey && all.indexOf(m) === i)
  const options: FormulaOptions = { team }
  if (charKey === formula.character) {
    if (opts.equipment) options.equipment = opts.equipment
    if (opts.teamEquipment) options.teamEquipment = opts.teamEquipment
  } else if (opts.equipment)
    options.teamEquipment = { ...(opts.teamEquipment ?? {}), [formula.character]: opts.equipment }
  const a = formula.assumptions
  if (a.enemyId) {
    const enemy = items.find((i): i is CustomEnemy => i.kind === 'enemy' && i.id === a.enemyId)
    if (enemy) options.enemy = enemySettingsFromWorkshop(enemy)
    else warnings.push('The assumed enemy is missing; using the default enemy')
  }
  const buffs: StatBuff[] = []
  const once = stackOnce()
  for (const id of a.buffIds) {
    const b = items.find((i): i is CustomBuff => i.kind === 'buff' && i.id === id)
    if (!b) {
      warnings.push('An assumed Workshop buff is missing')
      continue
    }
    const fb = buffToFormulaBuffs(b, { character: charKey, team, engineMembers: opts.engineMembers })
    buffs.push(...once(b, fb.buffs))
    for (const msg of fb.ignored) warnings.push(`${b.name}: ${msg}`)
  }
  if (buffs.length) options.buffs = buffs
  if (Object.keys(a.conditionals).length) options.conditionals = a.conditionals
  const r = a.reaction?.toLowerCase()
  if (r && AMP.has(r)) options.reaction = { amp: r as AmplifyingReactionKey }
  else if (r && CATA.has(r)) options.reaction = { cata: r as CatalyzeReactionKey }
  return { options, warnings }
}

/**
 * Value of a target formula: Σ over enabled terms of hit value (in the term's mode) ×
 * multiplier, × the number of targets counted. Assumptions: Workshop buffs → formula buffs,
 * the Workshop enemy → enemy level / RES, conditionals as given.
 */
export function evaluateTargetFormula(formula: TargetFormula, opts: TargetEvalOptions = {}): TargetEvaluation {
  const compute =
    opts.computeTarget ?? ((k: CharacterKey, id: string, o: FormulaOptions) => inventoryComputeTarget(k, id, o))
  const warnings: string[] = []
  const validation = validateWorkshopItem(formula, { items: opts.items })
  const count = Math.max(1, Math.round(formula.assumptions.targetCount || 1))
  const byMode = { avg: 0, crit: 0, noncrit: 0 }
  const optionsBySource = new Map<string, FormulaOptions>()
  const terms: TermEvaluation[] = formula.terms.map((t, index) => {
    if (!isCharacterKey(t.source))
      return { index, enabled: t.enabled, hitValue: undefined, value: 0, error: 'Unknown character' }
    let o = optionsBySource.get(t.source)
    if (!o) {
      const built = targetFormulaOptions(formula, t.source, opts)
      o = built.options
      optionsBySource.set(t.source, o)
      for (const w of built.warnings) if (!warnings.includes(w)) warnings.push(w)
    }
    let v: TargetValue | undefined
    let error: string | undefined
    try {
      v = compute(t.source, t.hit, o)
      if (!v) error = 'This hit is not available for the character'
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    const hitValue = v ? (t.mode === 'crit' ? v.crit : t.mode === 'noncrit' ? v.nonCrit : v.avg) : undefined
    const value = t.enabled && hitValue !== undefined ? hitValue * t.multiplier * count : 0
    if (t.enabled && v) {
      byMode.avg += v.avg * t.multiplier * count
      byMode.crit += v.crit * t.multiplier * count
      byMode.noncrit += v.nonCrit * t.multiplier * count
    }
    return error
      ? { index, enabled: t.enabled, hitValue, value, error }
      : { index, enabled: t.enabled, hitValue, value }
  })
  const value = terms.reduce((s, t) => s + t.value, 0)
  const ok = validation.ok && terms.every((t) => !t.enabled || t.error === undefined)
  return { value, byMode, terms, warnings, ok }
}

// ---------------------------------------------------------------------------
// preview text
// ---------------------------------------------------------------------------

export type FormulaTokenKind = 'kw' | 'fn' | 'num' | 'cm' | 'def' | 'ref' | 'ws'
export interface FormulaToken {
  text: string
  kind: FormulaTokenKind
}

/** "Raiden Q + 2 N3C" → "raiden_q_2_n3c" */
export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'item'
  )
}

/** `RaidenShogun.burst.dmg` → `raidenshogun.burst` (the default dim is dropped). */
export function hitRef(id: string): string {
  const parts = id.split('.')
  if (parts.length === 3 && parts[2] === 'dmg') parts.pop()
  return parts.map((p, i) => (i === 0 ? p.toLowerCase() : p)).join('.')
}

/**
 * Read-only preview of a target formula as tokenized lines (EN-Workshop-Target "Formula preview"):
 * `target <name> = avg(hit) + 2 × avg(hit) … when <conditions> vs <enemy>, targets = n`.
 */
export function formulaPreview(formula: TargetFormula, items: readonly WorkshopItem[] = []): FormulaToken[][] {
  const t = (text: string, kind: FormulaTokenKind = 'def'): FormulaToken => ({ text, kind })
  const mode = (m: TargetFormula['terms'][number]['mode']) => (m === 'noncrit' ? 'noncrit' : m)
  const lines: FormulaToken[][] = [[t('target', 'kw'), t(` ${slug(formula.name)}`)]]
  let first = true
  for (const term of formula.terms) {
    const mul = term.multiplier === 1 ? [] : [t(String(Math.round(term.multiplier * 1000) / 1000), 'num'), t(' × ')]
    if (!term.enabled) {
      lines.push([
        t(
          `  # off: ${term.multiplier === 1 ? '' : `${Math.round(term.multiplier * 1000) / 1000} × `}${mode(term.mode)}(${hitRef(term.hit)})`,
          'cm',
        ),
      ])
      continue
    }
    lines.push([
      t(first ? '  = ' : '  + '),
      ...mul,
      t(mode(term.mode), 'fn'),
      t('('),
      t(hitRef(term.hit), 'ref'),
      t(')'),
    ])
    first = false
  }
  if (first) lines.push([t('  = 0  # no term is on', 'cm')])
  const conds: FormulaToken[][] = []
  for (const [k, v] of Object.entries(formula.assumptions.conditionals)) {
    if (v === false || v === 0) continue
    const [left = k, src] = k.split('@')
    const name = `${left.replace(':', '.')}${src ? `@${src}` : ''}`
    conds.push(
      v === true || v === 1 ? [t(name)] : [t(`${name} = `), t(String(v), typeof v === 'number' ? 'num' : 'def')],
    )
  }
  for (const id of formula.assumptions.buffIds) {
    const b = items.find((i) => i.id === id)
    conds.push([t(`ws.${slug(b?.name ?? id)}`, 'ws')])
  }
  if (formula.assumptions.reaction) conds.push([t(`reaction = ${formula.assumptions.reaction}`)])
  conds.forEach((c, i) => {
    lines.push([
      t(i === 0 ? 'when' : '    ', i === 0 ? 'kw' : 'def'),
      t(' '),
      ...c,
      ...(i < conds.length - 1 ? [t(',')] : []),
    ])
  })
  const enemy = formula.assumptions.enemyId ? items.find((i) => i.id === formula.assumptions.enemyId) : undefined
  lines.push([
    t('vs', 'kw'),
    t('   '),
    enemy ? t(`ws.${slug(enemy.name)}`, 'ws') : t('lv100.res10'),
    t(', targets = '),
    t(String(formula.assumptions.targetCount), 'num'),
  ])
  return lines
}
