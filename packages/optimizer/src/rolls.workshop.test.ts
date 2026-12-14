// Roll optimization of a Workshop character's own stats (runRollOptimization with a WorkshopStatsSource): every
// distribution is simulated with the Workshop list in which the member's item has the distribution's stats as custom
// stats (nothing else of the item, the list or the rotation changes); the result carries the best stats; refusals up
// front. Engine stub as in rolls.test.ts; one fake and one real config generator.
import { type BuildTeamConfigArgs, buildTeamConfig, type GeneratedConfig } from '@osim/config-gen'
import type {
  CustomCharacter,
  MemberKey,
  RunOptions,
  RunOutput,
  ScriptVersion,
  SimEngine,
  Team,
  WorkshopItem,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { customStatsLine, customStatValues, setupStats, setupStatsLines } from '@osim/workshop'
import { pingmoCharacter, pingmoPolearm } from '@osim/workshop/testing'
import { describe, expect, test } from 'vitest'
import {
  DEFAULT_MOVABLE,
  isWorkshopRollRun,
  type MainStats,
  rollKey,
  rollSpace,
  runRollOptimization,
  statsWithRolls,
  type WorkshopRollRunArgs,
  withWorkshopStats,
} from './rolls'

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const MAIN: MainStats = { sands: 'er', goblet: 'hydro%', circlet: 'cr' }
/** The team's rotation: no `pingmo char` line, no stats statement — Pingmo's stats come from the Workshop item. */
const ROTATION = 'active pingmo;\npingmo skill, burst;'

/** Pingmo with her custom stats (the user's kind of totals). */
function customPingmo(): CustomCharacter {
  const base = pingmoCharacter()
  return {
    ...base,
    version: 4,
    simulation: {
      ...base.simulation,
      setup: {
        ...base.simulation.setup,
        stats: 'custom',
        customStats: { hp: 5079, atk: 329, 'atk%': 0.565, 'hydro%': 0.466, er: 1.1008, cr: 0.416, cd: 0.8093 },
      },
    },
  }
}

const team = (members: MemberKey[] = [PINGMO]): Team => ({
  id: 'team_w',
  name: 'Workshop rolls',
  members,
  loadouts: {},
  scriptId: 'script_w',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
})
const version = (rotation = ROTATION): ScriptVersion => ({
  n: 7,
  rotation,
  options: { iterations: 1000, swapDelay: 12 },
  createdAt: 0,
})

/** Engine stub: DPS from the config's `pingmo add stats` lines (summed, as gcsim adds them), noise from the seed. */
function statsEngine(log: { text: string; opts: RunOptions }[]): SimEngine {
  return {
    ready: async () => {},
    version: () => 'stub',
    validate: async () => ({ ok: true }),
    sample: async () => ({}),
    async run(config: string, opts?: RunOptions): Promise<RunOutput> {
      log.push({ text: config, opts: opts ?? {} })
      const stats: Record<string, number> = {}
      for (const m of config.matchAll(/^pingmo add stats ([^;]*);/gm))
        for (const pair of (m[1] ?? '').trim().split(/\s+/)) {
          const [k, v] = pair.split('=')
          if (k && v) stats[k] = (stats[k] ?? 0) + Number(v)
        }
      const cr = Math.min(1, 0.05 + (stats['cr'] ?? 0))
      const cd = 0.5 + (stats['cd'] ?? 0)
      const er = 1 + (stats['er'] ?? 0)
      const dps = 10_000 * (1 + cr * cd) * (er >= 1.6 ? 1 : 0.8) + (Number(opts?.seed) % 97)
      return {
        result: {
          character_details: [{ name: 'pingmo' }],
          statistics: { dps: { mean: dps, sd: 0 }, character_dps: [{ mean: dps, sd: 0 }] },
        },
        seed: String(opts?.seed),
        iterations: opts?.iterations ?? 0,
        wallMs: 1,
      }
    },
  }
}

const itemIn = (items: readonly WorkshopItem[], id: string) => {
  const it = items.find((w) => w.id === id)
  if (it?.kind !== 'character') throw new Error(`no character ${id}`)
  return it
}

describe('withWorkshopStats', () => {
  test('custom stats as the line writes them; everything else of the item kept, the item itself untouched', () => {
    const item = pingmoCharacter()
    const next = withWorkshopStats(item, { cr: 0.41634, cd: 0.80933, em: 0, er: 0.2 })
    expect(next.simulation.setup).toEqual({
      ...item.simulation.setup,
      stats: 'custom',
      customStats: { er: 0.2, cr: 0.4163, cd: 0.8093 },
    })
    expect({ ...next, simulation: item.simulation }).toEqual(item)
    expect(item.simulation.setup?.stats).toBe('typical')
  })
})

describe('runRollOptimization, Workshop source', () => {
  test('each config gets the item with the distribution as custom stats; rotation and other items unchanged', async () => {
    const item = customPingmo()
    const weapon = pingmoPolearm()
    const stats = setupStats(item)
    const space = rollSpace({ stats, main: MAIN, movable: DEFAULT_MOVABLE, erFloor: 10 })
    const log: { text: string; opts: RunOptions }[] = []
    const builds: BuildTeamConfigArgs[] = []
    const fakeConfig = (args: BuildTeamConfigArgs): GeneratedConfig => {
      builds.push(args)
      const it = itemIn(args.workshop, item.id)
      return {
        text: `# generated\n${setupStatsLines(it, 'pingmo').join('\n')}\n${args.version.rotation}`,
        regions: {} as GeneratedConfig['regions'],
        lineSources: {},
        unsupported: [],
        customContent: null,
        gcsimKeys: { [PINGMO]: 'pingmo' },
      }
    }
    const args: WorkshopRollRunArgs = {
      engine: statsEngine(log),
      team: team(),
      version: version(),
      inventory: {} as Inventory,
      workshop: [weapon, item],
      builds: [],
      buildTeamConfig: fakeConfig,
      engineHasOsim: true,
      member: PINGMO,
      source: { kind: 'workshop', item },
      space,
      goal: 'character_dps',
      iterations: 90,
      concurrency: 2,
    }
    expect(isWorkshopRollRun(args)).toBe(true)
    const res = await runRollOptimization(args)

    // one seed, the iterations asked; the rotation never changes, the other item is passed as it is
    expect(new Set(log.map((l) => l.opts.seed))).toEqual(new Set([res.seed]))
    expect(log.every((l) => l.opts.iterations === 90)).toBe(true)
    expect(builds.every((b) => b.version.rotation === ROTATION && b.version.n === 7)).toBe(true)
    expect(builds.every((b) => b.workshop.length === 2 && b.workshop[0] === weapon)).toBe(true)
    // every simulated distribution: the item with stats 'custom' and the distribution's stats, the rest of it as saved
    for (const h of res.history) {
      const want = customStatValues(statsWithRolls(stats, space, h.rolls))
      const b = builds.find((x) => {
        const s = itemIn(x.workshop, item.id).simulation.setup
        return JSON.stringify(s?.customStats) === JSON.stringify(want)
      })
      expect(b, rollKey(h.rolls)).toBeDefined()
      const used = itemIn(b?.workshop ?? [], item.id)
      expect(used).toEqual(withWorkshopStats(item, want))
      expect(log.some((l) => l.text.includes(`\n${customStatsLine('pingmo', want)}\n`))).toBe(true)
    }
    // the saved item was not touched
    expect(item.simulation.setup?.customStats?.['cr']).toBe(0.416)
    // ER stays at its floor or above, the rest goes to crit (the stub ignores ATK%)
    expect(res.best.er ?? 0).toBeGreaterThanOrEqual(10)
    expect(res.best['atk%']).toBe(0)
    expect(res.bestEval.mean).toBeGreaterThan(res.startEval.mean)
    // the result: the best stats, its line, the rotation as it is
    expect(res.bestStats).toEqual(customStatValues(statsWithRolls(stats, space, res.best)))
    expect(res.bestLine).toBe(customStatsLine('pingmo', res.bestStats))
    expect(res.bestRotation).toBe(ROTATION)
    // what is not moved stays as written
    expect(res.bestStats?.['hp']).toBe(5079)
    expect(res.bestStats?.['hydro%']).toBe(0.466)
  })

  test('typical stats with the real config generator: one custom line per distribution instead of the two typical', async () => {
    const item = pingmoCharacter()
    const stats = setupStats(item)
    const main: MainStats = { sands: 'atk%', goblet: `${item.base.element}%`, circlet: 'cr' }
    const space = rollSpace({ stats, main, movable: ['er', 'cr', 'cd'] })
    const log: { text: string; opts: RunOptions }[] = []
    const res = await runRollOptimization({
      engine: statsEngine(log),
      team: team(),
      version: version(),
      inventory: fixtureInventory(),
      workshop: [item],
      builds: [],
      buildTeamConfig,
      engineHasOsim: true,
      member: PINGMO,
      source: { kind: 'workshop', item },
      space,
      goal: 'team_dps',
      steps: [2, 1],
    })
    expect(log.length).toBe(res.history.length)
    for (const l of log) {
      const lines = l.text.split('\n').filter((x) => /^pingmo add stats /.test(x))
      expect(lines).toHaveLength(1)
      expect(l.text).toContain(`\n${ROTATION}`)
    }
    // the current distribution is the typical stats summed into one line
    expect(log[0]?.text).toContain(customStatsLine('pingmo', stats))
    for (const h of res.history)
      expect(
        log.some((l) =>
          l.text.includes(`${customStatsLine('pingmo', customStatValues(statsWithRolls(stats, space, h.rolls)))}`),
        ),
      ).toBe(true)
    expect(res.bestLine).toBe(customStatsLine('pingmo', res.bestStats))
    expect(res.bestRotation).toBe(ROTATION)
  })

  test('refuses up front: another member, an item not in the list, a member the script builds, no stats', async () => {
    const item = customPingmo()
    const space = rollSpace({ stats: setupStats(item), main: MAIN, movable: DEFAULT_MOVABLE })
    const log: { text: string; opts: RunOptions }[] = []
    const args: WorkshopRollRunArgs = {
      engine: statsEngine(log),
      team: team(),
      version: version(),
      inventory: fixtureInventory(),
      workshop: [item],
      builds: [],
      buildTeamConfig,
      engineHasOsim: true,
      member: PINGMO,
      source: { kind: 'workshop', item },
      space,
      goal: 'team_dps',
    }
    await expect(runRollOptimization({ ...args, member: 'custom:wsc_other' })).rejects.toThrow(
      'custom:wsc_other is not the Workshop character "Pingmo"',
    )
    await expect(runRollOptimization({ ...args, workshop: [] })).rejects.toThrow(/not among the Workshop items/)
    await expect(
      runRollOptimization({ ...args, version: version(`pingmo char lvl=90/90 cons=0 talent=9,9,9;\n${ROTATION}`) }),
    ).rejects.toThrow(/builds Pingmo with its own "char" line/)
    const none: CustomCharacter = {
      ...item,
      simulation: { ...item.simulation, setup: { ...item.simulation.setup, stats: 'none' } },
    }
    await expect(
      runRollOptimization({ ...args, workshop: [none], source: { kind: 'workshop', item: none } }),
    ).rejects.toThrow(/adds no artifact stats/)
    expect(log).toEqual([])
  })
})
