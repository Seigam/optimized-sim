// Effect extras of engine osim ≥ 0.6.0 (engine/OSIM.md §5.2) and "whole team if the wearer is from <region>", with
// Pingmo's GI 7.4 beta signature polearm (@osim/workshop/testing pingmoPolearm): the `energy` and `elemental_dmg_` effect
// keys, several moves in a move filter, `widenIfWearerFrom` (resolved per holder; engine-bound Workshop characters by their
// engine region), the engine-version gate, the content JSON, and the formula.
import type { CustomBuff, CustomWeapon, SetBonusEffect, Team, WeaponPassiveEffect } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  effectExtrasEngineProblem,
  engineSupport,
  expandWeaponPassive,
  formulaStat,
  formulaStats,
  isEngineStatKey,
  moveFilter,
  moveFilterLabel,
  moveList,
  newPermanentBuff,
  setGroupAsBuff,
  setWearer,
  statLabel,
  usesEffectExtras,
  usesTeamConditions,
  validateWorkshopItem,
  weaponOverrideFormula,
  workshopConfigLines,
  workshopCustomContent,
} from './index'
import { pingmoCharacter, pingmoPolearm } from './testing'

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const buff = (patch: Partial<CustomBuff> = {}): CustomBuff =>
  ({
    ...newPermanentBuff(),
    id: 'wsb_x',
    name: 'Extras',
    appliesTo: 'all',
    effects: [{ stat: 'elemental_dmg_', value: 20 }],
    ...meta,
    ...patch,
  }) as CustomBuff
const triggered = (trigger: Extract<CustomBuff['timing'], { kind: 'triggered' }>['trigger']): CustomBuff['timing'] => ({
  kind: 'triggered',
  trigger,
  durationS: 4,
  cooldownS: 2,
  maxStacks: 1,
  refresh: 'reset',
})
const team = (members: Team['members'], weaponOverrides: Team['weaponOverrides'] = {}): Team => ({
  id: 'team_t',
  name: 'T',
  members,
  loadouts: {},
  scriptId: 's',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
  weaponOverrides,
})
const paths = (x: unknown) => validateWorkshopItem(x).issues.map((i) => i.path)

describe('keys', () => {
  test('energy and All Elemental DMG Bonus: engine keys, labels, formula', () => {
    expect(isEngineStatKey('energy')).toBe(true)
    expect(isEngineStatKey('elemental_dmg_')).toBe(true)
    expect(statLabel('energy')).toBe('Energy restored (per trigger)')
    expect(statLabel('elemental_dmg_')).toBe('All Elemental DMG Bonus')
    expect(formulaStats('elemental_dmg_', 20).map((f) => f.stat)).toEqual([
      'pyro_dmg_',
      'hydro_dmg_',
      'electro_dmg_',
      'cryo_dmg_',
      'anemo_dmg_',
      'geo_dmg_',
      'dendro_dmg_',
    ])
    expect(formulaStats('energy', 2)).toEqual([])
    expect(formulaStat('energy', 2)).toBeUndefined()
    expect(formulaStats('all_dmg_', 5)).toEqual([{ stat: 'dmg_', value: 5 }])
  })

  test('move filters: one move stays a plain string, several are a list in game order', () => {
    expect(moveFilter([])).toBeUndefined()
    expect(moveFilter(['skill'])).toBe('skill')
    expect(moveFilter(['plunging', 'normal', 'normal'])).toEqual(['normal', 'plunging'])
    expect(moveList('skill')).toEqual(['skill'])
    expect(moveList(undefined)).toEqual([])
    expect(moveFilterLabel(['normal', 'charged', 'plunging'])).toBe('Normal Attack, Charged Attack or Plunging Attack')
  })
})

