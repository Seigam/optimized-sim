// Team Overview, Workshop member cards: the stats line (where the artifact stats come from) and the CR / CD / ER chips
// from the latest run's start stats. Pingmo as in the maintainer's teams: an engine-bound Workshop character whose
// stats the team script writes (`pingmo add stats …;`).
import type { CustomCharacter, MemberKey } from '@osim/core'
import { GCSIM_STAT_ORDER, resultMembers, type StartStats } from '@osim/results'
import { pingmoCharacter } from '@osim/workshop/testing'
import { describe, expect, test } from 'vitest'
import { type MemberStatSource, memberStatSource } from '../memberStats'
import {
  editorLine,
  runStatsView,
  START_STATS_TITLE,
  type StatSourceView,
  startStatChips,
  startStatsByMember,
  statSourceView,
} from './workshopStatsModel'

const PINGMO: MemberKey = 'custom:wsc_pingmo'
const team = { members: ['Keqing', PINGMO, 'Durin', 'Nicole'] as MemberKey[] }
const LINE =
  'pingmo add stats hp=5079 atk=329 atk%=0.4659 hydro%=0.466 er=0.2751 cr=0.7465 cd=1.2716 hp%=0.105 def%=0.073 def=44;'
const withScriptLine = `# rotation\n\n${LINE}\nwhile 1 { pingmo skill; keqing burst; }`

const pingmo = (stats: 'typical' | 'none' | 'custom', customStats?: Record<string, number>): CustomCharacter => {
  const p = pingmoCharacter()
  return {
    ...p,
    simulation: { ...p.simulation, setup: { ...p.simulation.setup, stats, ...(customStats ? { customStats } : {}) } },
  }
}
const lineOf = (v: StatSourceView) => v.parts.map((p) => p.text).join('')
const view = (item: CustomCharacter, rotation: string, rotationFrom: number | null = 30) => {
  const source = memberStatSource({ team, member: PINGMO, rotation, items: [item] })
  const n = source.script && 'line' in source.script ? source.script.lineNumber : undefined
  return statSourceView({
    source,
    item,
    name: 'Pingmo',
    scriptLine: n !== undefined ? editorLine(n, rotationFrom ?? undefined) : undefined,
  })
}

