// View model of the Workshop character's "Stats" / "Stats in teams" cards: the stat grid's fields and units, where a
// team's stats come from, weapon / set, start stats of a run, previews and saving an edited script line.
import type { CustomCharacter, CustomCharacterSetup, MemberKey, Team } from '@osim/core'
import { findScriptStatsLine } from '@osim/optimizer'
import { GCSIM_STAT_ORDER, withAddedStats } from '@osim/results'
import { customStatsLine, typicalStats } from '@osim/workshop'
import { empyreanSojourn, pingmoCharacter, pingmoPolearm } from '@osim/workshop/testing'
import { describe, expect, test } from 'vitest'
import { memberStatSource } from '../team/memberStats'
import {
  addUpTeams,
  editedLineStats,
  fromFieldValue,
  gearView,
  memberStartStats,
  namesText,
  previewView,
  sameStats,
  scriptStatsNote,
  scriptStatsSave,
  startStatsView,
  statFields,
  statSourceView,
  statsCopySources,
  statsSummary,
  teamsWithMember,
  toFieldValue,
  withStatValue,
} from './statsModel'

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const pingmoWith = (setup: Partial<CustomCharacterSetup>): CustomCharacter => {
  const p = pingmoCharacter()
  return { ...p, simulation: { ...p.simulation, setup: { ...p.simulation.setup, ...setup } } }
}
const team = (patch: Partial<Team> = {}): Team => ({
  id: 'team_a',
  name: 'Keqing · Pingmo (beta)',
  members: ['Keqing', PINGMO, 'Durin', 'Nicole'],
  loadouts: {},
  scriptId: 'script_a',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch,
})
const LINE_A =
  'pingmo add stats hp=5079 atk=329 atk%=0.4659 hydro%=0.466 er=0.2751 cr=0.7465 cd=1.2716 hp%=0.105 def%=0.073 def=44;'
const ROTATION_A = `keqing char lvl=90/90 cons=0 talent=9,9,9;\n${LINE_A}\nwhile 1 { pingmo skill; keqing burst; }`

/** A gcsim result character with a start snapshot (gcsim stat order) and added stats. */
function resultChar(name: string, snap: Record<string, number>, added: Record<string, number> = {}) {
  return {
    name,
    element: name === 'pingmo' ? 'hydro' : 'electro',
    snapshot: GCSIM_STAT_ORDER.map((k) => snap[k] ?? 0),
    stats: GCSIM_STAT_ORDER.map((k) => added[k] ?? 0),
  }
}
const PINGMO_START = {
  hp: 21_000,
  atk: 2_200,
  def: 900,
  base_hp: 15_000,
  base_atk: 1_000,
  base_def: 800,
  er: 1.2751,
  cr: 1.05,
  cd: 1.9,
  'hydro%': 0.616,
}
const RESULT = {
  character_details: [resultChar('keqing', { cr: 0.6, cd: 1.5 }), resultChar('pingmo', PINGMO_START)],
}