describe('validation', () => {
  test('energy only in a triggered timing, without a window, more than 0 and at most 100', () => {
    const energy = (patch: Partial<CustomBuff>) => buff({ effects: [{ stat: 'energy', value: 2 }], ...patch })
    expect(paths(energy({}))).toEqual(['effects.0.stat'])
    const t = triggered({ event: 'damage', by: 'any' })
    expect(paths(energy({ timing: t }))).toEqual([])
    expect(paths(energy({ timing: t, effects: [{ stat: 'energy', value: 2, window: { fromS: 0, toS: 1 } }] }))).toEqual(
      ['effects.0.window'],
    )
    expect(paths(energy({ timing: t, effects: [{ stat: 'energy', value: 0 }] }))).toEqual(['effects.0.value'])
    expect(paths(energy({ timing: t, effects: [{ stat: 'energy', value: 101 }] }))).toEqual(['effects.0.value'])
  })

  test('several moves: a non-empty list without repeats, damage / reaction events only', () => {
    const t = (move: unknown, event = 'damage') => buff({ timing: triggered({ event, by: 'any', move } as never) })
    expect(paths(t(['normal', 'charged']))).toEqual([])
    expect(paths(t('skill'))).toEqual([])
    expect(paths(t([]))).toEqual(['timing.trigger.move'])
    expect(paths(t(['normal', 'normal']))).toEqual(['timing.trigger.move.1'])
    expect(paths(t(['normal', 'jump']))).toContain('timing.trigger.move')
    expect(paths(t(['normal', 'charged'], 'skill'))).toEqual(['timing.trigger.move'])
  })

  test('the polearm is valid; widening needs a region and is not for enemy debuffs', () => {
    expect(validateWorkshopItem(pingmoPolearm())).toEqual({ ok: true, issues: [] })
    const [melody] = pingmoPolearm().passive as [WeaponPassiveEffect]
    const w = (g: Partial<WeaponPassiveEffect>) => pingmoPolearm({ passive: [{ ...melody, ...g }] })
    expect(paths(w({ widenIfWearerFrom: 'teyvat' as never }))).toEqual(['passive.0.widenIfWearerFrom'])
    expect(paths(w({ scope: 'enemy', effects: [{ stat: 'res_shred_', values: [1, 2, 3, 4, 5] }] }))).toEqual([
      'passive.0.widenIfWearerFrom',
    ])
    // energy in a permanent group / with a bad refinement value
    expect(paths(w({ effects: [{ stat: 'energy', values: [2, 2, 2, 2, 2] }], timing: { kind: 'permanent' } }))).toEqual(
      ['passive.0.effects.0.stat'],
    )
    expect(paths(w({ effects: [{ stat: 'energy', values: [2, 2, 2, 2, 0] }] }))).toEqual([
      'passive.0.effects.0.values.4',
    ])
  })
})

describe('engine gate (0.6.0)', () => {
  test('usesEffectExtras: energy, All Elemental DMG, several moves (trigger or refresh) — one move is not', () => {
    expect(usesEffectExtras(buff())).toBe(true)
    expect(usesEffectExtras(buff({ effects: [{ stat: 'atk_', value: 5 }] }))).toBe(false)
    const atk = { effects: [{ stat: 'atk_', value: 5 }] }
    expect(usesEffectExtras(buff({ ...atk, timing: triggered({ event: 'damage', by: 'any', move: 'skill' }) }))).toBe(
      false,
    )
    expect(
      usesEffectExtras(buff({ ...atk, timing: triggered({ event: 'damage', by: 'any', move: ['normal', 'skill'] }) })),
    ).toBe(true)
    const refresh = {
      ...(triggered({ event: 'skill', by: 'any' }) as Extract<CustomBuff['timing'], { kind: 'triggered' }>),
      refreshOn: { event: 'damage' as const, by: 'any' as const, move: ['normal' as const, 'charged' as const] },
    }
    expect(usesEffectExtras(buff({ ...atk, timing: refresh }))).toBe(true)
    // a move list is also a move filter (team conditions, 0.5.0)
    expect(usesTeamConditions(buff({ ...atk, timing: refresh }))).toBe(true)
    expect(effectExtrasEngineProblem('0.5.0')).toContain(
      'need the optimized-sim engine 0.6.0 or newer (this engine: 0.5.0)',
    )
    expect(effectExtrasEngineProblem('0.6.0')).toBeUndefined()
    expect(effectExtrasEngineProblem(undefined)).toBeUndefined()
  })

  test('older engine: a buff with extras becomes a comment and stays out of the document', () => {
    const b = buff()
    const ctx = { members: ['Keqing' as const], engineHasOsim: true }
    expect(workshopConfigLines([b], { ...ctx, engineOsim: '0.5.0' })).toEqual([
      {
        text: '# Buff: Extras was left out: its energy, All Elemental DMG Bonus and multi-move filters need the optimized-sim engine 0.6.0 or newer (this engine: 0.5.0)',
        source: 'Buff: Extras',
      },
    ])
    expect(workshopCustomContent([b], { customSlots: {}, engineOsim: '0.5.0' })).toBeNull()
    expect(workshopConfigLines([b], { ...ctx, engineOsim: '0.6.0' })).toEqual([
      { text: 'osim_buff("wsb_x");', source: 'Buff: Extras' },
    ])
    // the engine gets elemental_dmg_ as is
    const doc = JSON.parse(workshopCustomContent([b], { customSlots: {}, engineOsim: '0.6.0' })!)
    expect(doc.buffs[0].effects).toEqual([{ stat: 'elemental_dmg_', value: 20 }])
  })

  test('move filters in the document: lists stay lists, a one-move list is sent as the plain string', () => {
    const atk = { effects: [{ stat: 'atk_', value: 5 }] }
    const many = buff({ ...atk, timing: triggered({ event: 'damage', by: 'any', move: ['normal', 'charged'] }) })
    const one = buff({ ...atk, id: 'wsb_one', timing: triggered({ event: 'damage', by: 'any', move: ['skill'] }) })
    const doc = JSON.parse(workshopCustomContent([many, one], { customSlots: {} })!)
    expect(doc.buffs[0].timing.trigger).toEqual({ event: 'damage', by: 'any', move: ['normal', 'charged'] })
    expect(doc.buffs[1].timing.trigger).toEqual({ event: 'damage', by: 'any', move: 'skill' })
    // a one-move list is no effect extra: it runs on 0.5.0
    expect(usesEffectExtras(one)).toBe(false)
  })

  test('engine support notes the 0.6.0 parts', () => {
    const s = engineSupport(pingmoPolearm(), { engineHasOsim: true, engineHasEffectExtras: false })
    expect(s.simulation.reason).toContain(
      'Energy restored, All Elemental DMG Bonus and several moves in one move filter need extension 0.6.0 or newer; this engine build is older',
    )
    expect(s.formula.reason).toContain('Energy restored (per trigger) (simulation only)')
  })
})

