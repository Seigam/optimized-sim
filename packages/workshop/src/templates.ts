// Starting points for new Workshop items ("+ New"): the design's examples, plus custom
// characters prefilled from a real character's data (gi/stats) where that can be done reliably.
import type { CharacterKey, ElementKey, WeaponTypeKey } from '@genshin-optimizer/gi/consts'
import { formulaCatalog } from '@genshin-optimizer/gi/formula'
import { allStats } from '@genshin-optimizer/gi/stats'
import type {
  CustomArtifactSet,
  CustomBuff,
  CustomCharacter,
  CustomEnemy,
  CustomHit,
  CustomWeapon,
  Element,
  TargetFormula,
  TargetTerm,
  WorkshopItem,
  WorkshopKind,
} from '@osim/core'
import { characterName } from '@osim/inventory'
import { type EngineCharacterFacts, engineOnlyCharacter, engineOnlyCharacters } from '@osim/keymap'
import { ELEMENTS_WITH_PHYSICAL } from './keys'
import { defaultWeaponFor } from './lines'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
/** A Workshop item before it is saved (storage adds id, version and timestamps). */
export type WorkshopItemDraft = DistributiveOmit<WorkshopItem, 'id' | 'version' | 'createdAt' | 'updatedAt'> & {
  id?: string
}
export type DraftOf<K extends WorkshopKind> = Extract<WorkshopItemDraft, { kind: K }>

const common = (name: string, verified: boolean) => ({
  name,
  source: '',
  verified,
  notes: '',
  status: 'draft' as const,
})

// ---------------------------------------------------------------------------
// enemy
// ---------------------------------------------------------------------------

export function resistAll(value: number): Record<Element, number> {
  return Object.fromEntries(ELEMENTS_WITH_PHYSICAL.map((e) => [e, value])) as Record<Element, number>
}

/** "Abyss 12-3 twins": two Lv 100 targets, 4M HP each, Electro 20% / Physical 30% RES. */
export function newEnemy(): DraftOf<'enemy'> {
  return {
    ...common('Abyss 12-3 twins', true),
    kind: 'enemy',
    level: 100,
    hp: 4_000_000,
    targets: [
      { x: 0, y: 2.4, radius: 1 },
      { x: 2, y: 3, radius: 1 },
    ],
    resist: { ...resistAll(0.1), electro: 0.2, physical: 0.3 },
    freezeResist: 0,
    endWhenDead: true,
  }
}

/** One Lv 100 target with 10% RES and infinite HP (gcsim's default enemy). */
export function newSingleTarget(): DraftOf<'enemy'> {
  return {
    ...common('Single target', true),
    kind: 'enemy',
    level: 100,
    hp: 'infinite',
    targets: [{ x: 0, y: 2.4, radius: 1 }],
    resist: resistAll(0.1),
    freezeResist: 0,
    endWhenDead: false,
  }
}

// ---------------------------------------------------------------------------
// buff
// ---------------------------------------------------------------------------

/** The design's team buff: Electro members, ATK +25%, Electro DMG +15%, ER +10% for the first 4 s. */
export function newBuff(): DraftOf<'buff'> {
  return {
    ...common('Beta · Electro resonance ×2', false),
    source: '6.x beta notes',
    kind: 'buff',
    scope: 'team',
    appliesTo: { element: 'electro' },
    effects: [
      { stat: 'atk_', value: 25 },
      { stat: 'electro_dmg_', value: 15 },
      { stat: 'enerRech_', value: 10, window: { fromS: 0, toS: 4 } },
    ],
    timing: {
      kind: 'triggered',
      trigger: { event: 'burst', by: { element: 'electro' } },
      durationS: 12,
      cooldownS: 20,
      maxStacks: 1,
      refresh: 'reset',
    },
  }
}

