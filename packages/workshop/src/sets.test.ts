import type { CustomArtifactSet, SetBonusEffect, SetOverride, Team, WorkshopItem } from '@osim/core'
import { fixtureInventory } from '@osim/inventory/testing'
import { describe, expect, test } from 'vitest'
import {
  engineSupport,
  expandSetBonus,
  newArtifactSet,
  overrideParts,
  resolveSetOverride,
  revisionChanges,
  setOverrideFormula,
  setOverrideLabel,
  setWearer,
  teamBetaSets,
  teamWorkshopItems,
  usedBy,
  validateWorkshopItem,
  withSetOverrides,
} from './index'

const meta = { version: 3, createdAt: 1, updatedAt: 2 }
const betaSet = (patch: Partial<CustomArtifactSet> = {}): CustomArtifactSet => ({
  ...newArtifactSet(),
  id: 'wsa_beta',
  ...meta,
  ...patch,
})
const group = (patch: Partial<SetBonusEffect> = {}): SetBonusEffect => ({
  text: '',
  scope: 'character',
  appliesTo: 'wearer',
  effects: [{ stat: 'atk_', value: 10 }],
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
  test('the template is valid; empty bonuses, character stats on an enemy part and unknown GO sets are not', () => {
    expect(validateWorkshopItem(newArtifactSet()).issues).toEqual([])
    expect(validateWorkshopItem({ ...newArtifactSet(), bonuses: { 2: [], 4: [] } }).issues.map((i) => i.path)).toEqual([
      'bonuses',
    ])
    const enemy = validateWorkshopItem({ ...newArtifactSet(), bonuses: { 2: [group({ scope: 'enemy' })], 4: [] } })
    expect(enemy.issues[0]).toMatchObject({ path: 'bonuses.2.0.effects.0.stat' })
    expect(validateWorkshopItem({ ...newArtifactSet(), goSetKey: 'NotASet' }).issues[0]?.path).toBe('goSetKey')
    expect(validateWorkshopItem({ ...newArtifactSet(), goSetKey: 'Adventurer' }).ok).toBe(true)
    // a group with game text only is allowed (not simulated); multiplier keys are engine keys
    expect(
      validateWorkshopItem({
        ...newArtifactSet(),
        bonuses: {
          2: [group({ effects: [], text: 'Shield Strength +35%' })],
          4: [group({ effects: [{ stat: 'skill_mv_', value: 20 }] })],
        },
      }).ok,
    ).toBe(true)
    expect(
      validateWorkshopItem({
        ...newArtifactSet(),
        bonuses: { 2: [group({ effects: [{ stat: 'atk%', value: 1 }] })], 4: [] },
      }).ok,
    ).toBe(false)
  })
})

describe('expandSetBonus', () => {
  test('4-piece = 2-piece + 4-piece groups; "wearer" becomes the member; ids are unique per wearer', () => {
    const s = betaSet()
    const [two, four] = expandSetBonus(s, 4, setWearer('Keqing', 'Keqing'))
    expect(two).toMatchObject({
      id: 'wsa_beta.2.0@Keqing',
      kind: 'buff',
      appliesTo: { character: 'Keqing' },
      timing: { kind: 'permanent' },
      version: 3,
      status: 'active',
    })
    expect(four).toMatchObject({
      id: 'wsa_beta.4.0@Keqing',
      appliesTo: { character: 'Keqing' },
      timing: {
        kind: 'triggered',
        trigger: { event: 'skill', by: { character: 'Keqing' } },
        durationS: 8,
        maxStacks: 2,
      },
    })
    expect(expandSetBonus(s, 2, setWearer('Keqing', 'Keqing')).map((b) => b.id)).toEqual(['wsa_beta.2.0@Keqing'])
    expect(expandSetBonus(s, 4, setWearer('Bennett', 'Bennett')).map((b) => b.id)).toEqual([
      'wsa_beta.2.0@Bennett',
      'wsa_beta.4.0@Bennett',
    ])
    // every expanded buff is a valid Workshop buff (the engine registers them)
    for (const b of [two!, four!]) expect(validateWorkshopItem(b).issues).toEqual([])
  })

  test('custom wearers use their Workshop id; other targets stay; text-only groups are skipped; long names fit', () => {
    const s = betaSet({
      name: 'X'.repeat(100),
      bonuses: {
        2: [
          group({ effects: [] }),
          group({
            scope: 'team',
            appliesTo: { element: 'electro' },
            timing: {
              kind: 'triggered',
              trigger: { event: 'burst', by: 'wearer' },
              durationS: 10,
              cooldownS: 0,
              maxStacks: 1,
              refresh: 'reset',
            },
          }),
        ],
        4: [],
      },
    })
    const out = expandSetBonus(s, 4, setWearer('custom:wsc_hero', 'Beta Hero'))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      id: 'wsa_beta.2.1@custom:wsc_hero',
      scope: 'team',
      appliesTo: { element: 'electro' },
    })
    expect(out[0]!.timing).toMatchObject({ trigger: { by: { character: 'wsc_hero' } } })
    expect(out[0]!.name.length).toBeLessThanOrEqual(100)
    expect(out[0]!.name.endsWith(' 2pc #2 · Beta Hero')).toBe(true)
    expect(validateWorkshopItem(out[0]!).ok).toBe(true)
  })
})

