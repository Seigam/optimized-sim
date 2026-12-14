// Character corrections against the real engine build (apps/web/public/engine: main.wasm + talents.json, extension
// ≥ 0.2.0): every table structure our helpers produce is accepted, a Raiden fix changes the simulation as expected,
// and the formula matches the engine's tables to GO's data. Skipped when the engine files are missing or older.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { allCharacterKeys, type CharacterKey } from '@genshin-optimizer/gi/consts'
import { type CharacterCorrection, CORRECTIONS_MIN_OSIM, osimVersionAtLeast, type TalentsManifest } from '@osim/core'
import { setFormulaCorrections } from '@osim/inventory'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
  correctionDefaults,
  correctionToEngine,
  mapTableRows,
  newCorrection,
  toFormulaCorrection,
  validateWorkshopItem,
  workshopCustomContent,
} from './index'

type Engine = Record<string, (...args: string[]) => unknown>
const g = globalThis as unknown as Engine & {
  Go: new () => { importObject: WebAssembly.Imports; run(i: WebAssembly.Instance): Promise<void> }
}
const engineDir = path.resolve(process.cwd(), 'apps/web/public/engine')
const read = (f: string) =>
  fs.existsSync(path.join(engineDir, f)) ? fs.readFileSync(path.join(engineDir, f), 'utf8') : undefined
const version = JSON.parse(read('version.json') ?? '{}') as { osim?: string | null }
const manifestText = read('talents.json')
const ready =
  !!manifestText &&
  fs.existsSync(path.join(engineDir, 'main.wasm')) &&
  osimVersionAtLeast(version.osim, CORRECTIONS_MIN_OSIM)
const manifest = (ready ? JSON.parse(manifestText!) : { version: 1, engine: '', characters: {} }) as TalentsManifest

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const fix = (character: CharacterKey, patch: Partial<CharacterCorrection> = {}): CharacterCorrection => ({
  ...newCorrection(character),
  id: `wsx_${character}`,
  ...meta,
  ...patch,
})
const scaled = (values: unknown, f: number) => mapTableRows(values, (r) => r.map((x) => Math.round(x * f * 1e6) / 1e6))
const isError = (v: unknown) => typeof v === 'string' && v.startsWith('{') && 'error' in JSON.parse(v)

/** GO key of a manifest (gcsim) key: normalized names match; travelers map to Traveler<Element>. */
function goKey(gcsim: string): CharacterKey | undefined {
  const trav = /^(?:aether|lumine)(\w+)$/.exec(gcsim)?.[1]
  const n = trav ? `traveler${trav}` : gcsim
  return allCharacterKeys.find((k) => k.toLowerCase() === n)
}

