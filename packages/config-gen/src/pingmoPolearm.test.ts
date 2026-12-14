// Pingmo's GI 7.4 beta signature polearm (@osim/workshop/testing pingmoPolearm) as a weapon override in the team config:
// the 0.6.0 gate (energy, All Elemental DMG Bonus, several moves), the content JSON per wielder (Liyue wielder → Melody and
// Cadence for the whole team; anyone else → the wielder only), and — when the engine build in apps/web/public/engine is
// 0.6.0 or newer — a real run (skipped on older builds).
import fs from 'node:fs'
import path from 'node:path'
import { defaultScriptOptions, type MemberKey, osimVersionAtLeast, type ScriptVersion, type Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { pingmoCharacter, pingmoPolearm } from '@osim/workshop/testing'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildTeamConfig, defaultRotation, EFFECT_EXTRAS_MIN_OSIM } from './index'

const engineDir = path.resolve(process.cwd(), 'apps/web/public/engine')
const engineOsim = fs.existsSync(path.join(engineDir, 'version.json'))
  ? ((JSON.parse(fs.readFileSync(path.join(engineDir, 'version.json'), 'utf8')) as { osim?: string | null }).osim ??
    null)
  : null
const engineRunsExtras =
  fs.existsSync(path.join(engineDir, 'main.wasm')) && osimVersionAtLeast(engineOsim, EFFECT_EXTRAS_MIN_OSIM)

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const team = (members: MemberKey[], wielder: MemberKey): Team => ({
  id: 'team_p',
  name: 'Polearm test',
  members,
  loadouts: Object.fromEntries(members.filter((m) => !m.startsWith('custom:')).map((m) => [m, { kind: 'equipped' }])),
  scriptId: 'script_p',
  workshop: { buffIds: [], customCharacterIds: [] },
  weaponOverrides: { [wielder]: { weaponId: 'wsw_pingmo_polearm', refinement: 1 as const } },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
})
const version = (rotation: string, extraOptions = ''): ScriptVersion => ({
  n: 1,
  rotation,
  options: { ...defaultScriptOptions, iterations: 5, ...(extraOptions ? { extraOptions } : {}) },
  createdAt: 0,
})
const items = () => [pingmoCharacter(), pingmoPolearm()]

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