describe('overrides', () => {
  test('parts, problems and labels', () => {
    const items: WorkshopItem[] = [betaSet()]
    expect(
      overrideParts({
        kind: '2+2',
        sets: [
          { kind: 'beta', setId: 'a' },
          { kind: 'beta', setId: 'a' },
        ],
      }),
    ).toEqual([{ pick: { kind: 'beta', setId: 'a' }, pieces: 4 }])
    const twoTwo: SetOverride = {
      kind: '2+2',
      sets: [
        { kind: 'beta', setId: 'wsa_beta' },
        { kind: 'game', set: 'GladiatorsFinale' },
      ],
    }
    expect(resolveSetOverride(twoTwo, items).problems).toEqual([])
    expect(setOverrideLabel(twoTwo, items)).toBe("Beta · new set ×2 + Gladiator's Finale ×2")
    expect(setOverrideLabel({ kind: 'none' }, items)).toBe('No set bonus')
    expect(resolveSetOverride({ kind: '4pc', set: { kind: 'beta', setId: 'gone' } }, items).problems[0]).toMatch(
      /no longer exists/,
    )
    expect(
      resolveSetOverride({ kind: '4pc', set: { kind: 'beta', setId: 'wsa_beta' } }, [betaSet({ status: 'off' })])
        .problems[0],
    ).toMatch(/switched off/)
    expect(
      resolveSetOverride({ kind: '4pc', set: { kind: 'beta', setId: 'wsa_beta' } }, [
        betaSet({ bonuses: { 2: [], 4: [] } }),
      ]).problems[0],
    ).toMatch(/has errors/)
  })

  test('used by, team items and history', () => {
    const s = betaSet()
    const t = team({ setOverrides: { Keqing: { kind: '4pc', set: { kind: 'beta', setId: s.id } } } })
    expect(usedBy(s, [t, team({ id: 'other' })]).teams.map((x) => x.id)).toEqual(['team_t'])
    expect(teamWorkshopItems(t, [s]).map((i) => i.id)).toEqual([s.id])
    expect(teamBetaSets(t, [s])).toEqual([s])
    expect(
      revisionChanges(s as unknown as Record<string, unknown>, { ...s, rarity: 4, bonuses: { 2: [], 4: [] } }),
    ).toEqual(['Rarity changed', 'Set bonuses changed'])
  })

  test('engine support: formula and simulation', () => {
    const s = betaSet()
    const sup = engineSupport(s)
    expect(sup.formula.status).toBe('ready')
    expect(sup.simulation.status).toBe('needs-extension') // the triggered 4-piece
    const plain = engineSupport(betaSet({ bonuses: { 2: [group()], 4: [] } }))
    expect(plain.simulation.status).toBe('ready')
    const partial = engineSupport(
      betaSet({
        bonuses: {
          2: [
            group({
              effects: [
                { stat: 'atk_', value: 10 },
                { stat: 'skill_critRate_', value: 10 },
              ],
            }),
          ],
          4: [],
        },
      }),
    )
    expect(partial.formula.status).toBe('partial')
  })
})

