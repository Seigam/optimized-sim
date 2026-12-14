// The team's energy run with a fake engine: the config of the latest script version, the engine checks, the record
// (members ↔ gcsim keys, formula ER of the inventory builds, fingerprint) and when it goes out of date.
import { scriptHash, teamFingerprint } from '@osim/config-gen'
import {
  type CustomCharacter,
  defaultScriptOptions,
  type EnergyNeeds,
  type EnergyOutput,
  type EnergyRunOptions,
  type MemberKey,
  type Script,
  type ScriptOptions,
  type SimEngine,
  type Team,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { memberEnergy } from '@osim/optimizer'
import { EngineError, NO_ENERGY_RUN } from '@osim/sim-runtime'
import { newCustomCharacter } from '@osim/workshop'
import { pingmoCharacter } from '@osim/workshop/testing'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  calculateEnergyNeeds,
  type EnergyRunDeps,
  EnergyRunError,
  energyEngineProblem,
  energyStaleness,
} from './energyRun'

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const HERO: MemberKey = 'custom:wsc_hero'
const hero: CustomCharacter = {
  ...newCustomCharacter('Keqing', 'Beta hero'),
  id: 'wsc_hero',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  status: 'active',
}
const workshop = [pingmoCharacter(), hero]

const team: Team = {
  id: 'team_e',
  name: 'Energy',
  members: ['RaidenShogun', PINGMO, HERO, 'Xiangling'],
  loadouts: { RaidenShogun: { kind: 'equipped' }, Xiangling: { kind: 'equipped' } },
  scriptId: 'script_e',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
}
const ROTATION = 'raiden skill;\npingmo skill;\nosimcustom1 skill;\nxiangling burst;'
const script = (rotation = ROTATION, options: Partial<ScriptOptions> = {}, n = 3): Script => ({
  id: 'script_e',
  teamId: team.id,
  versions: [
    { n: n - 1, rotation: '', options: defaultScriptOptions, createdAt: 0 },
    { n, rotation, options: { ...defaultScriptOptions, ...options }, createdAt: 0 },
  ],
})

/** A fake engine whose energy run returns one character per `char` line of the config, in config order. */
function fakeEngine() {
  const calls: { config: string; opts: EnergyRunOptions | undefined }[] = []
  const engine: SimEngine = {
    ready: async () => {},
    version: () => 'fake',
    validate: async () => ({ ok: true }),
    run: async () => {
      throw new Error('not used')
    },
    sample: async () => {
      throw new Error('not used')
    },
    energy: async (config, opts): Promise<EnergyOutput> => {
      calls.push({ config, opts })
      const keys = config
        .split('\n')
        .map((l) => /^(\w+) char /.exec(l)?.[1])
        .filter((k): k is string => !!k)
      return {
        characters: keys.map((key, i) => ({
          key,
          energyMax: 60 + i,
          er: 1.2,
          erNeeded: [1.4, 1.5, null],
          additional: [0.2, 0.3, null],
          bursts: [2, 2, 2],
        })),
        seed: '42',
        iterations: opts?.iterations ?? 500,
        wallMs: 5,
      }
    },
  }
  return { engine, calls }
}

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

function deps(
  engine: SimEngine,
  { s = script() as Script | null, osim = '0.7.0' as string | null } = {},
): EnergyRunDeps & { saved: EnergyNeeds[] } {
  const saved: EnergyNeeds[] = []
  return {
    engine,
    info: { hash: 'abc123', osim },
    inventory: inv,
    load: async () => ({ team, script: s ?? undefined, workshop, builds: [] }),
    save: async (r) => {
      saved.push(r)
    },
    now: () => 1_700_000_000_000,
    saved,
  }
}

