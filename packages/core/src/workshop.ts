import type { CharacterKey, ElementKey, WeaponTypeKey } from '@genshin-optimizer/gi/consts'

export type Element = ElementKey | 'physical'

interface WorkshopBase {
  id: string
  name: string
  /** increments on every save; runs store it in their fingerprint */
  version: number
  createdAt: number
  updatedAt: number
  /** free text, e.g. "6.x beta notes" */
  source: string
  verified: boolean
  notes: string
  status: 'draft' | 'active' | 'off'
  /**
   * Earlier saved states, oldest first (like a script's versions). Each save pushes the state it
   * replaces; restoring one saves it as a new version. Snapshots never contain `history` themselves.
   * Capped (oldest dropped) by @osim/workshop.
   */
  history?: WorkshopRevision[]
}

/** One earlier saved state of a Workshop item. */
export interface WorkshopRevision {
  version: number
  savedAt: number
  /** the item as it was saved, without `history` */
  snapshot: Record<string, unknown>
}

// ---------- Enemy ----------
export interface CustomEnemyTarget {
  x: number
  y: number
  radius: number
}
export interface CustomEnemy extends WorkshopBase {
  kind: 'enemy'
  level: number
  hp: number | 'infinite'
  targets: CustomEnemyTarget[]
  /** 0.1 = 10% */
  resist: Record<Element, number>
  freezeResist: number
  particles?: { threshold: number; dropEnergy?: number; element?: ElementKey }
  endWhenDead: boolean
}

// ---------- Buff ----------
/**
 * Stat keys follow GO naming (atk_, critRate_, electro_dmg_, enerRech_ …) plus the special ones. Engine ≥ 0.6.0 also:
 * `energy` (flat energy restored to each target every time a triggered buff / group fires; triggered timing only;
 * simulation only) and `elemental_dmg_` (All Elemental DMG Bonus: the seven elements, not physical).
 */
export type BuffStat = string
export interface BuffEffect {
  stat: BuffStat | 'dmg_' | 'def_shred_' | 'res_shred_'
  /** percent stats as percent numbers like GO (25 = 25%) */
  value: number
  /** optional time window inside the buff duration, seconds */
  window?: { fromS: number; toS: number }
}
/**
 * Character regions, lowercase (GO `region`; `nodKrai` → `nodkrai`). Zibai counts as both Liyue and Nod-Krai (like the
 * engine, gcsim `ZoneNodKraiZibai`). Characters without a region (Traveler, Aloy, custom characters …) match none.
 */
export type Region = 'mondstadt' | 'liyue' | 'inazuma' | 'sumeru' | 'fontaine' | 'natlan' | 'nodkrai' | 'snezhnaya'
export const allRegions: readonly Region[] = [
  'mondstadt',
  'liyue',
  'inazuma',
  'sumeru',
  'fontaine',
  'natlan',
  'nodkrai',
  'snezhnaya',
]
/**
 * A team condition: the buff does nothing unless the team has at least `atLeast` members of `region` (e.g. a party
 * "Contract"/"Moonsign" level that counts characters of one region). Engine extension ≥ 0.5.0.
 */
export interface TeamRequirement {
  region: Region
  /** 1–4, the members counted include the buff's owner/wearer */
  atLeast: number
}
export type TriggerEvent = 'burst' | 'skill' | 'normal' | 'charged' | 'plunge' | 'reaction' | 'swap' | 'damage'
/** Move filter of `damage` / `reaction` triggers: only hits with that gcsim attack tag (same mapping as `<move>_dmg_`). */
export type TriggerMove = 'normal' | 'charged' | 'plunging' | 'skill' | 'burst'
export type BuffTrigger = {
  event: TriggerEvent
  by: 'any' | { element: ElementKey } | { character: CharacterKey } | { region: Region }
  reaction?: string
  /** further events that fire it too, with the same `by` (e.g. skill and burst); engine ≥ 0.5.0 */
  alsoOn?: TriggerEvent[]
  /**
   * only when every event is `damage` or `reaction`: only hits of this move (engine ≥ 0.5.0) or of any of these moves
   * (an array, engine ≥ 0.6.0; one move is stored as a plain string)
   */
  move?: TriggerMove | TriggerMove[]
}
export type BuffTiming =
  | { kind: 'permanent' }
  | {
      kind: 'triggered'
      trigger: BuffTrigger
      durationS: number
      cooldownS: number
      maxStacks: number
      refresh: 'reset' | 'extend' | 'ignore'
      /**
       * While the buff is active, this event sets its expiry to now + duration (never shortens: max(expiry, now +
       * duration); no stack, cooldown ignored and not started); while inactive it does nothing. E.g. "when an Elemental
       * Skill hits, the duration is refreshed". Engine ≥ 0.5.0.
       */
      refreshOn?: BuffTrigger
    }
