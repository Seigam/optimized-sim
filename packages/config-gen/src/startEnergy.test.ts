// ScriptOptions.startEnergy: 'empty' adds `+params=[start_energy=0]` to every generated `char` line (inventory members,
// Workshop characters, engine-bound ones such as Pingmo); the script's own `char` lines run as written; absent / 'full'
// leave the config and the script hash byte-identical.
import {
  type CustomCharacter,
  defaultScriptOptions,
  hashString,
  type MemberKey,
  type ScriptOptions,
  type ScriptVersion,
  type Team,
} from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { newCustomCharacter } from '@osim/workshop'
import { pingmoCharacter } from '@osim/workshop/testing'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  buildTeamConfig,
  charParamsOf,
  defaultRotation,
  effectiveScriptOptions,
  scriptHash,
  scriptStartEnergy,
  setCharParams,
  START_ENERGY_EMPTY,
  staleReasons,
  teamFingerprint,
} from './index'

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

function team(members: MemberKey[]): Team {
  return {
    id: 'team_se',
    name: 'Start energy',
    members,
    loadouts: Object.fromEntries(members.filter((m) => !m.startsWith('custom:')).map((m) => [m, { kind: 'equipped' }])),
    scriptId: 'script_se',
    workshop: { buffIds: [], customCharacterIds: [] },
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  }
}
const version = (rotation: string, options: Partial<ScriptOptions> = {}): ScriptVersion => ({
  n: 2,
  rotation,
  options: { ...defaultScriptOptions, ...options },
  createdAt: 0,
})
const charLines = (text: string) => text.split('\n').filter((l) => /^\S+ char /.test(l))

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

describe('setCharParams / charParamsOf', () => {
  it('adds a +params list before the `;` of a char line', () => {
    expect(setCharParams('keqing char lvl=90/90 cons=0 talent=9,9,9;', START_ENERGY_EMPTY)).toBe(
      'keqing char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];',
    )
    expect(setCharParams('osimcustom1 char lvl=90/90 cons=0 talent=9,9,9;', START_ENERGY_EMPTY)).toBe(
      'osimcustom1 char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];',
    )
  })

  it('merges into an existing +params list (a key already there takes the new value in place)', () => {
    expect(setCharParams('keqing char lvl=90/90 cons=0 talent=9,9,9 +params=[beta=1];', START_ENERGY_EMPTY)).toBe(
      'keqing char lvl=90/90 cons=0 talent=9,9,9 +params=[beta=1,start_energy=0];',
    )
    expect(
      setCharParams('keqing char lvl=90/90 +params=[start_energy=40, beta=1] cons=0;', START_ENERGY_EMPTY),
    ).toBe('keqing char lvl=90/90 +params=[start_energy=0,beta=1] cons=0;')
    // gcsim keeps the last list of a line: that is the one merged into
    expect(setCharParams('keqing char lvl=90/90 +params=[a=1] +params=[b=2];', START_ENERGY_EMPTY)).toBe(
      'keqing char lvl=90/90 +params=[a=1] +params=[b=2,start_energy=0];',
    )
  })

  it('leaves every other line alone', () => {
    for (const line of [
      'keqing add weapon="mistsplitterreforged" refine=1 lvl=90/90;',
      'albedo add set="huskofopulentdreams" count=4 +params=[stacks=4];',
      '# Keqing · build from the script (inventory not used)',
      'target lvl=100 resist=0.1 pos=0,2.4 radius=1;',
      'options iteration=1000 swap_delay=12;',
      '',
    ])
      expect(setCharParams(line, START_ENERGY_EMPTY)).toBe(line)
    expect(setCharParams('keqing char lvl=90/90;', {})).toBe('keqing char lvl=90/90;')
  })

  it('reads the params of a char statement', () => {
    expect(charParamsOf('keqing char lvl=90/90 cons=0 talent=9,9,9;')).toBeUndefined()
    expect(charParamsOf('keqing char lvl=90/90 +params=[];')).toEqual({})
    expect(charParamsOf('keqing char lvl=90/90 +params=[start_energy=0, beta=1];')).toEqual({
      start_energy: 0,
      beta: 1,
    })
    expect(charParamsOf('keqing char lvl=90/90 +params=[a=1] +params=[start_energy=30];')).toEqual({
      start_energy: 30,
    })
    expect(charParamsOf('keqing char +params=[x=abc,y=2];')).toEqual({ y: 2 })
  })
})

