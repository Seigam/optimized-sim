// Opt-in beta kits of character fixes in the team config (CharacterCorrection.betaKit, engine osim ≥ 0.6.0,
// BETA_KIT_MIN_OSIM): the engine-version gate, the content JSON, the run fingerprint — and, when the engine build in
// apps/web/public/engine has Keqing's beta kit (version.json osim ≥ 0.6.0 and talents.json `betaKit` for keqing), a real
// run that differs from the live kit. That test skips itself on older engine builds.
import fs from 'node:fs'
import path from 'node:path'
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import {
  type CharacterCorrection,
  defaultScriptOptions,
  osimVersionAtLeast,
  type ScriptVersion,
  type TalentsManifest,
  type Team,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { newCorrection } from '@osim/workshop'
import { beforeAll, describe, expect, it } from 'vitest'
import { BETA_KIT_MIN_OSIM, buildTeamConfig, staleReasons, teamFingerprint } from './index'

const engineDir = path.resolve(process.cwd(), 'apps/web/public/engine')
const read = (f: string) =>
  fs.existsSync(path.join(engineDir, f)) ? fs.readFileSync(path.join(engineDir, f), 'utf8') : undefined
const engineOsim = (JSON.parse(read('version.json') ?? '{}') as { osim?: string | null }).osim ?? null
const talents = (() => {
  try {
    return JSON.parse(read('talents.json') ?? 'null') as TalentsManifest | null
  } catch {
    return null
  }
})()
/** the engine build here runs Keqing's beta kit */
const engineHasKeqingKit =
  fs.existsSync(path.join(engineDir, 'main.wasm')) &&
  osimVersionAtLeast(engineOsim, BETA_KIT_MIN_OSIM) &&
  !!talents?.characters['keqing']?.betaKit

const MEMBERS: CharacterKey[] = ['Keqing', 'Xingqiu', 'Bennett', 'Zhongli']
const ROTATION = `active keqing;
while 1 {
  zhongli skill[hold=1];
  bennett skill;
  xingqiu skill, burst;
  keqing skill, attack:2, charge, skill, burst, attack:3, charge;
}`
const team = (): Team => ({
  id: 'team_k',
  name: 'Keqing test',
  members: MEMBERS,
  loadouts: Object.fromEntries(MEMBERS.map((m) => [m, { kind: 'equipped' }])),
  scriptId: 'script_k',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
})
const version = (rotation = ROTATION, extraOptions = ''): ScriptVersion => ({
  n: 1,
  rotation,
  options: { ...defaultScriptOptions, iterations: 5, ...(extraOptions ? { extraOptions } : {}) },
  createdAt: 0,
})
const fix = (patch: Partial<CharacterCorrection> = {}): CharacterCorrection => ({
  ...newCorrection('Keqing'),
  id: 'wsx_keqing',
  version: 2,
  createdAt: 1,
  updatedAt: 1,
  ...patch,
})

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

describe('beta kit in buildTeamConfig', () => {
  it('the minimum is 0.6.0', () => {
    expect(BETA_KIT_MIN_OSIM).toBe('0.6.0')
  })

  it('0.6.0: the content JSON has betaKit for the member, with a fix comment', () => {
    const cfg = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [fix({ betaKit: true })],
      engineHasOsim: true,
      engineOsim: '0.6.0',
    })
    expect(cfg.unsupported).toEqual([])
    expect(JSON.parse(cfg.customContent!).corrections).toEqual([{ character: 'keqing', betaKit: true }])
    expect(cfg.text).toContain('# Fix · Keqing: beta kit (engine correction)')
  })

  it('0.5.0: the member is unsupported with a clear reason, nothing is sent', () => {
    const cfg = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [fix({ betaKit: true, energyCost: 50 })],
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(cfg.unsupported).toEqual([
      {
        member: 'Keqing',
        reason: expect.stringContaining(
          "simulates Keqing's beta kit, which needs the optimized-sim engine 0.6.0 or newer (this engine: 0.5.0)",
        ),
      },
    ])
    expect(cfg.customContent).toBeNull()
    // the same fix without the beta kit still runs on 0.5.0
    const live = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [fix({ energyCost: 50 })],
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(live.unsupported).toEqual([])
    expect(JSON.parse(live.customContent!).corrections).toEqual([{ character: 'keqing', energyCost: 50 }])
  })

  it('applies with a script `char` line too (the engine sets beta=1 by key)', () => {
    const rotation = `keqing char lvl=90/90 cons=2 talent=9,9,9;\nkeqing add weapon="mistsplitterreforged" refine=1 lvl=90/90;\n${ROTATION}`
    const cfg = buildTeamConfig({
      team: team(),
      version: version(rotation),
      inventory: inv,
      workshop: [fix({ betaKit: true })],
      engineHasOsim: true,
      engineOsim: '0.6.0',
    })
    expect(cfg.scriptSetup?.members).toEqual(['Keqing'])
    expect(JSON.parse(cfg.customContent!).corrections).toEqual([{ character: 'keqing', betaKit: true }])
  })

  it('the fix is off or another character: nothing changes', () => {
    const off = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [fix({ betaKit: true, status: 'off' })],
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(off.unsupported).toEqual([])
    expect(off.customContent).toBeNull()
  })
})

describe('beta kit in the fingerprint', () => {
  it('switching the kit (a new saved version) makes the runs out of date', () => {
    const args = { team: team(), version: version(), inventory: inv, workshop: [fix()], engineVersion: 'e' }
    const live = teamFingerprint(args)
    expect(live.workshop['wsx_keqing']).toBe(2)
    // saving the toggled fix bumps its version (storage), which the fingerprint records
    const beta = teamFingerprint({ ...args, workshop: [fix({ betaKit: true, version: 3 })] })
    expect(beta.workshop['wsx_keqing']).toBe(3)
    expect(staleReasons({ fingerprint: live, scriptVersion: 1 }, beta).map((r) => r.text)).toEqual([
      'A Workshop item changed',
    ])
  })
})

describe.skipIf(!engineHasKeqingKit)("real engine (WASM): Keqing's beta kit", () => {
  type Result = { statistics: { dps: { mean: number } } }
  const dps = async (betaKit: boolean) => {
    const cfg = buildTeamConfig({
      team: team(),
      version: version(ROTATION, 'duration=40'),
      inventory: inv,
      workshop: betaKit ? [fix({ betaKit: true })] : [],
      engineHasOsim: true,
      engineOsim,
    })
    expect(cfg.unsupported).toEqual([])
    expect(await nodeValidate(cfg.text, cfg.customContent ?? '')).toBeUndefined()
    return ((await nodeRun(cfg.text, 5, '11', cfg.customContent ?? '')) as Result).statistics.dps.mean
  }

  it('a Keqing team with the beta kit runs and differs from the live kit', async () => {
    const live = await dps(false)
    const beta = await dps(true)
    expect(live).toBeGreaterThan(0)
    expect(beta).toBeGreaterThan(0)
    console.info(`Keqing team DPS: live ${live.toFixed(0)}, beta kit ${beta.toFixed(0)}`)
    expect(Math.abs(beta - live) / live).toBeGreaterThan(0.001)
  }, 180_000)
})
