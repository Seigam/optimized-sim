// Substat roll runs (rollRun.ts) with fakes of @osim/optimizer rolls.ts (rollTesting.ts) and a fake search: what a
// run is given (latest script version, bound buildTeamConfig, the member's gcsim key and statement, the space), clear
// errors, the module-scope state through start / progress / done / cancel, and Apply's save.
import { defaultScriptOptions, type MemberKey, type Script, type SimEngine, type Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import type { RollRunArgs, RollRunResult } from '@osim/optimizer'
import { pingmoCharacter } from '@osim/workshop/testing'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import {
  applyRollResult,
  cancelRollRun,
  prepareRollRun,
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
const team: Team = {
  id: 'team_r',
  name: 'Rolls',
  members: ['RaidenShogun', PINGMO],
  loadouts: { RaidenShogun: { kind: 'equipped' } },
  scriptId: 'script_r',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
}
const ROTATION = `pingmo char lvl=90/90 cons=0 talent=9,9,9;\n${PINGMO_STATS_LINE}\nraiden skill;\npingmo skill, burst;`
const script = (rotation = ROTATION): Script => ({
  id: 'script_r',
  teamId: team.id,
  versions: [
    { n: 1, rotation: '', options: defaultScriptOptions, createdAt: 0 },
    { n: 2, rotation, options: defaultScriptOptions, createdAt: 0 },
  ],
})
const request: RollRunRequest = {
  main: { sands: 'er', goblet: 'hydro%', circlet: 'cr' },
  movable: ['er', 'cr', 'cd', 'atk%'],
  erFloor: 9,
  erFree: false,
  goal: 'character_dps',
  iterations: 200,
}
const engine = { version: () => 'fake' } as unknown as SimEngine

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})
const inputs = (s: Script | null = script()): RollRunInputs => ({
  team,
  script: s ?? undefined,
  workshop: [pingmoCharacter()],
  builds: [],
})
const ctx = () => ({ engine, osim: '0.7.0', inventory: inv, concurrency: 3 })

describe('prepareRollRun', () => {
  test('the latest version, the member’s statement by its gcsim key, the space with the ER floor', () => {
    const { args, meta } = prepareRollRun(PINGMO, request, inputs(), ctx())
    expect(meta.gcsimKey).toBe('pingmo')
    expect(meta.scriptVersion).toBe(2)
    expect(meta.line.text).toBe(PINGMO_STATS_LINE)
    expect(args).toMatchObject({
      engine,
      member: PINGMO,
      goal: 'character_dps',
      iterations: 200,
      concurrency: 3,
      engineHasOsim: true,
      version: { n: 2, rotation: ROTATION },
    })
    expect(args.space.floors).toEqual({ er: 9 })
    expect(args.space.movable).toEqual(request.movable)
    // the bound buildTeamConfig writes the script's Pingmo (engine-bound Workshop character) as `pingmo`
    const cfg = args.buildTeamConfig({
      team,
      version: args.version,
      inventory: inv,
      workshop: [pingmoCharacter()],
      engineHasOsim: true,
    })
    expect(cfg.gcsimKeys[PINGMO]).toBe('pingmo')
    expect(cfg.text).toContain(PINGMO_STATS_LINE)
  })

  test('clear errors: no script, no statement, a space with problems, a member the engine cannot simulate', () => {
    expect(() => prepareRollRun(PINGMO, request, inputs(null), ctx())).toThrow(/no script yet/)
    expect(() => prepareRollRun(PINGMO, request, inputs(script('pingmo skill;')), ctx())).toThrow(
      /no "pingmo add stats" statement/,
    )
    expect(() => prepareRollRun(PINGMO, { ...request, movable: ['er'] }, inputs(), ctx())).toThrow(RollRunError)
    expect(() => prepareRollRun(PINGMO, { ...request, movable: ['er'] }, inputs(), ctx())).toThrow(/Nothing to move/)
    // the script writes a character who is not in the team
    expect(() =>
      prepareRollRun(
        PINGMO,
        request,
        inputs(script(`bennett char lvl=90/90 cons=6 talent=9,9,9;\n${ROTATION}`)),
        ctx(),
      ),
    ).toThrow(/cannot be simulated/)
  })
})

const result = (patch: Partial<RollRunResult> = {}): RollRunResult => ({
  start: { er: 10, cr: 3, cd: 2, 'atk%': 2 },
  startEval: { mean: 40_000, sd: 900, iterations: 200 },
  best: { er: 10, cr: 1, cd: 5, 'atk%': 1 },
  bestEval: { mean: 42_000, sd: 910, iterations: 200 },
  history: [],
  rounds: 3,
  bestLine: 'pingmo add stats …;',
  bestRotation: 'pingmo …',
  seed: '7',
  ...patch,
})