/** A permanent character buff (runs on gcsim's own `add stats`). */
export function newPermanentBuff(): DraftOf<'buff'> {
  return {
    ...common('Beta · new set 4-piece', false),
    kind: 'buff',
    scope: 'character',
    appliesTo: 'all',
    effects: [
      { stat: 'atk_', value: 20 },
      { stat: 'critRate_', value: 10 },
    ],
    timing: { kind: 'permanent' },
  }
}

/** An enemy debuff: DEF −30% for the whole run. */
export function newEnemyDebuff(): DraftOf<'buff'> {
  return {
    ...common('Test · enemy DEF −30%', true),
    kind: 'buff',
    scope: 'enemy',
    appliesTo: 'all',
    effects: [{ stat: 'def_shred_', value: 30 }],
    timing: { kind: 'permanent' },
  }
}

// ---------------------------------------------------------------------------
// target formula
// ---------------------------------------------------------------------------

/**
 * A target formula for `character`. With the character's formula targets (listFormulaTargets),
 * it starts with the burst hit plus twice the first normal attack hit (Raiden: "Q + 2 N3C"-like).
 */
export function newTargetFormula(
  character: CharacterKey,
  opts: { name?: string; targets?: readonly { id: string; group: string; kind: string }[] } = {},
): DraftOf<'target'> {
  const dmg = (opts.targets ?? []).filter((t) => t.kind === 'dmg')
  const burst = dmg.find((t) => t.group === 'burst')
  const auto = dmg.find((t) => t.group === 'auto')
  const terms: TargetTerm[] = []
  if (burst) terms.push({ enabled: true, source: character, hit: burst.id, multiplier: 1, mode: 'avg' })
  if (auto) terms.push({ enabled: true, source: character, hit: auto.id, multiplier: 2, mode: 'avg' })
  if (terms.length === 0)
    terms.push({ enabled: true, source: character, hit: `${character}.burst.dmg`, multiplier: 1, mode: 'avg' })
  return {
    ...common(opts.name ?? `${character} target`, true),
    kind: 'target',
    character,
    terms,
    assumptions: { buffIds: [], conditionals: {}, targetCount: 1 },
  }
}

// ---------------------------------------------------------------------------
// custom character
// ---------------------------------------------------------------------------

/** Standard talent level ratios (level 1 = 1), as the game uses them. */
const NORMAL_CURVE = [
  1, 1.0814, 1.1628, 1.2791, 1.3605, 1.4535, 1.5814, 1.7093, 1.8372, 1.9767, 2.1162, 2.2558, 2.3953, 2.5349, 2.6744,
]
const ELEMENTAL_CURVE = [1, 1.075, 1.15, 1.25, 1.325, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.125, 2.25, 2.375]

/** 15 talent level values from one value at `level` (1–15), following the standard curve. */
export function talentTable(value: number, level: number, curve: 'normal' | 'elemental'): number[] {
  const c = curve === 'normal' ? NORMAL_CURVE : ELEMENTAL_CURVE
  const at = c[Math.min(15, Math.max(1, Math.round(level))) - 1] ?? 1
  return c.map((r) => Math.round((value / at) * r * 10_000) / 10_000)
}

const hitOf = (
  name: string,
  lv1: number,
  curve: 'normal' | 'elemental',
  element: Element,
  icd: string,
  extra: Partial<CustomHit> = {},
): CustomHit => ({
  name,
  scaling: [{ stat: 'atk', values: talentTable(lv1, 1, curve) }],
  element,
  icd,
  ...extra,
})

