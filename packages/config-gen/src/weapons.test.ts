// Weapon overrides and beta weapons in the generated config (Team.weaponOverrides, CustomWeapon), checked against the
// real engine build (apps/web/public/engine, extension ≥ 0.4.0) where it matters.
import type { CharacterKey, WeaponKey } from '@genshin-optimizer/gi/consts'
import {
  BETA_WEAPONS_MIN_OSIM,
  type CustomWeapon,
  defaultScriptOptions,
  osimVersionAtLeast,
  type ScriptVersion,
  type Team,
  type WeaponPassiveEffect,
} from '@osim/core'
import { type CharacterEquipment, type Inventory, weaponName, weaponType } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { newCustomCharacter, newWeapon } from '@osim/workshop'
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildTeamConfig, engineMissingWeapons, staleReasons, teamFingerprint } from './index'

const ROTATION = `active keqing;
while 1 {
  keqing skill;
  keqing attack:4;
  keqing charge;
  bennett skill;
}`
const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const group = (patch: Partial<WeaponPassiveEffect> = {}): WeaponPassiveEffect => ({
  text: '',
  scope: 'character',
  appliesTo: 'wearer',
  effects: [{ stat: 'atk_', values: [20, 25, 30, 35, 40] }],
  timing: { kind: 'permanent' },
  ...patch,
})
/** template weapon: 608 ATK, CRIT Rate 33.1%, ATK +20…40% permanent, DMG +16…32% after the wielder's skill (2 stacks) */
const beta = (patch: Partial<CustomWeapon> = {}): CustomWeapon => ({
  ...newWeapon(),
  id: 'wsw_beta',
  ...meta,
  ...patch,
})

function team(patch: Partial<Team> = {}): Team {
  const members: Team['members'] = ['Keqing', 'Bennett']
  return {
    id: 'team_w',
    name: 'Keqing test',
    members,
    loadouts: Object.fromEntries(members.map((m) => [m, { kind: 'equipped' }])),
    scriptId: 'script_w',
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
  options: { ...defaultScriptOptions, iterations: 5, extraOptions: 'duration=20' },
  createdAt: 0,
})
const keqingOv = (refinement: 1 | 2 | 3 | 4 | 5 = 5): NonNullable<Team['weaponOverrides']> => ({
  Keqing: { weaponId: 'wsw_beta', refinement },
})

const engineDir = path.resolve(process.cwd(), 'apps/web/public/engine')
const engineOsim = (
  JSON.parse(
    fs.existsSync(path.join(engineDir, 'version.json'))
      ? fs.readFileSync(path.join(engineDir, 'version.json'), 'utf8')
      : '{}',
  ) as { osim?: string | null }
).osim
const engineReady =
  fs.existsSync(path.join(engineDir, 'main.wasm')) && osimVersionAtLeast(engineOsim, BETA_WEAPONS_MIN_OSIM)

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

const keqingLines = (text: string) => text.split('\n').filter((l) => l.startsWith('keqing '))