describe("Pingmo's polearm: widening by the wielder's region", () => {
  const items = () => [pingmoCharacter(), pingmoPolearm()]
  const appliesTo = (w: CustomWeapon, member: string, label: string) =>
    expandWeaponPassive(w, 5, setWearer(member as never, label, items())).map((b) => b.appliesTo)

  test('Pingmo (engine-bound, Liyue): Melody and Cadence reach the whole team, the energy only Pingmo', () => {
    expect(appliesTo(pingmoPolearm(), 'custom:wsc_pingmo', 'Pingmo')).toEqual([
      'all',
      'all',
      { character: 'wsc_pingmo' },
    ])
    // without the Workshop items the binding (and so the region) is unknown
    expect(
      expandWeaponPassive(pingmoPolearm(), 5, setWearer('custom:wsc_pingmo', 'Pingmo')).map((b) => b.appliesTo),
    ).toEqual([{ character: 'wsc_pingmo' }, { character: 'wsc_pingmo' }, { character: 'wsc_pingmo' }])
  })

  test('a Liyue wielder widens too; a non-Liyue wielder keeps everything to itself', () => {
    expect(appliesTo(pingmoPolearm(), 'Xiangling', 'Xiangling')).toEqual(['all', 'all', { character: 'Xiangling' }])
    expect(appliesTo(pingmoPolearm(), 'RaidenShogun', 'Raiden')).toEqual([
      { character: 'RaidenShogun' },
      { character: 'RaidenShogun' },
      { character: 'RaidenShogun' },
    ])
  })

  test('engine form at R5: values, triggers, stack keys; the group field itself never reaches the engine', () => {
    const [melody, cadence, energy] = expandWeaponPassive(
      pingmoPolearm(),
      5,
      setWearer('custom:wsc_pingmo', 'Pingmo', items()),
    )
    expect(melody).toMatchObject({
      id: 'wsw_pingmo_polearm.r5.0@custom:wsc_pingmo',
      appliesTo: 'all',
      effects: [{ stat: 'atk_', value: 40 }],
      timing: {
        kind: 'triggered',
        trigger: { event: 'skill', alsoOn: ['burst'], by: { character: 'wsc_pingmo' } },
        durationS: 20,
      },
      stackKey: 'wsw_pingmo_polearm.0',
    })
    expect(cadence).toMatchObject({
      effects: [{ stat: 'elemental_dmg_', value: 48 }],
      timing: {
        trigger: { event: 'damage', by: 'any', move: ['normal', 'charged', 'plunging'] },
        durationS: 4,
        cooldownS: 2,
      },
      stackKey: 'wsw_pingmo_polearm.1',
    })
    expect(energy).toMatchObject({
      appliesTo: { character: 'wsc_pingmo' },
      effects: [{ stat: 'energy', value: 2 }],
      timing: { durationS: 0.1, cooldownS: 2 },
      stackKey: 'wsw_pingmo_polearm.2',
    })
    const doc = JSON.parse(workshopCustomContent([pingmoCharacter(), melody!, cadence!, energy!], { customSlots: {} })!)
    expect(doc.buffs).toHaveLength(3)
    // references to the engine-bound Workshop character are written as the engine key
    expect(doc.buffs[0].timing.trigger.by).toEqual({ character: 'pingmo' })
    expect(doc.buffs[2].appliesTo).toEqual({ character: 'pingmo' })
    expect(JSON.stringify(doc)).not.toContain('widenIfWearerFrom')
    expect(usesEffectExtras(cadence!)).toBe(true)
    expect(usesEffectExtras(energy!)).toBe(true)
    expect(usesEffectExtras(melody!)).toBe(false)
  })

  test('set groups widen the same way (setGroupAsBuff)', () => {
    const g: SetBonusEffect = {
      text: '',
      scope: 'character',
      appliesTo: 'wearer',
      widenIfWearerFrom: 'liyue',
      effects: [{ stat: 'atk_', value: 10 }],
      timing: { kind: 'permanent' },
    }
    expect(setGroupAsBuff(g, 'Xiangling', undefined, ['liyue']).appliesTo).toBe('all')
    expect(setGroupAsBuff(g, 'Fischl', undefined, ['mondstadt']).appliesTo).toEqual({ character: 'Fischl' })
    expect(setGroupAsBuff(g, 'Fischl').appliesTo).toEqual({ character: 'Fischl' })
  })
})

