// zod schemas for checking backup files. A backup is an untrusted file: every
// record is checked and unknown keys are dropped before anything is stored.
import { allArtifactSetKeys, allWeaponKeys } from '@genshin-optimizer/gi/consts'
import { z } from 'zod'

const id = z.string().min(1).max(200)
const name = z.string().max(500)
const time = z.number().finite()
const num = z.number().finite()
const longText = z.string().max(2_000_000)

const setPick = z.union([
  z.object({ kind: z.literal('beta'), setId: id }),
  z.object({ kind: z.literal('game'), set: z.enum(allArtifactSetKeys) }),
])
/** Team.setOverrides values (core SetOverride) */
export const setOverrideSchema = z.union([
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('4pc'), set: setPick }),
  z.object({ kind: z.literal('2+2'), sets: z.tuple([setPick, setPick]) }),
])

/** Team.weaponOverrides values (core WeaponOverride) */
export const weaponOverrideSchema = z.object({
  weaponId: id,
  refinement: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
})

export const teamSchema = z.object({
  id,
  name,
  members: z.array(z.string().min(1).max(100)).max(4),
  loadouts: z.record(
    z.string(),
    z.union([z.object({ kind: z.literal('equipped') }), z.object({ kind: z.literal('saved'), buildId: id })]),
  ),
  scriptId: id,
  workshop: z.object({
    enemyId: id.optional(),
    buffIds: z.array(id),
    customCharacterIds: z.array(id),
  }),
  setOverrides: z.record(z.string().min(1).max(100), setOverrideSchema).optional(),
  weaponOverrides: z.record(z.string().min(1).max(100), weaponOverrideSchema).optional(),
  tags: z.array(z.string().max(100)),
  createdAt: time,
  updatedAt: time,
})

const scriptOptions = z.object({
  iterations: z.number().int().min(1).max(10_000_000),
  swapDelay: z.number().min(0).max(10_000),
  extraOptions: z.string().max(10_000).optional(),
  // absent = 'full' (gcsim's default); versions saved by the app never store 'full' (ScriptsRepo), a backup may
  startEnergy: z.enum(['full', 'empty']).optional(),
})

export const scriptSchema = z.object({
  id,
  teamId: id,
  versions: z
    .array(
      z.object({
        n: z.number().int().min(1),
        rotation: longText,
        options: scriptOptions,
        note: z.string().max(10_000).optional(),
        createdAt: time,
      }),
    )
    .min(1),
})

const artId = z.string().max(200).nullable()
export const buildSchema = z.object({
  id,
  characterKey: z.string().min(1).max(100),
  name,
  weaponId: z.string().max(200),
  artifactIds: z.object({ flower: artId, plume: artId, sands: artId, goblet: artId, circlet: artId }),
  source: z.enum(['user', 'optimizer']),
  createdAt: time,
})

const workshopBase = {
  id,
  name,
  version: z.number().int().min(1),
  createdAt: time,
  updatedAt: time,
  source: z.string().max(10_000),
  verified: z.boolean(),
  notes: z.string().max(100_000),
  status: z.enum(['draft', 'active', 'off']),
  history: z
    .array(z.object({ version: z.number().int().min(1), savedAt: time, snapshot: z.record(z.string(), z.unknown()) }))
    .max(200)
    .optional(),
}
const looseRecord = z.record(z.string(), z.unknown())

const enemySchema = z.object({
  ...workshopBase,
  kind: z.literal('enemy'),
  level: num,
  hp: z.union([num, z.literal('infinite')]),
  targets: z.array(z.object({ x: num, y: num, radius: num })),
  resist: z.record(z.string(), num),
  freezeResist: num,
  particles: z
    .object({ threshold: num, dropEnergy: num.optional(), element: z.string().max(20).optional() })
    .optional(),
  endWhenDead: z.boolean(),
})

/** CustomBuff.requires / SetBonusEffect.requires (team condition) */
const requirement = z.object({ region: z.string().max(20), atLeast: num })

const buffSchema = z.object({
  ...workshopBase,
  kind: z.literal('buff'),
  scope: z.enum(['character', 'team', 'enemy']),
  appliesTo: z.union([
    z.literal('all'),
    z.literal('active'),
    z.object({ element: z.string().max(20) }),
    z.object({ character: z.string().max(100) }),
    z.object({ region: z.string().max(20) }),
  ]),
  effects: z.array(
    z.object({
      stat: z.string().max(100),
      value: num,
      window: z.object({ fromS: num, toS: num }).optional(),
    }),
  ),
  timing: z.union([
    z.object({ kind: z.literal('permanent') }),
    z.object({
      kind: z.literal('triggered'),
      trigger: looseRecord,
      durationS: num,
      cooldownS: num,
      maxStacks: num,
      refresh: z.enum(['reset', 'extend', 'ignore']),
      refreshOn: looseRecord.optional(),
    }),
  ]),
  requires: requirement.optional(),
  stackKey: z.string().max(200).optional(),
})

const targetSchema = z.object({
  ...workshopBase,
  kind: z.literal('target'),
  character: z.string().max(100),
  terms: z.array(
    z.object({
      enabled: z.boolean(),
      source: z.string().max(100),
      hit: z.string().max(300),
      multiplier: num,
      mode: z.enum(['avg', 'crit', 'noncrit']),
    }),
  ),
  assumptions: z.object({
    buffIds: z.array(id),
    conditionals: z.record(z.string(), z.union([num, z.boolean(), z.string().max(200)])),
    enemyId: id.optional(),
    targetCount: num,
    reaction: z.string().max(50).optional(),
  }),
})