export interface CustomBuff extends WorkshopBase {
  kind: 'buff'
  scope: 'character' | 'team' | 'enemy'
  appliesTo: 'all' | 'active' | { element: ElementKey } | { character: CharacterKey } | { region: Region }
  effects: BuffEffect[]
  timing: BuffTiming
  /** the buff does nothing unless the team meets this; engine ≥ 0.5.0 */
  requires?: TeamRequirement
  /**
   * Buffs with the same stack key do not stack on a character: they share one modifier and the most recent
   * (re)application wins ("bonuses of artifact sets with the same name do not stack"). Engine ≥ 0.5.0.
   */
  stackKey?: string
}

// ---------- Target formula ----------
export interface TargetTerm {
  enabled: boolean
  source: CharacterKey
  /** formula target id from @osim/inventory listFormulaTargets, e.g. "RaidenShogun.burst.dmg" */
  hit: string
  multiplier: number
  mode: 'avg' | 'crit' | 'noncrit'
}
export interface TargetFormula extends WorkshopBase {
  kind: 'target'
  character: CharacterKey
  terms: TargetTerm[]
  assumptions: {
    buffIds: string[]
    conditionals: Record<string, number | boolean | string>
    enemyId?: string
    targetCount: number
    reaction?: string
  }
}

// ---------- Custom character ----------
export interface CustomHitScaling {
  stat: 'atk' | 'hp' | 'def' | 'em'
  /** talent levels 1–15, fraction (1.2 = 120%) */
  values: number[]
}
export interface CustomHit {
  name: string
  scaling: CustomHitScaling[]
  element: Element
  /** gcsim ICD tag name, e.g. "normal", "skill", "burst", "none" */
  icd: string
  /** frames after the action start when this hit lands */
  hitFrame?: number
  // Optional engine extras (engine/OSIM.md §5.3):
  /** normal attacks: hits with the same step land in the same attack (1-based) */
  step?: number
  /** repeat the hit (damage over time) */
  count?: number
  intervalFrames?: number
  /** element gauge ×100: 25 = 1U */
  durability?: number
  radius?: number
  plunge?: 'low' | 'high' | 'collision'
  strike?: 'default' | 'slash' | 'blunt' | 'pierce' | 'spear'
}
export type TalentGroup = 'normal' | 'charged' | 'plunge' | 'skill' | 'burst'
export interface CustomPassive {
  key: 'A1' | 'A4' | 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6'
  text: string
  buffId?: string
  /** the effect is already part of the multiplier table (shown as "baked into multiplier") */
  bakedIn?: boolean
}
/**
 * How a custom character enters a team config (`customCharacterSetup`). Everything optional:
 * defaults are C0, talents 9/9/9, a Favonius weapon of the character's type at R3 and typical
 * main stats + substats. Lives under `simulation` so it survives backups unchanged.
 */
