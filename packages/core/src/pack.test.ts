// What a team / Workshop item references, the closure a pack needs, and rewiring those references (pack.ts).
import { describe, expect, test } from 'vitest'
import {
  itemReferences,
  mapItemReferences,
  packClosure,
  packReferences,
  remapTeamWorkshopIds,
  remapWorkshopIds,
} from './pack'
import type { Team } from './team'
import { type WorkshopItem, type WorkshopKind, workshopIdPrefix } from './workshop'

const base = (id: string, name: string, updatedAt = 1) => ({
  id,
  name,
  version: 1,
  createdAt: 1,
  updatedAt,
  source: '',
  verified: false,
  notes: '',
  status: 'active' as const,
})

const permanent = { kind: 'permanent' } as const
const buff = (id: string, patch: object = {}) =>
  ({
    ...base(id, id),
    kind: 'buff',
    scope: 'team',
    appliesTo: 'all',
    effects: [{ stat: 'atk_', value: 10 }],
    timing: permanent,
    ...patch,
  }) as WorkshopItem
const character = (id: string, passiveBuffs: string[] = []) =>
  ({
    ...base(id, `Character ${id}`),
    kind: 'character',
    base: { element: 'electro', weapon: 'polearm', rarity: 5 },
    stats: { hp: 1, atk: 1, def: 1, ascensionStat: { key: 'critRate_', value: 19.2 } },
    talents: { normal: [], charged: [], plunge: [], skill: [], burst: [] },
    passives: passiveBuffs.map((b) => ({ key: 'A1', text: '', buffId: b })),
    simulation: {
      frames: {},
      particles: { skill: 3, element: 'electro' },
      burstCost: 60,
      skillCooldownS: 10,
      burstCooldownS: 15,
    },
  }) as WorkshopItem
const correction = (id: string, character: string, patch: object = {}, updatedAt = 1) =>
  ({ ...base(id, `${character} fixes`, updatedAt), kind: 'correction', character, ...patch }) as WorkshopItem
const group = (appliesTo: unknown, by: unknown = 'wearer', refreshBy?: unknown) => ({
  text: '',
  scope: 'team',
  appliesTo,
  effects: [{ stat: 'dmg_', value: 30 }],
  timing: {
    kind: 'triggered',
    trigger: { event: 'skill', by },
    durationS: 7,
    cooldownS: 0,
    maxStacks: 1,
    refresh: 'reset',
    ...(refreshBy ? { refreshOn: { event: 'damage', by: refreshBy } } : {}),
  },
})
const set = (id: string, groups: unknown[] = []) =>
  ({ ...base(id, `Set ${id}`), kind: 'artifactSet', rarity: 5, bonuses: { 2: [], 4: groups } }) as WorkshopItem
const weapon = (id: string, groups: unknown[] = []) =>
  ({
    ...base(id, `Weapon ${id}`),
    kind: 'weapon',
    weaponType: 'polearm',
    rarity: 5,
    baseAtk: 674,
    substat: null,
    passiveName: '',
    passive: groups,
  }) as WorkshopItem
const enemy = (id: string) =>
  ({
    ...base(id, `Enemy ${id}`),
    kind: 'enemy',
    level: 100,
    hp: 'infinite',
    targets: [{ x: 0, y: 0, radius: 1 }],
    resist: {},
    freezeResist: 0,
    endWhenDead: false,
  }) as WorkshopItem
const target = (id: string, buffIds: string[], enemyId?: string) =>
  ({
    ...base(id, `Target ${id}`),
    kind: 'target',
    character: 'Keqing',
    terms: [],
    assumptions: { buffIds, conditionals: {}, targetCount: 1, ...(enemyId ? { enemyId } : {}) },
  }) as WorkshopItem

const team = (patch: Partial<Team> = {}): Team => ({
  id: 'team_1',
  name: 'Keqing Pingmo',
  members: ['Keqing', 'custom:wsc_pingmo', 'Bennett'],
  loadouts: {},
  scriptId: 'script_1',
  workshop: { enemyId: 'wse_e', buffIds: ['wsb_a', 'wsb_b'], customCharacterIds: ['wsc_z'] },
  setOverrides: {
    Keqing: {
      kind: '2+2',
      sets: [
        { kind: 'beta', setId: 'wsa_one' },
        { kind: 'game', set: 'GladiatorsFinale' },
      ],
    },
    Bennett: { kind: '4pc', set: { kind: 'beta', setId: 'wsa_two' } },
    'custom:wsc_pingmo': {
      kind: '2+2',
      sets: [
        { kind: 'beta', setId: 'wsa_one' },
        { kind: 'beta', setId: 'wsa_three' },
      ],
    },
  },
  weaponOverrides: { 'custom:wsc_pingmo': { weaponId: 'wsw_polearm', refinement: 1 } },
  tags: [],
  createdAt: 1,
  updatedAt: 1,
  ...patch,
})