describe('stats line', () => {
  test("the team's script writes the stats (the Workshop item has none): the Script tab's line", () => {
    const v = view(pingmo('none'), withScriptLine)
    // rotation line 3 = editor line 32 when the rotation starts on line 30
    expect(lineOf(v)).toBe("Stats: the team's script (line 32)")
    expect(v.tone).toBe('muted')
    expect(v.parts.map((p) => p.kind)).toEqual(['text', 'script'])
    expect(v.title).toBe(
      `Pingmo's artifact stats are the script's "pingmo add stats …;" statement (line 32); the Workshop item adds none.`,
    )
    // config not generated → no number
    expect(lineOf(view(pingmo('none'), withScriptLine, null))).toBe("Stats: the team's script")
  })

  test('Workshop stats and a script statement add up (warn)', () => {
    const v = view(pingmo('typical'), withScriptLine)
    expect(lineOf(v)).toBe("Stats: Workshop item (typical) + the team's script (line 32) — they add up")
    expect(v.tone).toBe('warn')
    expect(v.parts.map((p) => p.kind)).toEqual(['text', 'workshop', 'text', 'script', 'text'])
    expect(v.title).toBe(
      `gcsim adds up both: the script's "pingmo add stats …;" statement (line 32) and the Workshop item's typical stats. If the statement is the whole build, set the Workshop item's stats to None.`,
    )
    expect(lineOf(view(pingmo('custom', { cr: 0.3 }), withScriptLine))).toBe(
      "Stats: Workshop item (custom) + the team's script (line 32) — they add up",
    )
    // "custom" without values adds nothing: the script alone
    expect(lineOf(view(pingmo('custom', { cr: 0 }), withScriptLine))).toBe("Stats: the team's script (line 32)")
  })

  test('the Workshop item only', () => {
    const rotation = 'while 1 { pingmo skill; }'
    const typical = view(pingmo('typical'), rotation)
    expect(lineOf(typical)).toBe('Stats: Workshop item · typical')
    expect(typical.tone).toBe('muted')
    expect(typical.parts.map((p) => p.kind)).toEqual(['text', 'workshop'])
    expect(typical.title).toMatch(/would add up with them/)
    expect(lineOf(view(pingmo('custom', { cr: 0.3 }), rotation))).toBe('Stats: Workshop item · custom')
  })

  test('no stats anywhere (warn)', () => {
    for (const item of [pingmo('none'), pingmo('custom', {})]) {
      const v = view(item, 'while 1 { pingmo skill; }')
      expect(lineOf(v)).toBe('No artifact stats: the Workshop item has none and the script adds none')
      expect(v.tone).toBe('warn')
      expect(v.parts.filter((p) => p.kind !== 'text').map((p) => p.text)).toEqual(['Workshop item', 'script'])
      expect(v.title).toBe(
        `Pingmo is simulated without artifact stats. Choose stats in the Workshop item, or write "pingmo add stats …;" in the team's script.`,
      )
    }
  })

  test('built by the script', () => {
    const rotation = `pingmo char lvl=90/90 cons=2 talent=9,9,9;\npingmo add weapon="favoniuslance" refine=3 lvl=90/90;\n${LINE}\n`
    const v = view(pingmo('typical'), rotation)
    expect(lineOf(v)).toBe('Built by the script')
    expect(v.parts.map((p) => p.kind)).toEqual(['script'])
    expect(v.tone).toBe('muted')
    expect(v.title).toBe(
      `The script's own "pingmo char" line writes Pingmo's build: the Workshop item's setup and stats are not used. Its stats are the script's "pingmo add stats" statement (line 32).`,
    )
  })

  test('a statement that cannot be read: the problem in the tooltip', () => {
    const rotation = `pingmo add stats cr=0.3;\npingmo add stats cd=0.6;\nwhile 1 { pingmo skill; }`
    const v = view(pingmo('none'), rotation)
    expect(lineOf(v)).toBe("Stats: the team's script — check its stats statement")
    expect(v.tone).toBe('warn')
    expect(v.title).toMatch(/^The script writes pingmo's stats in 2 "add stats" statements/)
    const typical = view(pingmo('typical'), rotation)
    expect(lineOf(typical)).toBe("Stats: Workshop item (typical) + the team's script — check its stats statement")
    expect(typical.title).toMatch(/\. gcsim adds the script's stats up with the Workshop item's typical stats\. If /)
  })

  test('without the item: the source alone decides', () => {
    const source: MemberStatSource = { gcsimKey: 'pingmo', workshop: 'typical', scriptBuilt: false, script: undefined }
    expect(lineOf(statSourceView({ source, item: undefined, name: 'Pingmo' }))).toBe('Stats: Workshop item · typical')
    const none = { ...source, workshop: 'none' as const }
    expect(lineOf(statSourceView({ source: none, item: undefined, name: 'Pingmo' }))).toMatch(/^No artifact stats/)
  })

  test('editor line: the rotation starts after the generated lines', () => {
    expect(editorLine(3, 30)).toBe(32)
    expect(editorLine(1, 1)).toBe(1)
    expect(editorLine(3, undefined)).toBeUndefined()
  })
})

// the maintainer's latest run: Pingmo CR 101.7% / CD 215.6% / ER 127.5% at the start
const zeroDmg = { pyro: 0, hydro: 0, cryo: 0, electro: 0, anemo: 0, geo: 0, dendro: 0, physical: 0 }
const pingmoStart: StartStats = {
  hp: 19717,
  atk: 2240,
  def: 880,
  baseHp: 14000,
  baseAtk: 1000,
  baseDef: 760,
  em: 0,
  er: 1.2751,
  cr: 1.017,
  cd: 2.1556,
  heal: 0,
  dmg: { ...zeroDmg, hydro: 0.466 },
  allDmg: 0,
  atkSpd: 0,
}

/** gcsim's snapshot array (stat order of the engine) from a few values */
const snapshot = (values: Record<string, number>) => GCSIM_STAT_ORDER.map((k) => (k in values ? (values[k] ?? 0) : 0))

describe('run chips', () => {
  test('CR / CD / ER with their bases; CRIT Rate above 100% warns', () => {
    const chips = startStatChips(pingmoStart)
    expect(chips.map((c) => `${c.label} ${c.value}`)).toEqual(['CR 101.7%', 'CD 215.6%', 'ER 127.5%'])
    expect(chips[0]?.tone).toBe('warn')
    expect(chips[0]?.title).toMatch(/^1\.7% over 100% at the start: the part over 100% does nothing/)
    expect(chips[1]?.tone).toBeUndefined()
    expect(startStatChips({ ...pingmoStart, cr: 0.75 })[0]?.tone).toBeUndefined()
  })

  test('start stats by member: Workshop characters by their gcsim key', () => {
    const result = {
      character_details: [
        { name: 'keqing', element: 'electro', snapshot: snapshot({ cr: 0.6, cd: 1.5, er: 1.1 }) },
        { name: 'pingmo', element: 'hydro', snapshot: snapshot({ cr: 1.017, cd: 2.1556, er: 1.2751, atk: 2240 }) },
        { name: 'durin', element: 'pyro' },
      ],
    }
    const starts = startStatsByMember(
      resultMembers(result, { gcsimKeys: { Keqing: 'keqing', [PINGMO]: 'pingmo', Durin: 'durin' } }),
    )
    expect(starts.get(PINGMO)?.cr).toBeCloseTo(1.017, 6)
    expect(starts.get(PINGMO)?.atk).toBe(2240)
    expect(starts.get('Keqing')?.er).toBeCloseTo(1.1, 6)
    // no snapshot (an older engine) → not there
    expect(starts.has('Durin')).toBe(false)
  })

  test('states: loading, never ran, no stats for the member, chips (up to date or from an older run)', () => {
    const starts = new Map([[PINGMO, pingmoStart]])
    expect(runStatsView({ run: undefined, starts, member: PINGMO })).toEqual({ kind: 'loading' })
    expect(runStatsView({ run: null, starts: undefined, member: PINGMO })).toEqual({
      kind: 'message',
      text: 'Simulate to see stats',
    })
    expect(runStatsView({ run: { stale: false }, starts: undefined, member: PINGMO })).toEqual({ kind: 'loading' })
    expect(runStatsView({ run: { stale: false }, starts: new Map(), member: PINGMO })).toMatchObject({
      kind: 'message',
      text: 'Run again to see stats',
    })
    const fresh = runStatsView({ run: { stale: false }, starts, member: PINGMO })
    expect(fresh).toMatchObject({ kind: 'chips', stale: false, title: START_STATS_TITLE })
    const old = runStatsView({ run: { stale: true, summary: 'The script changed' }, starts, member: PINGMO })
    expect(old).toMatchObject({ kind: 'chips', stale: true })
    expect(old.kind === 'chips' ? old.title : '').toBe(
      'At the start of the latest run (before buffs that start later). The run is out of date: The script changed',
    )
  })
})