/** Generic talents (sword-like numbers) for a character of `element` / `weapon`. */
export function genericTalents(element: ElementKey, weapon: WeaponTypeKey): CustomCharacter['talents'] {
  const naEle: Element = weapon === 'catalyst' ? element : 'physical'
  const chargedEle: Element = weapon === 'catalyst' || weapon === 'bow' ? element : 'physical'
  return {
    normal: [
      hitOf('1-Hit DMG', 0.41, 'normal', naEle, 'normal'),
      hitOf('2-Hit DMG', 0.41, 'normal', naEle, 'normal'),
      hitOf('3-Hit DMG', 0.54, 'normal', naEle, 'normal'),
      hitOf('4-Hit DMG', 0.67, 'normal', naEle, 'normal'),
    ],
    charged: [
      hitOf(
        weapon === 'bow' ? 'Fully-Charged Aimed Shot' : 'Charged Attack DMG',
        weapon === 'bow' ? 1.24 : 0.77,
        weapon === 'bow' ? 'elemental' : 'normal',
        chargedEle,
        weapon === 'bow' ? 'none' : 'charged',
      ),
    ],
    plunge: [
      hitOf('Plunge DMG', 0.64, 'normal', naEle, 'none'),
      hitOf('Low Plunge DMG', 1.28, 'normal', naEle, 'none'),
      hitOf('High Plunge DMG', 1.6, 'normal', naEle, 'none'),
    ],
    skill: [hitOf('Skill DMG', 1.68, 'elemental', element, 'skill')],
    burst: [
      hitOf('Burst DMG', 2.4, 'elemental', element, 'burst'),
      hitOf('Burst DoT', 0.4, 'elemental', element, 'burst', { count: 8, intervalFrames: 30 }),
    ],
  }
}

type SkillParams = Record<string, unknown[]>
const isTable = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length >= 10 && v.every((x) => typeof x === 'number')
const varies = (t: number[]) => t.some((x) => x !== t[0])
const constOf = (v: unknown): number | undefined =>
  isTable(v) && !varies(v) ? v[0] : typeof v === 'number' ? v : undefined

/**
 * The template's normal / charged / plunging attack tables, when GO's data can be split
 * unambiguously (hit counts from the formula catalog, tables from gi/stats in wiki order).
 */
function templateAttacks(
  key: CharacterKey,
  element: ElementKey,
  weapon: WeaponTypeKey,
): Pick<CustomCharacter['talents'], 'normal' | 'charged' | 'plunge'> | undefined {
  const params = (allStats.char.skillParam as unknown as Record<string, SkillParams | undefined>)[key]
  const catalog = (
    formulaCatalog as unknown as Record<
      string,
      Record<string, { dims: Record<string, { move?: string; ele?: string }> }> | undefined
    >
  )[key]
  if (!params || !catalog) return undefined
  const tables = (params['auto'] ?? []).filter(
    (t): t is number[] => isTable(t) && varies(t) && t.every((x) => x >= 0 && x <= 50),
  )
  const names = Object.keys(catalog)
  const nNormal = names.filter((n) => /^normal_\d+$/.test(n)).length
  const nCharged = names.filter((n) =>
    Object.values(catalog[n]?.dims ?? {}).some((d) => d.move === 'charged' && !d.ele),
  ).length
  if (nNormal < 1 || nCharged < 1 || tables.length !== nNormal + nCharged + 3) return undefined
  const naEle: Element = weapon === 'catalyst' ? element : 'physical'
  const chargedEle: Element = weapon === 'catalyst' ? element : 'physical'
  const mk = (name: string, values: number[], el: Element, icd: string): CustomHit => ({
    name,
    scaling: [{ stat: 'atk', values: values.map((v) => Math.round(v * 10_000) / 10_000) }],
    element: el,
    icd,
  })
  return {
    normal: tables.slice(0, nNormal).map((t, i) => mk(`${i + 1}-Hit DMG`, t, naEle, 'normal')),
    charged: tables
      .slice(nNormal, nNormal + nCharged)
      .map((t, i) =>
        weapon === 'bow'
          ? mk(i === 0 ? 'Aimed Shot' : 'Fully-Charged Aimed Shot', t, i === 0 ? 'physical' : element, 'none')
          : mk(nCharged > 1 ? `Charged Attack DMG ${i + 1}` : 'Charged Attack DMG', t, chargedEle, 'charged'),
      ),
    plunge: tables
      .slice(nNormal + nCharged)
      .map((t, i) => mk(['Plunge DMG', 'Low Plunge DMG', 'High Plunge DMG'][i] ?? 'Plunge DMG', t, naEle, 'none')),
  }
}