describe('stat grid', () => {
  test('fields: the main stats with the own element, the rest under "More stats"', () => {
    const { main, more } = statFields('hydro')
    expect(main.map((f) => f.label)).toEqual([
      'HP',
      'ATK',
      'DEF',
      'HP%',
      'ATK%',
      'DEF%',
      'Energy Recharge',
      'Elemental Mastery',
      'CRIT Rate',
      'CRIT DMG',
      'Hydro DMG Bonus',
    ])
    expect(main.find((f) => f.key === 'er')?.hint).toBe('without the base 100%')
    expect(main.filter((f) => f.percent).map((f) => f.key)).toEqual(['hp%', 'atk%', 'def%', 'er', 'cr', 'cd', 'hydro%'])
    expect(more.map((f) => f.key)).toEqual(['pyro%', 'electro%', 'cryo%', 'anemo%', 'geo%', 'dendro%', 'phys%', 'heal'])
    // DMG Bonus / ATK SPD only when a copied line has them
    expect(statFields('hydro', { 'dmg%': 0.1 }).more.at(-1)?.label).toBe('DMG Bonus (all)')
  })

  test('percent fields show percentages and store fractions, without float noise', () => {
    expect(toFieldValue('cr', 0.7465)).toBe(74.65)
    expect(toFieldValue('cd', 1.2716)).toBe(127.16)
    expect(toFieldValue('er', 0.07)).toBe(7)
    expect(toFieldValue('atk%', 0.1 + 0.2)).toBe(30)
    expect(toFieldValue('hp', 5079)).toBe(5079)
    expect(toFieldValue('cr', undefined)).toBeNull()
    expect(fromFieldValue('cr', 74.65)).toBe(0.7465)
    expect(fromFieldValue('er', 7)).toBe(0.07)
    expect(fromFieldValue('cd', 127.16)).toBe(1.2716)
    // rounded as the line writes it: two decimals of a percentage, one of a flat stat
    expect(fromFieldValue('cr', 74.6549)).toBe(0.7465)
    expect(fromFieldValue('em', 186.54)).toBe(186.5)
    for (const v of [0.7465, 0.466, 0.0551, 1.664, 0.105, 0.073]) expect(fromFieldValue('cr', toFieldValue('cr', v) ?? 0)).toBe(v)
  })

  test('setting and clearing a stat', () => {
    expect(withStatValue({ cr: 0.5, cd: 1 }, 'cr', 0.6)).toEqual({ cr: 0.6, cd: 1 })
    expect(withStatValue({ cr: 0.5, cd: 1 }, 'cr', null)).toEqual({ cd: 1 })
    expect(withStatValue({ cr: 0.5 }, 'cr', 0)).toEqual({})
    expect(withStatValue({}, 'em', 40)).toEqual({ em: 40 })
  })

  test('summary and comparison as the config line writes them', () => {
    expect(statsSummary(typicalStats('hydro'))).toBe(
      'HP 4,780 · ATK 311 · ATK% 66.6% · Energy Recharge 20% · Elemental Mastery 40 · CRIT Rate 61.1% · CRIT DMG 80% · Hydro DMG Bonus 46.6%',
    )
    expect(statsSummary({})).toBe('no stats')
    expect(sameStats({ cr: 0.5, cd: 0 }, { cr: 0.50001 })).toBe(true)
    expect(sameStats({ cr: 0.5 }, { cr: 0.6 })).toBe(false)
  })

  test('a custom stats line reads back as the same values (roll optimizer parser)', () => {
    const stats = { hp: 5079, atk: 329, 'atk%': 0.565, 'hydro%': 0.466, er: 0.388, cr: 0.416, cd: 1.664, def: 44 }
    const line = customStatsLine('pingmo', stats) ?? ''
    const found = findScriptStatsLine(line, 'pingmo')
    expect('line' in found ? found.line.stats : found).toEqual(stats)
  })
})