describe('packReferences', () => {
  test('enemy, buffs, custom characters, custom members, both 2+2 beta picks, 4pc picks and beta weapons; each once', () => {
    // set picks in member order: Keqing (2+2: one beta pick), Pingmo (2+2: two beta picks), Bennett (4pc)
    expect(packReferences(team())).toEqual([
      'wse_e',
      'wsb_a',
      'wsb_b',
      'wsc_z',
      'wsc_pingmo',
      'wsa_one',
      'wsa_three',
      'wsa_two',
      'wsw_polearm',
    ])
  })

  test('overrides of non-members and "none" overrides add nothing', () => {
    const t = team({
      members: ['Keqing'],
      workshop: { buffIds: [], customCharacterIds: [] },
      setOverrides: { Keqing: { kind: 'none' }, Bennett: { kind: '4pc', set: { kind: 'beta', setId: 'wsa_x' } } },
      weaponOverrides: {},
    })
    expect(packReferences(t)).toEqual([])
  })
})

describe('itemReferences', () => {
  test('buffs: Workshop characters in appliesTo, trigger by and refreshOn by; GO characters are not ids', () => {
    expect(itemReferences(buff('wsb_a', { appliesTo: { character: 'wsc_pingmo' } }))).toEqual(['wsc_pingmo'])
    expect(itemReferences(buff('wsb_a', { appliesTo: { character: 'Keqing' } }))).toEqual([])
    const triggered = buff('wsb_t', group('all', { character: 'wsc_a' }, { character: 'wsc_b' }))
    expect(itemReferences(triggered)).toEqual(['wsc_a', 'wsc_b'])
  })

  test('set and weapon groups; a character id without the wsc_ prefix counts when it is in the items', () => {
    const s = set('wsa_one', [group({ character: 'old_char' }), group('wearer', { character: 'wsc_c' })])
    expect(itemReferences(s)).toEqual(['wsc_c'])
    expect(itemReferences(s, [character('old_char')])).toEqual(['old_char', 'wsc_c'])
    expect(itemReferences(weapon('wsw_w', [group('wearer', 'any', { character: 'wsc_d' })]))).toEqual(['wsc_d'])
  })

  test("custom characters' passive buffs, fixes' constellation buffs, targets' buffs and enemy", () => {
    expect(itemReferences(character('wsc_c', ['wsb_p1', 'wsb_p2']))).toEqual(['wsb_p1', 'wsb_p2'])
    const fix = correction('wsx_k', 'Keqing', {
      cons: { '1': { builtIn: false, buffIds: ['wsb_c1'] }, '6': { builtIn: true, buffIds: ['wsb_c6', 'wsb_c1'] } },
    })
    expect(itemReferences(fix)).toEqual(['wsb_c1', 'wsb_c6'])
    expect(itemReferences(target('wst_t', ['wsb_a'], 'wse_e'))).toEqual(['wsb_a', 'wse_e'])
    expect(itemReferences(enemy('wse_e'))).toEqual([])
  })
})

describe('packClosure', () => {
  const items: WorkshopItem[] = [
    buff('wsb_a', { appliesTo: { character: 'wsc_pingmo' } }),
    buff('wsb_b'),
    buff('wsb_p'),
    buff('wsb_c2'),
    buff('wsb_unused'),
    character('wsc_pingmo', ['wsb_p']),
    character('wsc_z'),
    set('wsa_one'),
    set('wsa_two'),
    set('wsa_three', [group({ character: 'wsc_q' })]),
    character('wsc_q'),
    weapon('wsw_polearm'),
    enemy('wse_e'),
    enemy('wse_unused'),
    correction('wsx_old', 'Keqing', {}, 5),
    correction('wsx_k', 'Keqing', { cons: { '2': { builtIn: true, buffIds: ['wsb_c2'] } } }, 9),
    correction('wsx_off', 'Keqing', { status: 'off' }, 20),
    correction('wsx_xl', 'Xiangling', {}, 1),
    target('wst_t', ['wsb_b'], 'wse_unused'),
  ]

  test('a team: its references, transitively, plus the fix that applies to each of its characters', () => {
    const ids = packClosure([], [team()], items)
    expect([...ids].sort()).toEqual(
      [
        'wse_e',
        'wsb_a',
        'wsb_b',
        'wsc_z',
        'wsc_pingmo',
        'wsb_p',
        'wsa_one',
        'wsa_two',
        'wsa_three',
        'wsc_q',
        'wsw_polearm',
        'wsx_k',
        'wsb_c2',
      ].sort(),
    )
  })

  test('chosen items bring what they reference; unknown ids stay in the set', () => {
    const ids = packClosure(['wst_t', 'wsb_missing'], [], items)
    expect([...ids].sort()).toEqual(['wsb_b', 'wsb_missing', 'wse_unused', 'wst_t'])
  })
})

