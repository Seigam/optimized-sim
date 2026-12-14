// Roll runs of a Workshop character's own stats (rollRun.ts) with fakes of @osim/optimizer rolls.ts (rollTesting.ts):
// what a run is given (the saved item as the source, its stats' space), clear refusals, the module-scope runner
// calling the Workshop run, and "Apply to the Workshop item" (the item read again: saved / refused when it changed /
// already applied; Typical becomes Custom).
import {
  type CustomCharacter,
  defaultScriptOptions,
  type MemberKey,
  type Script,
  type SimEngine,
  type Team,
  type WorkshopItem,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import type { RollRunResult, WorkshopRollRunArgs } from '@osim/optimizer'
import type { WorkshopDraft } from '@osim/storage'
import { customStatsLine, setupStats } from '@osim/workshop'
import { pingmoCharacter } from '@osim/workshop/testing'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import {
  applyWorkshopRollResult,
  prepareWorkshopRollRun,
  type RollRunDeps,
  RollRunError,
  type RollRunInputs,
  type RollRunRequest,
  rollRunState,
  startRollRun,
} from './rollRun'
import { PINGMO_STATS_LINE } from './rollTesting'

vi.mock('@osim/optimizer', async (orig) => ({
  ...(await orig<typeof import('@osim/optimizer')>()),
  ...(await import('./rollTesting')).fakeRolls,
}))

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const CUSTOM = { hp: 5079, atk: 329, 'atk%': 0.565, 'hydro%': 0.466, er: 1.1008, cr: 0.416, cd: 0.8093 }
const withStats = (stats: 'typical' | 'custom' | 'none', customStats?: Record<string, number>): CustomCharacter => {
  const base = pingmoCharacter({ version: 3 })
  return {
    ...base,
    simulation: {
      ...base.simulation,
      setup: { ...base.simulation.setup, stats, ...(customStats ? { customStats } : {}) },
    },
  }
}
const team: Team = {
  id: 'team_w',
  name: 'Workshop rolls',
  members: ['RaidenShogun', PINGMO],
  loadouts: { RaidenShogun: { kind: 'equipped' } },
  scriptId: 'script_w',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
}
/** No `pingmo char` line and no stats statement: Pingmo's stats come from her Workshop item. */
const ROTATION = 'raiden skill;\npingmo skill, burst;'
const script = (rotation = ROTATION): Script => ({
  id: 'script_w',
  teamId: team.id,
  versions: [{ n: 5, rotation, options: defaultScriptOptions, createdAt: 0 }],
})
const request: RollRunRequest = {
  main: { sands: 'er', goblet: 'hydro%', circlet: 'cr' },
  movable: ['er', 'cr', 'cd', 'atk%'],
  erFloor: 9,
  erFree: false,
  goal: 'team_dps',
  iterations: 150,
  source: 'workshop',
}
const engine = { version: () => 'fake' } as unknown as SimEngine

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})
const inputs = (item: CustomCharacter = withStats('custom', CUSTOM), s: Script = script()): RollRunInputs => ({
  team,
  script: s,
  workshop: [item],
  builds: [],
})
const ctx = () => ({ engine, osim: '0.7.0', inventory: inv, concurrency: 3 })

