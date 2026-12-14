import { scriptSetupOf } from '@osim/config-gen'
import type { CustomBuff, CustomCharacter, CustomEnemy, Team } from '@osim/core'
import { describe, expect, it } from 'vitest'
import { explicitOptions, isDirty } from './draft'
import { buffNeedsExtension, experimentPatch, experimentRows } from './experiment'
import { decorativeIssues, scriptOverrideNote, setupKeyOf, startEnergyScriptMembers } from './scriptSetup'
import { teamSnippets } from './snippets'

const base = {
  version: 1,
  createdAt: 0,
  updatedAt: 0,
  source: '',
  verified: false,
  notes: '',
  status: 'active' as const,
}

const team: Team = {
  id: 't',
  name: 'Raiden National',
  members: ['RaidenShogun', 'Xingqiu', 'Xiangling'],
  loadouts: {},
  scriptId: 's',
  workshop: { buffIds: ['b1'], customCharacterIds: [], enemyId: 'e1' },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
}

const permanent: CustomBuff = {
  ...base,
  id: 'b1',
  name: 'Beta ATK',
  kind: 'buff',
  scope: 'team',
  appliesTo: 'all',
  effects: [{ stat: 'atk_', value: 20 }],
  timing: { kind: 'permanent' },
}
const triggered: CustomBuff = {
  ...permanent,
  id: 'b2',
  name: 'Beta · Electro resonance ×2',
  timing: {
    kind: 'triggered',
    trigger: { event: 'burst', by: 'any' },
    durationS: 12,
    cooldownS: 20,
    maxStacks: 1,
    refresh: 'reset',
  },
}
const enemy: CustomEnemy = {
  ...base,
  id: 'e1',
  name: 'Enemy: Abyss 12-3 twins',
  kind: 'enemy',
  level: 100,
  hp: 'infinite',
  targets: [
    { x: 0, y: 2.4, radius: 1 },
    { x: 2, y: 3, radius: 1 },
  ],
  resist: { pyro: 0.1, hydro: 0.1, electro: 0.1, cryo: 0.1, anemo: 0.1, geo: 0.1, dendro: 0.1, physical: 0.1 },
  freezeResist: 0,
  endWhenDead: false,
}
const custom = { ...base, id: 'c1', name: 'Beta character A', kind: 'character' } as unknown as CustomCharacter

describe('experiment content', () => {
  it('knows which buffs need the engine extension', () => {
    expect(buffNeedsExtension(permanent)).toBe(false)
    expect(buffNeedsExtension(triggered)).toBe(true)
    expect(buffNeedsExtension({ ...permanent, effects: [{ stat: 'burst_dmg_', value: 10 }] })).toBe(true)
    expect(buffNeedsExtension({ ...permanent, scope: 'enemy' })).toBe(true)
  })

  it('lists the rows with selected ones first', () => {
    const rows = experimentRows(team, [triggered, custom, enemy, permanent])
    expect(rows.map((r) => [r.title, r.on])).toEqual([
      ['Enemy: Abyss 12-3 twins', true],
      ['Beta ATK', true],
      ['Beta · Electro resonance ×2', false],
      ['Beta character A', false],
    ])
    expect(rows[0]?.description).toBe('gcsim built-in · 2 targets')
    expect(rows[2]?.description).toBe('Team buff · optimized-sim extension')
    expect(rows[3]?.description).toBe('Custom character · not in team')
    expect(experimentRows({ ...team, members: [...team.members, 'Bennett'] }, [custom])[0]?.blocked).toBeDefined()
  })

  it('patches the team for each kind', () => {
    expect(experimentPatch(team, triggered, true).workshop?.buffIds).toEqual(['b1', 'b2'])
    expect(experimentPatch(team, permanent, false).workshop?.buffIds).toEqual([])
    expect(experimentPatch(team, enemy, false).workshop).toEqual({ buffIds: ['b1'], customCharacterIds: [] })
    const on = experimentPatch(team, custom, true)
    expect(on.members).toEqual(['RaidenShogun', 'Xingqiu', 'Xiangling', 'custom:c1'])
    expect(on.workshop?.customCharacterIds).toEqual(['c1'])
  })
})

describe('snippets', () => {
  const chars = [
    { key: 'raidenshogun', name: 'Raiden Shogun' },
    { key: 'xingqiu', name: 'Xingqiu' },
  ]
  it('builds a loop over the team and guards the burst of the cursor character', () => {
    const [loop, safe, test] = teamSnippets(chars, chars[1] ?? null)
    expect(loop?.text).toBe(
      'active raidenshogun;\nwhile 1 {\n  raidenshogun skill, burst;\n  xingqiu skill, burst;\n}\n',
    )
    expect(loop?.mode).toBe('replace')
    expect(safe?.title).toBe('Xingqiu safe burst')
    expect(safe?.text).toContain('if .xingqiu.burst.ready {')
    expect(test?.description).toContain('Raiden burst window')
    expect(teamSnippets([], null)).toEqual([])
  })
})