describe("Pingmo's polearm in buildTeamConfig", () => {
  const members: MemberKey[] = ['Keqing', PINGMO, 'Xingqiu', 'Bennett']
  const rotation = defaultRotation(['keqing', 'pingmo', 'xingqiu', 'bennett'])

  it('0.6.0, wielded by Pingmo (Liyue): Melody and Cadence for the whole team, the energy for Pingmo', () => {
    const cfg = buildTeamConfig({
      team: team(members, PINGMO),
      version: version(rotation),
      inventory: inv,
      workshop: items(),
      engineHasOsim: true,
      engineOsim: '0.6.0',
    })
    expect(cfg.unsupported).toEqual([])
    const lines = cfg.text.split('\n')
    expect(lines).toContain('pingmo add weapon="osimweaponpolearm" refine=1 lvl=90/90;')
    for (const i of [0, 1, 2]) expect(lines).toContain(`osim_buff("wsw_pingmo_polearm.r1.${i}@custom:wsc_pingmo");`)
    const doc = JSON.parse(cfg.customContent!)
    expect(doc.weapons).toEqual([
      {
        character: 'pingmo',
        id: 'wsw_pingmo_polearm',
        name: "Pingmo's polearm",
        weaponType: 'polearm',
        baseAtk: 674.33,
        substat: { key: 'critRate_', value: 22.05 },
      },
    ])
    expect(doc.buffs).toEqual([
      {
        id: 'wsw_pingmo_polearm.r1.0@custom:wsc_pingmo',
        name: "Pingmo's polearm R1 #1 · Pingmo",
        scope: 'character',
        appliesTo: 'all',
        effects: [{ stat: 'atk_', value: 20 }],
        timing: {
          kind: 'triggered',
          trigger: { event: 'skill', by: { character: 'pingmo' }, alsoOn: ['burst'] },
          durationS: 20,
          cooldownS: 0,
          maxStacks: 1,
          refresh: 'reset',
        },
        stackKey: 'wsw_pingmo_polearm.0',
      },
      {
        id: 'wsw_pingmo_polearm.r1.1@custom:wsc_pingmo',
        name: "Pingmo's polearm R1 #2 · Pingmo",
        scope: 'character',
        appliesTo: 'all',
        effects: [{ stat: 'elemental_dmg_', value: 20 }],
        timing: {
          kind: 'triggered',
          trigger: { event: 'damage', by: 'any', move: ['normal', 'charged', 'plunging'] },
          durationS: 4,
          cooldownS: 2,
          maxStacks: 1,
          refresh: 'reset',
        },
        stackKey: 'wsw_pingmo_polearm.1',
      },
      {
        id: 'wsw_pingmo_polearm.r1.2@custom:wsc_pingmo',
        name: "Pingmo's polearm R1 #3 · Pingmo",
        scope: 'character',
        appliesTo: { character: 'pingmo' },
        effects: [{ stat: 'energy', value: 2 }],
        timing: {
          kind: 'triggered',
          trigger: { event: 'damage', by: 'any', move: ['normal', 'charged', 'plunging'] },
          durationS: 0.1,
          cooldownS: 2,
          maxStacks: 1,
          refresh: 'reset',
        },
        stackKey: 'wsw_pingmo_polearm.2',
      },
    ])
  })

  it('0.6.0, wielded by Raiden (Inazuma): everything stays on Raiden', () => {
    const cfg = buildTeamConfig({
      team: team(['RaidenShogun', 'Keqing', 'Bennett'], 'RaidenShogun'),
      version: version(defaultRotation(['raidenshogun', 'keqing', 'bennett'])),
      inventory: inv,
      workshop: items(),
      engineHasOsim: true,
      engineOsim: '0.6.0',
    })
    expect(cfg.unsupported).toEqual([])
    const doc = JSON.parse(cfg.customContent!)
    expect(doc.buffs.map((b: { appliesTo: unknown }) => b.appliesTo)).toEqual([
      { character: 'RaidenShogun' },
      { character: 'RaidenShogun' },
      { character: 'RaidenShogun' },
    ])
  })

  it('0.5.0: the wielder is unsupported (energy, All Elemental DMG, several moves need 0.6.0); nothing is sent', () => {
    const cfg = buildTeamConfig({
      team: team(members, PINGMO),
      version: version(rotation),
      inventory: inv,
      workshop: items(),
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(cfg.unsupported).toEqual([
      {
        member: PINGMO,
        reason: expect.stringContaining(
          'uses energy, All Elemental DMG Bonus or several moves in one move filter, which need the optimized-sim engine 0.6.0 or newer (this engine: 0.5.0)',
        ),
      },
    ])
    expect(cfg.text).not.toContain('osim_buff("wsw_pingmo_polearm')
    expect(cfg.customContent).toBeNull()
  })
})

describe.skipIf(!engineRunsExtras)("real engine (WASM): Pingmo's polearm", () => {
  it('a team with Pingmo wielding it validates and runs', async () => {
    const cfg = buildTeamConfig({
      team: team(['Keqing', PINGMO, 'Bennett'], PINGMO),
      version: version(defaultRotation(['keqing', 'pingmo', 'bennett']), 'duration=30'),
      inventory: inv,
      workshop: items(),
      engineHasOsim: true,
      engineOsim,
    })
    expect(cfg.unsupported).toEqual([])
    expect(await nodeValidate(cfg.text, cfg.customContent ?? '')).toBeUndefined()
    const r = (await nodeRun(cfg.text, 4, '5', cfg.customContent ?? '')) as { statistics: { dps: { mean: number } } }
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
  }, 180_000)
})
