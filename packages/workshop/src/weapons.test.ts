import type { CustomWeapon, Team, WeaponPassiveEffect } from '@osim/core'
import { weaponStats } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { describe, expect, test } from 'vitest'
import {
  betaWeaponEngineKey,
  engineSupport,
  expandWeaponPassive,
  newCustomCharacter,
  newWeapon,
  refinementValues,
  resolveWeaponOverride,
  revisionChanges,
  setWearer,
  teamBetaWeapons,
  teamWorkshopItems,
  usedBy,
  validateWorkshopItem,
  weaponOverrideFormula,
  weaponOverrideLabel,
  weaponPassiveBuffId,
  weaponToEngine,
  withWeaponOverrides,
  workshopCustomContent,
} from './index'

const meta = { version: 3, createdAt: 1, updatedAt: 2 }
const betaWeapon = (patch: Partial<CustomWeapon> = {}): CustomWeapon => ({
  ...newWeapon(),
  id: 'wsw_beta',
  ...meta,
  ...patch,
})
const group = (patch: Partial<WeaponPassiveEffect> = {}): WeaponPassiveEffect => ({
  text: '',
  scope: 'character',
  appliesTo: 'wearer',
  effects: [{ stat: 'atk_', values: [20, 25, 30, 35, 40] }],
  timing: { kind: 'permanent' },
  ...patch,
})
const team = (patch: Partial<Team> = {}): Team => ({
  id: 'team_t',
  name: 'T',
  members: ['Keqing', 'Bennett'],
  loadouts: {},
  scriptId: 's',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch,
})

describe('validation', () => {
  test('the template is valid; bad base ATK, substat, refinement values and GO weapons are not', () => {
    expect(validateWorkshopItem(betaWeapon())).toEqual({ ok: true, issues: [] })
    expect(validateWorkshopItem(betaWeapon({ substat: null, passive: [] })).ok).toBe(true)
    const paths = (w: CustomWeapon) => validateWorkshopItem(w).issues.map((i) => i.path)
    expect(paths(betaWeapon({ baseAtk: 0 }))).toEqual(['baseAtk'])
    expect(paths(betaWeapon({ substat: { key: 'skill_dmg_', value: 10 } }))).toEqual(['substat.key'])
    expect(paths(betaWeapon({ substat: { key: 'critRate_', value: 0 } }))).toEqual(['substat.value'])
    expect(
      paths(betaWeapon({ passive: [group({ effects: [{ stat: 'atk_', values: [1, 2, 3, 4] as never }] })] })),
    ).toEqual(['passive.0.effects.0.values'])
    expect(
      paths(betaWeapon({ passive: [group({ effects: [{ stat: 'atk_', values: [1, 2, 3, 4, 5000] }] })] })),
    ).toEqual(['passive.0.effects.0.values.4'])
    expect(paths(betaWeapon({ passive: [group({ effects: [{ stat: 'atk%', values: [1, 2, 3, 4, 5] }] })] }))).toEqual([
      'passive.0.effects.0.stat',
    ])
    expect(paths(betaWeapon({ passive: [group({ scope: 'enemy', appliesTo: 'all' })] }))).toEqual([
      'passive.0.effects.0.stat',
    ])
    expect(paths(betaWeapon({ goWeaponKey: 'NotAWeapon' }))).toEqual(['goWeaponKey'])
    // the GO weapon it stands in for must be of the same type
    expect(paths(betaWeapon({ goWeaponKey: 'SkywardHarp' }))).toEqual(['goWeaponKey'])
    expect(paths(betaWeapon({ goWeaponKey: 'Absolution' }))).toEqual([])
    expect(validateWorkshopItem(betaWeapon({ rarity: 2 as never })).ok).toBe(false)
  })

  test('refinement helper: R1 × (1 + 25% per refinement)', () => {
    expect(refinementValues(20)).toEqual([20, 25, 30, 35, 40])
    expect(refinementValues(16)).toEqual([16, 20, 24, 28, 32])
    expect(refinementValues(0.1)).toEqual([0.1, 0.13, 0.15, 0.18, 0.2])
  })
})