describe('remapWorkshopIds', () => {
  const map = new Map([
    ['wsc_a', 'wsc_A'],
    ['wsb_p1', 'wsb_P1'],
    ['wsb_c1', 'wsb_C1'],
    ['wsb_a', 'wsb_A'],
    ['wse_e', 'wse_E'],
    ['Keqing', 'wsc_never'], // the `character` of a fix / target formula is not a reference: never rewritten
  ])

  test('buffs, set bonus groups and weapon passive groups: { character } refs in appliesTo, trigger by, refreshOn by', () => {
    const b = buff('wsb_t', group({ character: 'wsc_a' }, { character: 'wsc_a' }, { character: 'wsc_b' }))
    const out = remapWorkshopIds(b, map) as Extract<WorkshopItem, { kind: 'buff' }>
    expect(out.appliesTo).toEqual({ character: 'wsc_A' })
    expect(out.timing).toMatchObject({
      trigger: { by: { character: 'wsc_A' } },
      refreshOn: { by: { character: 'wsc_b' } },
    })
    expect(out.id).toBe('wsb_t')
    // the input is not changed
    expect((b as { appliesTo: unknown }).appliesTo).toEqual({ character: 'wsc_a' })

    const s = remapWorkshopIds(set('wsa_s', [group({ character: 'wsc_a' }), group('wearer', 'any')]), map)
    expect(itemReferences(s)).toEqual(['wsc_A'])
    const w = remapWorkshopIds(weapon('wsw_w', [group('wearer', { character: 'wsc_a' })]), map)
    expect(itemReferences(w)).toEqual(['wsc_A'])
  })

  test("custom characters' passive buffs, fixes' constellation buffs, targets' buffs and enemy", () => {
    expect(itemReferences(remapWorkshopIds(character('wsc_c', ['wsb_p1', 'wsb_p2']), map))).toEqual([
      'wsb_P1',
      'wsb_p2',
    ])
    const fix = correction('wsx_k', 'Keqing', {
      cons: { '1': { builtIn: false, buffIds: ['wsb_c1'] }, '6': { builtIn: true, buffIds: ['wsb_c6', 'wsb_c1'] } },
    })
    expect(remapWorkshopIds(fix, map)).toMatchObject({
      character: 'Keqing',
      cons: { '1': { builtIn: false, buffIds: ['wsb_C1'] }, '6': { builtIn: true, buffIds: ['wsb_c6', 'wsb_C1'] } },
    })
    expect(remapWorkshopIds(target('wst_t', ['wsb_a', 'wsb_b'], 'wse_e'), map)).toMatchObject({
      character: 'Keqing',
      assumptions: { buffIds: ['wsb_A', 'wsb_b'], enemyId: 'wse_E' },
    })
  })

  test('nothing to rewrite: the same object', () => {
    const e = enemy('wse_e')
    expect(remapWorkshopIds(e, map)).toBe(e)
    const b = buff('wsb_x', { appliesTo: { character: 'wsc_other' } })
    expect(remapWorkshopIds(b, map)).toBe(b)
    expect(remapWorkshopIds(b, new Map())).toBe(b)
  })
})

