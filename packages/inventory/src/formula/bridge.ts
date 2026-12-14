// Formula bridge: GO's gi/formula (Pando) calculator for one character in a
// team, built from the inventory. Calculators are cached per (character,
// options, inventory version), so repeated calls per keystroke are cheap.
import { toPercent } from '@genshin-optimizer/common/util'
import {
  allArtifactSetKeys,
  allElementWithPhyKeys,
  type CharacterKey,
  isCharacterKey,
  type TravelerKey,
} from '@genshin-optimizer/gi/consts'
import {
  type Calculator,
  type FormulaCatalogEntry,
  formulaCatalog,
  genshinCalculatorWithEntries,
  getConditional,
  isParamOnlyEntry,
  listingJoinId,
  type Member,
  own,
  type Read,
  STAT_SHEET,
  type Tag,
  type TagMapNodeEntries,
} from '@genshin-optimizer/gi/formula'
import type { Inventory } from '../inventory'
import { formulaCorrectionsVersion } from './corrections'
import { buildEntries, CRIT_PRESETS, MEMBERS, type MemberSlot } from './entries'
import { formulaLabel } from './labels'
import type {
  CharacterStats,
  ConditionalInfo,
  FormulaOptions,
  FormulaTarget,
  TargetGroup,
  TargetValue,
} from './types'

/** `<sheet>.<name>.<dim>` */
export function formatTargetId(sheet: string, name: string, dim: string): string {
  return `${sheet}.${name}.${dim}`
}

/**
 * Parses a target id. Accepts `<sheet>.<name>.<dim>`, `<sheet>.<name>` (first
 * dim) and a bare `<name>` (sheet = `defaultSheet`).
 */
export function parseTargetId(id: string, defaultSheet?: string): { sheet: string; name: string; dim?: string } | undefined {
  const parts = id.split('.')
  if (parts.length === 3) return { sheet: parts[0]!, name: parts[1]!, dim: parts[2]! }
  if (parts.length === 2) return { sheet: parts[0]!, name: parts[1]! }
  if (parts.length === 1 && defaultSheet && parts[0]) return { sheet: defaultSheet, name: parts[0] }
  return undefined
}

const artifactSets = new Set<string>(allArtifactSetKeys)

function groupOf(entry: FormulaCatalogEntry, charKey: CharacterKey): TargetGroup {
  if (entry.sheet === STAT_SHEET) return 'stat'
  if (entry.sheet !== charKey) return artifactSets.has(entry.sheet) ? 'artifact' : 'weapon'
  const c = entry.category
  if (c === 'auto' || c === 'skill' || c === 'burst') return c
  if (c?.startsWith('passive') || c === 'sprint') return 'passive'
  if (c?.startsWith('constellation')) return 'constellation'
  return 'other'
}

/** Converts a raw stat value (decimals) to GO units; ER as total (Pando ER is bonus-only). */
function statToGoUnits(key: string, raw: number): number {
  if (key === 'enerRech_') return toPercent(raw + 1, key)
  if (key === 'cappedCritRate_') return raw * 100
  return toPercent(raw, key)
}

/** A formula read as GO's listing returns it (carries the accumulator). */
export type ListingRead = ReturnType<Calculator['listFormulas']>[number]

interface Joined {
  target: FormulaTarget
  read: ListingRead
}

/** A built calculator for one character in one context. */
export class CharacterCalc {
  readonly charKey: CharacterKey
  readonly members: readonly MemberSlot[]
  readonly calc: Calculator
  readonly entries: TagMapNodeEntries
  /** inputs that were ignored (unknown buff stats, conditionals for absent members …) */
  readonly warnings: readonly string[]
  private statsCache: CharacterStats | undefined
  private joined: Joined[] | undefined
  private readonly values = new Map<string, TargetValue | undefined>()

  constructor(charKey: CharacterKey, members: readonly MemberSlot[], entries: TagMapNodeEntries, warnings: string[]) {
    this.charKey = charKey
    this.members = members
    this.entries = entries
    this.warnings = warnings
    this.calc = genshinCalculatorWithEntries(entries)
  }

  /** Member src ('0'…'3') of a character in this calculator. */
  srcOf(key: CharacterKey): Member | undefined {
    return this.members.find((m) => m.key === key)?.src
  }

  /** Final stats of the formula's character (see CharacterStats). */
  stats(): CharacterStats {
    if (this.statsCache) return this.statsCache
    this.statsCache = this.statsOf('0')
    return this.statsCache
  }

  /** Talent levels the formulas use (normal / skill / burst), constellation boosts (+3) included. */
  talentLevels(): { auto: number; skill: number; burst: number } {
    const m = this.calc.withTag({ src: '0' })
    return { auto: m.compute(own.char.auto).val, skill: m.compute(own.char.skill).val, burst: m.compute(own.char.burst).val }
  }