describe('where the stats come from', () => {
  const items = (setup: Partial<CustomCharacterSetup>) => [pingmoWith(setup)]
  const view = (rotation: string, setup: Partial<CustomCharacterSetup>, scriptLine?: number) => {
    const its = items(setup)
    const source = memberStatSource({ team: team(), member: PINGMO, rotation, items: its })
    return statSourceView(source, its[0] as CustomCharacter, scriptLine)
  }

  test("the team's script line (as the Script tab numbers it), the Workshop setting, both, none", () => {
    // rotation line 2 = the Script tab's line 32 when the generated lines take 1–30
    expect(view(ROTATION_A, { stats: 'none' }, 32)).toMatchObject({
      text: "The team's script, line 32",
      tone: 'normal',
      usesWorkshop: true,
      line: { lineNumber: 2 },
    })
    // the config could not be generated (or is still loading): no number
    expect(view(ROTATION_A, { stats: 'none' }).text).toBe("The team's script")
    expect(view(ROTATION_A, { stats: 'typical' }, 32)).toMatchObject({
      text: "The team's script, line 32, and the Workshop's typical stats: they add up",
      tone: 'warn',
    })
    expect(view(ROTATION_A, { stats: 'custom', customStats: { cr: 0 } })).toMatchObject({ tone: 'normal' })
    expect(view('while 1 { pingmo skill; }', { stats: 'custom', customStats: { cr: 0.5 } })).toEqual({
      text: "The Workshop's custom stats",
      tone: 'normal',
      usesWorkshop: true,
    })
    expect(view('while 1 { pingmo skill; }', { stats: 'none' }).text).toBe(
      'None: no Workshop stats and no stats line in the script (no artifact stats)',
    )
  })

  test("built by the script; a statement that cannot be read; loading", () => {
    const built = view(`pingmo char lvl=90/90 cons=6 talent=1,10,10;\n${LINE_A}\n`, { stats: 'typical' }, 31)
    expect(built.text).toBe(
      'Built by the script (its own "pingmo char" line), stats from the script\'s "pingmo add stats" statement (line 31); the Workshop stats and defaults are not used',
    )
    expect(built.usesWorkshop).toBe(false)
    expect(built.line?.lineNumber).toBe(2)
    const two = view(`${LINE_A}\npingmo add stats cr=0.1;\n`, { stats: 'typical' })
    expect(two.tone).toBe('danger')
    expect(two.text).toMatch(/^The script's stats cannot be read: .*2 "add stats" statements.*\(the Workshop's typical stats apply too\)$/)
    expect(statSourceView(undefined, pingmoWith({}))).toEqual({
      text: 'Loading the script…',
      tone: 'muted',
      usesWorkshop: false,
    })
  })

  test('"Copy from" lists the teams whose script line can be read', () => {
    const its = items({ stats: 'none' })
    const rows = [
      { team: team(), source: memberStatSource({ team: team(), member: PINGMO, rotation: ROTATION_A, items: its }) },
      { team: team({ id: 'team_b', name: 'No line' }), source: memberStatSource({ team: team(), member: PINGMO, rotation: '', items: its }) },
      { team: team({ id: 'team_c', name: 'Loading' }), source: undefined },
    ]
    expect(statsCopySources(rows)).toEqual([
      {
        teamId: 'team_a',
        teamName: 'Keqing · Pingmo (beta)',
        stats: {
          hp: 5079,
          atk: 329,
          def: 44,
          'hp%': 0.105,
          'atk%': 0.4659,
          'def%': 0.073,
          er: 0.2751,
          cr: 0.7465,
          cd: 1.2716,
          'hydro%': 0.466,
        },
      },
    ])
  })

  test('teams where Workshop stats would add up with the script line (not script-built ones)', () => {
    const its = items({ stats: 'none' })
    const src = (rotation: string) => memberStatSource({ team: team(), member: PINGMO, rotation, items: its })
    const rows = [
      { team: team(), source: src(ROTATION_A) },
      { team: team({ id: 'team_b', name: 'Two lines' }), source: src(`${LINE_A}\npingmo add stats cr=0.1;\n`) },
      { team: team({ id: 'team_c', name: 'Built' }), source: src(`pingmo char lvl=90/90 cons=6 talent=1,10,10;\n${LINE_A}\n`) },
      { team: team({ id: 'team_d', name: 'No line' }), source: src('') },
      { team: team({ id: 'team_e', name: 'Loading' }), source: undefined },
    ]
    expect(addUpTeams(rows)).toEqual(['Keqing · Pingmo (beta)', 'Two lines'])
    expect(namesText([])).toBe('')
    expect(namesText(['A'])).toBe('A')
    expect(namesText(['A', 'B'])).toBe('A and B')
    expect(namesText(['A', 'B', 'C'])).toBe('A, B and C')
  })

  test('teams with the character', () => {
    const other = team({ id: 'team_x', members: ['Keqing'] })
    expect(teamsWithMember([team(), other], PINGMO).map((t) => t.id)).toEqual(['team_a'])
  })
})

describe('weapon and set', () => {
  const items = [pingmoWith({}), pingmoPolearm(), empyreanSojourn()]
  test("the team's overrides (beta weapon with refinement, beta set) or the Workshop default", () => {
    const withOverrides = team({
      weaponOverrides: { [PINGMO]: { weaponId: 'wsw_pingmo_polearm', refinement: 5 } },
      setOverrides: { [PINGMO]: { kind: '4pc', set: { kind: 'beta', setId: 'wsa_empyrean' } } },
    })
    const g = gearView({ team: withOverrides, member: PINGMO, item: pingmoWith({}), items, scriptBuilt: false })
    expect(g).toEqual({
      weapon: `${pingmoPolearm().name} R5`,
      set: `${empyreanSojourn().name} ×4`,
      weaponFrom: 'team',
      setFrom: 'team',
    })
    expect(gearView({ team: team(), member: PINGMO, item: pingmoWith({}), items, scriptBuilt: false })).toEqual({
      weapon: 'Favonius Lance R3',
      set: 'No set',
      weaponFrom: 'workshop',
      setFrom: 'workshop',
    })
    const homa = pingmoWith({ weapon: 'staffofhoma', refine: 1, set: 'emblemofseveredfate' })
    expect(gearView({ team: team(), member: PINGMO, item: homa, items, scriptBuilt: false })).toMatchObject({
      weapon: 'Staff of Homa R1',
      set: 'Emblem of Severed Fate ×4',
    })
    expect(gearView({ team: withOverrides, member: PINGMO, item: homa, items, scriptBuilt: true })).toMatchObject({
      weaponFrom: 'script',
      setFrom: 'script',
    })
  })
})

