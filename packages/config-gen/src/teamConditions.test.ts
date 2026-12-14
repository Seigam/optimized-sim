// Team conditions (region selectors, team requirements, no-stack, extra trigger events, move filters, refresh
// triggers) in the generated config: the engine-version gate (TEAM_CONDITIONS_MIN_OSIM) for beta sets, beta weapons and
// Workshop buffs, the lines and content JSON on a current engine, and — when apps/web/public/engine is 0.5.0 or newer —
// the real engine with GI 7.4 beta set Empyrean Sojourn ("Contract" = Liyue).

import fs from 'node:fs'
import path from 'node:path'
import {
  type CustomBuff,
  type CustomWeapon,
  defaultScriptOptions,
  osimVersionAtLeast,
  type ScriptVersion,
  type Team,
  type WeaponPassiveEffect,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { newPermanentBuff, newWeapon } from '@osim/workshop'
import { empyreanSojourn } from '@osim/workshop/testing'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildTeamConfig, MULTIPLIER_KEYS_MIN_OSIM, TEAM_CONDITIONS_MIN_OSIM } from './index'

const engineDir = path.resolve(process.cwd(), 'apps/web/public/engine')
const engineOsim = (
  JSON.parse(
    fs.existsSync(path.join(engineDir, 'version.json'))
      ? fs.readFileSync(path.join(engineDir, 'version.json'), 'utf8')
      : '{}',
  ) as {
    osim?: string | null
  }
).osim
/** the engine build here runs team conditions (the test below is skipped on older builds) */
const engineReady =
  fs.existsSync(path.join(engineDir, 'main.wasm')) && osimVersionAtLeast(engineOsim, TEAM_CONDITIONS_MIN_OSIM)

const ROTATION = `active keqing;
while 1 {
  keqing skill;
  keqing attack:4;
  keqing charge;
  xingqiu skill;
  xingqiu attack:2;
  keqing skill;
  keqing burst;
}`
const meta = { version: 1, createdAt: 1, updatedAt: 1 }

function team(patch: Partial<Team> = {}): Team {
  const members: Team['members'] = patch.members ?? ['Keqing', 'Xingqiu']
  return {
    id: 'team_c',
    name: 'Contract test',
    members,
    loadouts: Object.fromEntries(members.map((m) => [m, { kind: 'equipped' }])),
    scriptId: 'script_c',
    workshop: { buffIds: [], customCharacterIds: [] },
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  }
}
const version = (rotation = ROTATION): ScriptVersion => ({
  n: 1,
  rotation,
  options: { ...defaultScriptOptions, iterations: 5, extraOptions: 'duration=30' },
  createdAt: 0,
})
const wears = (...members: Team['members']): NonNullable<Team['setOverrides']> =>
  Object.fromEntries(
    members.map((m) => [m, { kind: '4pc' as const, set: { kind: 'beta' as const, setId: 'wsa_empyrean' } }]),
  )

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