  /** Final stats of any member (teammate stats in this team context). */
  statsOf(src: Member): CharacterStats {
    const m = this.calc.withTag({ src })
    const v = (r: Read) => m.compute(r).val
    const f = own.final
    const out: CharacterStats = {
      hp: v(f.hp),
      atk: v(f.atk),
      def: v(f.def),
      eleMas: v(f.eleMas),
      enerRech_: (v(f.enerRech_) + 1) * 100,
      critRate_: v(f.critRate_) * 100,
      critDMG_: v(f.critDMG_) * 100,
      heal_: v(f.heal_) * 100,
      incHeal_: v(f.incHeal_) * 100,
      base_hp: v(own.base.hp),
      base_atk: v(own.base.atk),
      base_def: v(own.base.def),
    }
    for (const ele of allElementWithPhyKeys) out[`${ele}_dmg_`] = v(f.dmg_.with('ele', ele)) * 100
    return out
  }

  private join(): Joined[] {
    if (this.joined) return this.joined
    const reads = this.calc.withTag({ src: '0' }).listFormulas(own.listing.formulas)
    const byJoinId = new Map<string, ListingRead>()
    for (const r of reads) byJoinId.set(listingJoinId(r.tag), r)
    const sheets = new Set<string>([STAT_SHEET, this.charKey])
    const eq = this.members[0]?.equipment
    // a weapon override (FormulaOptions.weapons) has no GO weapon sheet
    if (eq?.weapon && !this.members[0]?.weapon) sheets.add(eq.weapon.key)
    const overridden = this.members[0]?.setCounts
    if (overridden) {
      for (const [set, n] of Object.entries(overridden)) if ((n ?? 0) > 0) sheets.add(set)
    } else for (const a of Object.values(eq?.artifacts ?? {})) if (a) sheets.add(a.setKey)
    const out: Joined[] = []
    for (const sheet of sheets) {
      const entries = (formulaCatalog as Record<string, Record<string, FormulaCatalogEntry> | undefined>)[sheet]
      if (!entries) continue
      for (const entry of Object.values(entries)) {
        if (!entry.exposeInProd || isParamOnlyEntry(entry)) continue
        const dims = Object.entries(entry.dims)
        dims.forEach(([dim, tag], i) => {
          const read = byJoinId.get(listingJoinId(tag))
          if (!read) return
          const base = formulaLabel(entry.name, entry.sheet)
          const target: FormulaTarget = {
            id: formatTargetId(entry.sheet, entry.name, dim),
            sheet: entry.sheet,
            name: entry.name,
            dim,
            label: i === 0 || dims.length === 1 ? base : `${base} (${dim})`,
            group: groupOf(entry, this.charKey),
            kind: tag.qt === 'formula' ? (tag.q ?? 'formula') : (tag.qt ?? ''),
          }
          if (entry.category) target.category = entry.category
          const move = tag['move']
          const ele = tag['ele']
          if (move) target.move = move
          if (ele) target.ele = ele
          out.push({ target, read })
        })
      }
    }
    this.joined = out
    return out
  }

  /** Formulas available for the character (damage, heals, shields, stats …). */
  targets(): FormulaTarget[] {
    return this.join().map((j) => j.target)
  }

  private find(id: string): Joined | undefined {
    const p = parseTargetId(id, this.charKey)
    if (!p) return undefined
    const joined = this.join()
    return joined.find((j) => j.target.sheet === p.sheet && j.target.name === p.name && (p.dim === undefined || j.target.dim === p.dim))
  }

  /** Value of a target (`<sheet>.<name>.<dim>`, `<sheet>.<name>` or `<name>`). Undefined if not available. */
  target(id: string): TargetValue | undefined {
    if (this.values.has(id)) return this.values.get(id)
    const j = this.find(id)
    let value: TargetValue | undefined
    if (j) {
      const at = (preset: string) => this.calc.withTag({ src: '0', preset: preset as Tag['preset'] }).compute(j.read)
      const avg = at(CRIT_PRESETS.avg)
      const conv = (x: number) => (j.target.group === 'stat' ? statToGoUnits(j.target.name, x) : x)
      const meta = avg.meta.tag
      value = {
        avg: conv(avg.val),
        crit: conv(at(CRIT_PRESETS.crit).val),
        nonCrit: conv(at(CRIT_PRESETS.nonCrit).val),
        kind: j.target.kind,
      }
      const ele = meta?.['ele']
      const amp = meta?.['amp']
      const cata = meta?.['cata']
      if (ele) value.ele = ele
      if (amp) value.amp = amp
      if (cata) value.cata = cata
    }
    this.values.set(id, value)
    return value
  }