describe('weapon overrides in the config', () => {
  it('the equipped weapon line is replaced; artifacts stay; osim_buff per passive group with sources; registered weapon + buffs', async () => {
    const plain = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(keqingLines(plain.text)).toContain('keqing add weapon="beyondthechrysalis" refine=5 lvl=90/90;')
    const w = beta()
    const cfg = buildTeamConfig({
      team: team({ weaponOverrides: keqingOv() }),
      version: version(),
      inventory: inv,
      workshop: [w],
      engineHasOsim: true,
      engineOsim: '0.4.0',
    })
    expect(cfg.unsupported).toEqual([])
    const lines = cfg.text.split('\n')
    expect(keqingLines(cfg.text).filter((l) => l.includes('add weapon='))).toEqual([
      'keqing add weapon="osimweaponsword" refine=5 lvl=90/90;',
    ])
    expect(lines).toContain('# Keqing · beta weapon: Beta · new sword R5 (Lv 90 base ATK 608, CRIT Rate 33.1%)')
    // set, main stats and substats lines are unchanged; Bennett keeps his weapon
    for (const l of plain.text.split('\n').filter((x) => /^keqing add (set|stats)/.test(x) || x.startsWith('bennett ')))
      expect(lines).toContain(l)
    const weaponLine = lines.indexOf('keqing add weapon="osimweaponsword" refine=5 lvl=90/90;')
    expect(cfg.lineSources[weaponLine + 1]).toBe('Keqing · weapon override')
    const p0 = lines.indexOf('osim_buff("wsw_beta.r5.0@Keqing");')
    const p1 = lines.indexOf('osim_buff("wsw_beta.r5.1@Keqing");')
    expect(p0).toBeGreaterThan(0)
    expect(p1).toBe(p0 + 1)
    expect(p0 + 1).toBeGreaterThanOrEqual(cfg.regions.experiment.from)
    expect(p1 + 1).toBeLessThanOrEqual(cfg.regions.experiment.to)
    expect(cfg.lineSources[p0 + 1]).toBe('Beta weapon: Beta · new sword R5 · Keqing')
    const content = JSON.parse(cfg.customContent!) as {
      weapons: unknown[]
      buffs: { id: string; effects: unknown[] }[]
    }
    expect(content.weapons).toEqual([
      {
        character: 'keqing',
        id: 'wsw_beta',
        name: 'Beta · new sword',
        weaponType: 'sword',
        baseAtk: 608,
        substat: { key: 'critRate_', value: 33.1 },
      },
    ])
    expect(content.buffs.map((b) => b.id)).toEqual(['wsw_beta.r5.0@Keqing', 'wsw_beta.r5.1@Keqing'])
    expect(content.buffs[0]!.effects).toEqual([{ stat: 'atk_', value: 40 }])
    if (!engineReady) return
    expect(await nodeValidate(cfg.text, cfg.customContent!)).toBeUndefined()
    const r = (await nodeRun(cfg.text, 2, '7', cfg.customContent!)) as {
      statistics: { dps: { mean: number } }
      character_details: { name: string; weapon: { name: string } }[]
    }
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
    expect(r.character_details[0]!.weapon.name).toBe('osimweaponsword')
  })

  it('a Workshop character: its own weapon line is replaced', () => {
    const hero = { ...newCustomCharacter(), id: 'wsc_hero', ...meta, status: 'active' as const }
    const cfg = buildTeamConfig({
      team: team({
        members: ['custom:wsc_hero', 'Bennett'],
        weaponOverrides: { 'custom:wsc_hero': { weaponId: 'wsw_beta', refinement: 2 } },
      }),
      version: version('active osimcustom1;\nosimcustom1 attack;'),
      inventory: inv,
      workshop: [hero, beta()],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([])
    const custom = cfg.text.split('\n').filter((l) => l.startsWith('osimcustom1 add weapon='))
    expect(custom).toEqual(['osimcustom1 add weapon="osimweaponsword" refine=2 lvl=90/90;'])
    const content = JSON.parse(cfg.customContent!) as {
      weapons: { character: string }[]
      buffs: { id: string; appliesTo: unknown }[]
    }
    expect(content.weapons[0]!.character).toBe('osimcustom1')
    expect(content.buffs[0]).toMatchObject({
      id: 'wsw_beta.r2.0@custom:wsc_hero',
      appliesTo: { character: 'wsc_hero' },
    })
  })

  it('a member whose build comes from the script, or a script `add weapon`, is unsupported (no silent double weapons)', () => {
    const built = `keqing char lvl=90/90 cons=0 talent=9,9,9;
keqing add weapon="mistsplitterreforged" refine=1 lvl=90/90;
${ROTATION}`
    const a = buildTeamConfig({
      team: team({ weaponOverrides: keqingOv() }),
      version: version(built),
      inventory: inv,
      workshop: [beta()],
      engineHasOsim: true,
    })
    expect(a.unsupported).toHaveLength(1)
    expect(a.unsupported[0]!.reason).toMatch(/script writes Keqing's build, weapon line included/)
    expect(a.customContent).toBeNull()
    const added = `keqing add weapon="mistsplitterreforged" refine=1 lvl=90/90;\n${ROTATION}`
    const b = buildTeamConfig({
      team: team({ weaponOverrides: keqingOv() }),
      version: version(added),
      inventory: inv,
      workshop: [beta()],
      engineHasOsim: true,
    })
    expect(b.unsupported.map((u) => u.reason).join(' ')).toMatch(/the script gives Keqing a weapon/)
  })

  it('a deleted, switched-off, invalid or wrong-type beta weapon, or an engine before 0.4.0, makes the member unsupported', () => {
    const run = (
      items: CustomWeapon[],
      extra: {
        engineHasOsim?: boolean
        engineOsim?: string | null
        members?: Team['members']
        ov?: NonNullable<Team['weaponOverrides']>
      } = {},
    ) =>
      buildTeamConfig({
        team: team({ weaponOverrides: extra.ov ?? keqingOv(), ...(extra.members ? { members: extra.members } : {}) }),
        version: version(),
        inventory: inv,
        workshop: items,
        engineHasOsim: extra.engineHasOsim ?? true,
        ...(extra.engineOsim !== undefined ? { engineOsim: extra.engineOsim } : {}),
      }).unsupported.map((u) => u.reason)
    expect(run([])[0]).toMatch(/no longer exists/)
    expect(run([beta({ status: 'off' })])[0]).toMatch(/switched off/)
    expect(run([beta({ baseAtk: 0 })])[0]).toMatch(/has errors/)
    expect(run([beta({ weaponType: 'bow', goWeaponKey: undefined } as never)])[0]).toMatch(
      /is a Bow, but this character uses a Sword/,
    )
    expect(run([beta()], { engineOsim: '0.3.0' })[0]).toMatch(/0\.4\.0 or newer \(this engine: 0\.3\.0\)/)
    expect(run([beta()], { engineHasOsim: false })[0]).toMatch(/no extension/)
    expect(run([beta()], { engineOsim: '0.4.0' })).toEqual([])
  })
})

describe('beta weapons standing in for GO weapons the engine lacks (goWeaponKey)', () => {
  const missing = engineMissingWeapons()[0] as WeaponKey | undefined
  /** Keqing "holds" a GO weapon the engine does not have, at Lv 80 R3. */
  function withMissing(base: Inventory, key: WeaponKey): Inventory {
    const swap = (eq: CharacterEquipment | undefined) => {
      if (!eq || eq.character.key !== 'Keqing' || !eq.weapon) return eq
      return { ...eq, weapon: { ...eq.weapon, key, level: 80, ascension: 6, refinement: 3 } } as CharacterEquipment
    }
    const wrapped = Object.create(base) as Inventory
    wrapped.equipmentWith = (k: CharacterKey, ov) => swap(base.equipmentWith(k, ov))
    return wrapped
  }

  it.skipIf(!missing)(
    'an active stand-in runs at the equipped refinement with Lv 90 values; without one the member is unsupported',
    () => {
      const key = missing!
      const type = weaponType(key)
      const inv2 = withMissing(inv, key)
      const none = buildTeamConfig({
        team: team(),
        version: version(),
        inventory: inv2,
        workshop: [],
        engineHasOsim: true,
      })
      expect(none.unsupported[0]?.reason).toMatch(/not in the simulation engine/)
      const s = beta({ weaponType: type, goWeaponKey: key, status: 'active' })
      const cfg = buildTeamConfig({
        team: team(),
        version: version(),
        inventory: inv2,
        workshop: [s],
        engineHasOsim: true,
      })
      expect(cfg.unsupported).toEqual([])
      expect(cfg.text).toContain(`keqing add weapon="osimweapon${type}" refine=3 lvl=90/90;`)
      expect(cfg.text).toContain(`· stands in for ${weaponName(key)} (Lv 90 values; equipped Lv 80)`)
      expect(cfg.text).toContain('osim_buff("wsw_beta.r3.0@Keqing");')
      expect(Object.values(cfg.lineSources)).toContain(
        `Beta weapon: Beta · new sword R3 (for ${weaponName(key)}) · Keqing`,
      )
      // a draft stand-in is not used (global, only while active); an engine before 0.4.0 cannot run it
      expect(
        buildTeamConfig({
          team: team(),
          version: version(),
          inventory: inv2,
          workshop: [{ ...s, status: 'draft' }],
          engineHasOsim: true,
        }).unsupported,
      ).toHaveLength(1)
      const old = buildTeamConfig({
        team: team(),
        version: version(),
        inventory: inv2,
        workshop: [s],
        engineHasOsim: true,
        engineOsim: '0.3.0',
      })
      expect(old.unsupported[0]?.reason).toMatch(/stands in for it, but beta weapons need/)
      // fingerprint: the stand-in's version counts
      expect(
        teamFingerprint({ team: team(), version: version(), inventory: inv2, workshop: [s], engineVersion: 'e' })
          .workshop[s.id],
      ).toBe(1)
    },
  )

  it('weapons the engine has are never replaced', () => {
    const cfg = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [beta({ goWeaponKey: 'BeyondTheChrysalis' as WeaponKey, status: 'active' })],
      engineHasOsim: true,
    })
    expect(cfg.text).toContain('keqing add weapon="beyondthechrysalis" refine=5 lvl=90/90;')
    expect(cfg.customContent).toBeNull()
  })
})

describe('fingerprint', () => {
  it('overrides and their beta weapons make runs out of date', () => {
    const w = beta()
    const fp = (t: Team, items = [w]) =>
      teamFingerprint({ team: t, version: version(), inventory: inv, workshop: items, engineVersion: 'e' })
    const base = fp(team())
    expect(base.weaponOverrides).toBeUndefined()
    const withOv = team({ weaponOverrides: keqingOv(5) })
    const a = fp(withOv)
    expect(a.workshop[w.id]).toBe(1)
    expect(staleReasons({ fingerprint: base, scriptVersion: 1 }, a).map((r) => r.text)).toEqual([
      'Keqing got a beta weapon',
      'A Workshop item was added',
    ])
    const b = fp(team({ weaponOverrides: keqingOv(1) }))
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, b).map((r) => r.text)).toEqual([
      "Keqing's beta weapon changed",
    ])
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, base).map((r) => r.text)).toContain(
      "Keqing's beta weapon was removed",
    )
    // a new version of the beta weapon
    const c = fp(withOv, [{ ...w, version: 2 }])
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, c).map((r) => r.text)).toEqual([
      'A Workshop item changed',
    ])
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, fp(withOv))).toEqual([])
  })
})