export interface TemplateFacts {
  element: ElementKey
  weapon: WeaponTypeKey
  rarity: 4 | 5
  /** level 90/90 base stats (ascension included) */
  hp: number
  atk: number
  def: number
  ascensionStat: { key: string; value: number }
  burstCost?: number
  burstCooldownS?: number
  skillCooldownS?: number
}

/** Level 90 facts of a real character from GO's data (undefined for unknown keys / Travelers). */
export function templateFacts(key: CharacterKey): TemplateFacts | undefined {
  const data = (allStats.char.data as unknown as Record<string, unknown>)[key] as
    | {
        ele?: ElementKey
        weaponType: WeaponTypeKey
        rarity: number
        lvlCurves: { key: 'hp' | 'atk' | 'def'; base: number; curve: string }[]
        ascensionBonus: Record<string, number[]>
      }
    | undefined
  if (!data?.ele) return undefined
  const curves = allStats.char.expCurve as unknown as Record<string, Record<string, number>>
  const at90 = (k: 'hp' | 'atk' | 'def') => {
    const c = data.lvlCurves.find((x) => x.key === k)
    if (!c) return 0
    const asc = data.ascensionBonus[k]?.[6] ?? 0
    return Math.round((c.base * (curves[c.curve]?.['90'] ?? 1) + asc) * 100) / 100
  }
  const ascKey = Object.keys(data.ascensionBonus).find((k) => k !== 'hp' && k !== 'atk' && k !== 'def') ?? 'atk_'
  const ascRaw = data.ascensionBonus[ascKey]?.[6] ?? 0
  const facts: TemplateFacts = {
    element: data.ele,
    weapon: data.weaponType,
    rarity: data.rarity === 4 ? 4 : 5,
    hp: at90('hp'),
    atk: at90('atk'),
    def: at90('def'),
    ascensionStat: { key: ascKey, value: Math.round((ascKey.endsWith('_') ? ascRaw * 100 : ascRaw) * 100) / 100 },
  }
  // Burst cost / cooldowns: GO lists them as constant tables at the end of the burst / skill params.
  const params = (allStats.char.skillParam as unknown as Record<string, SkillParams | undefined>)[key]
  const burstConsts = (params?.['burst'] ?? []).map(constOf)
  for (let i = burstConsts.length - 1; i >= 0; i--) {
    const v = burstConsts[i]
    if (v !== undefined && v >= 40 && v <= 100 && v % 10 === 0) {
      facts.burstCost = v
      const cd = burstConsts[i - 1]
      if (cd !== undefined && cd >= 5 && cd <= 30) facts.burstCooldownS = cd
      break
    }
  }
  const skillConsts = (params?.['skill'] ?? []).map(constOf)
  for (let i = skillConsts.length - 1; i >= 0; i--) {
    const v = skillConsts[i]
    if (v !== undefined && v >= 2 && v <= 40) {
      facts.skillCooldownS = v
      break
    }
  }
  return facts
}

/**
 * A new custom character. With a template, element, weapon, rarity, level 90 base stats,
 * ascension stat, burst cost, cooldowns and (where GO's data allows) the normal / charged /
 * plunging tables come from that character; skill and burst start from generic values.
 */
