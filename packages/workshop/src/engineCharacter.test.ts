// Workshop characters bound to a built-in engine character Genshin Optimizer lacks (`engineCharacter`, GI 7.4 beta
// Pingmo): the prefilled item, setup lines with the engine key, validation, content JSON (never registered, references
// written as the engine key), passives not used, regions for team conditions (lines and formula).
import type { CustomBuff, MemberKey, Team } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  availableEngineCharacters,
  buffTargets,
  buffToFormulaBuffs,
  customCharacterSetup,
  engineBoundMembers,
  engineSupport,
  memberEngineCharacter,
  memberRegions,
  newCustomCharacter,
  newEngineCharacter,
  newPermanentBuff,
  setOverrideFormula,
  teamWorkshopItems,
  validateWorkshopItem,
  workshopConfigLines,
  workshopCustomContent,
} from './index'
import { empyreanSojourn, pingmoCharacter } from './testing'

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const PINGMO: MemberKey = 'custom:wsc_pingmo'

describe('newEngineCharacter', () => {
  test('Pingmo: prefilled from the engine catalog, bound, active and valid', () => {
    const d = newEngineCharacter('pingmo')
    expect(d).toMatchObject({
      kind: 'character',
      name: 'Pingmo',
      engineCharacter: 'pingmo',
      status: 'active',
      verified: false,
      base: { element: 'hydro', weapon: 'polearm', rarity: 5 },
      stats: { hp: 12368.37, atk: 358.77, def: 810.82, ascensionStat: { key: 'critDMG_', value: 38.4 } },
      passives: [],
      simulation: {
        burstCost: 55,
        particles: { element: 'hydro' },
        setup: { cons: 0, talents: [9, 9, 9], weapon: 'favoniuslance', refine: 3, stats: 'typical' },
      },
    })
    expect(d.base).not.toHaveProperty('template')
    expect(validateWorkshopItem(d)).toEqual({ ok: true, issues: [] })
  })

  test('the menu offers engine-only characters not added yet', () => {
    expect(availableEngineCharacters([]).map((c) => c.key)).toContain('pingmo')
    expect(availableEngineCharacters([pingmoCharacter()]).map((c) => c.key)).not.toContain('pingmo')
    // a generic custom character does not count
    const generic = { ...newCustomCharacter('Keqing'), id: 'wsc_g', ...meta }
    expect(availableEngineCharacters([generic]).map((c) => c.key)).toContain('pingmo')
  })

  test('only engine-only characters', () => {
    expect(() => newEngineCharacter('keqing')).toThrow(/not a character the engine has/)
    expect(() => newEngineCharacter('nobody')).toThrow()
  })
})

describe('customCharacterSetup', () => {
  test('the engine key instead of osimcustom<slot>; the slot is ignored', () => {
    const p = pingmoCharacter({
      simulation: {
        ...pingmoCharacter().simulation,
        setup: { cons: 2, talents: [10, 9, 13], set: 'emblemofseveredfate', refine: 1, weapon: 'staffofhoma' },
      },
    })
    const r = customCharacterSetup(p)
    expect(r.gcsimKey).toBe('pingmo')
    expect(r.lines).toEqual([
      'pingmo char lvl=90/90 cons=2 talent=10,9,13;',
      'pingmo add weapon="staffofhoma" refine=1 lvl=90/90;',
      'pingmo add set="emblemofseveredfate" count=4;',
      'pingmo add stats hp=4780 atk=311 atk%=0.466 hydro%=0.466 cr=0.311;',
      'pingmo add stats atk%=0.2 cr=0.3 cd=0.8 er=0.2 em=40;',
    ])
    expect(customCharacterSetup(p, 3)).toEqual(r)
  })

  test('defaults of the new item; generic custom characters still need a slot', () => {
    expect(customCharacterSetup(pingmoCharacter()).lines.slice(0, 2)).toEqual([
      'pingmo char lvl=90/90 cons=0 talent=9,9,9;',
      'pingmo add weapon="favoniuslance" refine=3 lvl=90/90;',
    ])
    const generic = { ...newCustomCharacter('Keqing'), id: 'wsc_g', ...meta }
    expect(() => customCharacterSetup(generic)).toThrow(RangeError)
    expect(customCharacterSetup(generic, 2).gcsimKey).toBe('osimcustom2')
  })
})

