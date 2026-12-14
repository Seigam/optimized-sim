// Zod schemas and validation of Workshop items (docs/analysis/06-workshop.md §7 and the
// registration rules in engine/OSIM.md §5). Messages are written for people: they name the
// field and the allowed range, and `path` points at the field so editors can show them inline.
import { allArtifactSetKeys, allWeaponKeys, isCharacterKey, type WeaponKey } from '@genshin-optimizer/gi/consts'
import {
  allRegions,
  type CharacterCorrection,
  type CustomArtifactSet,
  type CustomBuff,
  type CustomCharacter,
  type CustomEnemy,
  type CustomWeapon,
  type Region,
  type TargetFormula,
  type WorkshopItem,
} from '@osim/core'
import { weaponType as goWeaponType } from '@osim/inventory'
import { engineCharacterFacts, engineOnlyCharacter } from '@osim/keymap'
import { z } from 'zod'
import { CUSTOM_STAT_KEYS, customStatLabel, isCustomStatKey } from './customStats'
import {
  ASCENSION_STAT_KEYS,
  ELEMENTS,
  ELEMENTS_WITH_PHYSICAL,
  elementLabel,
  isEnemyStatKey,
  isEngineStatKey,
  isPercentKey,
  MOVES,
  moveLabel,
  regionLabel,
  statLabel,
} from './keys'

export interface ValidationIssue {
  /** dotted path of the field, e.g. "resist.electro", "effects.1.value", "talents.skill.0.scaling.0.values" */
  path: string
  message: string
}
export interface ValidationResult {
  ok: boolean
  issues: ValidationIssue[]
}

/** Reaction names accepted by a "reaction" trigger (engine/OSIM.md §5.2), normalized. */
export const REACTIONS: readonly string[] = [
  'any',
  'overload',
  'superconduct',
  'melt',
  'vaporize',
  'frozen',
  'electrocharged',
  'swirl',
  'swirlhydro',
  'swirlcryo',
  'swirlelectro',
  'swirlpyro',
  'crystallize',
  'aggravate',
  'spread',
  'quicken',
  'bloom',
  'hyperbloom',
  'burgeon',
  'burning',
  'lunarcharged',
  'lunarbloom',
  'lunarcrystallize',
  'stellarconduct',
  'stellarswirl',
  'shatter',
]
const REACTION_ALIASES: Record<string, string> = {
  overloaded: 'overload',
  freeze: 'frozen',
  ec: 'electrocharged',
  shattered: 'shatter',
}
export function normalizeReaction(r: string): string {
  const n = r.toLowerCase().replace(/[^a-z0-9]/g, '')
  return REACTION_ALIASES[n] ?? n
}

export const TRIGGER_EVENTS = ['burst', 'skill', 'normal', 'charged', 'plunge', 'reaction', 'swap', 'damage'] as const
export const ICD_TAGS = ['none', 'normal', 'charged', 'skill', 'skillhold', 'burst'] as const
export const STRIKES = ['default', 'slash', 'blunt', 'pierce', 'spear'] as const
export const PLUNGES = ['low', 'high', 'collision'] as const
export const WEAPON_TYPES = ['sword', 'claymore', 'polearm', 'bow', 'catalyst'] as const
export const FRAME_ACTIONS = ['attack', 'charge', 'plunge', 'skill', 'burst', 'dash', 'jump'] as const

// ---------------------------------------------------------------------------
// building blocks
// ---------------------------------------------------------------------------

const num = (label: string, min: number, max: number, unit = '') =>
  z
    .number({ error: `${label} must be a number` })
    .min(min, { error: `${label} must be at least ${min}${unit}` })
    .max(max, { error: `${label} must be at most ${max}${unit}` })
const int = (label: string, min: number, max: number) =>
  z
    .number({ error: `${label} must be a number` })
    .int({ error: `${label} must be a whole number` })
    .min(min, { error: `${label} must be at least ${min}` })
    .max(max, { error: `${label} must be at most ${max}` })
const pct = (label: string, minFrac: number, maxFrac: number) =>
  z
    .number({ error: `${label} must be a number` })
    .min(minFrac, { error: `${label} must be at least ${Math.round(minFrac * 100)}%` })
    .max(maxFrac, { error: `${label} must be at most ${Math.round(maxFrac * 100)}%` })

const element = (label: string) =>
  z.enum(ELEMENTS as unknown as [string, ...string[]], {
    error: `${label} must be one of ${ELEMENTS.map(elementLabel).join(', ')}`,
  })

const region = (label: string) =>
  z.enum(allRegions as unknown as [Region, ...Region[]], {
    error: `${label} must be one of ${allRegions.map(regionLabel).join(', ')}`,
  })