describe('expandWeaponPassive', () => {
  test('the refinement picks the values; "wearer" becomes the wielder; ids are unique per refinement and wielder', () => {
    const w = betaWeapon()
    const r5 = expandWeaponPassive(w, 5, setWearer('Keqing', 'Keqing'))
    expect(r5.map((b) => b.id)).toEqual(['wsw_beta.r5.0@Keqing', 'wsw_beta.r5.1@Keqing'])
    expect(r5[0]).toMatchObject({
      kind: 'buff',
      name: 'Beta · new sword R5 #1 · Keqing',
      appliesTo: { character: 'Keqing' },
      effects: [{ stat: 'atk_', value: 40 }],
      timing: { kind: 'permanent' },
      status: 'active',
      version: 3,
    })
    expect(r5[1]).toMatchObject({
      effects: [{ stat: 'dmg_', value: 32 }],
      timing: { kind: 'triggered', trigger: { event: 'skill', by: { character: 'Keqing' } }, maxStacks: 2 },
    })
    expect(expandWeaponPassive(w, 1, setWearer('Keqing', 'Keqing'))[0]!.effects).toEqual([{ stat: 'atk_', value: 20 }])
    expect(weaponPassiveBuffId('w', 3, 2, 'custom:wsc_x')).toBe('w.r3.2@custom:wsc_x')
    // custom wielders: their Workshop id; text-only groups are skipped; a window is kept; off stays off
    const c = betaWeapon({
      status: 'off',
      passive: [
        group({ text: 'just text', effects: [] }),
        group({ effects: [{ stat: 'enerRech_', values: [10, 12, 14, 16, 18], window: { fromS: 0, toS: 4 } }] }),
      ],
    })
    const out = expandWeaponPassive(c, 2, setWearer('custom:wsc_x', 'Beta hero'))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      id: 'wsw_beta.r2.1@custom:wsc_x',
      appliesTo: { character: 'wsc_x' },
      status: 'off',
      notes: '',
    })
    expect(out[0]!.effects).toEqual([{ stat: 'enerRech_', value: 12, window: { fromS: 0, toS: 4 } }])
  })

  test('engine entry and content document', () => {
    const w = betaWeapon()
    expect(betaWeaponEngineKey('sword')).toBe('osimweaponsword')
    const entry = weaponToEngine(w, 'keqing')
    expect(entry).toEqual({
      character: 'keqing',
      id: 'wsw_beta',
      name: 'Beta · new sword',
      weaponType: 'sword',
      baseAtk: 608,
      substat: { key: 'critRate_', value: 33.1 },
    })
    const doc = JSON.parse(
      workshopCustomContent(expandWeaponPassive(w, 1, setWearer('Keqing', 'Keqing')), {
        customSlots: {},
        weapons: [entry],
      })!,
    )
    expect(doc.weapons).toEqual([entry])
    expect(doc.buffs.map((b: { id: string }) => b.id)).toEqual(['wsw_beta.r1.0@Keqing', 'wsw_beta.r1.1@Keqing'])
    // weapons alone are a document too
    expect(JSON.parse(workshopCustomContent([], { customSlots: {}, weapons: [entry] })!)).toEqual({
      version: 1,
      weapons: [entry],
    })
    expect(workshopCustomContent([], { customSlots: {} })).toBeNull()
  })
})

describe('overrides', () => {
  test('problems, labels, team items, used by, history', () => {
    const w = betaWeapon()
    const ov = { weaponId: w.id, refinement: 5 } as const
    expect(weaponOverrideLabel(ov, [w])).toBe('Beta · new sword R5')
    expect(weaponOverrideLabel(ov, [])).toBe('Deleted beta weapon R5')
    expect(resolveWeaponOverride(ov, [w], 'Keqing').problem).toBeUndefined()
    expect(resolveWeaponOverride(ov, [], 'Keqing').problem).toMatch(/no longer exists/)
    expect(resolveWeaponOverride(ov, [betaWeapon({ status: 'off' })], 'Keqing').problem).toMatch(/switched off/)
    expect(resolveWeaponOverride(ov, [betaWeapon({ baseAtk: -1 })], 'Keqing').problem).toMatch(/has errors/)
    expect(resolveWeaponOverride(ov, [w], 'Fischl').problem).toMatch(/is a Sword, but this character uses a Bow/)
    // custom members: the Workshop character's weapon type
    const hero = { ...newCustomCharacter(), id: 'wsc_h', ...meta }
    expect(resolveWeaponOverride(ov, [w, hero], 'custom:wsc_h').problem).toBeUndefined()
    expect(
      resolveWeaponOverride(ov, [w, { ...hero, base: { ...hero.base, weapon: 'bow' as const } }], 'custom:wsc_h')
        .problem,
    ).toMatch(/Bow/)

    const t = team({ weaponOverrides: { Keqing: ov } })
    expect(teamBetaWeapons(t, [w]).map((x) => x.id)).toEqual(['wsw_beta'])
    expect(teamWorkshopItems(t, [w]).map((x) => x.id)).toEqual(['wsw_beta'])
    expect(usedBy(w, [t, team({ id: 'other' })]).teams.map((x) => x.id)).toEqual(['team_t'])
    expect(revisionChanges({ ...w, baseAtk: 600 } as never, w as never)).toEqual(['Base ATK changed'])
  })

  test('engine support: formula and simulation', () => {
    const s = engineSupport(betaWeapon())
    expect(s.status).toBe('needs-extension')
    expect(s.formula.status).toBe('ready')
    expect(s.simulation.reason).toMatch(/0\.4\.0/)
    expect(engineSupport(betaWeapon(), { engineHasBetaWeapons: false }).simulation.reason).toMatch(/older than 0\.4\.0/)
    const partial = engineSupport(
      betaWeapon({ passive: [group({ effects: [{ stat: 'skill_critRate_', values: [1, 2, 3, 4, 5] }] })] }),
    )
    expect(partial.formula.status).toBe('partial')
    expect(partial.formula.reason).toMatch(/Elemental Skill CRIT Rate/)
  })
})