describe('engine version gate', () => {
  it('is 0.5.0, after the multiplier keys', () => {
    expect(TEAM_CONDITIONS_MIN_OSIM).toBe('0.5.0')
    expect(osimVersionAtLeast(TEAM_CONDITIONS_MIN_OSIM, MULTIPLIER_KEYS_MIN_OSIM)).toBe(true)
  })

  it('beta set: osim 0.4.0 → the wearer is unsupported; 2-piece only (no team conditions) still runs', () => {
    const cfg = (engineOsim: string | undefined, pieces: 2 | 4 = 4) =>
      buildTeamConfig({
        team: team({
          setOverrides:
            pieces === 4
              ? wears('Keqing')
              : {
                  Keqing: {
                    kind: '2+2',
                    sets: [
                      { kind: 'beta', setId: 'wsa_empyrean' },
                      { kind: 'game', set: 'GladiatorsFinale' },
                    ],
                  },
                },
        }),
        version: version(),
        inventory: inv,
        workshop: [empyreanSojourn()],
        engineHasOsim: true,
        ...(engineOsim !== undefined ? { engineOsim } : {}),
      })
    const old = cfg('0.4.0')
    expect(old.unsupported).toHaveLength(1)
    expect(old.unsupported[0]).toMatchObject({ member: 'Keqing' })
    expect(old.unsupported[0]!.reason).toBe(
      'Keqing: beta set "Empyrean Sojourn" uses team conditions (region, team requirement, no-stack, extra trigger events, move filter or refresh), which need the optimized-sim engine 0.5.0 or newer (this engine: 0.4.0).',
    )
    expect(old.text).not.toContain('osim_buff(')
    expect(cfg('0.4.0', 2).unsupported).toEqual([])
    expect(cfg('0.5.0').unsupported).toEqual([])
    expect(cfg(undefined).unsupported).toEqual([])
  })

  it('beta weapon: osim 0.4.0 → the wielder is unsupported; 0.5.0 runs', () => {
    const g: WeaponPassiveEffect = {
      ...empyreanSojourn().bonuses[4][1]!,
      effects: [{ stat: 'dmg_', values: [30, 37.5, 45, 52.5, 60] }],
    }
    const w: CustomWeapon = { ...newWeapon(), id: 'wsw_c', ...meta, status: 'active', passive: [g] }
    const cfg = (engineOsim: string) =>
      buildTeamConfig({
        team: team({ weaponOverrides: { Keqing: { weaponId: 'wsw_c', refinement: 1 } } }),
        version: version(),
        inventory: inv,
        workshop: [w],
        engineHasOsim: true,
        engineOsim,
      })
    const old = cfg('0.4.0')
    expect(old.unsupported.map((u) => u.reason)).toEqual([
      'Keqing: beta weapon "Beta · new sword" uses team conditions (region, team requirement, no-stack, extra trigger events, move filter or refresh), which need the optimized-sim engine 0.5.0 or newer (this engine: 0.4.0). Set Keqing\'s weapon back to "As equipped" to simulate without it.',
    ])
    expect(old.text).toContain('# Keqing · weapon override: Beta · new sword R1 cannot be used')
    expect(old.text).not.toContain('osimweaponsword')
    const cur = cfg('0.5.0')
    expect(cur.unsupported).toEqual([])
    expect(cur.text).toContain('osim_buff("wsw_c.r1.0@Keqing", "team");')
    const content = JSON.parse(cur.customContent!) as { buffs: { stackKey?: string; requires?: unknown }[] }
    expect(content.buffs[0]).toMatchObject({ stackKey: 'wsw_c.0', requires: { region: 'liyue', atLeast: 2 } })
  })

  it('Workshop buff: osim 0.4.0 → a comment line and nothing registered; 0.5.0 → osim_buff', () => {
    const b: CustomBuff = {
      ...newPermanentBuff(),
      id: 'wsb_liyue',
      status: 'active',
      ...meta,
      scope: 'team',
      appliesTo: { region: 'liyue' },
      effects: [{ stat: 'atk_', value: 20 }],
    } as CustomBuff
    const cfg = (engineOsim: string) =>
      buildTeamConfig({
        team: team({ workshop: { buffIds: [b.id], customCharacterIds: [] } }),
        version: version(),
        inventory: inv,
        workshop: [b],
        engineHasOsim: true,
        engineOsim,
      })
    const old = cfg('0.4.0')
    expect(old.unsupported).toEqual([])
    expect(old.text).toContain('# Buff: Beta · new set 4-piece was left out: its team conditions')
    expect(old.text).not.toContain('osim_buff(')
    expect(old.customContent).toBeNull()
    const cur = cfg('0.5.0')
    expect(cur.text).toContain('osim_buff("wsb_liyue", "team");')
    expect(JSON.parse(cur.customContent!).buffs[0]).toMatchObject({ id: 'wsb_liyue', appliesTo: { region: 'liyue' } })
  })
})

