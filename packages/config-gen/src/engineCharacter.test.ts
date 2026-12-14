// Team members simulated by a built-in engine character Genshin Optimizer lacks (Workshop characters with
// `engineCharacter`, GI 7.4 beta Pingmo): config lines with the engine key (no custom slot, no extension), script
// `pingmo char` lines, duplicates, fingerprints, team conditions — and, when apps/web/public/engine has Pingmo, the
// real engine.
import fs from 'node:fs'
import path from 'node:path'
import { type CustomCharacter, defaultScriptOptions, type MemberKey, type ScriptVersion, type Team } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { newCustomCharacter } from '@osim/workshop'
import { empyreanSojourn, pingmoCharacter } from '@osim/workshop/testing'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  buildTeamConfig,
  customSlots,
  defaultRotation,
  memberGcsimKeys,
  scriptConstellations,
  scriptSetupOf,
  staleReasons,
  teamFingerprint,
  withoutScriptSetup,
} from './index'

const engineDir = path.resolve(process.cwd(), 'apps/web/public/engine')
/** the engine build here has Pingmo (talents.json is built with main.wasm) */
const engineHasPingmo =
  fs.existsSync(path.join(engineDir, 'main.wasm')) &&
  fs.existsSync(path.join(engineDir, 'talents.json')) &&
  fs.readFileSync(path.join(engineDir, 'talents.json'), 'utf8').includes('"pingmo"')

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const MEMBERS: MemberKey[] = ['Keqing', PINGMO, 'Xingqiu', 'Bennett']
const ROTATION = defaultRotation(['keqing', 'pingmo', 'xingqiu', 'bennett'])

function team(members: MemberKey[] = MEMBERS, patch: Partial<Team> = {}): Team {
  return {
    id: 'team_p',
    name: 'Pingmo test',
    members,
    loadouts: Object.fromEntries(members.filter((m) => !m.startsWith('custom:')).map((m) => [m, { kind: 'equipped' }])),
    scriptId: 'script_p',
    workshop: { buffIds: [], customCharacterIds: [] },
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  }
}
const version = (rotation = ROTATION, extraOptions = ''): ScriptVersion => ({
  n: 1,
  rotation,
  options: { ...defaultScriptOptions, iterations: 5, ...(extraOptions ? { extraOptions } : {}) },
  createdAt: 0,
})

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