describe('formula', () => {
  test('beta weapon stats per overridden member, the passive as formula buffs at the refinement', () => {
    const w = betaWeapon({
      passive: [
        group(),
        group({
          scope: 'team',
          appliesTo: 'all',
          effects: [
            { stat: 'eleMas', values: [40, 50, 60, 70, 80] },
            { stat: 'skill_critRate_', values: [1, 1, 1, 1, 1] },
          ],
        }),
      ],
    })
    const t = team({ weaponOverrides: { Keqing: { weaponId: w.id, refinement: 3 } } })
    const f = weaponOverrideFormula(t, 'Keqing', [w])
    expect(f.weapons).toEqual({ Keqing: { baseAtk: 608, substat: { key: 'critRate_', value: 33.1 } } })
    expect(f.buffs).toEqual([
      { stat: 'atk_', value: 30 },
      { stat: 'eleMas', value: 60, target: 'team' },
    ])
    expect(f.ignored).toEqual(['Beta · new sword: Elemental Skill CRIT Rate (simulation only)'])
    // Bennett's formula: Keqing's own passive goes to Keqing
    expect(weaponOverrideFormula(t, 'Bennett', [w]).buffs[0]).toEqual({ stat: 'atk_', value: 30, target: 'Keqing' })
    expect(withWeaponOverrides({ team: ['Bennett'] }, f)).toEqual({
      team: ['Bennett'],
      weapons: f.weapons,
      buffs: f.buffs,
    })
    expect(withWeaponOverrides({ team: [] }, weaponOverrideFormula(team(), 'Keqing', [w]))).toEqual({ team: [] })
    // a deleted or wrong-type beta weapon: the equipped weapon stays, a problem
    const broken = weaponOverrideFormula(t, 'Keqing', [])
    expect(broken.weapons).toEqual({})
    expect(broken.problems).toHaveLength(1)
    expect(
      weaponOverrideFormula(
        team({ members: ['Fischl'], weaponOverrides: { Fischl: { weaponId: w.id, refinement: 1 } } }),
        'Fischl',
        [w],
      ).problems[0],
    ).toMatch(/Bow/)
  })

  test("in GO's formula: the equipped weapon goes (stats and passive), the beta weapon's stats and passive come (Raiden)", () => {
    const inv = fixtureInventory()
    const R = 'RaidenShogun' as const
    const eq = inv.equipmentWith(R, undefined)!
    const own = weaponStats(eq.weapon!)
    expect(own.sub?.key).toBe('enerRech_')
    const w = betaWeapon({
      weaponType: 'polearm',
      baseAtk: 500,
      substat: { key: 'critRate_', value: 20 },
      passive: [group({ effects: [{ stat: 'atk_', values: [10, 15, 20, 25, 30] }] })],
    })
    const t = team({ members: [R, 'Bennett'], weaponOverrides: { [R]: { weaponId: w.id, refinement: 1 } } })
    const real = inv.formula.computeCharacterStats(R, { team: ['Bennett'] })
    const plainNoWeapon = withWeaponOverrides({ team: ['Bennett'] }, weaponOverrideFormula(t, R, [w]))
    const beta = inv.formula.computeCharacterStats(R, plainNoWeapon)
    expect(beta['base_atk']).toBeCloseTo(real['base_atk']! - own.main.value + 500, 6)
    expect(beta['critRate_']).toBeCloseTo(real['critRate_']! + 20, 6)
    expect(beta['enerRech_']).toBeCloseTo(real['enerRech_']! - own.sub!.value, 6)
    for (const k of ['hp', 'def', 'eleMas', 'critDMG_']) expect(beta[k], k).toBeCloseTo(real[k]!, 6)
    // the equipped weapon's formulas are no longer listed
    expect(inv.formula.listFormulaTargets(R, plainNoWeapon).some((x) => x.sheet === eq.weapon!.key)).toBe(false)
    // the passive's ATK +10% (R1): with vs. without it
    const noPassive = inv.formula.computeCharacterStats(R, { team: ['Bennett'], weapons: plainNoWeapon.weapons! })
    expect(beta['atk']! - noPassive['atk']!).toBeCloseTo(beta['base_atk']! * 0.1, 6)
  })
})