export function newCustomCharacter(template?: CharacterKey, name = 'Beta character A'): DraftOf<'character'> {
  const facts = template ? templateFacts(template) : undefined
  const element: ElementKey = facts?.element ?? 'electro'
  const weapon: WeaponTypeKey = facts?.weapon ?? 'sword'
  const talents = genericTalents(element, weapon)
  const attacks = template && facts ? templateAttacks(template, element, weapon) : undefined
  return {
    ...common(name, false),
    source: '6.x beta notes',
    kind: 'character',
    base: { element, weapon, rarity: facts?.rarity ?? 5, ...(template && facts ? { template } : {}) },
    stats: {
      hp: facts?.hp ?? 13103,
      atk: facts?.atk ?? 323,
      def: facts?.def ?? 799,
      ascensionStat: facts?.ascensionStat ?? { key: 'critDMG_', value: 38.4 },
    },
    talents: attacks ? { ...talents, ...attacks } : talents,
    passives: [
      { key: 'A1', text: '' },
      { key: 'A4', text: '' },
    ],
    simulation: {
      frames: {},
      particles: { skill: 3, element },
      burstCost: facts?.burstCost ?? 60,
      skillCooldownS: facts?.skillCooldownS ?? 10,
      burstCooldownS: facts?.burstCooldownS ?? 15,
    },
  }
}

/**
 * Engine-only characters (@osim/keymap engineOnlyCharacters: in the engine, not in Genshin Optimizer) that no Workshop
 * character in `items` is bound to yet: what the "Beta character from the engine" menu offers.
 */
export function availableEngineCharacters(items: readonly WorkshopItem[]): EngineCharacterFacts[] {
  const bound = new Set(items.flatMap((i) => (i.kind === 'character' && i.engineCharacter ? [i.engineCharacter] : [])))
  return engineOnlyCharacters().filter((c) => !bound.has(c.key))
}

/**
 * A custom character simulated by a built-in engine character Genshin Optimizer does not have (@osim/keymap
 * engineOnlyCharacters, e.g. "pingmo"): name, element, weapon, rarity, Lv 90/90 base stats, ascension stat and burst
 * energy from the engine's catalog, `engineCharacter` set, and team defaults C0, talents 9/9/9, a Favonius weapon of
 * the type at R3 and typical stats. Talents / passives / frames are generic placeholders (not used while bound).
 * Starts active and unverified. Throws for a key that is not an engine-only character.
 */
export function newEngineCharacter(gcsimKey: string): DraftOf<'character'> {
  const f = engineOnlyCharacter(gcsimKey)
  if (!f) throw new RangeError(`"${gcsimKey}" is not a character the engine has and Genshin Optimizer lacks`)
  const base = newCustomCharacter(undefined, f.name)
  return {
    ...base,
    // nothing to fill in: ready for teams right away (beta data, so unverified)
    status: 'active',
    source: 'Built into the simulation engine',
    kind: 'character',
    engineCharacter: f.key,
    base: { element: f.element, weapon: f.weapon, rarity: f.rarity },
    stats: {
      hp: f.hp,
      atk: f.atk,
      def: f.def,
      ascensionStat: f.ascensionStat ?? { key: 'atk_', value: 0 },
    },
    talents: genericTalents(f.element, f.weapon),
    passives: [],
    simulation: {
      ...base.simulation,
      particles: { skill: base.simulation.particles.skill, element: f.element },
      ...(f.burstEnergy !== undefined ? { burstCost: f.burstEnergy } : {}),
      setup: { cons: 0, talents: [9, 9, 9], weapon: defaultWeaponFor(f.weapon), refine: 3, stats: 'typical' },
    },
  }
}

// ---------------------------------------------------------------------------
// character correction
// ---------------------------------------------------------------------------

/**
 * An empty correction ("Raiden Shogun fixes"): changes nothing until a field is edited. It starts active, so
 * edits apply to every team with the character as soon as they are saved.
 */
export function newCorrection(character: CharacterKey): DraftOf<'correction'> {
  let name: string = character
  try {
    name = characterName(character)
  } catch {
    // unknown key: keep it
  }
  return { ...common(`${name} fixes`, false), status: 'active', kind: 'correction', character }
}

// ---------------------------------------------------------------------------
// custom (beta) artifact set
// ---------------------------------------------------------------------------