const charRef = (label: string) =>
  z
    .string({ error: `${label}: pick a character` })
    .trim()
    .min(1, { error: `${label}: pick a character` })
    .max(100, { error: `${label} is too long` })

const base = {
  id: z.string().optional(),
  name: z
    .string()
    .trim()
    .min(1, { error: 'Give it a name' })
    .max(100, { error: 'Name is too long (100 characters max)' }),
  source: z.string().max(10_000, { error: 'Source is too long' }),
  notes: z.string().max(100_000, { error: 'Note is too long' }),
  verified: z.boolean(),
  status: z.enum(['draft', 'active', 'off']),
}

// ---------------------------------------------------------------------------
// enemy
// ---------------------------------------------------------------------------

const resistShape = Object.fromEntries(
  ELEMENTS_WITH_PHYSICAL.map((e) => [e, pct(`${elementLabel(e)} resistance`, -1, 10)]),
) as Record<string, ReturnType<typeof pct>>

export const enemySchema = z.object({
  ...base,
  kind: z.literal('enemy'),
  level: int('Level', 1, 100),
  hp: z.union([z.literal('infinite'), num('HP', 1, 1e12)], { error: 'HP must be a number or infinite' }),
  targets: z
    .array(
      z.object({
        x: num('X position', -50, 50, ' m'),
        y: num('Y position', -50, 50, ' m'),
        radius: num('Radius', 0.1, 20, ' m'),
      }),
    )
    .min(1, { error: 'An enemy needs at least one target' })
    .max(10, { error: 'At most 10 targets' }),
  resist: z.object(resistShape),
  freezeResist: num('Freeze resistance', 0, 1),
  particles: z
    .object({
      threshold: num('Particle threshold', 1, 1e12),
      dropEnergy: int('Particles per drop', 1, 10).optional(),
      element: element('Particle element').optional(),
    })
    .optional(),
  endWhenDead: z.boolean(),
})

// ---------------------------------------------------------------------------
// buff
// ---------------------------------------------------------------------------

/**
 * A selector (who gets / triggers it) with an object form: the object must have exactly one of element, character and
 * region (the engine rejects the whole document otherwise), checked before the variants (which drop unknown keys).
 */
const oneSelector = <T extends z.ZodType>(union: T) =>
  z
    .unknown()
    .superRefine((v, ctx) => {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) return
      if (['element', 'character', 'region'].filter((k) => k in v).length > 1)
        ctx.addIssue({ code: 'custom', message: 'Pick only one of element, character or region' })
    })
    .pipe(union)

const selector = oneSelector(
  z.union(
    [
      z.literal('all'),
      z.literal('active'),
      z.object({ element: element('Element') }),
      z.object({ character: charRef('Character') }),
      z.object({ region: region('Region') }),
    ],
    { error: 'Choose who gets the buff' },
  ),
)

const effect = z
  .object({
    stat: z.string({ error: 'Pick a stat' }).min(1, { error: 'Pick a stat' }),
    value: z.number({ error: 'Value must be a number' }),
    window: z.object({ fromS: num('Window start', 0, 600, ' s'), toS: num('Window end', 0, 600, ' s') }).optional(),
  })
  .superRefine((e, ctx) => {
    if (!isEngineStatKey(e.stat)) {
      ctx.addIssue({ code: 'custom', path: ['stat'], message: `"${e.stat}" is not a stat the engine knows` })
      return
    }
    const limit = isPercentKey(e.stat) ? 1000 : 1_000_000
    if (e.stat === 'energy') {
      const p = energyValueProblem(e.value)
      if (p) ctx.addIssue({ code: 'custom', path: ['value'], message: p })
    } else if (Math.abs(e.value) > limit)
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `${statLabel(e.stat)} must be between −${limit.toLocaleString('en')} and ${limit.toLocaleString('en')}${isPercentKey(e.stat) ? '%' : ''}`,
      })
    if (e.window && e.window.toS <= e.window.fromS)
      ctx.addIssue({ code: 'custom', path: ['window', 'toS'], message: 'The window must end after it starts' })
  })

/** The value of an `energy` effect (flat energy per trigger): more than 0, at most 100. */
function energyValueProblem(v: number, label = 'Energy restored'): string | undefined {
  return v > 0 && v <= 100 ? undefined : `${label} must be more than 0 and at most 100`
}

/**
 * `energy` effects (engine ≥ 0.6.0) are given each time a triggered buff / group fires: only with a triggered timing and
 * without a time window.
 */
function energyRules(
  x: { effects: readonly { stat: string; window?: unknown }[]; timing: { kind: string } },
  ctx: { addIssue: (issue: { code: 'custom'; path: (string | number)[]; message: string }) => void },
): void {
  x.effects.forEach((e, i) => {
    if (e.stat !== 'energy') return
    if (x.timing.kind !== 'triggered')
      ctx.addIssue({
        code: 'custom',
        path: ['effects', i, 'stat'],
        message: 'Energy restored only works with a triggered timing (it is given every time the effect triggers)',
      })
    if (e.window !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['effects', i, 'window'],
        message: 'Energy restored has no time window: it is given when the effect triggers',
      })
  })
}

