import type { CustomBuff, Team, WorkshopItem } from '@osim/core'
import type { ResultMember } from '@osim/results'
import { empyreanSojourn, pingmoPolearm } from '@osim/workshop/testing'
import { describe, expect, it } from 'vitest'
import { buffName, groupTitle, resultBuffSources, setDisplayName } from './buffNames'
import { weaponDisplayName } from './members'

// The team of fixtures/sample-hits.json, with the user's Workshop ids of that run.
const member = (index: number, key: string, name: string, element: string, extra: Partial<ResultMember> = {}) =>
  ({
    index,
    key,
    name,
    element,
    level: 100,
    maxLevel: 100,
    cons: 6,
    weapon: { key: '', refine: 1, level: 90 },
    talents: { attack: 10, skill: 10, burst: 10 },
    sets: {},
    ...extra,
  }) satisfies ResultMember
const members: ResultMember[] = [
  member(0, 'pingmo', 'Pingmo', 'hydro', {
    member: 'custom:wsc_o76EId5noh',
    weapon: { key: 'osimweaponpolearm', refine: 5, level: 90 },
  }),
  member(1, 'keqing', 'Keqing', 'electro', {
    member: 'Keqing',
    weapon: { key: 'beyondthechrysalis', refine: 5, level: 90 },
    sets: { thundersoother: 4 },
  }),
  member(2, 'durin', 'Durin', 'pyro', { weapon: { key: 'athameartis', refine: 5, level: 90 } }),
  member(3, 'nicole', 'Nicole', 'pyro', { weapon: { key: 'angelosheptades', refine: 5, level: 90 } }),
]
const sample = {
  character_details: members.map((m) => ({ name: m.key, weapon: { name: m.weapon.key }, sets: m.sets })),
}
const team = {
  members: ['custom:wsc_o76EId5noh', 'Keqing'],
  setOverrides: { 'custom:wsc_o76EId5noh': { kind: '4pc', set: { kind: 'beta', setId: 'wsa_bol6l1y2h-' } } },
  weaponOverrides: { 'custom:wsc_o76EId5noh': { weaponId: 'wsw_XAwhLN8TxC', refinement: 5 } },
} as unknown as Team
const myBuff = {
  kind: 'buff',
  id: 'wsb_abcdefghij',
  name: 'Shared song',
  stackKey: 'song.shared',
} as unknown as CustomBuff
const items: WorkshopItem[] = [
  empyreanSojourn({ id: 'wsa_bol6l1y2h-' }),
  pingmoPolearm({ id: 'wsw_XAwhLN8TxC' }),
  myBuff,
]