describe('buildTeamConfig with Pingmo (engine character)', () => {
  it('Keqing + Pingmo + Xingqiu + Bennett: `pingmo char` lines, no osimcustom, no content, no extension needed', () => {
    for (const engineHasOsim of [true, false]) {
      const cfg = buildTeamConfig({
        team: team(),
        version: version(),
        inventory: inv,
        workshop: [pingmoCharacter()],
        engineHasOsim,
      })
      expect(cfg.unsupported).toEqual([])
      expect(cfg.gcsimKeys).toEqual({ Keqing: 'keqing', [PINGMO]: 'pingmo', Xingqiu: 'xingqiu', Bennett: 'bennett' })
      expect(cfg.text).not.toContain('osimcustom')
      expect(cfg.customContent).toBeNull()
      const lines = cfg.text.split('\n')
      const charLine = lines.indexOf('pingmo char lvl=90/90 cons=0 talent=9,9,9;')
      expect(charLine).toBeGreaterThan(0)
      expect(lines).toContain('pingmo add weapon="favoniuslance" refine=3 lvl=90/90;')
      expect(lines).toContain('pingmo add stats hp=4780 atk=311 atk%=0.466 hydro%=0.466 cr=0.311;')
      expect(cfg.lineSources[charLine + 1]).toBe("Pingmo · Workshop character (engine's pingmo)")
    }
  })

  it('takes no custom slot: a generic Workshop character next to Pingmo is osimcustom1', () => {
    const generic: CustomCharacter = {
      ...newCustomCharacter('Keqing', 'Beta A'),
      id: 'wsc_a',
      version: 1,
      createdAt: 1,
      updatedAt: 1,
      status: 'active',
    }
    const members: MemberKey[] = [PINGMO, 'custom:wsc_a', 'Bennett']
    const workshop = [pingmoCharacter(), generic]
    expect(customSlots(members, workshop)).toEqual({ wsc_a: 1 })
    expect(memberGcsimKeys(members, inv, workshop)).toEqual({
      [PINGMO]: 'pingmo',
      'custom:wsc_a': 'osimcustom1',
      Bennett: 'bennett',
    })
    const cfg = buildTeamConfig({
      team: team(members),
      version: version(''),
      inventory: inv,
      workshop,
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([])
    expect(cfg.gcsimKeys[PINGMO]).toBe('pingmo')
    expect(cfg.gcsimKeys['custom:wsc_a']).toBe('osimcustom1')
    const content = JSON.parse(cfg.customContent ?? 'null') as { characters: { id: string; slot: number }[] }
    expect(content.characters.map((c) => [c.id, c.slot])).toEqual([['wsc_a', 1]])
  })

  it('two members bound to the same engine character → unsupported', () => {
    const twin = pingmoCharacter({ id: 'wsc_pingmo2', name: 'Pingmo (C6)' })
    const members: MemberKey[] = ['Keqing', PINGMO, 'custom:wsc_pingmo2']
    const cfg = buildTeamConfig({
      team: team(members),
      version: version(''),
      inventory: inv,
      workshop: [pingmoCharacter(), twin],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([
      {
        member: 'custom:wsc_pingmo2',
        reason:
          "Pingmo (C6) and Pingmo are both simulated by the engine's Pingmo; a team can have Pingmo only once. Remove one of them from the team.",
      },
    ])
    expect(cfg.text.match(/^pingmo char /gm)).toHaveLength(1)
  })

  it("custom stats: one Workshop line; a script's own add stats line stays and adds up; none: no Workshop line", () => {
    const withStats = (stats: 'custom' | 'none') => {
      const p = pingmoCharacter()
      return pingmoCharacter({
        simulation: {
          ...p.simulation,
          setup: { ...p.simulation.setup, stats, customStats: { hp: 4780, atk: 311, 'atk%': 0.466, cr: 0.5, cd: 1 } },
        },
      })
    }
    const scriptLine = 'pingmo add stats er=0.2 cr=0.1;'
    const rotation = `${scriptLine}\n${ROTATION}`
    const cfg = buildTeamConfig({
      team: team(),
      version: version(rotation),
      inventory: inv,
      workshop: [withStats('custom')],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([])
    const lines = cfg.text.split('\n')
    const workshopLine = 'pingmo add stats hp=4780 atk=311 atk%=0.466 cr=0.5 cd=1;'
    expect(lines.filter((l) => l.startsWith('pingmo add stats'))).toEqual([workshopLine, scriptLine])
    expect(cfg.lineSources[lines.indexOf(workshopLine) + 1]).toBe("Pingmo · Workshop character (engine's pingmo)")
    const none = buildTeamConfig({
      team: team(),
      version: version(rotation),
      inventory: inv,
      workshop: [withStats('none')],
      engineHasOsim: true,
    })
    expect(none.text.split('\n').filter((l) => l.startsWith('pingmo add stats'))).toEqual([scriptLine])
  })

  it('off / invalid items are unsupported like other Workshop characters', () => {
    const off = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [pingmoCharacter({ status: 'off' })],
      engineHasOsim: true,
    })
    expect(off.unsupported).toEqual([{ member: PINGMO, reason: 'Pingmo is switched off in the Workshop' }])
    const bad = pingmoCharacter({ base: { element: 'pyro', weapon: 'polearm', rarity: 5 } })
    const invalid = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [bad],
      engineHasOsim: true,
    })
    expect(invalid.unsupported).toEqual([{ member: PINGMO, reason: 'Pingmo has errors in the Workshop' }])
  })
})

describe('the script writes Pingmo', () => {
  const scripted = `pingmo char lvl=90/90 cons=2 talent=9,9,9;
pingmo add weapon="staffofhoma" refine=1 lvl=90/90;
pingmo add set="emblemofseveredfate" count=4;
pingmo add stats hp=4780 atk=311 atk%=0.466 hydro%=0.466 cr=0.311;
${ROTATION}`

  it('`pingmo char` in the rotation is the Pingmo member: build from the script, no generated lines', () => {
    const t = team()
    const workshop = [pingmoCharacter()]
    const info = scriptSetupOf(t, scripted, undefined, workshop)
    expect(info.members).toEqual([PINGMO])
    expect(info.keys).toEqual({ [PINGMO]: 'pingmo' })
    expect(info.extra).toEqual([])
    expect(scriptConstellations(t, scripted, undefined, workshop)).toEqual({ [PINGMO]: 2 })
    const cfg = buildTeamConfig({ team: t, version: version(scripted), inventory: inv, workshop, engineHasOsim: true })
    expect(cfg.unsupported).toEqual([])
    expect(cfg.gcsimKeys[PINGMO]).toBe('pingmo')
    expect(cfg.text).toContain('# Pingmo · build from the script (inventory not used)')
    expect(cfg.text).not.toContain('favoniuslance')
    expect(cfg.text.match(/^pingmo char /gm)).toHaveLength(1)
    // "Use inventory builds instead" removes the script's Pingmo lines
    expect(withoutScriptSetup(t, scripted, { builds: true }, workshop)).toBe(ROTATION)
  })

  it('a script `pingmo char` without Pingmo in the team is unsupported, with the engine name', () => {
    const t = team(['Keqing', 'Xingqiu', 'Bennett'])
    const cfg = buildTeamConfig({
      team: t,
      version: version(scripted),
      inventory: inv,
      workshop: [pingmoCharacter()],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([
      {
        member: 'pingmo',
        reason:
          'The script adds Pingmo, who is not in this team. Add Pingmo to the team (Workshop › New › Beta character from the engine) or remove the script\'s "pingmo char" line.',
      },
    ])
  })
})

describe('fingerprint', () => {
  it('includes the Workshop item version (stale after an edit)', () => {
    const args = { team: team(), version: version(), inventory: inv, engineVersion: 'e1' }
    const fp = teamFingerprint({ ...args, workshop: [pingmoCharacter()] })
    expect(fp.characters[PINGMO]).toBe('custom')
    expect(fp.workshop['wsc_pingmo']).toBe(1)
    const edited = teamFingerprint({ ...args, workshop: [pingmoCharacter({ version: 2 })] })
    expect(edited.workshop['wsc_pingmo']).toBe(2)
    expect(staleReasons({ fingerprint: fp, scriptVersion: 1 }, edited).length).toBeGreaterThan(0)
    expect(staleReasons({ fingerprint: fp, scriptVersion: 1 }, fp)).toEqual([])
  })
})

describe('team conditions: Pingmo counts as Liyue (Empyrean Sojourn "Contract", requires 2 Liyue)', () => {
  const wears = { Keqing: { kind: '4pc' as const, set: { kind: 'beta' as const, setId: 'wsa_empyrean' } } }
  it('lines and content JSON for Keqing + Pingmo', () => {
    const cfg = buildTeamConfig({
      team: team(['Keqing', PINGMO, 'Bennett'], { setOverrides: wears }),
      version: version(''),
      inventory: inv,
      workshop: [empyreanSojourn(), pingmoCharacter()],
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(cfg.unsupported).toEqual([])
    const content = JSON.parse(cfg.customContent ?? 'null') as {
      buffs: { id: string; requires?: unknown }[]
      characters?: unknown
    }
    expect(content.characters).toBeUndefined()
    expect(content.buffs.find((b) => b.id === 'wsa_empyrean.4.1@Keqing')).toMatchObject({
      appliesTo: { region: 'liyue' },
      requires: { region: 'liyue', atLeast: 2 },
    })
  })

  it('Pingmo wears the set: "wearer" becomes the engine key in the content JSON', () => {
    const cfg = buildTeamConfig({
      team: team(['Keqing', PINGMO, 'Bennett'], { setOverrides: { [PINGMO]: wears.Keqing } }),
      version: version(''),
      inventory: inv,
      workshop: [empyreanSojourn(), pingmoCharacter()],
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(cfg.unsupported).toEqual([])
    expect(cfg.text).toContain(`osim_buff("wsa_empyrean.4.1@${PINGMO}", "team");`)
    const content = JSON.parse(cfg.customContent ?? 'null') as { buffs: Record<string, unknown>[] }
    expect(content.buffs.find((b) => b['id'] === `wsa_empyrean.2.0@${PINGMO}`)).toMatchObject({
      appliesTo: { character: 'pingmo' },
    })
    expect(content.buffs.find((b) => b['id'] === `wsa_empyrean.4.1@${PINGMO}`)).toMatchObject({
      timing: { trigger: { by: { character: 'pingmo' } }, refreshOn: { by: { character: 'pingmo' } } },
    })
  })
})

describe.skipIf(!engineHasPingmo)('real engine (WASM) with Pingmo', () => {
  type Result = {
    character_details?: { name?: string }[]
    statistics: { dps: { mean: number }; character_dps?: { mean?: number }[] }
  }

  it('a team with Pingmo validates and runs; Pingmo deals damage', async () => {
    const cfg = buildTeamConfig({
      team: team(),
      version: version(ROTATION, 'duration=30'),
      inventory: inv,
      workshop: [pingmoCharacter()],
      engineHasOsim: true,
      engineOsim: '0.5.0',
    })
    expect(cfg.unsupported).toEqual([])
    expect(await nodeValidate(cfg.text, cfg.customContent ?? '')).toBeUndefined()
    const r = (await nodeRun(cfg.text, 4, '7', cfg.customContent ?? '')) as Result
    const names = (r.character_details ?? []).map((c) => c.name)
    const i = names.indexOf('pingmo')
    expect(i).toBeGreaterThanOrEqual(0)
    expect(r.statistics.character_dps?.[i]?.mean ?? 0).toBeGreaterThan(0)
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
  }, 120_000)

  it('Empyrean Sojourn on Keqing: the Contract group adds damage when Pingmo is the second Liyue member', async () => {
    const rotation = `active keqing;
while 1 {
  keqing skill;
  keqing attack:4;
  keqing charge;
  pingmo skill;
  bennett skill;
  keqing skill;
  keqing burst;
}`
    const dps = async (set = empyreanSojourn()) => {
      const cfg = buildTeamConfig({
        team: team(['Keqing', PINGMO, 'Bennett'], {
          setOverrides: { Keqing: { kind: '4pc', set: { kind: 'beta', setId: 'wsa_empyrean' } } },
        }),
        version: version(rotation, 'duration=30'),
        inventory: inv,
        workshop: [set, pingmoCharacter()],
        engineHasOsim: true,
        engineOsim: '0.5.0',
      })
      expect(cfg.unsupported).toEqual([])
      return ((await nodeRun(cfg.text, 4, '41', cfg.customContent ?? '')) as Result).statistics.dps.mean
    }
    const s = empyreanSojourn()
    const withoutContract = empyreanSojourn({ bonuses: { 2: s.bonuses[2], 4: s.bonuses[4].slice(0, 1) } })
    expect(await dps()).toBeGreaterThan(await dps(withoutContract))
  }, 120_000)
})