const triggerBy = oneSelector(
  z.union(
    [
      z.literal('any'),
      z.object({ element: element('Trigger element') }),
      z.object({ character: charRef('Trigger character') }),
      z.object({ region: region('Trigger region') }),
    ],
    { error: 'Choose who triggers the buff' },
  ),
)

const EVENT_NAMES: Record<(typeof TRIGGER_EVENTS)[number], string> = {
  burst: 'burst',
  skill: 'skill',
  normal: 'normal attack',
  charged: 'charged attack',
  plunge: 'plunge',
  reaction: 'reaction',
  swap: 'swap',
  damage: 'damage',
}

/**
 * A trigger (or a `refreshOn` trigger): event, who, reaction filter, further events (`alsoOn`) and the move filter
 * (`move`, only when every event is `damage` / `reaction`). `what` names the thing in messages ("buff", "bonus").
 */
const triggerSchema = (by: z.ZodType, what: string, verb = 'triggers') =>
  z
    .object({
      event: z.enum(TRIGGER_EVENTS, { error: `Pick the event that ${verb} the ${what}` }),
      by,
      reaction: z.string().optional(),
      alsoOn: z
        .array(z.enum(TRIGGER_EVENTS, { error: `Unknown event (one of ${TRIGGER_EVENTS.join(', ')})` }))
        .max(TRIGGER_EVENTS.length, { error: 'Too many extra events' })
        .optional(),
      move: z
        .union(
          [
            z.enum(MOVES),
            z
              .array(z.enum(MOVES, { error: `A move must be one of ${MOVES.map(moveLabel).join(', ')}` }))
              .min(1, { error: 'Pick at least one move (or no move filter)' })
              .max(MOVES.length, { error: 'Too many moves' }),
          ],
          { error: `The move must be one of ${MOVES.map(moveLabel).join(', ')}` },
        )
        .optional(),
    })
    .superRefine((t, ctx) => {
      if (Array.isArray(t.move))
        t.move.forEach((m, i, all) => {
          if (all.indexOf(m) !== i)
            ctx.addIssue({ code: 'custom', path: ['move', i], message: `"${moveLabel(m)}" is listed twice` })
        })
      const events = [t.event, ...(t.alsoOn ?? [])]
      if (events.includes('reaction') && t.reaction && !REACTIONS.includes(normalizeReaction(t.reaction)))
        ctx.addIssue({ code: 'custom', path: ['reaction'], message: `Unknown reaction "${t.reaction}"` })
      t.alsoOn?.forEach((e, i, all) => {
        if (e === t.event)
          ctx.addIssue({
            code: 'custom',
            path: ['alsoOn', i],
            message: `"${EVENT_NAMES[e]}" is already the main event`,
          })
        else if (all.indexOf(e) !== i)
          ctx.addIssue({ code: 'custom', path: ['alsoOn', i], message: `"${EVENT_NAMES[e]}" is listed twice` })
      })
      if (t.move !== undefined && events.some((e) => e !== 'damage' && e !== 'reaction'))
        ctx.addIssue({
          code: 'custom',
          path: ['move'],
          message: 'A move filter only works when every event is "deals damage" or "triggers a reaction"',
        })
    })

/**
 * Permanent or triggered timing with `trigger` as the trigger schema. `refreshOn` (refresh the duration on another
 * event) belongs to triggered timing only.
 */
const timingSchema = (trigger: z.ZodType, refreshTrigger: z.ZodType) =>
  z.discriminatedUnion(
    'kind',
    [
      z.object({
        kind: z.literal('permanent'),
        refreshOn: z.never({ error: 'Refreshing the duration only works with a triggered timing' }).optional(),
      }),
      z.object({
        kind: z.literal('triggered'),
        trigger,
        durationS: z
          .number({ error: 'Duration must be a number' })
          .gt(0, { error: 'Duration must be more than 0 s' })
          .max(600, { error: 'Duration must be at most 600 s' }),
        cooldownS: num('Cooldown', 0, 600, ' s'),
        maxStacks: int('Max stacks', 1, 100),
        refresh: z.enum(['reset', 'extend', 'ignore'], { error: 'Refresh must be reset, extend or ignore' }),
        refreshOn: refreshTrigger.optional(),
      }),
    ],
    { error: 'Choose permanent or triggered' },
  )

const timing = timingSchema(triggerSchema(triggerBy, 'buff'), triggerSchema(triggerBy, 'buff', 'refreshes'))