const characterSchema = z.object({
  ...workshopBase,
  kind: z.literal('character'),
  engineCharacter: z.string().max(60).optional(),
  base: looseRecord,
  stats: looseRecord,
  talents: looseRecord,
  passives: z.array(looseRecord),
  simulation: looseRecord,
})

const correctionSchema = z.object({
  ...workshopBase,
  kind: z.literal('correction'),
  character: z.string().min(1).max(100),
  base: z.object({ hp: num.optional(), atk: num.optional(), def: num.optional() }).optional(),
  ascensionStat: z.object({ key: z.string().max(50), value: num }).optional(),
  talents: looseRecord.optional(),
  cons: z.record(z.string().max(1), z.object({ builtIn: z.boolean(), buffIds: z.array(id).max(50) })).optional(),
  energyCost: num.optional(),
  betaKit: z.boolean().optional(),
})

const setBonusEffectSchema = z.object({
  text: z.string().max(10_000),
  scope: z.enum(['character', 'team', 'enemy']),
  appliesTo: z.union([
    z.literal('wearer'),
    z.literal('all'),
    z.literal('active'),
    z.object({ element: z.string().max(20) }),
    z.object({ character: z.string().max(100) }),
    z.object({ region: z.string().max(20) }),
  ]),
  effects: z.array(
    z.object({ stat: z.string().max(100), value: num, window: z.object({ fromS: num, toS: num }).optional() }),
  ),
  timing: z.union([
    z.object({ kind: z.literal('permanent') }),
    z.object({
      kind: z.literal('triggered'),
      trigger: looseRecord,
      durationS: num,
      cooldownS: num,
      maxStacks: num,
      refresh: z.enum(['reset', 'extend', 'ignore']),
      refreshOn: looseRecord.optional(),
    }),
  ]),
  requires: requirement.optional(),
  noStack: z.boolean().optional(),
  widenIfWearerFrom: z.string().max(20).optional(),
})

const artifactSetSchema = z.object({
  ...workshopBase,
  kind: z.literal('artifactSet'),
  rarity: z.union([z.literal(4), z.literal(5)]),
  bonuses: z.object({ 2: z.array(setBonusEffectSchema).max(50), 4: z.array(setBonusEffectSchema).max(50) }),
  goSetKey: z.enum(allArtifactSetKeys).optional(),
})

const weaponPassiveSchema = setBonusEffectSchema.extend({
  effects: z.array(
    z.object({
      stat: z.string().max(100),
      values: z.tuple([num, num, num, num, num]),
      window: z.object({ fromS: num, toS: num }).optional(),
    }),
  ),
})

const weaponSchema = z.object({
  ...workshopBase,
  kind: z.literal('weapon'),
  weaponType: z.enum(['sword', 'claymore', 'polearm', 'bow', 'catalyst']),
  rarity: z.union([z.literal(3), z.literal(4), z.literal(5)]),
  baseAtk: num,
  substat: z.object({ key: z.string().max(100), value: num }).nullable(),
  passiveName: z.string().max(10_000),
  passive: z.array(weaponPassiveSchema).max(50),
  goWeaponKey: z.enum(allWeaponKeys).optional(),
})

export const workshopItemSchema = z.discriminatedUnion('kind', [
  enemySchema,
  buffSchema,
  targetSchema,
  characterSchema,
  correctionSchema,
  artifactSetSchema,
  weaponSchema,
])

export const runSchema = z.object({
  id,
  teamId: id,
  scriptVersion: z.number().int(),
  fingerprint: z.object({
    characters: z.record(z.string(), z.string()),
    scriptHash: z.string(),
    workshop: z.record(z.string(), num),
    engineVersion: z.string(),
    setOverrides: z.record(z.string(), z.string().max(100)).optional(),
    weaponOverrides: z.record(z.string(), z.string().max(100)).optional(),
  }),
  engine: z.object({ version: z.string() }),
  config: longText,
  summary: looseRecord,
  resultRef: id,
  sampleRef: id.optional(),
  seed: z.string().max(200),
  iterations: z.number().int(),
  createdAt: time,
  origin: z.enum(['manual', 'optimizer', 'compare']),
  resultDeleted: z.literal(true).optional(),
})

export const runResultRowSchema = z.object({ id, runId: id, teamId: id, result: z.unknown() })
export const runSampleRowSchema = z.object({ id, runId: id, teamId: id, sample: z.unknown() })

export const optimizeJobSchema = z.looseObject({
  id,
  teamId: id,
  targetCharacter: z.string().max(100),
  mode: z.enum(['target', 'simulation']),
  status: z.enum(['idle', 'running', 'done', 'cancelled', 'error']),
  createdAt: time,
})

export const backupEnvelopeSchema = z.object({
  format: z.literal('osim-backup'),
  version: z.literal(1),
  app: z.string().max(100),
  createdAt: time,
  slot: z.number().int(),
  inventory: z.unknown(),
  teams: z.array(teamSchema),
  builds: z.array(buildSchema),
  scripts: z.array(scriptSchema),
  workshop: z.array(workshopItemSchema),
  settings: looseRecord,
  runs: z.array(runSchema).optional(),
  runResults: z.array(runResultRowSchema).optional(),
  runSamples: z.array(runSampleRowSchema).optional(),
  optimizeJobs: z.array(optimizeJobSchema).optional(),
})

/** `.osim-pack.json` (core OsimPack): Workshop items and teams with their scripts and saved builds, no inventory. */
export const packEnvelopeSchema = z.object({
  format: z.literal('osim-pack'),
  version: z.literal(1),
  app: z.string().max(100),
  createdAt: time,
  name: z.string().max(200),
  note: z.string().max(10_000).optional(),
  workshop: z.array(workshopItemSchema),
  teams: z.array(teamSchema),
  scripts: z.array(scriptSchema),
  builds: z.array(buildSchema),
})
