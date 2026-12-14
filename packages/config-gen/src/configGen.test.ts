import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import {
  type CustomBuff,
  type CustomCharacter,
  type CustomEnemy,
  defaultScriptOptions,
  type Run,
  type ScriptVersion,
  type Team,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { parseEngineError } from '@osim/sim-runtime/errors'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { newBuff, newCustomCharacter, newEnemy } from '@osim/workshop'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  buildTeamConfig,
  commentOutDecorativeLines,
  decorativeLineHints,
  defaultRotation,
  effectiveScriptOptions,
  formatStatValue,
  scriptSetupOf,
  staleReasons,
  staleSummary,
  teamFingerprint,
  withoutScriptSetup,
} from './index'

const MEMBERS: CharacterKey[] = ['RaidenShogun', 'Xingqiu', 'Xiangling', 'Bennett']
const ROTATION = `active raidenshogun;
while 1 {
  raidenshogun skill;
  xingqiu skill, burst, attack;
  bennett skill, burst;
  xiangling burst, skill;
  bennett skill;
  raidenshogun burst;
  raidenshogun attack:4, charge, attack:4, charge, attack:3, charge;
}`

function team(members: Team['members'] = MEMBERS): Team {
  return {
    id: 'team_t',
    name: 'Raiden National',
    members,
    loadouts: Object.fromEntries(members.map((m) => [m, { kind: 'equipped' }])),
    scriptId: 'script_t',
    workshop: { buffIds: [], customCharacterIds: [] },
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  }
}
const version = (rotation = ROTATION, iterations = 1000): ScriptVersion => ({
  n: 3,
  rotation,
  options: { ...defaultScriptOptions, iterations },
  createdAt: 0,
})

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