describe('remapTeamWorkshopIds', () => {
  test('selection, custom members and the keys of loadouts / overrides, beta set picks and beta weapons', () => {
    const t = team({
      loadouts: { 'custom:wsc_pingmo': { kind: 'equipped' }, Keqing: { kind: 'saved', buildId: 'build_1' } },
    })
    const map = new Map([
      ['wse_e', 'wse_E'],
      ['wsb_b', 'wsb_B'],
      ['wsc_z', 'wsc_Z'],
      ['wsc_pingmo', 'wsc_P'],
      ['wsa_one', 'wsa_ONE'],
      ['wsa_two', 'wsa_TWO'],
      ['wsw_polearm', 'wsw_P'],
    ])
    const out = remapTeamWorkshopIds(t, map)
    expect(out).toEqual({
      ...t,
      members: ['Keqing', 'custom:wsc_P', 'Bennett'],
      loadouts: { 'custom:wsc_P': { kind: 'equipped' }, Keqing: { kind: 'saved', buildId: 'build_1' } },
      workshop: { enemyId: 'wse_E', buffIds: ['wsb_a', 'wsb_B'], customCharacterIds: ['wsc_Z'] },
      setOverrides: {
        Keqing: {
          kind: '2+2',
          sets: [
            { kind: 'beta', setId: 'wsa_ONE' },
            { kind: 'game', set: 'GladiatorsFinale' },
          ],
        },
        Bennett: { kind: '4pc', set: { kind: 'beta', setId: 'wsa_TWO' } },
        'custom:wsc_P': {
          kind: '2+2',
          sets: [
            { kind: 'beta', setId: 'wsa_ONE' },
            { kind: 'beta', setId: 'wsa_three' },
          ],
        },
      },
      weaponOverrides: { 'custom:wsc_P': { weaponId: 'wsw_P', refinement: 1 } },
    })
    // the input is not changed; ids, name and script stay
    expect(t.members).toEqual(['Keqing', 'custom:wsc_pingmo', 'Bennett'])
    expect(out).toMatchObject({ id: t.id, name: t.name, scriptId: t.scriptId })
  })

  test('overrides of non-members are rewritten too; nothing to rewrite: the same object', () => {
    const t = team({
      members: ['Keqing'],
      workshop: { buffIds: [], customCharacterIds: [] },
      setOverrides: { 'custom:wsc_gone': { kind: '4pc', set: { kind: 'beta', setId: 'wsa_one' } } },
      weaponOverrides: {},
    })
    const out = remapTeamWorkshopIds(t, new Map([['wsa_one', 'wsa_ONE']]))
    expect(out.setOverrides).toEqual({ 'custom:wsc_gone': { kind: '4pc', set: { kind: 'beta', setId: 'wsa_ONE' } } })
    const same = team()
    expect(remapTeamWorkshopIds(same, new Map([['wsb_unused', 'x']]))).toBe(same)
    expect(remapTeamWorkshopIds(same, new Map())).toBe(same)
  })
})

describe('finding and rewiring use one field list', () => {
  /** every Workshop id `ids` mentions → "<id>__new" */
  const renamed = (ids: Iterable<string>) => new Map([...ids].map((id) => [id, `${id}__new`]))
  /** every Workshop id in the JSON, `custom:<id>` keys and members included */
  const ids = (x: unknown): string[] => JSON.stringify(x).match(/ws[a-z]_[a-z0-9_]+/g) ?? []

  test('a team: after rewiring every id packReferences finds, no old id is left', () => {
    const t = team({ loadouts: { 'custom:wsc_pingmo': { kind: 'equipped' } } })
    const out = remapTeamWorkshopIds(t, renamed(packReferences(t)))
    expect(packReferences(out)).toEqual(packReferences(t).map((id) => `${id}__new`))
    expect(ids(out).filter((id) => !id.endsWith('__new'))).toEqual([])
  })

  test('items: after rewiring every id itemReferences finds, no old id is left (the item id aside)', () => {
    const items: WorkshopItem[] = [
      buff('wsb_t', group({ character: 'wsc_a' }, { character: 'wsc_b' }, { character: 'wsc_c' })),
      set('wsa_s', [group({ character: 'wsc_a' }, 'wearer', { character: 'wsc_d' })]),
      weapon('wsw_w', [group('all', { character: 'wsc_e' })]),
      character('wsc_c', ['wsb_p1', 'wsb_p2']),
      correction('wsx_k', 'Keqing', { cons: { '2': { builtIn: true, buffIds: ['wsb_c2'] } } }),
      target('wst_t', ['wsb_a'], 'wse_e'),
      enemy('wse_e'),
    ]
    for (const item of items) {
      const refs = itemReferences(item)
      const out = remapWorkshopIds(item, renamed(refs))
      expect(itemReferences(out)).toEqual(refs.map((id) => `${id}__new`))
      expect(ids(out).filter((id) => id !== item.id && !id.endsWith('__new'))).toEqual([])
    }
  })

  test('mapItemReferences visits each position once, GO keys as character refs', () => {
    const seen: string[] = []
    mapItemReferences(buff('wsb_t', group({ character: 'Keqing' }, { character: 'wsc_b' })), (ref, what) => {
      seen.push(`${what}:${ref}`)
      return ref
    })
    expect(seen).toEqual(['character:Keqing', 'character:wsc_b'])
  })
})

describe('workshopIdPrefix', () => {
  test('ws + the kind letter; character fixes wsx', () => {
    const kinds: WorkshopKind[] = ['character', 'correction', 'artifactSet', 'weapon', 'buff', 'enemy', 'target']
    expect(kinds.map(workshopIdPrefix)).toEqual(['wsc', 'wsx', 'wsa', 'wsw', 'wsb', 'wse', 'wst'])
  })
})