/**
 * "Beta · new set": a permanent 2-piece (ATK +18%) and a triggered, stacking 4-piece (DMG +15% for 8 s after the
 * wearer's skill, 2 stacks). Starts as a draft, unverified.
 */
export function newArtifactSet(name = 'Beta · new set'): DraftOf<'artifactSet'> {
  return {
    ...common(name, false),
    source: '6.x beta notes',
    kind: 'artifactSet',
    rarity: 5,
    bonuses: {
      2: [
        {
          text: 'ATK +18%.',
          scope: 'character',
          appliesTo: 'wearer',
          effects: [{ stat: 'atk_', value: 18 }],
          timing: { kind: 'permanent' },
        },
      ],
      4: [
        {
          text: 'After the equipping character uses an Elemental Skill, they deal 15% more DMG for 8s. Max 2 stacks.',
          scope: 'character',
          appliesTo: 'wearer',
          effects: [{ stat: 'dmg_', value: 15 }],
          timing: {
            kind: 'triggered',
            trigger: { event: 'skill', by: 'wearer' },
            durationS: 8,
            cooldownS: 0,
            maxStacks: 2,
            refresh: 'reset',
          },
        },
      ],
    },
  }
}

// ---------------------------------------------------------------------------
// custom (beta) weapon
// ---------------------------------------------------------------------------

/** Typical refinement scaling of a passive value: R1 × (1 + 25% per refinement), rounded to 2 decimals. */
export function refinementValues(r1: number): [number, number, number, number, number] {
  const at = (r: number) => Math.round(r1 * (1 + 0.25 * (r - 1)) * 100) / 100
  return [at(1), at(2), at(3), at(4), at(5)]
}

/**
 * "Beta · new sword": 5★ sword, 608 base ATK and CRIT Rate 33.1% at Lv 90, a permanent passive group (ATK +20% at R1)
 * and a triggered one (DMG +16% for 10 s after the wielder's skill, 2 stacks). Starts as a draft, unverified.
 */
export function newWeapon(name = 'Beta · new sword', weaponType: WeaponTypeKey = 'sword'): DraftOf<'weapon'> {
  return {
    ...common(name, false),
    source: '6.x beta notes',
    kind: 'weapon',
    weaponType,
    rarity: 5,
    baseAtk: 608,
    substat: { key: 'critRate_', value: 33.1 },
    passiveName: 'Beta passive',
    passive: [
      {
        text: 'ATK is increased by 20%.',
        scope: 'character',
        appliesTo: 'wearer',
        effects: [{ stat: 'atk_', values: refinementValues(20) }],
        timing: { kind: 'permanent' },
      },
      {
        text: 'After the equipping character uses an Elemental Skill, they deal 16% more DMG for 10s. Max 2 stacks.',
        scope: 'character',
        appliesTo: 'wearer',
        effects: [{ stat: 'dmg_', values: refinementValues(16) }],
        timing: {
          kind: 'triggered',
          trigger: { event: 'skill', by: 'wearer' },
          durationS: 10,
          cooldownS: 0,
          maxStacks: 2,
          refresh: 'reset',
        },
      },
    ],
  }
}

/** The default new item of each kind ("+ New"). */
export function newWorkshopItem(kind: WorkshopKind, opts: { character?: CharacterKey } = {}): WorkshopItemDraft {
  switch (kind) {
    case 'weapon':
      return newWeapon()
    case 'correction':
      return newCorrection(opts.character ?? 'RaidenShogun')
    case 'enemy':
      return newEnemy()
    case 'buff':
      return newBuff()
    case 'target':
      return newTargetFormula(opts.character ?? 'RaidenShogun')
    case 'character':
      return newCustomCharacter(opts.character)
    case 'artifactSet':
      return newArtifactSet()
  }
}

export type { CustomArtifactSet, CustomBuff, CustomEnemy, CustomWeapon, TargetFormula }