describe('buildTeamConfig', () => {
  it('writes setup / experiment / options / rotation with regions and sources', () => {
    const cfg = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: [], engineHasOsim: true })
    const lines = cfg.text.split('\n')
    expect(cfg.unsupported).toEqual([])
    expect(cfg.gcsimKeys).toEqual({
      RaidenShogun: 'raidenshogun',
      Xingqiu: 'xingqiu',
      Xiangling: 'xiangling',
      Bennett: 'bennett',
    })
    expect(lines[cfg.regions.setup.from - 1]).toBe('# Setup · generated from inventory')
    expect(lines[cfg.regions.experiment.from - 1]).toBe('# Experiment · from Workshop')
    expect(lines[cfg.regions.options.from - 1]).toMatch(/^options iteration=1000 swap_delay=12;$/)
    expect(lines[cfg.regions.rotation.from - 1]).toBe('# Rotation')
    expect(lines[cfg.regions.rotation.to - 1]).toBe('}')
    expect(cfg.regions.setup.to).toBeLessThan(cfg.regions.experiment.from)
    // every generated character line has a source; rotation lines don't
    for (let ln = cfg.regions.setup.from + 1; ln <= cfg.regions.setup.to; ln++) {
      if (lines[ln - 1]?.trim()) expect(cfg.lineSources[ln], `line ${ln}`).toBeTruthy()
    }
    expect(cfg.lineSources[cfg.regions.rotation.from + 1]).toBeUndefined()
    const raiden = lines.filter((l) => l.startsWith('raidenshogun '))
    expect(raiden[0]).toMatch(/^raidenshogun char lvl=\d+\/\d+ cons=\d talent=\d+,\d+,\d+;$/)
    expect(raiden[1]).toMatch(/^raidenshogun add weapon="[a-z0-9]+" refine=\d lvl=\d+\/\d+;$/)
    expect(lines.some((l) => /^raidenshogun add stats .*; # main stats$/.test(l))).toBe(true)
    expect(lines.some((l) => /^raidenshogun add stats .*; # substats$/.test(l))).toBe(true)
    // default enemy when no Workshop enemy is selected
    expect(lines).toContain('target lvl=100 resist=0.1 pos=0,2.4 radius=1;')
    expect(cfg.customContent).toBeNull()
  })

  it('is valid for the engine and simulates', async () => {
    const cfg = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: [], engineHasOsim: true })
    expect(await nodeValidate(cfg.text)).toBeUndefined()
    const r = (await nodeRun(cfg.text, 3, '42')) as { statistics: { dps: { mean: number }; iterations: number } }
    expect(r.statistics.iterations).toBe(3)
    expect(r.statistics.dps.mean).toBeGreaterThan(1000)
  })

  it("agrees with GO's computeCharacterStats (HP/ATK/DEF/EM/ER/CR/CD)", async () => {
    const cfg = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: [], engineHasOsim: true })
    const r = (await nodeRun(cfg.text, 1, '1')) as { character_details: { name: string; snapshot: number[] }[] }
    // gcsim attributes order: n/a def% def hp hp% atk atk% er em cr cd …
    const idx = { def: 2, hp: 3, atk: 5, er: 7, em: 8, cr: 9, cd: 10 }
    const rows: string[] = []
    for (const [i, m] of MEMBERS.entries()) {
      const snap = r.character_details[i]?.snapshot ?? []
      const go = inv.formula.computeCharacterStats(m, { team: MEMBERS })
      const pairs: [string, number, number, number][] = [
        // [stat, gcsim, GO, tolerance]
        ['hp', snap[idx.hp] ?? 0, go['hp'] ?? 0, 1.5],
        ['atk', snap[idx.atk] ?? 0, go['atk'] ?? 0, 1.5],
        ['def', snap[idx.def] ?? 0, go['def'] ?? 0, 1.5],
        ['em', snap[idx.em] ?? 0, go['eleMas'] ?? 0, 0.6],
        ['er', (snap[idx.er] ?? 0) * 100, go['enerRech_'] ?? 0, 0.06],
        ['cr', (snap[idx.cr] ?? 0) * 100, go['critRate_'] ?? 0, 0.06],
        ['cd', (snap[idx.cd] ?? 0) * 100, go['critDMG_'] ?? 0, 0.06],
      ]
      for (const [stat, a, b, tol] of pairs)
        if (Math.abs(a - b) > tol) rows.push(`${m} ${stat}: gcsim ${a.toFixed(2)} vs GO ${b.toFixed(2)}`)
    }
    expect(rows, rows.join('\n')).toEqual([])
  })

  it('honors overrides and saved builds without touching the inventory', () => {
    const eq = inv.equipment('Bennett')
    const otherSands = inv
      .artifacts()
      .find(
        (a) =>
          a.slotKey === 'sands' &&
          a.id !== eq?.artifacts.sands?.id &&
          a.mainStatKey !== eq?.artifacts.sands?.mainStatKey,
      )
    expect(otherSands).toBeDefined()
    const before = inv.version
    const base = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    const over = buildTeamConfig({
      team: team(),
      version: version(),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
      overrides: { Bennett: { artifactIds: { sands: otherSands?.id ?? null } } },
    })
    const mainOf = (text: string) =>
      text.split('\n').find((l) => l.startsWith('bennett add stats') && l.endsWith('# main stats'))
    expect(mainOf(over.text)).not.toBe(mainOf(base.text))
    expect(inv.version).toBe(before)
    expect(inv.equipment('Bennett')?.artifacts.sands?.id).toBe(eq?.artifacts.sands?.id)

    // the same through a saved build loadout
    const t = team()
    t.loadouts.Bennett = { kind: 'saved', buildId: 'b1' }
    const art = eq?.artifacts
    const viaBuild = buildTeamConfig({
      team: t,
      version: version(),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
      builds: [
        {
          id: 'b1',
          characterKey: 'Bennett',
          name: 'test',
          weaponId: eq?.weapon?.id ?? '',
          artifactIds: {
            flower: art?.flower?.id ?? null,
            plume: art?.plume?.id ?? null,
            sands: otherSands?.id ?? null,
            goblet: art?.goblet?.id ?? null,
            circlet: art?.circlet?.id ?? null,
          },
          source: 'user',
          createdAt: 0,
        },
      ],
    })
    expect(mainOf(viaBuild.text)).toBe(mainOf(over.text))
  })

  it('reports members the engine cannot simulate', () => {
    const cfg = buildTeamConfig({
      team: team(['RaidenShogun', 'Somnia' as CharacterKey]),
      version: version(),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(cfg.unsupported.map((u) => u.member)).toEqual(['Somnia'])
    expect(cfg.gcsimKeys.Somnia).toBeUndefined()
    const missing = buildTeamConfig({
      team: team(['RaidenShogun', 'custom:nope']),
      version: version(),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(missing.unsupported[0]?.member).toBe('custom:nope')
  })

  it('appends extra options and keeps an empty rotation valid', () => {
    const v = version('')
    v.options.extraOptions = 'duration=60;'
    const cfg = buildTeamConfig({ team: team(), version: v, inventory: inv, workshop: [], engineHasOsim: true })
    expect(cfg.text).toContain('options iteration=1000 swap_delay=12 duration=60;')
    expect(cfg.regions.rotation.from).toBe(cfg.regions.rotation.to)
  })
})

describe('Workshop content', () => {
  const stamp = { version: 1, createdAt: 0, updatedAt: 0, status: 'active' as const }
  const hero = { ...newCustomCharacter('Keqing', 'Beta hero'), ...stamp, id: 'wsc_hero' } as CustomCharacter
  const enemy = { ...newEnemy(), ...stamp, id: 'wse_twins' } as CustomEnemy
  const buff = { ...newBuff(), ...stamp, id: 'wsb_res' } as CustomBuff

  it('places custom characters, the enemy and buffs in the experiment region and runs with the content', async () => {
    const t = team(['RaidenShogun', 'custom:wsc_hero', 'Xingqiu', 'Bennett'])
    t.workshop = { enemyId: enemy.id, buffIds: [buff.id], customCharacterIds: [] }
    const rot = defaultRotation(['raidenshogun', 'osimcustom1', 'xingqiu', 'bennett'])
    const cfg = buildTeamConfig({
      team: t,
      version: version(rot),
      inventory: inv,
      workshop: [hero, enemy, buff],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([])
    expect(cfg.gcsimKeys['custom:wsc_hero']).toBe('osimcustom1')
    const lines = cfg.text.split('\n')
    const exp = lines.slice(cfg.regions.experiment.from - 1, cfg.regions.experiment.to)
    expect(exp.some((l) => l.startsWith('osimcustom1 char '))).toBe(true)
    expect(exp.some((l) => l.startsWith('target '))).toBe(true)
    expect(exp).not.toContain('target lvl=100 resist=0.1 pos=0,2.4 radius=1;') // the Workshop enemy replaces the default
    expect(exp.some((l) => l.startsWith('osim_buff('))).toBe(true)
    expect(cfg.customContent).toBeTruthy()
    expect(JSON.parse(cfg.customContent ?? '{}').characters?.[0]?.slot).toBe(1)
    const sources = Object.entries(cfg.lineSources).filter(
      ([ln]) => Number(ln) >= cfg.regions.experiment.from && Number(ln) <= cfg.regions.experiment.to,
    )
    expect(sources.length).toBeGreaterThan(0)

    expect(await nodeValidate(cfg.text, cfg.customContent ?? '')).toBeUndefined()
    const r = (await nodeRun(cfg.text, 2, '3', cfg.customContent ?? '')) as {
      character_details: { name: string }[]
      statistics: { dps: { mean: number } }
    }
    expect(r.character_details.map((c) => c.name)).toEqual(['raidenshogun', 'xingqiu', 'bennett', 'osimcustom1'])
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
  })

  it('needs the engine extension for custom characters', () => {
    const t = team(['RaidenShogun', 'custom:wsc_hero'])
    const cfg = buildTeamConfig({ team: t, version: version(), inventory: inv, workshop: [hero], engineHasOsim: false })
    expect(cfg.unsupported).toEqual([
      { member: 'custom:wsc_hero', reason: 'Beta hero needs the optimized-sim engine extension' },
    ])
    expect(cfg.customContent).toBeNull()
  })

  it('fingerprints Workshop versions', () => {
    const t = team(['RaidenShogun', 'Xingqiu'])
    t.workshop = { enemyId: enemy.id, buffIds: [buff.id], customCharacterIds: [] }
    const a = teamFingerprint({
      team: t,
      version: version(),
      inventory: inv,
      workshop: [enemy, buff],
      engineVersion: 'x',
    })
    expect(a.workshop).toEqual({ wse_twins: 1, wsb_res: 1 })
    const b = teamFingerprint({
      team: t,
      version: version(),
      inventory: inv,
      workshop: [enemy, { ...buff, version: 2 }],
      engineVersion: 'x',
    })
    expect(
      staleReasons({ fingerprint: a, scriptVersion: 3 }, b, {
        workshop: (id) => (id === buff.id ? 'Buff "res"' : undefined),
      }).map((r) => r.text),
    ).toEqual(['Buff "res" changed'])
  })
})

// A full gcsim config pasted into the Script editor (characters, options, energy, enemy, aliases in the rotation,
// decorative header lines without #).
const KEQ_TEAM: CharacterKey[] = ['Keqing', 'Xilonen', 'Durin', 'Nicole']
const PASTED = `nicole char lvl=100/100 cons=6 talent=1,10,7;
nicole add weapon="angelosheptades" refine=5 lvl=90/90;
nicole add set="celestialgift" count=4;
nicole add stats def=88 hp=5378 hp%=0.373 atk=377 atk%=1.707 er=0.149 em=75 cr=0.226 cd=0.287;

durin char lvl=100/100 cons=6 talent=1,10,10;
durin add weapon="athameartis" refine=5 lvl=90/90;
durin add set="adaycarvedfromrisingwinds" count=4;
durin add stats def%=0.073 def=44 hp=5079 hp%=0.105 atk=329 atk%=1.031 er=0.388 cr=0.416 cd=1.664;

xilonen char lvl=100/100 cons=6 talent=9,10,10;
xilonen add weapon="peakpatrolsong" refine=5 lvl=90/90;
xilonen add set="scrolloftheheroofcindercity" count=4;
xilonen add stats def%=2.033 def=21 hp=4780 hp%=0.041 atk=348 atk%=0.099 er=0.058 em=42 cr=0.513 cd=0.963;

keqing char lvl=100/100 cons=6 talent=10,10,10;
keqing add weapon="beyondthechrysalis" refine=5 lvl=90/90;
keqing add set="thundersoother" count=4;
keqing add stats def%=0.051 def=44 hp=4989 atk=327 atk%=0.852 em=40 cr=0.793 cd=1.151 electro%=0.466;

options iteration=10000 swap_delay=12;
energy every interval=480,720 amount=1;

target lvl=110 resist=0.1 radius=2 pos=0,2.4 hp=21370000000;

active nicole;

---------- OPENING ----------
nicole skill;
durin skill:2;
xilo skill, attack:2;
durin burst;
keq skill, skill, dash,
    attack, charge,
    attack, charge;

---------- MAIN LOOP (5 times) ----------
for let i = 0; i < 5; i = i + 1 {
  nicole skill;
  xilo skill, attack:2;
  durin burst;
  keq skill, burst, skill, dash,
      attack, charge,
      attack, charge;
}

---------- CLOSING ----------
nicole skill;
keq skill, burst, skill, dash, attack, charge;
`

describe('script setup (a pasted gcsim config)', () => {
  const keqTeam = () => team(KEQ_TEAM)
  const fixed = commentOutDecorativeLines(PASTED)
  const charLines = (text: string) =>
    text
      .split('\n')
      .map((l) => /^\s*([a-z]+) char /.exec(l)?.[1])
      .filter(Boolean)

  it('declares every character, the enemy, energy and options once', () => {
    const cfg = buildTeamConfig({
      team: keqTeam(),
      version: version(fixed),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    const lines = cfg.text.split('\n')
    expect(cfg.unsupported).toEqual([])
    expect(charLines(cfg.text)).toEqual(['nicole', 'durin', 'xilonen', 'keqing'])
    expect(lines.filter((l) => /^\s*target\s/.test(l))).toEqual([
      'target lvl=110 resist=0.1 radius=2 pos=0,2.4 hp=21370000000;',
    ])
    expect(lines.filter((l) => /^\s*energy\s/.test(l))).toHaveLength(1)
    expect(lines.filter((l) => /^\s*options\s/.test(l))).toEqual(['options iteration=10000 swap_delay=12;'])
    // the generated regions only say where the setup comes from
    const setup = lines.slice(cfg.regions.setup.from - 1, cfg.regions.setup.to)
    expect(setup).toEqual([
      '# Setup · generated from inventory',
      '# Keqing · build from the script (inventory not used)',
      '# Xilonen · build from the script (inventory not used)',
      '# Durin · build from the script (inventory not used)',
      '# Nicole · build from the script (inventory not used)',
    ])
    expect(cfg.lineSources[cfg.regions.setup.from + 1]).toBe('Keqing · build from the script')
    const exp = lines.slice(cfg.regions.experiment.from - 1, cfg.regions.experiment.to)
    expect(exp).toEqual(['# Experiment · from Workshop', '# Enemy · from the script', '# Energy · from the script'])
    expect(lines[cfg.regions.options.from - 1]).toBe('# Options · from the script')
    expect(cfg.lineSources[cfg.regions.options.from]).toBe('Options · from the script')
    expect(cfg.gcsimKeys).toEqual({ Keqing: 'keqing', Xilonen: 'xilonen', Durin: 'durin', Nicole: 'nicole' })
    expect(cfg.scriptSetup).toMatchObject({
      members: KEQ_TEAM,
      extra: [],
      target: true,
      energy: true,
      options: { iterations: 10000, swapDelay: 12 },
    })
    expect(cfg.effectiveOptions).toEqual({
      iterations: 10000,
      swapDelay: 12,
      fromScript: { iterations: true, swapDelay: true },
      startEnergy: 'full',
    })
  })

  it('runs like the pasted config does in gcsim', async () => {
    const cfg = buildTeamConfig({
      team: keqTeam(),
      version: version(fixed),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(await nodeValidate(cfg.text)).toBeUndefined()
    const r = (await nodeRun(cfg.text, 2, '5')) as {
      character_details: { name: string }[]
      statistics: { iterations: number; dps: { mean: number } }
      simulator_settings: { iterations: number; delays: { swap: number } }
    }
    expect(r.character_details.map((c) => c.name)).toEqual(['nicole', 'durin', 'xilonen', 'keqing'])
    expect(r.statistics.iterations).toBe(2)
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
    expect(r.simulator_settings.iterations).toBe(10000)
    expect(r.simulator_settings.delays.swap).toBe(12)
  })

  it('explains the decorative lines and runs after the quick fix (same line numbers)', async () => {
    const cfg = buildTeamConfig({
      team: keqTeam(),
      version: version(PASTED),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    // the setup is the same whether the decorative lines are fixed or not
    expect(charLines(cfg.text)).toEqual(['nicole', 'durin', 'xilonen', 'keqing'])
    const error = await nodeValidate(cfg.text)
    expect(error).toContain('no prefix parse function for nicole')
    const issue = parseEngineError(error ?? '', cfg.text)[0]
    const rotationLine1 = cfg.regions.rotation.from + 1 // after "# Rotation"
    const lines = cfg.text.split('\n')
    expect(lines[(issue?.line ?? 0) - 1]).toBe('nicole skill;')
    const hints = decorativeLineHints(PASTED, [(issue?.line ?? 0) - rotationLine1 + 1])
    expect(hints).toHaveLength(1)
    expect(lines[(hints[0]?.line ?? 0) + rotationLine1 - 2]).toBe('---------- OPENING ----------')
    expect(hints[0]).toMatchObject({ char: '-', fixable: true })

    const after = buildTeamConfig({
      team: keqTeam(),
      version: version(fixed),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(after.text.split('\n')).toHaveLength(lines.length)
    expect(after.regions).toEqual(cfg.regions)
    expect(await nodeValidate(after.text)).toBeUndefined()
  })

  it('resolves aliases and keeps inventory builds for members the script does not declare', () => {
    const rot = [
      'keq char lvl=90/90 cons=0 talent=9,9,9;',
      'keq add weapon="mistsplitterreforged" refine=1 lvl=90/90;',
      'xilonen add stats atk=100;', // no char line: an additive experiment on the inventory build
      'active keq;',
      'keq skill;',
    ].join('\n')
    const cfg = buildTeamConfig({
      team: keqTeam(),
      version: version(rot),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(cfg.scriptSetup?.members).toEqual(['Keqing'])
    expect(cfg.gcsimKeys.Keqing).toBe('keqing')
    expect(charLines(cfg.text)).toEqual(['xilonen', 'durin', 'nicole', 'keq'])
    const setup = cfg.text.split('\n').slice(cfg.regions.setup.from - 1, cfg.regions.setup.to)
    expect(setup[1]).toBe('# Keqing · build from the script (inventory not used)')
    expect(setup.some((l) => l.startsWith('xilonen add stats') && l.endsWith('# main stats'))).toBe(true)
    // no target / energy / options in the script: the generated ones stay
    expect(cfg.text).toContain('target lvl=100 resist=0.1 pos=0,2.4 radius=1;')
    expect(cfg.text).toContain('energy every interval=480,720 amount=1;')
    expect(cfg.text).toContain('options iteration=1000 swap_delay=12;')
    // gcsim's names are case-sensitive: "Keqing" is no character there (the engine reports it), and unknown names
    // are not "extra characters"
    expect(scriptSetupOf(keqTeam(), 'Keqing char lvl=90/90;\nfoo char lvl=1;')).toMatchObject({
      members: [],
      extra: [],
    })
  })

  it('reports a character the script adds who is not in the team', () => {
    const cfg = buildTeamConfig({
      team: team(['Keqing', 'Xilonen', 'Durin']),
      version: version(fixed),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([
      {
        member: 'Nicole',
        reason: `The script adds Nicole, who is not in this team. Add Nicole to the team or remove the script's "nicole char" line.`,
      },
    ])
    expect(cfg.scriptSetup?.extra).toEqual([{ name: 'nicole', character: 'Nicole', label: 'Nicole' }])
  })

  it('lets the script options win per key', () => {
    const v = version('options iteration=500;\nactive keqing;\nkeqing skill;')
    v.options.extraOptions = 'duration=60'
    const cfg = buildTeamConfig({ team: keqTeam(), version: v, inventory: inv, workshop: [], engineHasOsim: true })
    expect(cfg.text.split('\n')[cfg.regions.options.from - 1]).toBe('options swap_delay=12 duration=60;')
    expect(cfg.lineSources[cfg.regions.options.from]).toBe('Script v3 · options (iteration from the script)')
    expect(cfg.effectiveOptions).toEqual({
      iterations: 500,
      swapDelay: 12,
      fromScript: { iterations: true, swapDelay: false },
      startEnergy: 'full',
    })
    expect(effectiveScriptOptions({ rotation: 'options frame_defaults=human;', options: v.options })).toMatchObject({
      iterations: 1000,
      swapDelay: 8,
    })
  })

  it('uses the script enemy instead of the default or Workshop one', () => {
    const stamp = { version: 1, createdAt: 0, updatedAt: 0, status: 'active' as const }
    const enemy = { ...newEnemy(), ...stamp, id: 'wse_one' } as CustomEnemy
    const t = keqTeam()
    t.workshop = { enemyId: enemy.id, buffIds: [], customCharacterIds: [] }
    const rot = 'target lvl=95 resist=0.1 pos=0,0;\nactive keqing;\nkeqing skill;'
    const withWorkshop = buildTeamConfig({
      team: t,
      version: version(rot),
      inventory: inv,
      workshop: [enemy],
      engineHasOsim: true,
    })
    expect(withWorkshop.text.split('\n').filter((l) => /^\s*target\s/.test(l))).toEqual([
      'target lvl=95 resist=0.1 pos=0,0;',
    ])
    // the default energy belongs to the default enemy: a script enemy without energy has none (as in gcsim)
    const plain = buildTeamConfig({
      team: keqTeam(),
      version: version(rot),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(plain.text).not.toContain('energy every')
    expect(plain.text.split('\n').filter((l) => /^\s*target\s/.test(l))).toHaveLength(1)
  })

  it('removes the script builds on request and goes back to the inventory', () => {
    const rot = withoutScriptSetup(keqTeam(), fixed)
    expect(scriptSetupOf(keqTeam(), rot).members).toEqual([])
    expect(rot).not.toMatch(/\b(char|add) /)
    expect(rot).toContain('options iteration=10000 swap_delay=12;')
    expect(rot).toContain('active nicole;')
    const cfg = buildTeamConfig({
      team: keqTeam(),
      version: version(rot),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(charLines(cfg.text)).toEqual(['keqing', 'xilonen', 'durin', 'nicole'])
    const all = withoutScriptSetup(keqTeam(), fixed, { builds: true, environment: true })
    expect(all).not.toMatch(/^(target|energy|options) /m)
    expect(all).toContain('keq skill, burst, skill, dash, attack, charge;')
  })

  it('does not mark a run stale when only the inventory of a script-built member changes', () => {
    const args = { team: keqTeam(), version: version(fixed), inventory: inv, workshop: [], engineVersion: 'x' }
    const a = teamFingerprint(args)
    expect(a.characters.Keqing).toBe('script')
    const other = inv
      .artifacts()
      .find((x) => x.slotKey === 'goblet' && x.id !== inv.equipment('Keqing')?.artifacts.goblet?.id)
    const b = teamFingerprint({ ...args, overrides: { Keqing: { artifactIds: { goblet: other?.id ?? null } } } })
    expect(staleReasons({ fingerprint: a, scriptVersion: 3 }, b)).toEqual([])
    // moving the build back to the inventory is a script change, not a character change
    const c = teamFingerprint({ ...args, version: version(withoutScriptSetup(keqTeam(), fixed)) })
    expect(staleReasons({ fingerprint: a, scriptVersion: 3 }, c).map((r) => r.text)).toEqual(['Script changed'])
  })
})

describe('defaultRotation', () => {
  it('runs for any team', async () => {
    const rot = defaultRotation(['raidenshogun', 'xingqiu', 'xiangling', 'bennett'])
    const cfg = buildTeamConfig({
      team: team(),
      version: version(rot),
      inventory: inv,
      workshop: [],
      engineHasOsim: true,
    })
    expect(await nodeValidate(cfg.text)).toBeUndefined()
    const r = (await nodeRun(cfg.text, 2, '7')) as { statistics: { dps: { mean: number } } }
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
    expect(defaultRotation([])).toBe('')
  })
})

describe('fingerprint', () => {
  const args = () => ({ team: team(), version: version(), inventory: inv, workshop: [], engineVersion: 'abc' })

  it('is stable and changes with equipment, script and engine', () => {
    const a = teamFingerprint(args())
    expect(teamFingerprint(args())).toEqual(a)
    expect(a.characters.Bennett?.split('.')).toHaveLength(7)
    const run = { fingerprint: a, scriptVersion: 3 } satisfies Pick<Run, 'fingerprint' | 'scriptVersion'>
    expect(staleReasons(run, a)).toEqual([])

    const other = inv
      .artifacts()
      .find((x) => x.slotKey === 'goblet' && x.id !== inv.equipment('Bennett')?.artifacts.goblet?.id)
    const b = teamFingerprint({ ...args(), overrides: { Bennett: { artifactIds: { goblet: other?.id ?? null } } } })
    const reasons = staleReasons(run, b)
    expect(reasons).toEqual([{ kind: 'character', member: 'Bennett', text: "Bennett's artifact (goblet) changed" }])
    expect(staleSummary(reasons)).toBe("Bennett's artifact (goblet) changed")

    const c = teamFingerprint({ ...args(), version: version(`${ROTATION}\n`), engineVersion: 'def' })
    expect(staleReasons(run, c, { currentScriptVersion: 4 }).map((r) => r.text)).toEqual([
      'Script changed (v3 → v4)',
      'The simulation engine was updated',
    ])

    const d = teamFingerprint({ ...args(), team: team(['RaidenShogun', 'Xingqiu', 'Xiangling']) })
    expect(staleReasons(run, d).map((r) => r.text)).toEqual(['Bennett was removed from the team'])
  })
})

describe('formatStatValue', () => {
  it('trims zeros', () => {
    expect(formatStatValue(0.466, true)).toBe('0.466')
    expect(formatStatValue(4780, false)).toBe('4780')
    expect(formatStatValue(0.1, true)).toBe('0.1')
    expect(formatStatValue(186.5, false)).toBe('186.5')
  })
})