describe('start stats', () => {
  // the Results screen's context (team/results resultContextFor): member → gcsim key
  const ctx = { gcsimKeys: { Keqing: 'keqing', [PINGMO]: 'pingmo' } }
  test("the member's start stats are found by its gcsim key", () => {
    const start = memberStartStats(RESULT, { ctx, member: PINGMO, gcsimKey: 'pingmo' })
    expect(start).toMatchObject({ cr: 1.05, cd: 1.9, atk: 2200, hp: 21000, er: 1.2751 })
    expect(memberStartStats(RESULT, { ctx, member: PINGMO, gcsimKey: undefined })?.cr).toBe(1.05)
    // the key a script `char` line gives the member wins
    expect(memberStartStats(RESULT, { ctx: { gcsimKeys: {} }, member: PINGMO, gcsimKey: 'pingmo' })?.cr).toBe(1.05)
    expect(memberStartStats({ character_details: [] }, { ctx, member: PINGMO, gcsimKey: 'pingmo' })).toBe(undefined)
  })

  test('CRIT Rate, CRIT DMG, ATK, HP, ER and the own element; CRIT Rate over 100% is called out', () => {
    const start = memberStartStats(RESULT, { ctx, member: PINGMO, gcsimKey: 'pingmo' })
    if (!start) throw new Error('no start stats')
    expect(startStatsView(start, 'hydro')).toEqual([
      { key: 'cr', label: 'CRIT Rate', value: '105.0%', warn: '5.0% over 100%' },
      { key: 'cd', label: 'CRIT DMG', value: '190.0%' },
      { key: 'atk', label: 'ATK', value: '2,200' },
      { key: 'hp', label: 'HP', value: '21,000' },
      { key: 'er', label: 'Energy Recharge', value: '127.5%' },
      { key: 'dmg', label: 'Hydro DMG', value: '61.6%' },
    ])
    // after lowering CRIT Rate 74.65% → 64.65% and ATK% by 10%: exact in gcsim's model
    const after = withAddedStats(start, { cr: 0.7465, 'atk%': 0.4659 }, { cr: 0.6465, 'atk%': 0.3659 })
    const p = previewView(start, after, 'hydro')
    expect(p.find((s) => s.key === 'cr')).toEqual({
      key: 'cr',
      label: 'CRIT Rate',
      value: '95.0%',
      before: '105.0%',
      changed: true,
    })
    expect(p.find((s) => s.key === 'atk')).toMatchObject({ before: '2,200', value: '2,100', changed: true })
    expect(p.find((s) => s.key === 'hp')).toMatchObject({ value: '21,000', changed: false })
  })
})

describe('saving an edited script line', () => {
  const found = findScriptStatsLine(ROTATION_A, 'pingmo')
  if (!('line' in found)) throw new Error(found.problem)
  const line = found.line
  const opened = { version: 2, rotation: ROTATION_A, line }

  test('the statement replaced in the rotation; a cleared stat is written as 0', () => {
    const edited = { ...line.stats, cr: 0.7, cd: 1.3 } as Record<string, number>
    delete edited['def']
    const plan = scriptStatsSave({ opened, latest: { n: 2, rotation: ROTATION_A }, edited })
    expect(plan.kind).toBe('save')
    if (plan.kind !== 'save') return
    expect(plan.text).toBe(
      'pingmo add stats hp=5079 atk=329 atk%=0.4659 hydro%=0.466 er=0.2751 cr=0.7 cd=1.3 hp%=0.105 def%=0.073 def=0;',
    )
    expect(plan.rotation).toBe(ROTATION_A.replace(LINE_A, plan.text))
    expect(editedLineStats(line, { cr: 0.5 })).toMatchObject({ cr: 0.5, cd: 0, def: 0 })
    // a new stat is appended
    const em = scriptStatsSave({ opened, latest: { n: 2, rotation: ROTATION_A }, edited: { ...line.stats, em: 40 } })
    expect(em.kind === 'save' ? em.text : '').toMatch(/def=44 em=40;$/)
  })

  test('nothing changed: same; the script changed since the editor opened: refused', () => {
    expect(scriptStatsSave({ opened, latest: { n: 2, rotation: ROTATION_A }, edited: { ...line.stats } })).toEqual({
      kind: 'same',
    })
    const edited = { ...line.stats, cr: 0.7 }
    expect(scriptStatsSave({ opened, latest: { n: 3, rotation: ROTATION_A }, edited })).toEqual({
      kind: 'changed',
      message:
        "Not saved: the team's script changed since the editor was opened (v2 → v3). Cancel and edit again to start from the current script.",
    })
    expect(scriptStatsSave({ opened, latest: { n: 2, rotation: `${ROTATION_A}\n` }, edited }).kind).toBe('changed')
    expect(scriptStatsSave({ opened, latest: undefined, edited }).kind).toBe('changed')
    expect(scriptStatsNote('Pingmo')).toBe("Pingmo's stats edited in the Workshop")
  })
})
