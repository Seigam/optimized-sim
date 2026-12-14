// Generated lines + registerCustomContent JSON of every example run in the real engine
// (apps/web/public/engine, loaded in Node like tools/wasm-build/smoke.mjs), and a permanent
// buff raises the same stats in the formula engine and in the simulation.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import type { CustomBuff, CustomCharacter, CustomEnemy, MemberKey, TargetFormula, WorkshopItem } from '@osim/core'
import { computeCharacterStats, computeTarget, setInventory } from '@osim/inventory'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { fixtureInventory } from '../../inventory/src/testing'
import {
  buffToFormulaBuffs,
  customCharacterSetup,
  evaluateTargetFormula,
  formulaPreview,
  newBuff,
  newCustomCharacter,
  newEnemy,
  newEnemyDebuff,
  newPermanentBuff,
  newSingleTarget,
  newTargetFormula,
  workshopConfigLines,
  workshopCustomContent,
} from './index'

type Engine = Record<string, (...args: string[]) => unknown>
const g = globalThis as unknown as Engine & {
  Go: new () => { importObject: WebAssembly.Imports; run(i: WebAssembly.Instance): Promise<void> }
}
const engineDir = path.resolve(process.cwd(), 'apps/web/public/engine')
const hasEngine = fs.existsSync(path.join(engineDir, 'main.wasm'))

const isError = (v: unknown) => typeof v === 'string' && v.startsWith('{') && 'error' in JSON.parse(v)

/** Runs `n` seeded iterations; returns the SimulationResult (throws on engine errors). */
function run(
  cfg: string,
  n = 3,
): { statistics: { dps: { mean: number } }; character_details: { name: string; stats: number[] }[] } {
  const init = g['initializeWorker']!(cfg)
  if (init) throw new Error(`initializeWorker: ${init}`)
  const agg = g['initializeAggregator']!(cfg)
  if (isError(agg)) throw new Error(`initializeAggregator: ${agg}`)
  for (let i = 0; i < n; i++) {
    const buf = g['simulateSeeded']!(String(i + 1))
    if (typeof buf === 'string') throw new Error(`simulate: ${buf}`)
    const err = g['aggregate']!(buf as unknown as string)
    if (err) throw new Error(`aggregate: ${err}`)
  }
  const out = g['flush']!() as { result: string } | string
  if (typeof out === 'string') throw new Error(`flush: ${out}`)
  return JSON.parse(out.result)
}

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const enemy = { ...newEnemy(), id: 'wse_twins', ...meta } as CustomEnemy
const single = { ...newSingleTarget(), id: 'wse_single', ...meta } as CustomEnemy
const resonance = { ...newBuff(), id: 'wsb_resonance', ...meta } as CustomBuff
const permanent = { ...newPermanentBuff(), id: 'wsb_set4', appliesTo: { element: 'electro' }, ...meta } as CustomBuff
const debuff = { ...newEnemyDebuff(), id: 'wsb_def30', ...meta } as CustomBuff
const shred = {
  ...newEnemyDebuff(),
  id: 'wsb_shred',
  name: 'Shred',
  effects: [{ stat: 'electro_res_shred_', value: 20 }],
  ...meta,
} as CustomBuff
const activeBuff = {
  ...newPermanentBuff(),
  id: 'wsb_active',
  name: 'On-field ATK',
  appliesTo: 'active',
  ...meta,
} as CustomBuff
const heroA4 = {
  ...newPermanentBuff(),
  id: 'wsb_hero_a4',
  name: 'Hero A4',
  appliesTo: { character: 'self' },
  effects: [{ stat: 'skill_dmg_', value: 30 }],
  ...meta,
} as unknown as CustomBuff
const hero = {
  ...newCustomCharacter('Keqing', 'Beta Hero'),
  id: 'wsc_hero',
  ...meta,
  passives: [{ key: 'A4', text: 'Skill DMG +30%', buffId: heroA4.id }],
} as CustomCharacter