export interface CustomCharacterSetup {
  /**
   * Character level 1–100 (default 90). The config writes `lvl=<level>/<max>` with the ascension cap at or above it
   * (20, 40, 50, 60, 70, 80, 90, 95, 100). A character bound to an engine character gets that character's stats at the
   * level; a generic custom character keeps its level-90 base stats (the level still counts in the DMG formula).
   */
  level?: number
  cons?: number
  /** normal, skill, burst levels 1–10 */
  talents?: [number, number, number]
  /** gcsim weapon key, e.g. "favoniussword" */
  weapon?: string
  refine?: number
  /** gcsim artifact set key for a 4-piece, e.g. "emblemofseveredfate"; empty = none */
  set?: string
  /**
   * Artifact stats in every team that uses the item: "typical" (default): main stats + typical substats as two
   * `add stats` lines; "custom": `customStats` as one `add stats` line; "none": bare character. A team's script can add
   * its own `<name> add stats …;` line for the member: that line adds up with these (the script's setup is additive).
   */
  stats?: 'typical' | 'none' | 'custom'
  /**
   * The artifact stats of "custom" (kept while another mode is chosen): gcsim `add stats` keys (`hp`, `hp%`, `atk`,
   * `atk%`, `def`, `def%`, `er`, `em`, `cr`, `cd`, `heal`, `<element>%`, `phys%`) → values in gcsim units, fractions for
   * % stats (`cr: 0.7465` = 74.65% CRIT Rate; `er` without the base 100%). Zeros are left out of the line.
   */
  customStats?: Partial<Record<string, number>>
}
export interface CustomCharacter extends WorkshopBase {
  kind: 'character'
  /**
   * gcsim key of a character the engine implements but Genshin Optimizer does not (a beta character added to the
   * engine, e.g. "pingmo"; @osim/keymap engineOnlyCharacters). When set, the character is simulated by that built-in
   * engine character — its own kit, base stats, constellations and talent tables, plain gcsim lines (`pingmo char …`,
   * no custom slot, no extension needed). `talents`, `passives` and `simulation` frames / particles / energy /
   * cooldowns are then not used (kept valid); `simulation.setup` (cons, talent levels, weapon, set, stats) still
   * applies. `base` element / weapon must match the engine's.
   */
  engineCharacter?: string
  base: { element: ElementKey; weapon: WeaponTypeKey; rarity: 4 | 5; template?: CharacterKey }
  /** level 90 values */
  stats: { hp: number; atk: number; def: number; ascensionStat: { key: string; value: number } }
  talents: Record<TalentGroup, CustomHit[]>
  passives: CustomPassive[]
  simulation: {
    /** action → total frames of the animation */
    frames: Partial<Record<'attack' | 'charge' | 'plunge' | 'skill' | 'burst' | 'dash' | 'jump', number>>
    particles: { skill: number; element: ElementKey }
    burstCost: number
    skillCooldownS: number
    burstCooldownS: number
    /** team config defaults for this character (weapon, talents …) */
    setup?: CustomCharacterSetup
  }
}

// ---------- Custom (beta) artifact set ----------
/** "wearer" = the team member the set is put on (resolved per member when the config is built). */
export type SetBonusCharacterRef = 'wearer' | { character: CharacterKey }
/** A trigger of a set bonus / weapon passive group: like BuffTrigger, `by` may also be "wearer". */
export interface SetBonusTrigger {
  event: TriggerEvent
  by: 'any' | 'wearer' | { element: ElementKey } | { character: CharacterKey } | { region: Region }
  reaction?: string
  alsoOn?: TriggerEvent[]
  /** see BuffTrigger.move */
  move?: TriggerMove | TriggerMove[]
}
/** One effect group of a set bonus: a Workshop-buff-like effect relative to the wearer. */
export interface SetBonusEffect {
  /** the game text of this part (shown, not simulated) */
  text: string
  scope: 'character' | 'team' | 'enemy'
  appliesTo: 'wearer' | 'all' | 'active' | { element: ElementKey } | { character: CharacterKey } | { region: Region }
  effects: BuffEffect[]
  timing:
    | { kind: 'permanent' }
    | {
        kind: 'triggered'
        trigger: SetBonusTrigger
        durationS: number
        cooldownS: number
        maxStacks: number
        refresh: 'reset' | 'extend' | 'ignore'
        /** see BuffTiming.refreshOn */
        refreshOn?: SetBonusTrigger
      }
  /** see CustomBuff.requires */
  requires?: TeamRequirement
  /**
   * The group does not stack with the same group of the same set (weapon: same passive group) worn by another member
   * (expands to CustomBuff.stackKey `<setId>.<part>.<index>`, weapons `<weaponId>.<index>`).
   */
  noStack?: boolean
  /**
   * "If the wearer / wielder is from this region, nearby party members also receive the bonus": when the holder's regions
   * include it, `appliesTo` becomes 'all' (resolved when the group is expanded for one holder; engine-bound Workshop
   * characters count by their engine region). Needs nothing from the engine.
   */
  widenIfWearerFrom?: Region
}
/**
 * An artifact set the game/engine does not have yet (beta). Used through a team member's set override
 * (`Team.setOverrides`), or automatically for real pieces of `goSetKey` when the engine lacks that set.
 */