describe('validation', () => {
  const issues = (patch: Parameters<typeof pingmoCharacter>[0]) =>
    validateWorkshopItem(pingmoCharacter(patch)).issues.map((i) => `${i.path}: ${i.message}`)

  test('element and weapon must match the engine character', () => {
    const p = pingmoCharacter()
    expect(issues({ base: { ...p.base, element: 'pyro' } })).toEqual([
      'base.element: Pingmo is Hydro in the simulation engine',
    ])
    expect(issues({ base: { ...p.base, weapon: 'sword' } })).toEqual([
      'base.weapon: Pingmo wields a polearm in the simulation engine',
    ])
  })

  test('the key must be a character the engine has and GO lacks', () => {
    expect(issues({ engineCharacter: 'nobody' })).toEqual([
      'engineCharacter: The simulation engine has no character "nobody"',
    ])
    expect(issues({ engineCharacter: 'keqing', base: { element: 'electro', weapon: 'sword', rarity: 5 } })).toEqual([
      'engineCharacter: Keqing is a regular character now (Genshin Optimizer has it): add the real character to teams instead',
    ])
  })
})

describe('content JSON and config lines', () => {
  const byPingmo: CustomBuff = {
    ...newPermanentBuff(),
    id: 'wsb_by_pingmo',
    status: 'active',
    ...meta,
    scope: 'team',
    appliesTo: { character: 'wsc_pingmo' as never },
    effects: [{ stat: 'atk_', value: 10 }],
    timing: {
      kind: 'triggered',
      trigger: { event: 'skill', by: { character: 'wsc_pingmo' as never } },
      durationS: 10,
      cooldownS: 0,
      maxStacks: 1,
      refresh: 'reset',
      refreshOn: { event: 'damage', by: { character: 'wsc_pingmo' as never }, move: 'skill' },
    },
  } as CustomBuff

  test('never registered as a custom character; references become the engine key', () => {
    const items = [pingmoCharacter(), byPingmo]
    for (const customSlots of [{}, { wsc_pingmo: 1 }]) {
      const doc = JSON.parse(workshopCustomContent(items, { customSlots }) ?? 'null')
      expect(doc).not.toHaveProperty('characters')
      expect(doc.buffs).toHaveLength(1)
      expect(doc.buffs[0]).toMatchObject({
        id: 'wsb_by_pingmo',
        appliesTo: { character: 'pingmo' },
        timing: { trigger: { by: { character: 'pingmo' } }, refreshOn: { by: { character: 'pingmo' } } },
      })
    }
    // the item itself is not mutated
    expect(byPingmo.appliesTo).toEqual({ character: 'wsc_pingmo' })
    // nothing else: no document at all
    expect(workshopCustomContent([pingmoCharacter()], { customSlots: {} })).toBeNull()
  })

  test('a Liyue region selector reaches the bound member (add stats with its engine key)', () => {
    const liyue = { ...newPermanentBuff(), id: 'wsb_liyue', appliesTo: { region: 'liyue' }, ...meta } as CustomBuff
    const items = [pingmoCharacter(), liyue]
    const members: MemberKey[] = ['Keqing', PINGMO, 'Bennett']
    expect(buffTargets(liyue, members, items)).toEqual(['Keqing', PINGMO])
    expect(memberRegions(PINGMO, items)).toEqual(['liyue'])
    expect(memberRegions(PINGMO)).toEqual([])
    expect(memberEngineCharacter(PINGMO, items)).toBe('pingmo')
    expect(engineBoundMembers(members, items)).toEqual(['pingmo'])
    // `{ character: 'pingmo' }` also reaches the member
    const byKey = { ...liyue, appliesTo: { character: 'pingmo' as never } } as CustomBuff
    expect(buffTargets(byKey, members, items)).toEqual([PINGMO])
    // a buff linked to the region uses osim_buff on the engine (team conditions); the lines carry the engine key
    const lines = workshopConfigLines(items, { members, engineHasOsim: false, gcsimKeys: { [PINGMO]: 'pingmo' } })
    expect(lines.map((l) => l.text)).toContain(
      '# Buff: Beta · new set 4-piece needs the optimized-sim engine extension',
    )
  })

  test('passives are not used: linked buffs are not attached or pulled into the team', () => {
    const passive = { ...newPermanentBuff(), id: 'wsb_passive', status: 'active', ...meta } as CustomBuff
    const p = pingmoCharacter({ passives: [{ key: 'A1', text: 'x', buffId: passive.id }] })
    const team: Pick<Team, 'members' | 'workshop'> = {
      members: ['Keqing', PINGMO],
      workshop: { buffIds: [], customCharacterIds: [] },
    }
    expect(teamWorkshopItems(team, [p, passive]).map((i) => i.id)).toEqual(['wsc_pingmo'])
    const lines = workshopConfigLines([p, passive], { members: team.members, engineHasOsim: true })
    expect(lines.map((l) => l.text).join('\n')).not.toContain('attached by')
  })

  test('engine support: simulation ready without the extension, formula not', () => {
    const s = engineSupport(pingmoCharacter(), { engineHasOsim: false })
    expect(s.status).toBe('ready')
    expect(s.simulation.status).toBe('ready')
    expect(s.simulation.reason).toContain("engine's built-in Pingmo")
    expect(s.formula.status).toBe('unsupported')
  })
})