const setup = (key: string, weapon: string, set: string, ele: string) => `${key} char lvl=90/90 cons=0 talent=9,9,9;
${key} add weapon="${weapon}" refine=1 lvl=90/90;
${key} add set="${set}" count=4;
${key} add stats hp=4780 atk=311 atk%=0.466 ${ele}%=0.466 cr=0.311;
${key} add stats atk%=0.2 cr=0.3 cd=0.8 er=0.2;`

const TEAM_SETUP = [
  setup('raiden', 'engulfinglightning', 'emblemofseveredfate', 'electro'),
  setup('xingqiu', 'sacrificialsword', 'emblemofseveredfate', 'hydro'),
  setup('bennett', 'favoniussword', 'noblesseoblige', 'pyro'),
  setup('fischl', 'thestringless', 'goldentroupe', 'electro'),
].join('\n\n')
const OPTIONS = 'energy every interval=480,720 amount=1;\noptions iteration=3 duration=30 swap_delay=12;'
const ROTATION = `active raiden;
while 1 {
  raiden skill;
  fischl skill;
  xingqiu skill, burst;
  bennett skill, burst;
  raiden burst, attack:4;
  raiden attack:4;
}`

function config(setupText: string, experiment: string[], rotation = ROTATION): string {
  return [setupText, '', ...experiment, '', OPTIONS, '', rotation].join('\n')
}

beforeAll(async () => {
  if (!hasEngine) return
  vm.runInThisContext(fs.readFileSync(path.join(engineDir, 'wasm_exec.js'), 'utf8'), { filename: 'wasm_exec.js' })
  const go = new g.Go()
  const { instance } = await WebAssembly.instantiate(
    fs.readFileSync(path.join(engineDir, 'main.wasm')),
    go.importObject,
  )
  void go.run(instance)
  await new Promise((r) => setTimeout(r, 0))
})
afterAll(() => {
  g['registerCustomContent']?.('')
})

describe.skipIf(!hasEngine)('engine: generated lines and content run', () => {
  const members: MemberKey[] = ['RaidenShogun', 'Xingqiu', 'Bennett', 'Fischl']
  const ctx = {
    members,
    engineHasOsim: true,
    gcsimKeys: { RaidenShogun: 'raiden', Xingqiu: 'xingqiu', Bennett: 'bennett', Fischl: 'fischl' },
  }

  test('each buff and the custom character register on their own', () => {
    for (const items of [
      [resonance],
      [permanent],
      [debuff],
      [shred],
      [activeBuff],
      [hero, heroA4],
    ] as WorkshopItem[][]) {
      const json = workshopCustomContent(items, { customSlots: { wsc_hero: 1 } })
      expect(g['registerCustomContent']!(json ?? ''), items[0]!.name).toBe('')
    }
  })

  test('enemy + every buff kind in a real team', () => {
    const items: WorkshopItem[] = [enemy, permanent, resonance, debuff, shred, activeBuff]
    const lines = workshopConfigLines(items, ctx).map((l) => l.text)
    expect(lines.filter((l) => l.startsWith('osim_buff'))).toHaveLength(4)
    expect(lines.filter((l) => l.includes(' add stats '))).toEqual([
      'raiden add stats atk%=0.2 cr=0.1;',
      'fischl add stats atk%=0.2 cr=0.1;',
    ])
    expect(g['registerCustomContent']!(workshopCustomContent(items, { customSlots: {} })!)).toBe('')
    const cfg = config(TEAM_SETUP, lines)
    expect(isError(g['validateConfig']!(cfg))).toBe(false)
    const r = run(cfg)
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
    // the buffs make a difference
    g['registerCustomContent']!('')
    const plain = run(
      config(
        TEAM_SETUP,
        workshopConfigLines([enemy], ctx).map((l) => l.text),
      ),
    )
    expect(r.statistics.dps.mean).toBeGreaterThan(plain.statistics.dps.mean)
  })

  test('infinite HP enemy and the no-extension fallback (comments + folded RES) also run', () => {
    g['registerCustomContent']!('')
    const lines = workshopConfigLines([single, resonance, shred, permanent], { ...ctx, engineHasOsim: false }).map(
      (l) => l.text,
    )
    expect(lines.some((l) => l.startsWith('osim_buff'))).toBe(false)
    expect(lines[0]).toContain('electro=-0.2')
    const r = run(config(TEAM_SETUP, lines))
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
  })

  test('custom character (Keqing template) in slot 1 with its passive buff', () => {
    const items: WorkshopItem[] = [hero, heroA4, resonance, single]
    const teamMembers: MemberKey[] = ['custom:wsc_hero', 'Xingqiu', 'Bennett', 'Fischl']
    const { lines: heroLines, gcsimKey } = customCharacterSetup(hero, 1)
    expect(gcsimKey).toBe('osimcustom1')
    const json = workshopCustomContent(items, { customSlots: { wsc_hero: 1 } })
    expect(g['registerCustomContent']!(json!)).toBe('')
    const info = JSON.parse(g['osimInfo']!() as string)
    expect(info.slots[0]).toMatchObject({
      registered: true,
      template: expect.stringMatching(/keqing/i),
      templateFrames: 'ok',
    })
    const exp = workshopConfigLines(items, {
      members: teamMembers,
      engineHasOsim: true,
      gcsimKeys: { Xingqiu: 'xingqiu', Bennett: 'bennett', Fischl: 'fischl' },
    }).map((l) => l.text)
    expect(exp).toContain('osim_buff("wsb_resonance", "team");')
    expect(exp.some((l) => l.includes('attached by Beta Hero (A4)'))).toBe(true)
    const setupText = [heroLines.join('\n'), TEAM_SETUP.split('\n\n').slice(1).join('\n\n')].join('\n\n')
    const rotation = ROTATION.replaceAll('raiden', 'osimcustom1').replace(
      'osimcustom1 attack:4;',
      'osimcustom1 attack:3, charge;',
    )
    const cfg = config(setupText, exp, rotation)
    expect(isError(g['validateConfig']!(cfg))).toBe(false)
    const r = run(cfg)
    expect(r.character_details[0]?.name).toBe('osimcustom1')
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
  })
})