function fakeDeps(run: RollRunDeps['run']): Partial<RollRunDeps> {
  let t = 1000
  return {
    engine: () => engine,
    osim: async () => '0.7.0',
    workers: async () => 2,
    inventory: () => inv,
    load: async () => inputs(),
    run,
    now: () => (t += 500),
  }
}

describe('the module-scope runner', () => {
  test('start → progress → done; a second start while it runs is a no-op', async () => {
    let finish: (r: RollRunResult) => void = () => {}
    let seen: RollRunArgs | undefined
    const run = vi.fn(
      (args: RollRunArgs) =>
        new Promise<RollRunResult>((resolve) => {
          seen = args
          args.onProgress?.({ phase: 'Moving 4 rolls', round: 1, evaluated: 12, best: { er: 10 }, bestMean: 41_000 })
          finish = resolve
        }),
    )
    const p = startRollRun(team.id, PINGMO, request, fakeDeps(run))
    expect(rollRunState(team.id, PINGMO)).toMatchObject({ phase: 'running', request })
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    expect(seen).toMatchObject({ member: PINGMO, concurrency: 2, iterations: 200 })
    expect(seen?.signal).toBeInstanceOf(AbortSignal)
    expect(rollRunState(team.id, PINGMO)).toMatchObject({
      phase: 'running',
      meta: { gcsimKey: 'pingmo', scriptVersion: 2 },
      progress: { phase: 'Moving 4 rolls', evaluated: 12 },
    })
    // the same member again while it runs: nothing
    expect(await startRollRun(team.id, PINGMO, request, fakeDeps(run))).toBeUndefined()
    expect(run).toHaveBeenCalledTimes(1)
    // another member of the team is a separate run
    expect(rollRunState(team.id, 'RaidenShogun').phase).toBe('idle')

    finish(result())
    expect(await p).toEqual(result())
    expect(rollRunState(team.id, PINGMO)).toMatchObject({ phase: 'done', result: result(), ms: 500 })
  })

  test('cancel: the search is aborted, the best so far stays', async () => {
    const run = vi.fn(
      (args: RollRunArgs) =>
        new Promise<RollRunResult>((_, reject) => {
          args.onProgress?.({ phase: 'Moving 2 rolls', round: 4, evaluated: 30, best: { er: 11 }, bestMean: 41_500 })
          args.signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')))
        }),
    )
    const p = startRollRun('team_c', PINGMO, request, fakeDeps(run))
    await vi.waitFor(() => expect(run).toHaveBeenCalled())
    cancelRollRun('team_c', PINGMO)
    expect(await p).toBeUndefined()
    expect(rollRunState('team_c', PINGMO)).toMatchObject({
      phase: 'cancelled',
      progress: { round: 4, bestMean: 41_500 },
    })
    expect(rollRunState('team_c', PINGMO).result).toBeUndefined()
  })

  test('errors become a message; a new run clears the last result', async () => {
    const failing = vi.fn(async () => {
      throw new Error('worker crashed')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await startRollRun('team_e', PINGMO, request, fakeDeps(failing))
    expect(rollRunState('team_e', PINGMO)).toMatchObject({
      phase: 'error',
      error: 'The roll optimization failed: worker crashed',
    })
    await startRollRun('team_e', PINGMO, request, {
      ...fakeDeps(failing),
      load: async () => inputs(script('pingmo skill;')),
    })
    expect(rollRunState('team_e', PINGMO).error).toMatch(/no "pingmo add stats" statement/)

    await startRollRun(
      'team_e',
      PINGMO,
      request,
      fakeDeps(async () => result()),
    )
    expect(rollRunState('team_e', PINGMO).phase).toBe('done')
    const waiting = (args: RollRunArgs) =>
      new Promise<RollRunResult>((_, reject) =>
        args.signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError'))),
      )
    const again = startRollRun('team_e', PINGMO, request, fakeDeps(waiting))
    expect(rollRunState('team_e', PINGMO)).toEqual({ phase: 'running', request })
    cancelRollRun('team_e', PINGMO)
    await again
  })
})

describe('applyRollResult', () => {
  test('saves the new rotation as a script version, with the note', async () => {
    const save = vi.fn(async () => ({
      version: { n: 3, rotation: 'new', options: defaultScriptOptions, createdAt: 0 },
      created: true,
    }))
    await expect(applyRollResult('script_r', 'new rotation', 'Substat rolls of Pingmo', save)).resolves.toEqual({
      n: 3,
      created: true,
    })
    expect(save).toHaveBeenCalledWith('script_r', { rotation: 'new rotation', note: 'Substat rolls of Pingmo' })
  })
})