describe("Pingmo's polearm in the formula", () => {
  const stat = (buffs: { stat: string; value: number; target?: string }[], s: string) =>
    buffs.filter((b) => b.stat === s)

  test('wielded by Pingmo: a teammate gets Melody (ATK%) and Cadence (each element), not the energy', () => {
    const items = [pingmoCharacter(), pingmoPolearm()]
    const t = team(['Keqing', 'custom:wsc_pingmo'], {
      'custom:wsc_pingmo': { weaponId: 'wsw_pingmo_polearm', refinement: 1 },
    })
    const f = weaponOverrideFormula(t, 'Keqing', items)
    // Pingmo is not computed: no formula weapon for it
    expect(f.weapons).toEqual({})
    expect(stat(f.buffs, 'atk_')).toEqual([{ stat: 'atk_', value: 20, target: 'team' }])
    expect(stat(f.buffs, 'electro_dmg_')).toEqual([{ stat: 'electro_dmg_', value: 20, target: 'team' }])
    expect(f.buffs.filter((b) => b.stat.endsWith('_dmg_'))).toHaveLength(7)
    expect(f.ignored).toEqual(["Pingmo's polearm: Energy restored (per trigger) (simulation only)"])
  })

  test('wielded by a non-Liyue character: only the wielder gets the bonuses', () => {
    const items = [pingmoPolearm()]
    const t = team(['RaidenShogun', 'Keqing'], { RaidenShogun: { weaponId: 'wsw_pingmo_polearm', refinement: 5 } })
    const forKeqing = weaponOverrideFormula(t, 'Keqing', items)
    // only Raiden's own stats (a teammate's, in Keqing's formula): nothing for Keqing or the whole team
    expect(forKeqing.buffs.length).toBe(8)
    expect(forKeqing.buffs.every((b) => b.target === 'RaidenShogun')).toBe(true)
    expect(forKeqing.weapons.RaidenShogun).toEqual({ baseAtk: 674.33, substat: { key: 'critRate_', value: 22.05 } })
    const forRaiden = weaponOverrideFormula(t, 'RaidenShogun', items)
    expect(stat(forRaiden.buffs, 'atk_')).toEqual([{ stat: 'atk_', value: 40 }])
    expect(stat(forRaiden.buffs, 'pyro_dmg_')).toEqual([{ stat: 'pyro_dmg_', value: 48 }])
  })

  test('wielded by a Liyue character: the whole team', () => {
    const t = team(['Xiangling', 'Keqing'], { Xiangling: { weaponId: 'wsw_pingmo_polearm', refinement: 1 } })
    const f = weaponOverrideFormula(t, 'Keqing', [pingmoPolearm()])
    expect(stat(f.buffs, 'atk_')).toEqual([{ stat: 'atk_', value: 20, target: 'team' }])
  })
})