/** A team condition (CustomBuff.requires, SetBonusEffect.requires): at least n (1–4) members of a region. */
const requirement = z.object(
  {
    region: region('Team condition region'),
    atLeast: int('Team condition: members needed', 1, 4),
  },
  { error: 'A team condition needs a region and a number of members' },
)

export const buffSchema = z
  .object({
    ...base,
    kind: z.literal('buff'),
    scope: z.enum(['character', 'team', 'enemy'], { error: 'Scope must be character, team or enemy' }),
    appliesTo: selector,
    effects: z.array(effect).min(1, { error: 'Add at least one effect' }).max(20, { error: 'At most 20 effects' }),
    timing,
    requires: requirement.optional(),
    stackKey: z
      .string({ error: 'Stack key must be text' })
      .trim()
      .min(1, { error: 'Stack key must not be empty' })
      .max(200, { error: 'Stack key is too long (200 characters max)' })
      .optional(),
  })
  .superRefine((b, ctx) => {
    if (b.scope === 'enemy')
      b.effects.forEach((e, i) => {
        if (isEngineStatKey(e.stat) && !isEnemyStatKey(e.stat))
          ctx.addIssue({
            code: 'custom',
            path: ['effects', i, 'stat'],
            message: `An enemy debuff can only lower enemy DEF or RES; ${statLabel(e.stat)} is a character stat`,
          })
      })
    energyRules(b, ctx)
  })

// ---------------------------------------------------------------------------
// target formula
// ---------------------------------------------------------------------------

export const targetSchema = z
  .object({
    ...base,
    kind: z.literal('target'),
    character: z.string().refine(isCharacterKey, { error: 'Pick the character the formula is for' }),
    terms: z
      .array(
        z.object({
          enabled: z.boolean(),
          source: z.string().refine(isCharacterKey, { error: 'Pick whose hit this is' }),
          hit: z.string().trim().min(1, { error: 'Pick a hit' }).max(300),
          multiplier: num('Multiplier', 0, 50),
          mode: z.enum(['avg', 'crit', 'noncrit']),
        }),
      )
      .max(30, { error: 'At most 30 terms' }),
    assumptions: z.object({
      buffIds: z.array(z.string()).max(50),
      conditionals: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])),
      enemyId: z.string().optional(),
      targetCount: int('Targets counted', 1, 10),
      reaction: z.string().optional(),
    }),
  })
  .superRefine((t, ctx) => {
    if (!t.terms.some((x) => x.enabled))
      ctx.addIssue({ code: 'custom', path: ['terms'], message: 'Turn on at least one term' })
  })

// ---------------------------------------------------------------------------
// custom character
// ---------------------------------------------------------------------------

const scaling = z.object({
  stat: z.enum(['atk', 'hp', 'def', 'em'], { error: 'Scaling stat must be ATK, HP, DEF or EM' }),
  values: z
    .array(num('Multiplier', 0, 50))
    .min(1, { error: 'Enter at least one talent level value' })
    .max(15, { error: 'At most 15 talent levels' }),
})

const hit = z.object({
  name: z.string().trim().min(1, { error: 'Give the hit a name' }).max(100),
  scaling: z.array(scaling).min(1, { error: 'A hit needs a scaling (e.g. ATK)' }).max(4),
  element: z.enum(ELEMENTS_WITH_PHYSICAL as unknown as [string, ...string[]], { error: 'Pick an element' }),
  icd: z.enum(ICD_TAGS, { error: `ICD must be one of ${ICD_TAGS.join(', ')}` }),
  hitFrame: int('Hit frame', 0, 3600).optional(),
  step: int('Step', 1, 20).optional(),
  count: int('Count', 1, 600).optional(),
  intervalFrames: int('Interval', 1, 3600).optional(),
  durability: num('Gauge', 0, 100).optional(),
  radius: num('Radius', 0, 30).optional(),
  plunge: z.enum(PLUNGES).optional(),
  strike: z.enum(STRIKES).optional(),
})

const frames = z.object(
  Object.fromEntries(FRAME_ACTIONS.map((a) => [a, num(`${a} frames`, 0, 1200).optional()])) as Record<
    string,
    z.ZodOptional<z.ZodNumber>
  >,
)