function run(
  cfg: string,
  n: number,
): { statistics: { dps: { mean: number } }; character_details: { name: string; snapshot: number[] }[] } {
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

beforeAll(async () => {
  if (!ready) return
  vm.runInThisContext(read('wasm_exec.js')!, { filename: 'wasm_exec.js' })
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
  setFormulaCorrections([])
})

describe.skipIf(!ready)('corrections in the real engine', () => {
  test('every table of every character, edited with our helpers, registers', () => {
    const corrections: CharacterCorrection[] = []
    for (const [gcsim, entry] of Object.entries(manifest.characters)) {
      if (gcsim.startsWith('aether')) continue // the GO traveler key corrects aether + lumine together
      const key = goKey(gcsim)
      if (!key) continue
      const talents = Object.fromEntries(entry.tables.map((t) => [t.name, scaled(t.values, 1.1)]))
      const c = fix(key, { talents })
      expect(validateWorkshopItem(c).issues, gcsim).toEqual([])
      corrections.push(c)
    }
    expect(corrections.length).toBeGreaterThan(100)
    const json = workshopCustomContent(corrections, { customSlots: {} })!
    expect(g['registerCustomContent']!(json)).toBe('')
    const info = JSON.parse(g['osimInfo']!() as string)
    expect(info.corrections).toBe(true)
    expect(info.corrected.length).toBeGreaterThan(100)
    // a wrong structure is reported per character (§4 error JSON, kind "correction")
    const bad = JSON.parse(
      g['registerCustomContent']!(
        JSON.stringify({ corrections: [{ character: 'raidenshogun', tables: { attack: [[1]] } }] }),
      ) as string,
    )
    expect(bad.items[0]).toMatchObject({ kind: 'correction', id: 'raidenshogun' })
    g['registerCustomContent']!('')
  })

  test('Raiden: base ATK +10% raises her base ATK and DPS; C2 off lowers it', () => {
    const d = correctionDefaults('RaidenShogun')!
    const setup = `raidenshogun char lvl=90/90 cons=2 talent=9,9,9;
raidenshogun add weapon="thecatch" refine=5 lvl=90/90;
raidenshogun add set="emblemofseveredfate" count=4;
raidenshogun add stats hp=4780 atk=311 atk%=0.466 electro%=0.466 cr=0.311 atk%=0.2 cr=0.3 cd=0.8 er=0.5;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
energy every interval=480,720 amount=1;
options iteration=5 duration=30 swap_delay=12;
active raidenshogun;
while 1 { raidenshogun skill, burst, attack:4, charge, attack:4, charge, attack:3; }`
    const sim = (c: CharacterCorrection | null) => {
      const json = c
        ? workshopCustomContent([c], { customSlots: {}, gcsimKeys: { RaidenShogun: 'raidenshogun' } })
        : null
      expect(g['registerCustomContent']!(json ?? '')).toBe('')
      const r = run(setup, 5)
      return { dps: r.statistics.dps.mean, baseAtk: r.character_details[0]!.snapshot.at(-2)! }
    }
    const plain = sim(null)
    const atk = sim(fix('RaidenShogun', { base: { atk: d.atk * 1.1 } }))
    // character base ATK only (the weapon's base ATK is not scaled)
    expect(atk.baseAtk - plain.baseAtk).toBeCloseTo(d.atk * 0.1, 3)
    expect(atk.dps).toBeGreaterThan(plain.dps)
    const c2off = sim(fix('RaidenShogun', { cons: { '2': { builtIn: false, buffIds: [] } } }))
    expect(c2off.dps).toBeLessThan(plain.dps)
    // the engine JSON is what the editor stores, converted (§5.5)
    expect(
      correctionToEngine(
        fix('RaidenShogun', { base: { atk: d.atk * 1.1 }, cons: { '2': { builtIn: false, buffIds: [] } } }),
      ),
    ).toEqual({
      character: 'RaidenShogun',
      baseFactor: { atk: expect.closeTo(1.1, 9) },
      disabledCons: [2],
    })
  })

  test('formula: most engine tables match GO data; Raiden burstBase does', () => {
    let rows = 0
    let applied = 0
    for (const [gcsim, entry] of Object.entries(manifest.characters)) {
      if (gcsim.startsWith('aether')) continue
      const key = goKey(gcsim)
      if (!key) continue
      const talents = Object.fromEntries(entry.tables.map((t) => [t.name, scaled(t.values, 1.1)]))
      const [report] = setFormulaCorrections([toFormulaCorrection(fix(key, { talents }), manifest)])
      for (const t of report?.tables ?? []) {
        rows += t.rows
        applied += t.applied
      }
    }
    const [raiden] = setFormulaCorrections([
      toFormulaCorrection(
        fix('RaidenShogun', {
          talents: {
            burstBase: scaled(
              manifest.characters['raidenshogun']!.tables.find((t) => t.name === 'burstBase')!.values,
              2,
            ),
          },
        }),
        manifest,
      ),
    ])
    expect(raiden?.tables[0]).toEqual({ name: 'burstBase', rows: 1, applied: 1 })
    setFormulaCorrections([])
    console.info(`formula: ${applied} of ${rows} engine table rows match GO's data`)
    expect(applied / rows).toBeGreaterThan(0.5)
  })
})