  /** The live GO read of a target (for optimizers that detach/compile formulas). */
  targetRead(id: string): ListingRead | undefined {
    return this.find(id)?.read
  }

  /** Conditionals that affect the character's formulas, with their current values. */
  conditionals(): ConditionalInfo[] {
    const conds = this.calc
      .withTag({ src: '0', preset: CRIT_PRESETS.avg })
      .listCondFormulas(own.listing.formulas) as Record<string, Record<string, Record<string, Record<string, number | string>>>>
    const keyOf = (src: string): CharacterKey | undefined => this.members.find((m) => m.src === src)?.key
    const out: ConditionalInfo[] = []
    for (const [dstRaw, bySrc] of Object.entries(conds)) {
      const dst = dstRaw === 'All' ? null : (keyOf(dstRaw) ?? null)
      for (const [srcRaw, bySheet] of Object.entries(bySrc ?? {})) {
        const src = keyOf(srcRaw)
        if (!src) continue
        for (const [sheet, byName] of Object.entries(bySheet ?? {})) {
          for (const [name, value] of Object.entries(byName ?? {})) {
            const meta = getConditional(sheet, name)
            if (!meta) continue
            const info: ConditionalInfo = { sheet, name, src, dst, value, type: meta.type }
            if (meta.type === 'list') info.list = meta.list
            if (meta.type === 'num') {
              info.intOnly = meta.int_only
              if (meta.min !== undefined) info.min = meta.min
              if (meta.max !== undefined) info.max = meta.max
            }
            out.push(info)
          }
        }
      }
    }
    return out
  }
}

const CACHE_SIZE = 24

/** Formula functions bound to an inventory (`inventory.formula`). */
export class FormulaBridge {
  private readonly cache = new Map<string, CharacterCalc>()
  private cacheVersion = ''

  constructor(private readonly inventory: Inventory) {}

  /**
   * Builds (or reuses) the calculator for `charKey` with `opts`. Throws if
   * the character is not in the inventory.
   */
  build(charKey: CharacterKey, opts: FormulaOptions = {}): CharacterCalc {
    const inv = this.inventory
    // the inventory and the Workshop corrections (which patch GO's data) both invalidate every calculator
    const version = `${inv.version}|${formulaCorrectionsVersion()}`
    if (this.cacheVersion !== version) {
      this.cache.clear()
      this.cacheVersion = version
    }
    const key = `${charKey}|${JSON.stringify(opts)}`
    const hit = this.cache.get(key)
    if (hit) {
      // LRU: move to the end
      this.cache.delete(key)
      this.cache.set(key, hit)
      return hit
    }
    const warnings: string[] = []
    const mainEq = inv.equipmentWith(charKey, opts.equipment)
    if (!mainEq) throw new Error(`${charKey} is not in the inventory`)
    const members: MemberSlot[] = [{ src: '0', key: charKey, equipment: mainEq, setCounts: opts.setCounts?.[charKey], weapon: opts.weapons?.[charKey] }]
    for (const k of opts.team ?? []) {
      if (k === charKey || members.some((m) => m.key === k)) continue
      if (!isCharacterKey(k)) {
        if (!k.startsWith('custom:')) warnings.push(`Unknown team member "${k}"`)
        continue
      }
      const eq = inv.equipmentWith(k, opts.teamEquipment?.[k])
      if (!eq) {
        warnings.push(`${k} is not in the inventory`)
        continue
      }
      const src = MEMBERS[members.length]
      if (!src) {
        warnings.push(`Team has more than 4 members; ${k} ignored`)
        continue
      }
      members.push({ src, key: k, equipment: eq, setCounts: opts.setCounts?.[k], weapon: opts.weapons?.[k] })
    }
    const entries = buildEntries(members, opts, (tk: TravelerKey) => !!inv.character(tk), warnings)
    const built = new CharacterCalc(charKey, members, entries, warnings)
    this.cache.set(key, built)
    while (this.cache.size > CACHE_SIZE) {
      const oldest = this.cache.keys().next().value
      if (oldest === undefined) break
      this.cache.delete(oldest)
    }
    return built
  }

  computeCharacterStats(charKey: CharacterKey, opts: FormulaOptions = {}): CharacterStats {
    return this.build(charKey, opts).stats()
  }

  listFormulaTargets(charKey: CharacterKey, opts: FormulaOptions = {}): FormulaTarget[] {
    return this.build(charKey, opts).targets()
  }

  computeTarget(charKey: CharacterKey, targetId: string, opts: FormulaOptions = {}): TargetValue | undefined {
    return this.build(charKey, opts).target(targetId)
  }

  listConditionals(charKey: CharacterKey, opts: FormulaOptions = {}): ConditionalInfo[] {
    return this.build(charKey, opts).conditionals()
  }
}