export interface CustomArtifactSet extends WorkshopBase {
  kind: 'artifactSet'
  rarity: 4 | 5
  /** 2-piece and 4-piece bonuses; each part is a list of effect groups (4-piece includes the 2-piece in game, not here) */
  bonuses: { 2: SetBonusEffect[]; 4: SetBonusEffect[] }
  /** a GO set key this definition stands in for when the simulation engine does not implement it */
  goSetKey?: string
}

// ---------- Custom (beta) weapon ----------
/** A passive effect whose value depends on the refinement: `values[r - 1]` for R1…R5 (same units as BuffEffect.value). */
export interface WeaponPassiveStat {
  stat: BuffEffect['stat']
  values: [number, number, number, number, number]
  window?: { fromS: number; toS: number }
}
/** One effect group of a weapon passive; like SetBonusEffect ("wearer" = the character holding it). */
export interface WeaponPassiveEffect extends Omit<SetBonusEffect, 'effects'> {
  effects: WeaponPassiveStat[]
}
/**
 * A weapon the game/engine does not have yet (beta). Simulated at level 90/90 (A6). Used through a team
 * member's weapon override (`Team.weaponOverrides`), or automatically for a real weapon of `goWeaponKey`
 * when the engine lacks that weapon.
 */
export interface CustomWeapon extends WorkshopBase {
  kind: 'weapon'
  weaponType: WeaponTypeKey
  rarity: 3 | 4 | 5
  /** base ATK at level 90 */
  baseAtk: number
  /** secondary stat at level 90, GO units (critRate_: 33.1 = 33.1%); null = none */
  substat: { key: string; value: number } | null
  passiveName: string
  passive: WeaponPassiveEffect[]
  /** a GO weapon key this definition stands in for when the simulation engine does not implement it */
  goWeaponKey?: string
}

// ---------- Character correction ----------
/**
 * Corrections to a character the engine already has (wrong or estimated data, beta changes).
 * Unlike the other kinds it is global: when `status` is 'active' it applies to every team that has
 * the character, in the simulation (engine/OSIM.md §5.5) and, where possible, in the formula.
 * Every field is optional; a missing field means "the built-in value". Reset = remove the field.
 */
export interface CharacterCorrection extends WorkshopBase {
  kind: 'correction'
  character: CharacterKey
  /** level 90 (A6) base values the character should have; the engine scales other levels by the same ratio */
  base?: { hp?: number; atk?: number; def?: number }
  /** the ascension bonus stat and its A6 value, GO units (critRate_: 19.2 = 19.2%) */
  ascensionStat?: { key: string; value: number }
  /**
   * Talent multiplier tables, keyed by the engine's table name (talents.json, e.g. "pinion",
   * "burstBase", "attack"); the value has exactly the structure of the engine table's `values`
   * (rows of 15 talent levels, possibly ragged; fractions: 1.2 = 120%). Only edited tables are stored.
   */
  talents?: Record<string, unknown>
  /**
   * Constellations: `builtIn: false` switches the engine's own effect of that constellation off
   * (simulation only); `buffIds` are Workshop buffs that apply while the character has at least that
   * constellation (their replacement or extra effect).
   */
  cons?: Partial<Record<'1' | '2' | '3' | '4' | '5' | '6', { builtIn: boolean; buffIds: string[] }>>
  /** burst energy cost */
  energyCost?: number
  /**
   * Simulate the character with the engine's beta kit (e.g. Keqing's GI 7.4 Enlightenment rework) instead of the live
   * kit. Only for characters the engine lists with a beta kit (talents.json `betaKit`); simulation only. Engine
   * osim ≥ 0.6.0 (engine/OSIM.md §5.5: corrections `betaKit` → character param `beta=1`).
   */
  betaKit?: boolean
}

export type WorkshopItem =
  | CustomEnemy
  | CustomBuff
  | TargetFormula
  | CustomCharacter
  | CharacterCorrection
  | CustomArtifactSet
  | CustomWeapon
export type WorkshopKind = WorkshopItem['kind']

/**
 * Id prefix of a Workshop kind (`newId(prefix)` → `wsc_…`, `wsx_…` …): the first letter after `ws`, except character
 * fixes, which get `wsx` because `wsc` is a custom character's (buffs use a `wsc_` id as a character reference).
 */
export function workshopIdPrefix(kind: WorkshopKind): string {
  return kind === 'correction' ? 'wsx' : `ws${kind[0]}`
}