export const characterSchema = z
  .object({
    ...base,
    kind: z.literal('character'),
    engineCharacter: z.string().max(60).optional(),
    base: z.object({
      element: element('Element'),
      weapon: z.enum(WEAPON_TYPES, { error: 'Pick a weapon type' }),
      rarity: z.union([z.literal(4), z.literal(5)], { error: 'Rarity must be 4 or 5' }),
      template: z
        .string()
        .refine((k) => isCharacterKey(k), { error: 'Template must be a real character' })
        .optional(),
    }),
    stats: z.object({
      hp: num('Base HP', 1, 100_000),
      atk: num('Base ATK', 1, 10_000),
      def: num('Base DEF', 1, 10_000),
      ascensionStat: z.object({
        key: z.enum(ASCENSION_STAT_KEYS as unknown as [string, ...string[]], {
          error: 'Pick a supported ascension stat',
        }),
        value: num('Ascension stat', 0, 1000),
      }),
    }),
    talents: z.object({
      normal: z.array(hit).min(1, { error: 'Add at least one normal attack hit' }).max(30),
      charged: z.array(hit).max(10),
      plunge: z.array(hit).max(6),
      skill: z.array(hit).max(20),
      burst: z.array(hit).max(20),
    }),
    passives: z.array(
      z.object({
        key: z.enum(['A1', 'A4', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']),
        text: z.string().max(1000),
        buffId: z.string().optional(),
        bakedIn: z.boolean().optional(),
      }),
    ),
    simulation: z.object({
      frames,
      particles: z.object({ skill: num('Skill particles', 0, 20), element: element('Particle element').optional() }),
      burstCost: z
        .number({ error: 'Burst energy must be a number' })
        .gt(0, { error: 'Burst energy must be more than 0' })
        .max(200, { error: 'Burst energy must be at most 200' }),
      skillCooldownS: num('Skill cooldown', 0, 600, ' s'),
      burstCooldownS: num('Burst cooldown', 0, 600, ' s'),
      setup: z
        .object({
          level: int('Level', 1, 100).optional(),
          cons: int('Constellation', 0, 6).optional(),
          talents: z
            .tuple([int('Normal attack level', 1, 15), int('Skill level', 1, 15), int('Burst level', 1, 15)])
            .optional(),
          weapon: z.string().max(60).optional(),
          refine: int('Refinement', 1, 5).optional(),
          set: z.string().max(60).optional(),
          stats: z.enum(['typical', 'none', 'custom'], { error: 'Stats must be typical, custom or none' }).optional(),
          customStats: z
            .record(z.string(), z.unknown(), { error: 'Custom stats must be a list of stats and values' })
            .superRefine((stats, ctx) => {
              for (const [key, value] of Object.entries(stats)) {
                if (!isCustomStatKey(key))
                  ctx.addIssue({
                    code: 'custom',
                    path: [key],
                    message: `Custom stats: "${key}" is not a gcsim stat (one of ${CUSTOM_STAT_KEYS.join(', ')})`,
                  })
                else if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value)))
                  ctx.addIssue({
                    code: 'custom',
                    path: [key],
                    message: `Custom stats: ${customStatLabel(key)} must be a number`,
                  })
              }
            })
            .optional(),
        })
        .optional(),
    }),
  })
  .superRefine((c, ctx) => {
    // a character simulated by a built-in engine character: the key must be one GO lacks, element / weapon must match
    if (c.engineCharacter !== undefined) {
      const engine = engineOnlyCharacter(c.engineCharacter)
      const known = engineCharacterFacts(c.engineCharacter)
      if (!engine)
        ctx.addIssue({
          code: 'custom',
          path: ['engineCharacter'],
          message: known
            ? `${known.name} is a regular character now (Genshin Optimizer has it): add the real character to teams instead`
            : `The simulation engine has no character "${c.engineCharacter}"`,
        })
      else {
        if (c.base.element !== engine.element)
          ctx.addIssue({
            code: 'custom',
            path: ['base', 'element'],
            message: `${engine.name} is ${elementLabel(engine.element)} in the simulation engine`,
          })
        if (c.base.weapon !== engine.weapon)
          ctx.addIssue({
            code: 'custom',
            path: ['base', 'weapon'],
            message: `${engine.name} wields a ${engine.weapon} in the simulation engine`,
          })
      }
    }
    if (c.talents.skill.length === 0 && c.talents.burst.length === 0)
      ctx.addIssue({ code: 'custom', path: ['talents', 'skill'], message: 'Add at least one skill or burst hit' })
    // normal attack steps: all or none, numbered 1..N without gaps
    const steps = c.talents.normal.map((h) => h.step)
    if (steps.some((s) => s !== undefined)) {
      steps.forEach((s, i) => {
        if (s === undefined)
          ctx.addIssue({
            code: 'custom',
            path: ['talents', 'normal', i, 'step'],
            message: 'When one normal hit has a step, every hit needs one',
          })
      })
      const set = new Set(steps.filter((s): s is number => s !== undefined))
      for (let n = 1; n <= set.size; n++)
        if (!set.has(n)) {
          ctx.addIssue({
            code: 'custom',
            path: ['talents', 'normal'],
            message: `Normal attack steps must be numbered 1 to N without gaps (step ${n} is missing)`,
          })
          break
        }
    }
    for (const g of ['normal', 'charged', 'plunge', 'skill', 'burst'] as const)
      c.talents[g].forEach((h, i) => {
        if ((h.count ?? 1) > 1 && !h.intervalFrames)
          ctx.addIssue({
            code: 'custom',
            path: ['talents', g, i, 'intervalFrames'],
            message: `${h.name}: a repeated hit needs an interval (frames)`,
          })
      })
  })