describe('team conditions in the formula: the bound member counts by its engine region', () => {
  const contract = (): CustomBuff => {
    const requires = empyreanSojourn().bonuses[4][1]?.requires ?? { region: 'liyue' as const, atLeast: 2 }
    return {
      ...newPermanentBuff(),
      id: 'wsb_contract',
      ...meta,
      scope: 'team',
      appliesTo: { region: 'liyue' },
      effects: [{ stat: 'dmg_', value: 30 }],
      requires,
    } as CustomBuff
  }

  test('requires { liyue, 2 }: Keqing + Pingmo meet it, Keqing + Bennett do not', () => {
    const met = buffToFormulaBuffs(contract(), { character: 'Keqing', team: ['Bennett'], engineMembers: ['pingmo'] })
    expect(met.ignored).toEqual([])
    expect(met.buffs).toEqual([{ stat: 'dmg_', value: 30 }])
    const unmet = buffToFormulaBuffs(contract(), { character: 'Keqing', team: ['Bennett'] })
    expect(unmet.buffs).toEqual([])
    expect(unmet.ignored).toEqual(['needs 2 Liyue members, team has 1'])
  })

  test('set override formula (Empyrean Sojourn on Keqing): Pingmo in the team counts', () => {
    const items = [empyreanSojourn(), pingmoCharacter()]
    const setOverrides = { Keqing: { kind: '4pc' as const, set: { kind: 'beta' as const, setId: 'wsa_empyrean' } } }
    const withPingmo = setOverrideFormula({ members: ['Keqing', PINGMO, 'Bennett'], setOverrides }, 'Keqing', items)
    const without = setOverrideFormula({ members: ['Keqing', 'Bennett'], setOverrides }, 'Keqing', items)
    expect(withPingmo.ignored.join(' ')).not.toContain('needs 2 Liyue members')
    expect(without.ignored.join(' ')).toContain('needs 2 Liyue members, team has 1')
    expect(withPingmo.buffs.length).toBeGreaterThan(without.buffs.length)
  })
})
