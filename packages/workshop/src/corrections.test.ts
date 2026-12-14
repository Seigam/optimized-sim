// Character corrections: defaults, validation, engine JSON (engine/OSIM.md §5.5), summaries and table helpers.
import type { CharacterCorrection, CustomBuff, TalentsManifest, WorkshopItem } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  activeCorrection,
  correctionBuffs,
  correctionDefaults,
  correctionDiff,
  correctionSummary,
  correctionTableIssues,
  correctionToEngine,
  isEmptyCorrection,
  manifestTables,
  mapTableRows,
  newCorrection,
  newPermanentBuff,
  normalizeCorrection,
  sameTableShape,
  setTableRow,
  tableRows,
  teamCorrections,
  toFormulaCorrection,
  validateWorkshopItem,
  workshopCustomContent,
} from './index'

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const fix = (patch: Partial<CharacterCorrection> = {}): CharacterCorrection => ({
  ...newCorrection('RaidenShogun'),
  id: 'wsx_raiden',
  ...meta,
  ...patch,
})
const buff = {
  ...newPermanentBuff(),
  id: 'wsb_c2',
  name: 'C2 rework',
  appliesTo: { character: 'RaidenShogun' },
  ...meta,
} as CustomBuff

const burstBase = [
  4.008, 4.3086, 4.6092, 5.01, 5.3106, 5.6112, 6.012, 6.4128, 6.8136, 7.2144, 7.6152, 8.016, 8.517, 9.018, 9.519,
]
const MANIFEST: TalentsManifest = {
  version: 1,
  engine: 'test',
  characters: {
    raidenshogun: {
      tables: [
        { name: 'burstBase', group: 'burst', labels: ['Musou no Hitotachi Base DMG'], shape: [15], values: burstBase },
        {
          name: 'chargeSword',
          group: 'burst',
          labels: ['Charged Attack DMG', 'Charged Attack DMG'],
          shape: [2, 15],
          values: [burstBase, burstBase],
        },
      ],
    },
    lumineanemo: { tables: [{ name: 'skill', group: 'skill', labels: [''], shape: [15], values: burstBase }] },
    aetheranemo: { tables: [{ name: 'skill', group: 'skill', labels: [''], shape: [15], values: burstBase }] },
  },
}

describe('defaults', () => {
  test("Raiden's level 90 values from GO's data", () => {
    const d = correctionDefaults('RaidenShogun')!
    expect(d.atk).toBeCloseTo(337.24, 1)
    expect(d.hp).toBeGreaterThan(12000)
    expect(d.ascensionStat).toEqual({ key: 'enerRech_', value: 32 })
    expect(d.energyCost).toBe(90)
  })
  test('Travelers use the shared Traveler data', () => {
    expect(correctionDefaults('TravelerAnemo')?.atk).toBeGreaterThan(200)
  })
  test('new corrections are empty, active, and valid', () => {
    const c = fix()
    expect(c.name).toBe('Raiden Shogun fixes')
    expect(c.status).toBe('active')
    expect(isEmptyCorrection(c)).toBe(true)
    expect(validateWorkshopItem(c).ok).toBe(true)
    expect(correctionToEngine(c)).toBeNull()
  })
})

describe('validation', () => {
  test('ranges, ascension stat, tables and constellations', () => {
    const bad = fix({
      base: { atk: -3 },
      ascensionStat: { key: 'banana', value: 10 },
      talents: { burstBase: [1, -2], other: 'x' },
      cons: { '2': { builtIn: false, buffIds: ['wsb_missing'] } },
      energyCost: 0,
    })
    const r = validateWorkshopItem(bad, { items: [buff] })
    const paths = r.issues.map((i) => i.path)
    expect(r.ok).toBe(false)
    expect(paths).toEqual(
      expect.arrayContaining(['base.atk', 'ascensionStat.key', 'talents.burstBase', 'talents.other', 'energyCost']),
    )
    // references are checked separately (after the schema passes)
    const refs = validateWorkshopItem(fix({ cons: { '2': { builtIn: true, buffIds: ['wsb_missing'] } } }), {
      items: [buff],
    })
    expect(refs.issues).toEqual([{ path: 'cons.2.buffIds.0', message: 'C2: an extra effect (buff) no longer exists' }])
    expect(validateWorkshopItem(fix({ character: 'Nobody' as never })).issues[0]?.path).toBe('character')
  })
  test('tables against the engine manifest', () => {
    const t = manifestTables(MANIFEST, 'RaidenShogun')!
    expect(t.gcsimKey).toBe('raidenshogun')
    expect(
      correctionTableIssues({ talents: { burstBase, nope: burstBase, chargeSword: burstBase } }, t.tables).map(
        (i) => i.path,
      ),
    ).toEqual(['talents.nope', 'talents.chargeSword'])
    expect(manifestTables(MANIFEST, 'TravelerAnemo')?.gcsimKey).toBe('lumineanemo')
    expect(manifestTables(MANIFEST, 'Furina')).toBeUndefined()
    expect(manifestTables(null, 'RaidenShogun')).toBeUndefined()
  })
})