// ---------------------------------------------------------------------------
// character correction
// ---------------------------------------------------------------------------

/** Walks a (nested) talent table; returns the first problem or undefined. */
function tableProblem(v: unknown, depth = 0): string | undefined {
  if (depth > 6) return 'is nested too deeply'
  // multipliers are fractions (1.2 = 120%); some tables are flat values (heal / shield flat), so the cap is generous
  if (typeof v === 'number')
    return Number.isFinite(v) && v >= 0 && v <= 10_000_000 ? undefined : 'values must be numbers of 0 or more'
  if (!Array.isArray(v) || v.length === 0 || v.length > 64) return 'must be a table of talent level values'
  for (const x of v) {
    const p = tableProblem(x, depth + 1)
    if (p) return p
  }
  return undefined
}

export const correctionSchema = z.object({
  ...base,
  kind: z.literal('correction'),
  character: z.string().refine(isCharacterKey, { error: 'Pick the character to fix' }),
  base: z
    .object({
      hp: num('Base HP', 1, 100_000).optional(),
      atk: num('Base ATK', 1, 10_000).optional(),
      def: num('Base DEF', 1, 10_000).optional(),
    })
    .optional(),
  ascensionStat: z
    .object({
      key: z.enum(ASCENSION_STAT_KEYS as unknown as [string, ...string[]], {
        error: 'Pick a supported ascension stat',
      }),
      value: num('Ascension stat', 0, 1000),
    })
    .optional(),
  talents: z
    .record(z.string().min(1).max(100), z.unknown())
    .superRefine((t, ctx) => {
      for (const [name, values] of Object.entries(t)) {
        const p = tableProblem(values)
        if (p) ctx.addIssue({ code: 'custom', path: [name], message: `Talent table ${name}: ${p}` })
      }
    })
    .optional(),
  cons: z
    .partialRecord(
      z.enum(['1', '2', '3', '4', '5', '6']),
      z.object({
        builtIn: z.boolean(),
        buffIds: z.array(z.string()).max(20, { error: 'At most 20 extra effects per constellation' }),
      }),
    )
    .optional(),
  energyCost: z
    .number({ error: 'Energy cost must be a number' })
    .gt(0, { error: 'Energy cost must be more than 0' })
    .max(200, { error: 'Energy cost must be at most 200' })
    .optional(),
  // whether the character has a beta kit is checked against the engine's talents.json by the editor (correctionBetaKitIssue)
  betaKit: z.boolean({ error: 'Beta kit must be on or off' }).optional(),
})

// ---------------------------------------------------------------------------
// custom (beta) artifact set
// ---------------------------------------------------------------------------

const setSelector = oneSelector(
  z.union(
    [
      z.literal('wearer'),
      z.literal('all'),
      z.literal('active'),
      z.object({ element: element('Element') }),
      z.object({ character: charRef('Character') }),
      z.object({ region: region('Region') }),
    ],
    { error: 'Choose who gets the bonus' },
  ),
)

const setTriggerBy = oneSelector(
  z.union(
    [
      z.literal('any'),
      z.literal('wearer'),
      z.object({ element: element('Trigger element') }),
      z.object({ character: charRef('Trigger character') }),
      z.object({ region: region('Trigger region') }),
    ],
    { error: 'Choose who triggers the bonus' },
  ),
)

const setTiming = timingSchema(triggerSchema(setTriggerBy, 'bonus'), triggerSchema(setTriggerBy, 'bonus', 'refreshes'))

/**
 * The group-only fields of set bonus / weapon passive groups: team condition, "does not stack" and "whole team if the
 * wearer is from <region>".
 */
const groupExtras = {
  requires: requirement.optional(),
  noStack: z.boolean({ error: '"Does not stack" must be on or off' }).optional(),
  widenIfWearerFrom: region('"Whole team if the wearer is from"').optional(),
}

