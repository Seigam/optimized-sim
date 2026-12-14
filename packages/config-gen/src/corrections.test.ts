// Workshop character corrections in the team config: global inclusion, engine version gating, constellation-gated
// buffs (inventory or the script's `char … cons=`), and the run fingerprint.
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import { type CharacterCorrection, type CustomBuff, defaultScriptOptions, type ScriptVersion, type Team, type WorkshopItem } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { newCorrection, newPermanentBuff } from '@osim/workshop'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildTeamConfig, scriptConstellations, staleReasons, teamCorrectionPlan, teamFingerprint } from './index'

const MEMBERS: CharacterKey[] = ['RaidenShogun', 'Xingqiu', 'Xiangling', 'Bennett']
const ROTATION = 'active raidenshogun;\nwhile 1 {\n  raidenshogun skill, burst, attack:3;\n}'
const team = (): Team => ({
  id: 'team_t',
  name: 'Test team',
  members: MEMBERS,
  loadouts: Object.fromEntries(MEMBERS.map((m) => [m, { kind: 'equipped' }])),
  scriptId: 'script_t',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
})
const version = (rotation = ROTATION): ScriptVersion => ({ n: 1, rotation, options: { ...defaultScriptOptions }, createdAt: 0 })
const meta = { version: 3, createdAt: 1, updatedAt: 1 }
const buffAt = (id: string, name: string): CustomBuff =>
  ({ ...newPermanentBuff(), id, name, appliesTo: { character: 'RaidenShogun' }, effects: [{ stat: 'atk_', value: 12 }], ...meta }) as CustomBuff

let inv: Inventory
let cons: number
let fix: CharacterCorrection
let on: CustomBuff
let off: CustomBuff
let items: WorkshopItem[]
beforeAll(() => {
  inv = fixtureInventory()
  cons = inv.character('RaidenShogun')!.constellation
  on = buffAt('wsb_on', 'Fix buff on')
  off = buffAt('wsb_off', 'Fix buff off')
  const gate: CharacterCorrection['cons'] = { '1': { builtIn: false, buffIds: [] } }
  gate[String(Math.max(1, cons)) as '1'] = { builtIn: cons >= 1 ? true : false, buffIds: [on.id] }
  if (cons < 6) gate[String(cons + 1) as '1'] = { builtIn: true, buffIds: [off.id] }
  fix = { ...newCorrection('RaidenShogun'), id: 'wsx_raiden', ...meta, energyCost: 80, base: { atk: 400 }, cons: gate }
  items = [fix, on, off]
})

describe('corrections in buildTeamConfig', () => {
  it('applies to every team with the character, without a team selection', () => {
    const cfg = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: items, engineHasOsim: true, engineOsim: '0.2.0' })
    expect(cfg.unsupported).toEqual([])
    const doc = JSON.parse(cfg.customContent!)
    expect(doc.corrections).toEqual([
      expect.objectContaining({ character: 'raidenshogun', energyCost: 80, disabledCons: [1], baseFactor: { atk: expect.any(Number) } }),
    ])
    const lines = cfg.text.split('\n')
    const comment = lines.findIndex((l) => l.startsWith('# Fix · Raiden Shogun: base ATK'))
    expect(comment).toBeGreaterThan(cfg.regions.experiment.from - 1)
    expect(cfg.lineSources[comment + 1]).toBe(`Fix: ${fix.name}`)
    // the buff of a constellation Raiden has is in, the next one is not
    expect(lines).toContain('raidenshogun add stats atk%=0.12;')
    const at = lines.indexOf('raidenshogun add stats atk%=0.12;')
    expect(cfg.lineSources[at + 1]).toMatch(/^Fix: Raiden Shogun fixes · C\d: Fix buff on$/)
    if (cons < 6) expect(lines.some((l) => l.includes('"Fix buff off" is off'))).toBe(true)
  })

  it('other characters and switched-off corrections are not affected', () => {
    const other = { ...team(), members: ['Xingqiu', 'Bennett'] as CharacterKey[] }
    expect(buildTeamConfig({ team: other, version: version('active xingqiu;'), inventory: inv, workshop: items, engineHasOsim: true }).customContent).toBeNull()
    const offItems = [{ ...fix, status: 'off' as const }, on, off]
    const cfg = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: offItems, engineHasOsim: true })
    expect(cfg.customContent).toBeNull()
    expect(cfg.text).not.toContain('# Fix')
  })

  it('an engine without corrections reports the member instead of sending it', () => {
    const old = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: items, engineHasOsim: true, engineOsim: '0.1.0' })
    expect(old.unsupported).toEqual([{ member: 'RaidenShogun', reason: expect.stringContaining('needs the optimized-sim engine 0.2.0 or newer (this engine: 0.1.0)') }])
    expect(old.customContent === null || !('corrections' in JSON.parse(old.customContent))).toBe(true)
    const plain = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: items, engineHasOsim: false })
    expect(plain.unsupported[0]?.reason).toContain('without the extension')
    expect(plain.customContent).toBeNull()
    // only constellation buffs: nothing for the engine's correction list, so no problem on old engines
    const { energyCost: _e, base: _b, ...plainFix } = fix
    const buffsOnly = [{ ...plainFix, cons: { '1': { builtIn: true, buffIds: [on.id] } } }, on]
    expect(buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: buffsOnly, engineHasOsim: true, engineOsim: '0.1.0' }).unsupported).toEqual([])
  })

  it("members built by the script still get the correction; the script's cons= gates the buffs", () => {
    const rotation = `raiden char lvl=90/90 cons=0 talent=9,9,9;\nraiden add weapon="engulfinglightning" refine=1 lvl=90/90;\n${ROTATION}`
    expect(scriptConstellations(team(), rotation)).toEqual({ RaidenShogun: 0 })
    expect(scriptConstellations(team(), `raiden char lvl=90/90 cons=4;\n${ROTATION}`)).toEqual({ RaidenShogun: 4 })
    const cfg = buildTeamConfig({ team: team(), version: version(rotation), inventory: inv, workshop: items, engineHasOsim: true, engineOsim: '0.2.0' })
    expect(cfg.scriptSetup?.members).toEqual(['RaidenShogun'])
    expect(JSON.parse(cfg.customContent!).corrections[0].character).toBe('raidenshogun')
    expect(cfg.text).not.toContain('raidenshogun add stats atk%=0.12;')
    const plan = teamCorrectionPlan({ team: team(), rotation, inventory: inv, workshop: items })
    expect(plan[0]?.cons).toBe(0)
    expect(plan[0]?.buffs.every((b) => !b.on)).toBe(true)
  })
})

describe('corrections in the fingerprint', () => {
  it('a run goes out of date when the correction changes or is switched off', () => {
    const args = { team: team(), version: version(), inventory: inv, workshop: items, engineVersion: 'e' }
    const fp = teamFingerprint(args)
    expect(fp.workshop[fix.id]).toBe(3)
    expect(fp.workshop[on.id]).toBe(3)
    expect(fp.workshop[off.id]).toBeUndefined()
    const run = { fingerprint: fp, scriptVersion: 1 }
    const changed = teamFingerprint({ ...args, workshop: [{ ...fix, version: 4 }, on, off] })
    expect(staleReasons(run, changed).map((r) => r.text)).toEqual(['A Workshop item changed'])
    const removed = teamFingerprint({ ...args, workshop: [{ ...fix, status: 'off' }, on, off] })
    expect(staleReasons(run, removed).map((r) => r.text)).toEqual(['A Workshop item was removed', 'A Workshop item was removed'])
  })
})