describe('buildTeamConfig with startEnergy', () => {
  const members: MemberKey[] = ['Keqing', PINGMO, HERO, 'Bennett']
  const workshop = [pingmoCharacter(), hero]
  const rotation = defaultRotation(['keqing', 'pingmo', 'osimcustom1', 'bennett'])
  const build = (options: Partial<ScriptOptions>, rot = rotation, m = members) =>
    buildTeamConfig({ team: team(m), version: version(rot, options), inventory: inv, workshop, engineHasOsim: true })

  it('absent and "full" write the same config as before, with no start_energy', () => {
    const absent = build({})
    const full = build({ startEnergy: 'full' })
    expect(absent.unsupported).toEqual([])
    expect(full.text).toBe(absent.text)
    expect(full.lineSources).toEqual(absent.lineSources)
    expect(absent.text).not.toContain('start_energy')
    expect(absent.effectiveOptions?.startEnergy).toBe('full')
    expect(full.effectiveOptions?.startEnergy).toBe('full')
    expect(charLines(absent.text)).toEqual([
      expect.stringMatching(/^keqing char lvl=\d+\/\d+ cons=\d talent=\d+,\d+,\d+;$/),
      expect.stringMatching(/^bennett char lvl=\d+\/\d+ cons=\d talent=\d+,\d+,\d+;$/),
      'pingmo char lvl=90/90 cons=0 talent=9,9,9;',
      'osimcustom1 char lvl=90/90 cons=0 talent=9,9,9;',
    ])
  })

  it('"empty" adds +params=[start_energy=0] to every generated char line and changes nothing else', () => {
    const full = build({})
    const empty = build({ startEnergy: 'empty' })
    expect(empty.unsupported).toEqual([])
    expect(empty.effectiveOptions?.startEnergy).toBe('empty')
    expect(empty.regions).toEqual(full.regions)
    expect(empty.gcsimKeys).toEqual(full.gcsimKeys)
    expect(empty.customContent).toBe(full.customContent)
    const a = full.text.split('\n')
    const b = empty.text.split('\n')
    expect(b).toHaveLength(a.length)
    a.forEach((line, i) => {
      expect(b[i]).toBe(/^\S+ char /.test(line) ? line.replace(/;$/, ' +params=[start_energy=0];') : line)
    })
    const lines = charLines(empty.text)
    // inventory member (setup region)
    expect(lines[0]).toMatch(/^keqing char lvl=\d+\/\d+ cons=\d talent=\d+,\d+,\d+ \+params=\[start_energy=0\];$/)
    // engine-bound Workshop character and generic Workshop character (experiment region)
    expect(lines).toContain('pingmo char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];')
    expect(lines).toContain('osimcustom1 char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];')
    // the line source says where the param comes from
    const keqLine = b.findIndex((l) => l.startsWith('keqing char ')) + 1
    expect(empty.lineSources[keqLine]).toBe(`${full.lineSources[keqLine]} · starting energy 0`)
    const pingmoLine = b.indexOf('pingmo char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];') + 1
    expect(empty.lineSources[pingmoLine]).toBe("Pingmo · Workshop character (engine's pingmo) · starting energy 0")
  })

  it("leaves the script's own char lines as written", () => {
    const scripted = [
      'keqing char lvl=90/90 cons=0 talent=9,9,9;',
      'keqing add weapon="mistsplitterreforged" refine=1 lvl=90/90;',
      'pingmo char lvl=90/90 cons=2 talent=9,9,9 +params=[start_energy=20];',
      'pingmo add weapon="staffofhoma" refine=1 lvl=90/90;',
      rotation,
    ].join('\n')
    const cfg = build({ startEnergy: 'empty' }, scripted)
    expect(cfg.unsupported).toEqual([])
    expect(cfg.scriptSetup?.members).toEqual(['Keqing', PINGMO])
    const lines = charLines(cfg.text)
    expect(lines).toEqual([
      expect.stringMatching(/^bennett char .* \+params=\[start_energy=0\];$/),
      'osimcustom1 char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];',
      'keqing char lvl=90/90 cons=0 talent=9,9,9;',
      'pingmo char lvl=90/90 cons=2 talent=9,9,9 +params=[start_energy=20];',
    ])
    // the rotation region is the script, byte for byte
    const rot = cfg.text.split('\n').slice(cfg.regions.rotation.from, cfg.regions.rotation.to)
    expect(rot.join('\n')).toBe(scripted.replace(/\s+$/, ''))
    // what the script's char lines set themselves (Keqing: nothing → starts full)
    expect(scriptStartEnergy(team(members), scripted, undefined, workshop)).toEqual({ [PINGMO]: 20 })
  })

  it('scriptStartEnergy follows gcsim: a later char line replaces the params only with a list of its own', () => {
    const t = team(['Keqing', 'Bennett'])
    expect(scriptStartEnergy(t, 'keq char lvl=90/90 +params=[start_energy=0];')).toEqual({ Keqing: 0 })
    expect(
      scriptStartEnergy(t, 'keq char lvl=90/90 +params=[start_energy=0];\nkeqing char cons=1;\nbennett char lvl=1;'),
    ).toEqual({ Keqing: 0 })
    expect(scriptStartEnergy(t, 'keq char lvl=90/90 +params=[start_energy=0];\nkeqing char +params=[beta=1];')).toEqual(
      {},
    )
    // not a team member / inside a block: not setup
    expect(scriptStartEnergy(t, 'xingqiu char +params=[start_energy=0];\nif 1 { keq char +params=[start_energy=0]; }')).toEqual(
      {},
    )
  })

  it('effectiveScriptOptions reports the version value (no options key in gcsim)', () => {
    expect(effectiveScriptOptions(version('options iteration=50;')).startEnergy).toBe('full')
    expect(effectiveScriptOptions(version('options iteration=50;', { startEnergy: 'empty' }))).toMatchObject({
      iterations: 50,
      startEnergy: 'empty',
    })
  })

  it('the engine reads it: valid, and the characters start without energy', async () => {
    const solo = (startEnergy: ScriptOptions['startEnergy']) =>
      buildTeamConfig({
        team: team(['Keqing', HERO, 'Bennett']),
        version: version(defaultRotation(['keqing', 'osimcustom1', 'bennett']), {
          iterations: 3,
          extraOptions: 'duration=20',
          ...(startEnergy ? { startEnergy } : {}),
        }),
        inventory: inv,
        workshop,
        engineHasOsim: true,
      })
    const full = solo(undefined)
    const empty = solo('empty')
    expect(await nodeValidate(empty.text, empty.customContent ?? '')).toBeUndefined()
    type Result = { statistics: { dps: { mean: number } } }
    const dps = async (cfg: typeof full) =>
      ((await nodeRun(cfg.text, 3, '11', cfg.customContent ?? '')) as Result).statistics.dps.mean
    const [a, b] = [await dps(full), await dps(empty)]
    expect(b).toBeGreaterThan(0)
    // same seed: only the starting energy differs, and every burst waits for energy first
    expect(b).not.toBe(a)
  }, 120_000)
})