describe.skipIf(!engineReady)('engine: a beta weapon is the same as the weapon / the stat', () => {
  const solo = () => team({ members: ['Keqing'], loadouts: { Keqing: { kind: 'equipped' } } })
  const rotation = `active keqing;
while 1 {
  keqing skill;
  keqing attack:4;
  keqing charge;
}`
  type R = { statistics: { dps: { mean: number } } }
  /** Dull Blade (1★, no passive, no secondary stat) at 90/90: the engine's catalog value, exactly (engine/OSIM-CHANGES.md 0.4.0) */
  const DULL_BLADE_90 = 217.45777000000004

  it("a beta sword with Dull Blade's base ATK and CRIT Rate 25% deals exactly the damage of Dull Blade + `add stats cr=0.25`", async () => {
    const w = beta({ baseAtk: DULL_BLADE_90, substat: { key: 'critRate_', value: 25 }, passive: [] })
    const withBeta = buildTeamConfig({
      team: { ...solo(), weaponOverrides: keqingOv(1) },
      version: version(rotation),
      inventory: inv,
      workshop: [w],
      engineHasOsim: true,
    })
    expect(withBeta.unsupported).toEqual([])
    const plain = buildTeamConfig({
      team: solo(),
      version: version(rotation),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    // the reference: Dull Blade 90/90, and the substat as an add stats line right after Keqing's other stats lines
    const ref = plain.text
      .replace(
        'keqing add weapon="beyondthechrysalis" refine=5 lvl=90/90;',
        'keqing add weapon="dullblade" refine=1 lvl=90/90;',
      )
      .replace(/(keqing add stats [^\n]*# substats)/, '$1\nkeqing add stats cr=0.25;')
    expect(ref).toContain('dullblade')
    expect(ref).toContain('keqing add stats cr=0.25;')
    const a = (await nodeRun(withBeta.text, 20, '21', withBeta.customContent!)) as R
    const b = (await nodeRun(ref, 20, '21')) as R
    expect(a.statistics.dps.mean).toBe(b.statistics.dps.mean)
    // and it is not just any number: Keqing's real weapon gives more
    const c = (await nodeRun(plain.text, 20, '21')) as R
    expect(c.statistics.dps.mean).toBeGreaterThan(a.statistics.dps.mean)
  })

  it('a passive ATK +20% at R1 equals `add stats atk%=0.2`', async () => {
    const w = beta({ substat: null, passive: [group()] })
    const withPassive = buildTeamConfig({
      team: { ...solo(), weaponOverrides: keqingOv(1) },
      version: version(rotation),
      inventory: inv,
      workshop: [w],
      engineHasOsim: true,
    })
    expect(withPassive.text).toContain('osim_buff("wsw_beta.r1.0@Keqing");')
    const bare = buildTeamConfig({
      team: { ...solo(), weaponOverrides: keqingOv(1) },
      version: version(rotation),
      inventory: inv,
      workshop: [{ ...w, passive: [] }],
      engineHasOsim: true,
    })
    const withStat = bare.text.replace(
      '# Experiment · from Workshop',
      'keqing add stats atk%=0.2;\n# Experiment · from Workshop',
    )
    expect(withStat).not.toBe(bare.text)
    const a = (await nodeRun(withPassive.text, 8, '31', withPassive.customContent!)) as R
    const b = (await nodeRun(withStat, 8, '31', bare.customContent!)) as R
    const none = (await nodeRun(bare.text, 8, '31', bare.customContent!)) as R
    expect(a.statistics.dps.mean).toBeGreaterThan(none.statistics.dps.mean * 1.05)
    expect(a.statistics.dps.mean).toBeCloseTo(b.statistics.dps.mean, 6)
    // R5 is stronger than R1
    const r5 = buildTeamConfig({
      team: { ...solo(), weaponOverrides: keqingOv(5) },
      version: version(rotation),
      inventory: inv,
      workshop: [w],
      engineHasOsim: true,
    })
    const d = (await nodeRun(r5.text, 8, '31', r5.customContent!)) as R
    expect(d.statistics.dps.mean).toBeGreaterThan(a.statistics.dps.mean)
  })
})