describe('prepareWorkshopRollRun', () => {
  test('the saved item as the source, the space of its stats with the ER floor, what the run used', () => {
    const item = withStats('custom', CUSTOM)
    const { args, meta } = prepareWorkshopRollRun(PINGMO, request, inputs(item), ctx())
    expect(args).toMatchObject({
      member: PINGMO,
      source: { kind: 'workshop', item },
      goal: 'team_dps',
      iterations: 150,
      concurrency: 3,
      engineHasOsim: true,
      version: { n: 5, rotation: ROTATION },
    })
    expect(args).not.toHaveProperty('line')
    expect(args.space.floors).toEqual({ er: 9 })
    expect(args.space.current.er).toBeCloseTo((1.1008 - 0.518) / 0.05505, 6)
    expect(meta).toEqual({
      scriptVersion: 5,
      rotation: ROTATION,
      gcsimKey: 'pingmo',
      space: args.space,
      workshop: {
        itemId: 'wsc_pingmo',
        itemVersion: 3,
        mode: 'custom',
        stats: CUSTOM,
        text: customStatsLine('pingmo', CUSTOM),
      },
    })
    // typical: its two lines summed
    const typical = prepareWorkshopRollRun(PINGMO, request, inputs(withStats('typical')), ctx())
    expect(typical.meta.workshop).toMatchObject({ mode: 'typical', stats: setupStats(withStats('typical')) })
  })

  test('refusals: no Workshop character, built by the script, a statement now, no stats, problems', () => {
    expect(() => prepareWorkshopRollRun('RaidenShogun', request, inputs(), ctx())).toThrow(
      /Raiden Shogun is not a Workshop character/,
    )
    expect(() =>
      prepareWorkshopRollRun(
        PINGMO,
        request,
        inputs(undefined, script(`pingmo char lvl=90/90 cons=0 talent=9,9,9;\n${ROTATION}`)),
        ctx(),
      ),
    ).toThrow(/builds Pingmo with its own "pingmo char" line, so the Workshop stats are not used/)
    expect(() =>
      prepareWorkshopRollRun(PINGMO, request, inputs(undefined, script(`${PINGMO_STATS_LINE}\n${ROTATION}`)), ctx()),
    ).toThrow(/now writes Pingmo's stats in its own "pingmo add stats" statement/)
    expect(() => prepareWorkshopRollRun(PINGMO, request, inputs(withStats('none')), ctx())).toThrow(/Stats: None/)
    expect(() => prepareWorkshopRollRun(PINGMO, { ...request, movable: ['er'] }, inputs(), ctx())).toThrow(RollRunError)
  })
})

const result = (patch: Partial<RollRunResult> = {}): RollRunResult => ({
  start: { er: 10, cr: 3, cd: 2, 'atk%': 2 },
  startEval: { mean: 40_000, sd: 900, iterations: 150 },
  best: { er: 10, cr: 1, cd: 5, 'atk%': 1 },
  bestEval: { mean: 42_000, sd: 910, iterations: 150 },
  history: [],
  rounds: 3,
  bestLine: 'pingmo add stats …;',
  bestRotation: ROTATION,
  seed: '7',
  bestStats: { ...CUSTOM, cr: 0.35, cd: 1.0073 },
  ...patch,
})

describe('the module-scope runner, Workshop source', () => {
  test('runs the Workshop run (not the script’s) with the prepared args; the state carries the Workshop meta', async () => {
    let seen: WorkshopRollRunArgs | undefined
    const runWorkshop = vi.fn(async (args: WorkshopRollRunArgs) => {
      seen = args
      args.onProgress?.({ phase: 'Moving 4 rolls', round: 1, evaluated: 8, best: { er: 10 }, bestMean: 41_000 })
      return result()
    })
    const run = vi.fn(async () => result())
    let t = 0
    const deps: Partial<RollRunDeps> = {
      engine: () => engine,
      osim: async () => '0.7.0',
      workers: async () => 2,
      inventory: () => inv,
      load: async () => inputs(),
      run,
      runWorkshop,
      now: () => (t += 250),
    }
    expect(await startRollRun('team_ws', PINGMO, request, deps)).toEqual(result())
    expect(run).not.toHaveBeenCalled()
    expect(runWorkshop).toHaveBeenCalledTimes(1)
    expect(seen).toMatchObject({ member: PINGMO, source: { kind: 'workshop' }, concurrency: 2, iterations: 150 })
    expect(seen?.signal).toBeInstanceOf(AbortSignal)
    expect(rollRunState('team_ws', PINGMO)).toMatchObject({
      phase: 'done',
      request,
      meta: { gcsimKey: 'pingmo', scriptVersion: 5, workshop: { itemId: 'wsc_pingmo', mode: 'custom' } },
      progress: { phase: 'Moving 4 rolls', evaluated: 8 },
      result: result(),
    })

    // the item lost its stats meanwhile: a clear error, nothing runs
    await startRollRun('team_ws2', PINGMO, request, { ...deps, load: async () => inputs(withStats('none')) })
    expect(rollRunState('team_ws2', PINGMO)).toMatchObject({
      phase: 'error',
      error: expect.stringMatching(/Stats: None/),
    })
    expect(runWorkshop).toHaveBeenCalledTimes(1)
  })
})

describe('applyWorkshopRollResult', () => {
  const best = { ...CUSTOM, cr: 0.35, cd: 1.0073 }
  const saver = () =>
    vi.fn(
      async (draft: WorkshopDraft): Promise<WorkshopItem> =>
        ({ ...draft, id: draft.id ?? 'x', version: 4, createdAt: 1, updatedAt: 2 }) as WorkshopItem,
    )

  test('reads the item again and saves the best as Custom stats (a new version)', async () => {
    const item = withStats('custom', CUSTOM)
    const read = vi.fn(async () => item)
    const save = saver()
    await expect(applyWorkshopRollResult({ itemId: item.id, stats: CUSTOM, best }, { read, save })).resolves.toEqual({
      kind: 'saved',
      version: 4,
      typical: false,
    })
    expect(read).toHaveBeenCalledWith('wsc_pingmo')
    expect(save).toHaveBeenCalledTimes(1)
    const draft = save.mock.calls[0]?.[0]
    expect(draft).not.toHaveProperty('version')
    expect(draft).toMatchObject({ id: 'wsc_pingmo', kind: 'character' })
    if (draft?.kind !== 'character') throw new Error('expected a character draft')
    expect(draft.simulation.setup).toEqual({ ...item.simulation.setup, stats: 'custom', customStats: best })
  })

  test('Typical becomes Custom', async () => {
    const item = withStats('typical')
    const start = setupStats(item)
    const moved = { ...start, cr: 0.677, cd: 0.734 }
    const save = saver()
    await expect(
      applyWorkshopRollResult({ itemId: item.id, stats: start, best: moved }, { read: async () => item, save }),
    ).resolves.toEqual({ kind: 'saved', version: 4, typical: true })
    const draft = save.mock.calls[0]?.[0]
    if (draft?.kind !== 'character') throw new Error('expected a character draft')
    expect(draft.simulation.setup?.stats).toBe('custom')
    expect(draft.simulation.setup?.customStats).toEqual(moved)
  })

  test('refused when the item changed since the run or is gone; already applied; nothing to apply', async () => {
    const save = saver()
    const run = { itemId: 'wsc_pingmo', stats: CUSTOM, best }
    await expect(
      applyWorkshopRollResult(run, { read: async () => withStats('custom', { ...CUSTOM, def: 60 }), save }),
    ).resolves.toEqual({ kind: 'changed' })
    await expect(applyWorkshopRollResult(run, { read: async () => undefined, save })).resolves.toEqual({
      kind: 'changed',
    })
    await expect(applyWorkshopRollResult(run, { read: async () => withStats('custom', best), save })).resolves.toEqual({
      kind: 'applied',
      version: 3,
    })
    await expect(
      applyWorkshopRollResult({ ...run, best: CUSTOM }, { read: async () => withStats('custom', CUSTOM), save }),
    ).resolves.toEqual({ kind: 'same' })
    expect(save).not.toHaveBeenCalled()
  })
})