describe('formula', () => {
  test('set counts per overridden member, beta bonuses as formula buffs for the formula character', () => {
    const s = betaSet({
      bonuses: {
        2: [group({ effects: [{ stat: 'electro_dmg_', value: 15 }] })],
        4: [
          group({
            scope: 'team',
            appliesTo: 'all',
            effects: [
              { stat: 'atk_', value: 20 },
              { stat: 'skill_critRate_', value: 5 },
            ],
          }),
        ],
      },
    })
    const t = team({
      setOverrides: {
        Keqing: { kind: '4pc', set: { kind: 'beta', setId: s.id } },
        Bennett: {
          kind: '2+2',
          sets: [
            { kind: 'game', set: 'GladiatorsFinale' },
            { kind: 'game', set: 'NoblesseOblige' },
          ],
        },
      },
    })
    const forKeqing = setOverrideFormula(t, 'Keqing', [s])
    expect(forKeqing.setCounts).toEqual({ Keqing: {}, Bennett: { GladiatorsFinale: 2, NoblesseOblige: 2 } })
    expect(forKeqing.buffs).toEqual([
      { stat: 'electro_dmg_', value: 15 },
      { stat: 'atk_', value: 20, target: 'team' },
    ])
    expect(forKeqing.ignored).toEqual(['Beta · new set: Elemental Skill CRIT Rate (simulation only)'])
    // Bennett's formula: Keqing's own bonus goes to Keqing
    expect(setOverrideFormula(t, 'Bennett', [s]).buffs[0]).toEqual({
      stat: 'electro_dmg_',
      value: 15,
      target: 'Keqing',
    })
    expect(withSetOverrides({ team: ['Bennett'] }, forKeqing)).toEqual({
      team: ['Bennett'],
      setCounts: forKeqing.setCounts,
      buffs: forKeqing.buffs,
    })
    // a deleted beta set: no buffs, a problem, no set bonus either
    const broken = setOverrideFormula(t, 'Keqing', [])
    expect(broken.buffs).toEqual([])
    expect(broken.setCounts['Keqing']).toEqual({})
    expect(broken.problems).toHaveLength(1)
  })

  test("in GO's formula: the real set bonus goes, the beta bonus comes, the rest stays (Raiden, Emblem 4pc → beta)", () => {
    const inv = fixtureInventory()
    const s = betaSet({
      bonuses: {
        2: [group({ effects: [{ stat: 'electro_dmg_', value: 15 }] })],
        4: [
          group({
            effects: [{ stat: 'critRate_', value: 10 }],
            timing: {
              kind: 'triggered',
              trigger: { event: 'burst', by: 'wearer' },
              durationS: 10,
              cooldownS: 0,
              maxStacks: 2,
              refresh: 'reset',
            },
          }),
        ],
      },
    })
    const t = team({
      members: ['RaidenShogun', 'Bennett'],
      setOverrides: { RaidenShogun: { kind: '4pc', set: { kind: 'beta', setId: s.id } } },
    })
    const real = inv.formula.computeCharacterStats('RaidenShogun', { team: ['Bennett'] })
    const opts = withSetOverrides({ team: ['Bennett'] }, setOverrideFormula(t, 'RaidenShogun', [s]))
    const beta = inv.formula.computeCharacterStats('RaidenShogun', opts)
    // Emblem 2pc ER +20% is gone (and Raiden's A4: 0.4% Electro DMG per 1% ER); beta: Electro +15%, CRIT +10% × 2 stacks
    expect(beta['enerRech_']).toBeCloseTo(real['enerRech_']! - 20, 6)
    expect(beta['electro_dmg_']).toBeCloseTo(real['electro_dmg_']! - 8 + 15, 6)
    expect(beta['critRate_']).toBeCloseTo(real['critRate_']! + 20, 6)
    for (const k of ['hp', 'def', 'eleMas', 'critDMG_', 'base_atk']) expect(beta[k], k).toBeCloseTo(real[k]!, 6)
  })
})
