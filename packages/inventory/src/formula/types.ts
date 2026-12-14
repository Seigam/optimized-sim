import type {
  AmplifyingReactionKey,
  ArtifactSetKey,
  CatalyzeReactionKey,
  CharacterKey,
  ElementWithPhyKey,
} from '@genshin-optimizer/gi/consts'
import type { FormulaCatalogCategory } from '@genshin-optimizer/gi/formula'
import type { EquipmentOverride } from '../inventory'

/** Enemy for the formula (defaults: level 100, 10% resistance, no DEF reduction). */
export interface EnemySettings {
  level?: number
  /** resistance as a fraction (0.1 = 10%): one value for every element, or per element (missing → 10%) */
  resist?: number | Partial<Record<ElementWithPhyKey, number>>
  /** DEF reduction, fraction (0.3 = 30%) */
  defRed_?: number
  /** DEF ignore, fraction */
  defIgn?: number
}

/**
 * Extra stat for the formula (Workshop permanent buffs). `stat` is a GO stat
 * key — hp, hp_, atk, atk_, def, def_, eleMas, enerRech_, critRate_, critDMG_,
 * heal_, shield_, incHeal_, dmg_ (all DMG), `<element>_dmg_`,
 * `<move>_dmg_` (normal/charged/plunging/skill/burst) — or an enemy debuff:
 * `def_shred_`, `res_shred_`, `<element>_res_shred_`.
 */
export interface StatBuff {
  stat: string
  /** GO units: percent stats as percent numbers (25 = 25%) */
  value: number
  /** who gets it: the formula's character (default), every member, or one member */
  target?: 'self' | 'team' | CharacterKey
}

/**
 * A GO formula conditional (`conditionals[sheet][name]` in gi/formula).
 * `src` is the member whose kit/weapon/artifacts provide it (default: the
 * member owning `sheet`, else the formula's character); `dst` the member that
 * receives it (default: everyone).
 */
export interface FormulaConditional {
  sheet: string
  name: string
  /** booleans → 1/0; list conditionals take the list entry (string) or its 1-based index */
  value: number | boolean | string
  src?: CharacterKey
  dst?: CharacterKey | null
}

/** A weapon given by its stats only (a Workshop beta weapon): no GO weapon sheet, no passive. */
export interface FormulaWeapon {
  /** base ATK (Lv 90) */
  baseAtk: number
  /** secondary stat, GO key and GO units (critRate_: 33.1 = 33.1%); null = none */
  substat: { key: string; value: number } | null
}

export interface FormulaOptions {
  /** the other members (the formula's character may be included; custom: members are skipped) */
  team?: readonly string[]
  /** equipment override for the formula's character */
  equipment?: EquipmentOverride
  /** equipment overrides for teammates */
  teamEquipment?: Partial<Record<CharacterKey, EquipmentOverride>>
  enemy?: EnemySettings
  /**
   * Conditionals as a list, or as a record `"<sheet>:<name>"` (optionally
   * `"<sheet>:<name>@<src character>"`) → value, as stored in Workshop targets.
   */
  conditionals?: readonly FormulaConditional[] | Readonly<Record<string, number | boolean | string>>
  buffs?: readonly StatBuff[]
  /**
   * Set bonuses instead of the pieces' own sets, per member (the formula's character or a teammate): the artifact
   * set piece counts to use (`{ Gladiator: 4 }`, `{ A: 2, B: 2 }`; `{}` = no set bonus). Main stats and substats
   * still come from the pieces. Used for set overrides (Team.setOverrides).
   */
  setCounts?: Partial<Record<CharacterKey, Partial<Record<ArtifactSetKey, number>>>>
  /**
   * Weapons instead of the equipped ones, per member (the formula's character or a teammate): a beta weapon's Lv 90
   * base ATK and secondary stat. The equipped weapon (its stats and its passive sheet) no longer counts; artifacts
   * stay. Used for weapon overrides (Team.weaponOverrides); the passive is passed as `buffs`.
   */
  weapons?: Partial<Record<CharacterKey, FormulaWeapon>>
  /** on-field character (default: the formula's character) */
  activeCharacter?: CharacterKey
  reaction?: { amp?: AmplifyingReactionKey | ''; cata?: CatalyzeReactionKey | '' }
}

/**
 * Final stats in GO stat keys and GO units (percent stats as percent numbers):
 * hp, atk, def, eleMas, enerRech_ (total, incl. the base 100%), critRate_
 * (uncapped), critDMG_, heal_, incHeal_, `<element>_dmg_` for every element and
 * physical, base_hp / base_atk / base_def.
 */
export type CharacterStats = Record<string, number>

export type TargetGroup = 'stat' | 'auto' | 'skill' | 'burst' | 'passive' | 'constellation' | 'weapon' | 'artifact' | 'other'

export interface FormulaTarget {
  /** `<sheet>.<name>.<dim>`, e.g. "RaidenShogun.burst.dmg" */
  id: string
  sheet: string
  name: string
  dim: string
  /** English label ("Hit 1", "Elemental Burst", "Burst · Hit 41") */
  label: string
  group: TargetGroup
  /** GO catalog category when known (auto, skill, burst, passive1, constellation2 …) */
  category?: FormulaCatalogCategory
  /** dmg | heal | shield | trans | swirl | final | common … (GO listing kind) */
  kind: string
  move?: string
  ele?: string
}

export interface TargetValue {
  avg: number
  crit: number
  nonCrit: number
  /** what kind of number this is (dmg, heal, shield, final …) */
  kind: string
  /** element the hit resolved to (after infusions), if any */
  ele?: string
  amp?: string
  cata?: string
}

export interface ConditionalInfo {
  sheet: string
  name: string
  /** provider member */
  src: CharacterKey
  /** receiving member, null = everyone */
  dst: CharacterKey | null
  /** current value (0 = off) */
  value: number | string
  type: 'bool' | 'list' | 'num'
  list?: readonly string[]
  min?: number
  max?: number
  intOnly?: boolean
}