describe('Empyrean Sojourn on a current engine (lines and content JSON)', () => {
  it('osim_buff per group and wearer; the JSON carries region, alsoOn, refreshOn, requires and stackKey', () => {
    const cfg = buildTeamConfig({
      team: team({ setOverrides: wears('Keqing', 'Xingqiu') }),
      version: version(),
      inventory: inv,
      workshop: [empyreanSojourn()],
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(cfg.unsupported).toEqual([])
    const lines = cfg.text.split('\n')
    const buffLines = lines.filter((l) => l.startsWith('osim_buff('))
    expect(buffLines).toEqual([
      'osim_buff("wsa_empyrean.2.0@Keqing");',
      'osim_buff("wsa_empyrean.4.0@Keqing");',
      'osim_buff("wsa_empyrean.4.1@Keqing", "team");',
      'osim_buff("wsa_empyrean.2.0@Xingqiu");',
      'osim_buff("wsa_empyrean.4.0@Xingqiu");',
      'osim_buff("wsa_empyrean.4.1@Xingqiu", "team");',
    ])
    expect(cfg.lineSources[lines.indexOf('osim_buff("wsa_empyrean.4.1@Keqing", "team");') + 1]).toBe(
      'Beta set: Empyrean Sojourn 4pc · Keqing',
    )
    const content = JSON.parse(cfg.customContent!) as { buffs: Record<string, unknown>[] }
    expect(content.buffs.map((b) => b['id'])).toEqual([
      'wsa_empyrean.2.0@Keqing',
      'wsa_empyrean.4.0@Keqing',
      'wsa_empyrean.4.1@Keqing',
      'wsa_empyrean.2.0@Xingqiu',
      'wsa_empyrean.4.0@Xingqiu',
      'wsa_empyrean.4.1@Xingqiu',
    ])
    const { name: _n, ...contract } = content.buffs[2]!
    expect(contract).toEqual({
      id: 'wsa_empyrean.4.1@Keqing',
      scope: 'team',
      appliesTo: { region: 'liyue' },
      effects: [{ stat: 'dmg_', value: 30 }],
      timing: {
        kind: 'triggered',
        trigger: { event: 'skill', by: { character: 'Keqing' }, alsoOn: ['burst'] },
        durationS: 7,
        cooldownS: 0,
        maxStacks: 1,
        refresh: 'reset',
        refreshOn: { event: 'damage', by: { character: 'Keqing' }, move: 'skill' },
      },
      requires: { region: 'liyue', atLeast: 2 },
      stackKey: 'wsa_empyrean.4.1',
    })
    expect(content.buffs[5]).toMatchObject({
      stackKey: 'wsa_empyrean.4.1',
      timing: { trigger: { by: { character: 'Xingqiu' } } },
    })
    expect(content.buffs[0]).not.toHaveProperty('stackKey')
    expect(content.buffs[0]).not.toHaveProperty('requires')
  })
})

describe.skipIf(!engineReady)('engine ≥ 0.5.0: Empyrean Sojourn in the simulation', () => {
  type R = { statistics: { dps: { mean: number } } }
  /** the set without the Contract group (2-piece + 4-piece #1 only) */
  const withoutContract = () => {
    const s = empyreanSojourn()
    return empyreanSojourn({ bonuses: { 2: s.bonuses[2], 4: [s.bonuses[4][0]!] } })
  }
  const dps = async (t: Team, set = empyreanSojourn(), rotation = ROTATION): Promise<number> => {
    const cfg = buildTeamConfig({
      team: t,
      version: version(rotation),
      inventory: inv,
      workshop: [set],
      engineHasOsim: true,
      engineOsim: engineOsim ?? null,
    })
    expect(cfg.unsupported).toEqual([])
    expect(await nodeValidate(cfg.text, cfg.customContent ?? '')).toBeUndefined()
    return ((await nodeRun(cfg.text, 6, '41', cfg.customContent ?? '')) as R).statistics.dps.mean
  }

  it('two Liyue members (Keqing, Xingqiu): the Contract group adds damage', async () => {
    const t = team({ setOverrides: wears('Keqing') })
    expect(await dps(t)).toBeGreaterThan(await dps(t, withoutContract()))
  })

  it('one Liyue member (Keqing + Bennett): the team condition is not met, the group does nothing', async () => {
    const rotation = ROTATION.replaceAll('xingqiu', 'bennett')
    const t = team({ members: ['Keqing', 'Bennett'], setOverrides: wears('Keqing') })
    expect(await dps(t, empyreanSojourn(), rotation)).toBeCloseTo(await dps(t, withoutContract(), rotation), 6)
  })

  it('two wearers: "does not stack" gives less than stacking groups', async () => {
    const t = team({ setOverrides: wears('Keqing', 'Xingqiu') })
    const s = empyreanSojourn()
    const stacking = empyreanSojourn({
      bonuses: { 2: s.bonuses[2], 4: [s.bonuses[4][0]!, { ...s.bonuses[4][1]!, noStack: false }] },
    })
    expect(await dps(t, stacking)).toBeGreaterThan(await dps(t))
  })
})