describe('script setup notes', () => {
  const members: Team['members'] = ['Keqing', 'Xilonen', 'Durin', 'Nicole']
  const rotation = [
    'keq char lvl=90/90 cons=0 talent=9,9,9;',
    'keq add stats atk=1;',
    'nicole char lvl=90/90 cons=0 talent=1,1,1;',
    'xilonen add stats atk=100;',
    'options iteration=10000;',
    'target lvl=100 resist=0.1;',
    'active keq;',
    'keq skill;',
  ].join('\n')
  const name = (m: string) => m

  it('lists what the script overrides with actions that hand it back', () => {
    const note = scriptOverrideNote(scriptSetupOf({ members }, rotation), { members }, rotation, name)
    expect(note?.message).toBe(
      'From the script: builds for Keqing and Nicole · enemy · options. The generated lines for these are left out.',
    )
    expect(note?.actions.map((a) => a.label)).toEqual([
      'Use inventory builds instead',
      "Use the app's enemy and options instead",
    ])
    expect(note?.actions[0]?.rotation()).toBe(
      [
        'xilonen add stats atk=100;',
        'options iteration=10000;',
        'target lvl=100 resist=0.1;',
        'active keq;',
        'keq skill;',
      ].join('\n'),
    )
    expect(note?.actions[1]?.rotation()).not.toMatch(/options|target/)
    expect(scriptOverrideNote(scriptSetupOf({ members }, 'keq skill;'), { members }, 'keq skill;', name)).toBeNull()
  })

  it('keys the setup by its statements only', () => {
    expect(setupKeyOf(rotation)).toBe(setupKeyOf(`${rotation}\nkeq burst;`))
    expect(setupKeyOf(rotation)).not.toBe(setupKeyOf(rotation.replace('target lvl=100 resist=0.1;', '')))
  })

  it('explains decorative lines on the doc line and fixes them in place', () => {
    const rot = [
      'active nicole;',
      '---------- OPENING ----------',
      'nicole skill;',
      '==== x ====',
      'nicole burst;',
    ].join('\n')
    // the rotation starts on doc line 30; gcsim reports the line after the decorative one
    const issues = decorativeIssues(rot, [32, 5], 30)
    expect(issues.map((i) => [i.line, i.message])).toEqual([
      [31, "Line 31 starts with '-': gcsim reads it as a minus sign, not a comment. Start comment lines with # or //."],
    ])
    expect(issues[0]?.action?.label).toBe('Comment out 2 decorative lines')
    const fixed = issues[0]?.action?.rotation() ?? ''
    expect(fixed.split('\n')).toHaveLength(5)
    expect(fixed).toBe(
      ['active nicole;', '# ---------- OPENING ----------', 'nicole skill;', '# ==== x ====', 'nicole burst;'].join(
        '\n',
      ),
    )
    expect(decorativeIssues(fixed, [32], 30)).toEqual([])
  })
})

describe('draft', () => {
  it('is dirty when the rotation or options differ', () => {
    const v = { n: 3, rotation: 'a;', options: { iterations: 1000, swapDelay: 12 }, createdAt: 0 }
    expect(isDirty({ baseN: 3, rotation: 'a;', options: { iterations: 1000, swapDelay: 12 } }, v)).toBe(false)
    expect(isDirty({ baseN: 3, rotation: 'b;', options: { iterations: 1000, swapDelay: 12 } }, v)).toBe(true)
    expect(isDirty({ baseN: 3, rotation: 'a;', options: { iterations: 100, swapDelay: 12 } }, v)).toBe(true)
  })

  it('treats an absent starting energy as full', () => {
    const v = { n: 3, rotation: 'a;', options: { iterations: 1000, swapDelay: 12 }, createdAt: 0 }
    const draft = (startEnergy?: 'full' | 'empty') => ({
      baseN: 3,
      rotation: 'a;',
      options: { iterations: 1000, swapDelay: 12, ...(startEnergy ? { startEnergy } : {}) },
    })
    expect(isDirty(draft('full'), v)).toBe(false)
    expect(isDirty(draft('empty'), v)).toBe(true)
    expect(isDirty(draft(), { ...v, options: { ...v.options, startEnergy: 'empty' } })).toBe(true)
    // restore / save write it out, so merging over an 'empty' version cannot keep 'empty'
    expect(explicitOptions(v.options)).toEqual({ iterations: 1000, swapDelay: 12, startEnergy: 'full' })
    expect(explicitOptions({ ...v.options, startEnergy: 'empty' }).startEnergy).toBe('empty')
  })
})

describe('starting energy', () => {
  const members: Team['members'] = ['Keqing', 'Xilonen', 'Nicole']

  it("names the members whose char line is the script's own and does not set start_energy", () => {
    expect(startEnergyScriptMembers({ members }, 'keq skill;')).toEqual([])
    const rotation = [
      'nicole char lvl=90/90 cons=0 talent=1,1,1;',
      'keq char lvl=90/90 cons=0 talent=9,9,9;',
      'xilonen add stats atk=100;', // additive: Xilonen's char line is generated
      'active keq;',
    ].join('\n')
    expect(startEnergyScriptMembers({ members }, rotation)).toEqual(['Keqing', 'Nicole'])
    // a script line that sets start_energy itself (any value) is the user's choice
    const one = rotation.replace('talent=9,9,9;', 'talent=9,9,9 +params=[start_energy=0];')
    expect(startEnergyScriptMembers({ members }, one)).toEqual(['Nicole'])
    const both = one.replace('talent=1,1,1;', 'talent=1,1,1 +params=[beta=0,start_energy=30];')
    expect(startEnergyScriptMembers({ members }, both)).toEqual([])
  })

  it('knows Workshop members bound to an engine character (pingmo char …)', () => {
    const pingmo = {
      ...base,
      id: 'wsc_pingmo',
      name: 'Pingmo',
      kind: 'character',
      engineCharacter: 'pingmo',
    } as unknown as CustomCharacter
    const t = { members: ['Keqing', 'custom:wsc_pingmo'] as Team['members'] }
    const rotation = 'pingmo char lvl=90/90 cons=0 talent=9,9,9;\nactive pingmo;'
    expect(startEnergyScriptMembers(t, rotation, [pingmo])).toEqual(['custom:wsc_pingmo'])
    expect(startEnergyScriptMembers(t, rotation)).toEqual([]) // without the items it is no member of the team
  })
})