describe('engine JSON', () => {
  test('base factors, ascension stat, tables, switched-off constellations, energy', () => {
    const d = correctionDefaults('RaidenShogun')!
    const c = fix({
      base: { atk: d.atk * 1.1, def: d.def },
      ascensionStat: { key: 'critRate_', value: 19.2 },
      talents: { burstBase: burstBase.map((v) => v * 1.2) },
      cons: { '2': { builtIn: false, buffIds: [] }, '4': { builtIn: true, buffIds: [buff.id] } },
      energyCost: 80,
    })
    const e = correctionToEngine(c, { character: 'raidenshogun' })!
    expect(e.character).toBe('raidenshogun')
    expect(e.baseFactor).toEqual({ atk: expect.closeTo(1.1, 9) }) // DEF equals the built-in value: no factor
    expect(e.ascensionStat).toEqual({ stat: 'critRate_', value: 19.2 })
    expect(e.tables?.['burstBase']).toHaveLength(15)
    expect(e.disabledCons).toEqual([2])
    expect(e.energyCost).toBe(80)
    // only the constellation buffs: nothing for the engine's correction list
    expect(correctionToEngine(fix({ cons: { '4': { builtIn: true, buffIds: [buff.id] } } }))).toBeNull()
  })

  test('workshopCustomContent puts active, valid corrections into the document', () => {
    const on = fix({ energyCost: 70 })
    const doc = JSON.parse(
      workshopCustomContent([on], { customSlots: {}, gcsimKeys: { RaidenShogun: 'raidenshogun' } })!,
    )
    expect(doc).toEqual({ version: 1, corrections: [{ character: 'raidenshogun', energyCost: 70 }] })
    expect(workshopCustomContent([fix({ energyCost: 70, status: 'off' })], { customSlots: {} })).toBeNull()
    expect(workshopCustomContent([fix({ energyCost: 70, status: 'draft' })], { customSlots: {} })).toBeNull()
    expect(workshopCustomContent([fix({ energyCost: -1 })], { customSlots: {} })).toBeNull()
    // GO key when no config key is known
    expect(JSON.parse(workshopCustomContent([on], { customSlots: {} })!).corrections[0].character).toBe('RaidenShogun')
  })

  test('formula form carries every engine table of the character', () => {
    const f = toFormulaCorrection(fix({ talents: { burstBase }, base: { hp: 1 } }), MANIFEST)
    expect(f.tables?.builtIn.map((t) => t.name)).toEqual(['burstBase', 'chargeSword'])
    expect(f.base).toEqual({ hp: 1 })
    expect(toFormulaCorrection(fix({ talents: { burstBase } }), null).tables).toBeUndefined()
  })
})

describe('selection', () => {
  const items: WorkshopItem[] = [
    fix({ id: 'wsx_old', updatedAt: 5, energyCost: 60 }),
    fix({ id: 'wsx_new', updatedAt: 9, energyCost: 70 }),
    fix({ id: 'wsx_off', updatedAt: 20, status: 'off' }),
    { ...fix({ id: 'wsx_fur', updatedAt: 3 }), character: 'Furina' },
    buff,
  ]
  test('one active correction per character (the newest), real members only', () => {
    expect(activeCorrection('RaidenShogun', items)?.id).toBe('wsx_new')
    expect(
      teamCorrections(['RaidenShogun', 'custom:wsc_x', 'Furina', 'Bennett'], items).map((x) => [
        x.member,
        x.correction.id,
      ]),
    ).toEqual([
      ['RaidenShogun', 'wsx_new'],
      ['Furina', 'wsx_fur'],
    ])
  })
  test('constellation buffs, missing ones skipped', () => {
    const c = fix({
      cons: { '4': { builtIn: true, buffIds: [buff.id, 'wsb_gone'] }, '1': { builtIn: false, buffIds: [] } },
    })
    expect(correctionBuffs(c, items).map((b) => [b.cons, b.buff.id])).toEqual([[4, buff.id]])
  })
})

describe('summaries and helpers', () => {
  test('summary and diff', () => {
    const a = fix()
    const b = fix({
      base: { atk: 370 },
      talents: { burstBase },
      cons: { '2': { builtIn: false, buffIds: [] }, '4': { builtIn: true, buffIds: [buff.id] } },
      energyCost: 80,
    })
    expect(correctionSummary(b)).toEqual(['base ATK', '1 talent table', 'C2 off', 'C4 +1 effect', 'energy 80'])
    expect(correctionDiff(a, b)).toEqual([
      'Base ATK built-in → 370',
      'Talent table burstBase edited',
      'C2 built-in effect off',
      'C4 extra effects: 1',
      'Energy cost built-in → 80',
    ])
    expect(correctionDiff(b, a)).toContain('Talent table burstBase reset')
  })
  test('normalize drops empty parts', () => {
    expect(normalizeCorrection(fix({ base: {}, talents: {}, cons: { '1': { builtIn: true, buffIds: [] } } }))).toEqual(
      fix(),
    )
  })
  test('table rows', () => {
    const t = [[burstBase], [burstBase, burstBase.map((v) => v * 2)]]
    expect(tableRows(t)).toHaveLength(3)
    const doubled = mapTableRows(t, (r) => r.map((v) => v * 2))
    expect(tableRows(doubled)[2]![0]).toBeCloseTo(4.008 * 4, 9)
    expect(sameTableShape(doubled, t)).toBe(true)
    expect(sameTableShape([burstBase], t)).toBe(false)
    expect(tableRows(setTableRow(t, 1, Array(15).fill(1)))[1]).toEqual(Array(15).fill(1))
  })
})