describe('calculateEnergyNeeds', () => {
  test('runs the latest version and stores members ↔ gcsim keys, the samples and the formula ER of inventory builds', async () => {
    const { engine, calls } = fakeEngine()
    const d = deps(engine)
    const progress: number[] = []
    const r = await calculateEnergyNeeds(team.id, d, { onProgress: (p) => progress.push(p.done) })
    expect(d.saved).toEqual([r])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.config).toContain('xiangling burst;')
    expect(calls[0]!.opts).toMatchObject({ iterations: 500, includeFirstBurst: false, priority: 'manual' })
    expect(calls[0]!.opts?.customContent).toBeTruthy() // the generic Workshop character's content
    expect(r).toMatchObject({
      teamId: team.id,
      scriptVersion: 3,
      engine: { version: 'abc123', osim: '0.7.0' },
      seed: '42',
      iterations: 500,
      includeFirstBurst: false,
      createdAt: 1_700_000_000_000,
      wallMs: 5,
    })
    expect(r.gcsimKeys).toEqual({
      RaidenShogun: 'raidenshogun',
      [PINGMO]: 'pingmo',
      [HERO]: 'osimcustom1',
      Xiangling: 'xiangling',
    })
    expect(r.characters.map((c) => c.key).sort()).toEqual(['osimcustom1', 'pingmo', 'raidenshogun', 'xiangling'])
    // inventory members only (the formula does not see Workshop characters)
    expect(Object.keys(r.formulaEr).sort()).toEqual(['RaidenShogun', 'Xiangling'])
    expect(r.formulaEr.RaidenShogun).toBeGreaterThan(100)
    expect('formulaErWorkshop' in r).toBe(false)
    expect(r.fingerprint).toEqual(
      teamFingerprint({
        team,
        version: script().versions[1]!,
        inventory: inv,
        workshop,
        builds: [],
        engineVersion: 'abc123',
      }),
    )
    expect(r.fingerprint.scriptHash).toBe(scriptHash(script().versions[1]!))
    // every member reads its samples through the map; Pingmo is measured from the engine's ER
    const p = memberEnergy({ record: r, member: PINGMO, percentile: 50 })
    expect(p).toMatchObject({ basis: 'engine', gcsimKey: 'pingmo' })
    expect(p.samples).toBe(r.characters.find((c) => c.key === 'pingmo'))
    expect(p.required).toBeCloseTo(150, 9) // (1.2 + 0.3) × 100
    expect(
      memberEnergy({ record: r, member: 'RaidenShogun', percentile: 50, erNow: r.formulaEr.RaidenShogun }).basis,
    ).toBe('formula')
  })

  test('an empty start counts the first bursts', async () => {
    const { engine, calls } = fakeEngine()
    const r = await calculateEnergyNeeds(team.id, deps(engine, { s: script(ROTATION, { startEnergy: 'empty' }) }))
    expect(calls[0]!.opts?.includeFirstBurst).toBe(true)
    expect(r.includeFirstBurst).toBe(true)
  })

  test('an engine without the energy run says what it needs', async () => {
    const { engine } = fakeEngine()
    const { energy: _e, ...withoutEnergy } = engine
    await expect(calculateEnergyNeeds(team.id, deps(withoutEnergy))).rejects.toThrow(/extension 0\.7\.0/)
    await expect(calculateEnergyNeeds(team.id, deps(engine, { osim: '0.6.0' }))).rejects.toThrow(
      /this engine: extension 0\.6\.0/,
    )
    await expect(calculateEnergyNeeds(team.id, deps(engine, { osim: null }))).rejects.toThrow(/plain gcsim/)
    expect(energyEngineProblem(engine, '0.7.0')).toBeUndefined()
    expect(energyEngineProblem(engine, '0.10.1')).toBeUndefined()
    // a worker build without osimEnergySeeded behind a version.json that says 0.7.0 (stale build)
    const stale: SimEngine = {
      ...engine,
      energy: async () => {
        throw new EngineError(NO_ENERGY_RUN, [{ line: 0, message: NO_ENERGY_RUN }])
      },
    }
    const err = await calculateEnergyNeeds(team.id, deps(stale)).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(EnergyRunError)
    expect((err as Error).message).toMatch(/requires the optimized-sim engine extension 0\.7\.0 or newer/)
  })

  test('no script, config errors and members that cannot be simulated are clear errors', async () => {
    const { engine, calls } = fakeEngine()
    await expect(calculateEnergyNeeds(team.id, deps(engine, { s: null }))).rejects.toThrow(/no script yet/)
    await expect(calculateEnergyNeeds(team.id, deps(engine, { s: script('  \n') }))).rejects.toThrow(/no script yet/)
    const bad: SimEngine = {
      ...engine,
      validate: async () => ({ ok: false, issues: [{ line: 7, message: 'unknown action' }] }),
    }
    const err = await calculateEnergyNeeds(team.id, deps(bad)).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(EnergyRunError)
    expect((err as EnergyRunError).message).toMatch(/line 7: unknown action/)
    expect((err as EnergyRunError).issues).toEqual([{ line: 7, message: 'unknown action' }])
    // the script writes a character who is not in the team
    await expect(
      calculateEnergyNeeds(
        team.id,
        deps(engine, { s: script(`bennett char lvl=90/90 cons=6 talent=9,9,9;\n${ROTATION}`) }),
      ),
    ).rejects.toThrow(/cannot be simulated/)
    expect(calls).toHaveLength(0)
  })

  test('cancelled before the run: an AbortError, nothing saved', async () => {
    const { engine } = fakeEngine()
    const d = deps(engine)
    const ac = new AbortController()
    ac.abort()
    await expect(calculateEnergyNeeds(team.id, d, { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(d.saved).toEqual([])
  })
})

describe('energyStaleness', () => {
  test('up to date, a newer script version, changed inputs', async () => {
    const { engine } = fakeEngine()
    const r = await calculateEnergyNeeds(team.id, deps(engine))
    const fp = (s: Script) =>
      teamFingerprint({
        team,
        version: s.versions.at(-1)!,
        inventory: inv,
        workshop,
        builds: [],
        engineVersion: 'abc123',
      })
    expect(energyStaleness(r, fp(script()), 3)).toBeUndefined()
    // a new version with the same content (only the number moved)
    expect(energyStaleness(r, fp(script()), 4)).toBe('Script changed (v3 → v4)')
    const changed = script(`${ROTATION}\nraiden burst;`, {}, 4)
    expect(energyStaleness(r, fp(changed), 4)).toBe('Script changed (v3 → v4)')
    expect(energyStaleness(r, { ...fp(script()), engineVersion: 'newer' }, 3)).toBe('The simulation engine was updated')
  })
})