describe('formula engine (fixture inventory)', () => {
  beforeAll(() => {
    setInventory(fixtureInventory())
  })

  test('evaluateTargetFormula = Σ hit × multiplier, with assumptions', () => {
    const base = { ...newTargetFormula('RaidenShogun'), id: 'wst_q', ...meta } as TargetFormula
    base.terms = [
      { enabled: true, source: 'RaidenShogun', hit: 'RaidenShogun.burst.dmg', multiplier: 1, mode: 'avg' },
      { enabled: true, source: 'RaidenShogun', hit: 'RaidenShogun.normal_0.dmg', multiplier: 2, mode: 'crit' },
      { enabled: false, source: 'Xiangling', hit: 'Xiangling.burst.dmg', multiplier: 12, mode: 'avg' },
    ]
    const q = computeTarget('RaidenShogun', 'RaidenShogun.burst.dmg', { team: [] })!
    const n1 = computeTarget('RaidenShogun', 'RaidenShogun.normal_0.dmg', { team: [] })!
    const r = evaluateTargetFormula(base, { items: [] })
    expect(r.ok).toBe(true)
    expect(r.value).toBeCloseTo(q.avg + 2 * n1.crit, 3)
    expect(r.terms[2]).toMatchObject({ enabled: false, value: 0 })
    expect(r.byMode.noncrit).toBeCloseTo(q.nonCrit + 2 * n1.nonCrit, 3)

    // two targets counted
    const two = evaluateTargetFormula({ ...base, assumptions: { ...base.assumptions, targetCount: 2 } })
    expect(two.value).toBeCloseTo(2 * r.value, 3)
    // the Workshop enemy (Electro RES 20%) lowers the value, the assumed team buff raises it
    const items = [enemy, resonance]
    const vsEnemy = evaluateTargetFormula(
      { ...base, assumptions: { ...base.assumptions, enemyId: enemy.id } },
      { items },
    )
    expect(vsEnemy.value).toBeLessThan(r.value)
    const buffed = evaluateTargetFormula(
      { ...base, assumptions: { ...base.assumptions, buffIds: [resonance.id] } },
      { items },
    )
    expect(buffed.value).toBeGreaterThan(r.value)
    // an unknown hit marks the formula as not ok
    const broken = evaluateTargetFormula({ ...base, terms: [{ ...base.terms[0]!, hit: 'RaidenShogun.nope.dmg' }] })
    expect(broken.ok).toBe(false)
    expect(broken.terms[0]?.error).toBeDefined()

    const text = formulaPreview(
      {
        ...base,
        name: 'Raiden Q + 2 N3C',
        assumptions: { ...base.assumptions, buffIds: [resonance.id], enemyId: enemy.id },
      },
      items,
    ).map((l) => l.map((t) => t.text).join(''))
    expect(text).toEqual([
      'target raiden_q_2_n3c',
      '  = avg(raidenshogun.burst)',
      '  + 2 × crit(raidenshogun.normal_0)',
      '  # off: 12 × avg(xiangling.burst)',
      'when ws.beta_electro_resonance_2',
      'vs   ws.abyss_12_3_twins, targets = 1',
    ])
  })

  test.skipIf(!hasEngine)('a permanent buff raises the same stats in the formula and in the simulation', () => {
    const buff = {
      ...newPermanentBuff(),
      id: 'wsb_perm',
      appliesTo: { character: 'RaidenShogun' },
      effects: [
        { stat: 'atk_', value: 20 },
        { stat: 'critRate_', value: 10 },
        { stat: 'critDMG_', value: 12 },
        { stat: 'electro_dmg_', value: 15 },
        { stat: 'eleMas', value: 50 },
        { stat: 'hp', value: 1000 },
      ],
      ...meta,
    } as CustomBuff
    // formula
    const fb = buffToFormulaBuffs(buff, { character: 'RaidenShogun' })
    expect(fb.ignored).toEqual([])
    const f0 = computeCharacterStats('RaidenShogun')
    const f1 = computeCharacterStats('RaidenShogun', { buffs: fb.buffs })
    // simulation: the same team with and without the generated add stats line
    const ctx1 = {
      members: ['RaidenShogun'] as MemberKey[],
      engineHasOsim: true,
      gcsimKeys: { RaidenShogun: 'raiden' },
    }
    const lines = workshopConfigLines([buff], ctx1).map((l) => l.text)
    expect(lines).toEqual(['raiden add stats atk%=0.2 cr=0.1 cd=0.12 electro%=0.15 em=50 hp=1000;'])
    g['registerCustomContent']!('')
    const solo = setup('raiden', 'engulfinglightning', 'emblemofseveredfate', 'electro')
    const rot = 'active raiden;\nwhile 1 { raiden attack:4; }'
    const target = workshopConfigLines([single], ctx1).map((l) => l.text)
    const s0 = run(config(solo, target, rot), 1).character_details[0]!.stats
    const s1 = run(config(solo, [...target, ...lines], rot), 1).character_details[0]!.stats
    const d = (i: number) => s1[i]! - s0[i]!
    // gcsim stat indices: HP 3, ATKP 6, EM 8, CR 9, CD 10, ElectroP 15
    expect(f1['critRate_']! - f0['critRate_']!).toBeCloseTo(d(9) * 100, 6)
    expect(f1['critDMG_']! - f0['critDMG_']!).toBeCloseTo(d(10) * 100, 6)
    expect(f1['electro_dmg_']! - f0['electro_dmg_']!).toBeCloseTo(d(15) * 100, 6)
    expect(f1['eleMas']! - f0['eleMas']!).toBeCloseTo(d(8), 6)
    expect(f1['hp']! - f0['hp']!).toBeCloseTo(d(3), 3)
    expect(f1['atk']! - f0['atk']!).toBeCloseTo(d(6) * f0['base_atk']!, 3)
  })
})