describe('resultBuffSources', () => {
  const sources = resultBuffSources({ sample, members, team, items })

  it('names beta set groups and their holder (from the key or the team overrides)', () => {
    expect(sources('osim-wsa_bol6l1y2h-.2.0@custom:wsc_o76EId5noh', 'stat')).toEqual({
      owner: 'set',
      label: 'Empyrean Sojourn · Pingmo',
      detail: '2pc · Workshop',
      name: '2-piece bonus',
      charIndex: 0,
    })
    expect(sources('osim-wsa_bol6l1y2h-.4.0@custom:wsc_o76EId5noh-atk', 'attack')).toMatchObject({
      name: '4-piece bonus (1)',
      charIndex: 0,
    })
    expect(sources('osim-stack-wsa_bol6l1y2h-.4.1', 'stat')).toMatchObject({
      owner: 'set',
      label: 'Empyrean Sojourn · Pingmo',
      name: '4-piece bonus (2)',
    })
  })

  it('names beta weapon passive groups', () => {
    expect(sources('osim-stack-wsw_XAwhLN8TxC.0', 'stat')).toEqual({
      owner: 'weapon',
      label: "Pingmo's polearm · Pingmo",
      detail: 'Workshop',
      name: 'Adeptal Melody / Adeptal Cadence (1)',
      charIndex: 0,
    })
    expect(sources('osim-wsw_XAwhLN8TxC.r5.2@custom:wsc_o76EId5noh', 'stat')?.name).toBe(
      'Adeptal Melody / Adeptal Cadence (3)',
    )
  })

  it('takes a group title from the start of its text', () => {
    expect(groupTitle('Adeptal Melody: when using an Elemental Skill or Elemental Burst, ATK +20%.')).toBe(
      'Adeptal Melody',
    )
    expect(groupTitle('Energy: the equipping character regenerates 2 Energy.')).toBe('Energy')
    expect(groupTitle('Energy Recharge +20%.')).toBeUndefined()
    expect(
      groupTitle('When any party member hits an opponent, the equipping character gains Adeptal Cadence: +20%.'),
    ).toBeUndefined()
    expect(groupTitle(undefined)).toBeUndefined()
    const titled = pingmoPolearm({ id: 'wsw_XAwhLN8TxC' })
    titled.passive = titled.passive.map((g, i) => ({ ...g, text: `${['Melody', 'Cadence', 'Energy'][i]}: ${g.text}` }))
    const named = resultBuffSources({ sample, members, team, items: [titled] })
    expect(named('osim-stack-wsw_XAwhLN8TxC.1', 'stat')?.name).toBe('Cadence')
  })

  it('names Workshop buffs and keeps unknown Workshop keys raw', () => {
    expect(sources('osim-wsb_abcdefghij@team', 'stat')).toMatchObject({ owner: 'workshop', name: 'Shared song' })
    expect(sources('osim-wsb_abcdefghij-e0-pyro', 'enemyRes')?.name).toBe('Shared song')
    expect(sources('osim-stack-song.shared-atk', 'attack')?.name).toBe('Shared song')
    const gone = sources('osim-wsb_deleted123@team', 'stat')
    expect(gone).toEqual({ owner: 'workshop', label: 'Workshop' })
    expect(buffName('osim-wsb_deleted123@team', 'stat', gone)).toBe('osim-wsb_deleted123@team')
  })

  it('falls back to the sample heuristic, with app names', () => {
    expect(sources('durin-c2-electro', 'stat')).toEqual({
      owner: 'character',
      label: 'Durin',
      charIndex: 2,
      detail: 'C2',
    })
    expect(sources('athameartis-team-buff', 'stat')).toMatchObject({
      owner: 'weapon',
      label: `${weaponDisplayName('athameartis')} · Durin`,
      charIndex: 2,
    })
    expect(sources('grace-of-kenosis', 'stat')).toBeUndefined()
    expect(buffName('grace-of-kenosis', 'stat', undefined)).toBe('Grace of Kenosis')
  })

  it('uses an engine map first when given', () => {
    const withEngine = resultBuffSources({
      sample,
      members,
      team,
      items,
      engineSource: (k) =>
        k === 'ts-4pc'
          ? { owner: 'set', key: 'thundersoother', part: '4pc' }
          : k === 'grace-of-kenosis'
            ? { owner: 'character', key: 'nicole', part: 'burst' }
            : k === 'pyro-res'
              ? { owner: 'resonance', key: 'pyro' }
              : k === 'durin-c2-electro'
                ? { owner: 'character', key: 'durin' }
                : undefined,
    })
    expect(withEngine('ts-4pc', 'attack')).toEqual({
      owner: 'set',
      label: `${setDisplayName('thundersoother')} · Keqing`,
      detail: '4pc',
      charIndex: 1,
    })
    expect(withEngine('grace-of-kenosis', 'stat')).toEqual({
      owner: 'character',
      label: 'Nicole',
      charIndex: 3,
      detail: 'Burst',
    })
    expect(withEngine('pyro-res', 'stat')).toEqual({ owner: 'resonance', label: 'Pyro resonance' })
    // no part from the map: the key's own
    expect(withEngine('durin-c2-electro', 'stat')).toEqual({
      owner: 'character',
      label: 'Durin',
      charIndex: 2,
      detail: 'C2',
    })
    // not in the map: the heuristic still answers
    expect(withEngine('durin-c6', 'enemyDef')?.label).toBe('Durin')
  })
})