/** Rules every set bonus / weapon passive group has: enemy debuffs only lower DEF / RES, energy, widening. */
function groupRules(
  g: {
    scope: string
    effects: readonly { stat: string; window?: unknown }[]
    timing: { kind: string }
    widenIfWearerFrom?: Region | undefined
  },
  ctx: { addIssue: (issue: { code: 'custom'; path: (string | number)[]; message: string }) => void },
): void {
  if (g.scope === 'enemy') {
    g.effects.forEach((e, i) => {
      if (isEngineStatKey(e.stat) && !isEnemyStatKey(e.stat))
        ctx.addIssue({
          code: 'custom',
          path: ['effects', i, 'stat'],
          message: `An enemy debuff can only lower enemy DEF or RES; ${statLabel(e.stat)} is a character stat`,
        })
    })
    if (g.widenIfWearerFrom !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['widenIfWearerFrom'],
        message: 'An enemy debuff already reaches every enemy: "whole team if the wearer is from" does not apply',
      })
  }
  energyRules(g, ctx)
}

/** One effect group of a set bonus. A group without effects is game text only (not simulated). */
const setEffect = z
  .object({
    text: z.string().max(4000, { error: 'Game text is too long' }),
    scope: z.enum(['character', 'team', 'enemy'], { error: 'Scope must be character, team or enemy' }),
    appliesTo: setSelector,
    effects: z.array(effect).max(20, { error: 'At most 20 effects' }),
    timing: setTiming,
    ...groupExtras,
  })
  .superRefine(groupRules)

export const artifactSetSchema = z
  .object({
    ...base,
    kind: z.literal('artifactSet'),
    rarity: z.union([z.literal(4), z.literal(5)], { error: 'Rarity must be 4 or 5' }),
    bonuses: z.object({
      2: z.array(setEffect).max(10, { error: 'At most 10 effect groups' }),
      4: z.array(setEffect).max(10, { error: 'At most 10 effect groups' }),
    }),
    goSetKey: z
      .string()
      .refine((k) => (allArtifactSetKeys as readonly string[]).includes(k), { error: 'Pick a Genshin Optimizer set' })
      .optional(),
  })
  .superRefine((s, ctx) => {
    if (s.bonuses[2].length === 0 && s.bonuses[4].length === 0)
      ctx.addIssue({ code: 'custom', path: ['bonuses'], message: 'Add a 2-piece or 4-piece bonus' })
  })

// ---------------------------------------------------------------------------
// custom (beta) weapon
// ---------------------------------------------------------------------------

/** Secondary stats a weapon can have (GO keys). */
export const WEAPON_SUBSTAT_KEYS: readonly string[] = [
  'atk_',
  'hp_',
  'def_',
  'critRate_',
  'critDMG_',
  'enerRech_',
  'eleMas',
  'physical_dmg_',
]

/** One refinement-dependent passive stat: a value for each of R1…R5. */
const passiveStat = z
  .object({
    stat: z.string({ error: 'Pick a stat' }).min(1, { error: 'Pick a stat' }),
    values: z.tuple(
      [1, 2, 3, 4, 5].map((r) => z.number({ error: `R${r} value must be a number` })) as [
        z.ZodNumber,
        z.ZodNumber,
        z.ZodNumber,
        z.ZodNumber,
        z.ZodNumber,
      ],
      { error: 'Enter a value for each refinement (R1–R5)' },
    ),
    window: z.object({ fromS: num('Window start', 0, 600, ' s'), toS: num('Window end', 0, 600, ' s') }).optional(),
  })
  .superRefine((e, ctx) => {
    if (!isEngineStatKey(e.stat)) {
      ctx.addIssue({ code: 'custom', path: ['stat'], message: `"${e.stat}" is not a stat the engine knows` })
      return
    }
    const limit = isPercentKey(e.stat) ? 1000 : 1_000_000
    e.values.forEach((v, i) => {
      if (e.stat === 'energy') {
        const p = energyValueProblem(v, `Energy restored R${i + 1}`)
        if (p) ctx.addIssue({ code: 'custom', path: ['values', i], message: p })
      } else if (Math.abs(v) > limit)
        ctx.addIssue({
          code: 'custom',
          path: ['values', i],
          message: `${statLabel(e.stat)} R${i + 1} must be between −${limit.toLocaleString('en')} and ${limit.toLocaleString('en')}${isPercentKey(e.stat) ? '%' : ''}`,
        })
    })
    if (e.window && e.window.toS <= e.window.fromS)
      ctx.addIssue({ code: 'custom', path: ['window', 'toS'], message: 'The window must end after it starts' })
  })

/** One effect group of a weapon passive. A group without effects is game text only (not simulated). */
const passiveEffect = z
  .object({
    text: z.string().max(4000, { error: 'Game text is too long' }),
    scope: z.enum(['character', 'team', 'enemy'], { error: 'Scope must be character, team or enemy' }),
    appliesTo: setSelector,
    effects: z.array(passiveStat).max(20, { error: 'At most 20 effects' }),
    timing: setTiming,
    ...groupExtras,
  })
  .superRefine(groupRules)