describe('scriptHash / fingerprint', () => {
  const rotation = 'active keqing;\nkeqing skill;'
  it('is unchanged when the option is absent or "full", different when "empty"', () => {
    const before = hashString(`${rotation}\n1000|12|`) // the formula every existing run was hashed with
    expect(scriptHash(version(rotation))).toBe(before)
    expect(scriptHash(version(rotation, { startEnergy: 'full' }))).toBe(before)
    expect(scriptHash(version(rotation, { startEnergy: 'empty' }))).not.toBe(before)
    expect(scriptHash(version(rotation, { extraOptions: 'duration=60' }))).toBe(
      hashString(`${rotation}\n1000|12|duration=60`),
    )
  })

  it('a run with full energy is out of date after switching to empty ("Script changed")', () => {
    const args = { team: team(['Keqing', 'Bennett']), inventory: inv, workshop: [], engineVersion: 'e' }
    const a = teamFingerprint({ ...args, version: version(rotation) })
    const b = teamFingerprint({ ...args, version: version(rotation, { startEnergy: 'full' }) })
    const c = teamFingerprint({ ...args, version: version(rotation, { startEnergy: 'empty' }) })
    expect(b).toEqual(a)
    expect(staleReasons({ fingerprint: a, scriptVersion: 2 }, c).map((r) => r.text)).toEqual(['Script changed'])
  })
})