export const weaponSchema = z
  .object({
    ...base,
    kind: z.literal('weapon'),
    weaponType: z.enum(WEAPON_TYPES, { error: 'Pick a weapon type' }),
    rarity: z.union([z.literal(3), z.literal(4), z.literal(5)], { error: 'Rarity must be 3, 4 or 5' }),
    baseAtk: num('Base ATK', 1, 2000),
    substat: z
      .object({
        key: z.enum(WEAPON_SUBSTAT_KEYS as unknown as [string, ...string[]], { error: 'Pick a secondary stat' }),
        value: z
          .number({ error: 'Secondary stat must be a number' })
          .gt(0, { error: 'Secondary stat must be more than 0' })
          .max(1000, {
            error: 'Secondary stat must be at most 1000',
          }),
      })
      .nullable(),
    passiveName: z.string().max(100, { error: 'Passive name is too long (100 characters max)' }),
    passive: z.array(passiveEffect).max(10, { error: 'At most 10 effect groups' }),
    goWeaponKey: z
      .string()
      .refine((k) => (allWeaponKeys as readonly string[]).includes(k), { error: 'Pick a Genshin Optimizer weapon' })
      .optional(),
  })
  .superRefine((w, ctx) => {
    if (!w.goWeaponKey) return
    let type: string | undefined
    try {
      type = goWeaponType(w.goWeaponKey as WeaponKey)
    } catch {
      return // unknown key: reported above
    }
    if (type !== w.weaponType)
      ctx.addIssue({
        code: 'custom',
        path: ['goWeaponKey'],
        message: `The weapon it stands in for must be a ${w.weaponType} too`,
      })
  })

const SCHEMAS = {
  enemy: enemySchema,
  buff: buffSchema,
  target: targetSchema,
  character: characterSchema,
  correction: correctionSchema,
  artifactSet: artifactSetSchema,
  weapon: weaponSchema,
} as const

// ---------------------------------------------------------------------------
// validate
// ---------------------------------------------------------------------------

export interface ValidateOptions {
  /** other Workshop items, to check references (passive buffs, assumed buffs / enemy) */
  items?: readonly WorkshopItem[] | undefined
}

/**
 * Validates a Workshop item (or draft). Returns every problem with a readable message; an item
 * with issues is "invalid": it cannot be marked active and is left out of configs.
 */
export function validateWorkshopItem(item: unknown, opts: ValidateOptions = {}): ValidationResult {
  const kind = (item as { kind?: unknown } | null)?.kind
  if (typeof kind !== 'string' || !(kind in SCHEMAS))
    return { ok: false, issues: [{ path: 'kind', message: 'Unknown Workshop item kind' }] }
  const schema = SCHEMAS[kind as keyof typeof SCHEMAS]
  const res = schema.safeParse(item)
  const issues: ValidationIssue[] = res.success
    ? []
    : res.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }))
  if (res.success) issues.push(...referenceIssues(item as WorkshopItem, opts.items))
  return { ok: issues.length === 0, issues }
}

function referenceIssues(item: WorkshopItem, items: readonly WorkshopItem[] | undefined): ValidationIssue[] {
  if (!items) return []
  const byId = new Map(items.map((i) => [i.id, i]))
  const out: ValidationIssue[] = []
  if (item.kind === 'character')
    item.passives.forEach((p, i) => {
      if (!p.buffId) return
      const b = byId.get(p.buffId)
      if (b?.kind !== 'buff')
        out.push({ path: `passives.${i}.buffId`, message: `${p.key}: the linked buff no longer exists` })
    })
  if (item.kind === 'target') {
    item.assumptions.buffIds.forEach((id, i) => {
      const b = byId.get(id)
      if (b?.kind !== 'buff')
        out.push({ path: `assumptions.buffIds.${i}`, message: 'An assumed buff no longer exists' })
    })
    if (item.assumptions.enemyId) {
      const e = byId.get(item.assumptions.enemyId)
      if (e?.kind !== 'enemy') out.push({ path: 'assumptions.enemyId', message: 'The selected enemy no longer exists' })
    }
  }
  if (item.kind === 'correction')
    for (const [n, entry] of Object.entries(item.cons ?? {}))
      entry?.buffIds.forEach((id, i) => {
        if (byId.get(id)?.kind !== 'buff')
          out.push({ path: `cons.${n}.buffIds.${i}`, message: `C${n}: an extra effect (buff) no longer exists` })
      })
  return out
}

/** Issues whose path starts with `prefix` (for showing errors next to a field or section). */
export function issuesAt(result: ValidationResult, prefix: string): ValidationIssue[] {
  return result.issues.filter((i) => i.path === prefix || i.path.startsWith(`${prefix}.`))
}

export type {
  CharacterCorrection,
  CustomArtifactSet,
  CustomBuff,
  CustomCharacter,
  CustomEnemy,
  CustomWeapon,
  TargetFormula,
}
