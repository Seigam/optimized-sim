// Team conditions (engine extension ≥ 0.5.0): region selectors, team requirements, stack keys / "does not stack",
// extra trigger events, move filters and refresh triggers — validation, expansion per wearer, config lines / content
// JSON and the formula side. The example is GI 7.4 beta set Empyrean Sojourn ("Contract" = Liyue).
import type { CustomBuff, CustomWeapon, MemberKey, SetBonusEffect, Team, WeaponPassiveEffect } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  appliesToLabel,
  buffNeedsExtension,
  buffTargets,
  buffToFormulaBuffs,
  engineSupport,
  expandSetBonus,
  expandWeaponPassive,
  memberRegions,
  newArtifactSet,
  newBuff,
  newEnemyDebuff,
  newPermanentBuff,
  newTargetFormula,
  newWeapon,
  requirementLabel,
  revisionChanges,
  setGroupAsBuff,
  setOverrideFormula,
  setUsesTeamConditions,
  setWearer,
  stackOnce,
  targetFormulaOptions,
  usesTeamConditions,
  validateWorkshopItem,
  weaponOverrideFormula,
  weaponUsesTeamConditions,
  workshopConfigLines,
  workshopCustomContent,
} from './index'
import { EMPYREAN_SOJOURN_4PC_TEXT, empyreanSojourn } from './testing'

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const buff = (patch: Partial<CustomBuff> = {}): CustomBuff =>
  ({ ...newPermanentBuff(), id: 'wsb_t', status: 'active', ...meta, ...patch }) as CustomBuff
const team = (members: MemberKey[], patch: Partial<Team> = {}): Team => ({
  id: 'team_c',
  name: 'C',
  members,
  loadouts: {},
  scriptId: 's',
  workshop: { buffIds: [], customCharacterIds: [] },
  tags: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch,
})
const wears = (...members: MemberKey[]): NonNullable<Team['setOverrides']> =>
  Object.fromEntries(members.map((m) => [m, { kind: '4pc', set: { kind: 'beta', setId: 'wsa_empyrean' } }]))
/** The 4-piece Contract group with a patch (for validation cases). */
const contract = (patch: Partial<SetBonusEffect> = {}): SetBonusEffect => ({
  ...empyreanSojourn().bonuses[4][1]!,
  ...patch,
})
const withGroup = (g: SetBonusEffect) => empyreanSojourn({ bonuses: { 2: [], 4: [g] } })
const paths = (item: unknown) => validateWorkshopItem(item).issues.map((i) => i.path)
const messages = (item: unknown) => validateWorkshopItem(item).issues.map((i) => i.message)

describe('validation', () => {
  test('Empyrean Sojourn and a buff with every new field are valid', () => {
    expect(validateWorkshopItem(empyreanSojourn()).issues).toEqual([])
    const b = buff({
      scope: 'team',
      appliesTo: { region: 'nodkrai' },
      requires: { region: 'nodkrai', atLeast: 2 },
      stackKey: 'moonsign',
      timing: {
        kind: 'triggered',
        trigger: {
          event: 'reaction',
          reaction: 'lunarcharged',
          alsoOn: ['damage'],
          move: 'skill',
          by: { region: 'nodkrai' },
        },
        durationS: 8,
        cooldownS: 0,
        maxStacks: 1,
        refresh: 'reset',
        refreshOn: { event: 'swap', by: 'any' },
      },
    })
    expect(validateWorkshopItem(b).issues).toEqual([])
  })

  test('region names, team condition counts, stack keys and "does not stack"', () => {
    expect(paths(withGroup(contract({ appliesTo: { region: 'atlantis' as 'liyue' } })))).toEqual([
      'bonuses.4.0.appliesTo',
    ])
    expect(paths(withGroup(contract({ requires: { region: 'atlantis' as 'liyue', atLeast: 2 } })))).toEqual([
      'bonuses.4.0.requires.region',
    ])
    expect(messages(withGroup(contract({ requires: { region: 'atlantis' as 'liyue', atLeast: 2 } })))[0]).toBe(
      'Team condition region must be one of Mondstadt, Liyue, Inazuma, Sumeru, Fontaine, Natlan, Nod-Krai, Snezhnaya',
    )
    expect(validateWorkshopItem(withGroup(contract({ requires: { region: 'liyue', atLeast: 5 } }))).issues).toEqual([
      { path: 'bonuses.4.0.requires.atLeast', message: 'Team condition: members needed must be at most 4' },
    ])
    expect(messages(withGroup(contract({ requires: { region: 'liyue', atLeast: 0 } })))).toEqual([
      'Team condition: members needed must be at least 1',
    ])
    expect(messages(withGroup(contract({ requires: { region: 'liyue', atLeast: 1.5 } })))).toEqual([
      'Team condition: members needed must be a whole number',
    ])
    expect(paths(withGroup(contract({ noStack: 'yes' as unknown as boolean })))).toEqual(['bonuses.4.0.noStack'])
    expect(validateWorkshopItem(buff({ stackKey: '  ' })).issues).toEqual([
      { path: 'stackKey', message: 'Stack key must not be empty' },
    ])
    expect(validateWorkshopItem(buff({ stackKey: 'x'.repeat(201) })).issues).toEqual([
      { path: 'stackKey', message: 'Stack key is too long (200 characters max)' },
    ])
    expect(validateWorkshopItem(buff({ stackKey: 'x'.repeat(200) })).ok).toBe(true)
    expect(paths(buff({ appliesTo: { region: 'snezhnaya' } }))).toEqual([])
    expect(paths(buff({ appliesTo: { region: 'Liyue' as 'liyue' } }))).toEqual(['appliesTo'])
    // a selector object has exactly one of element, character, region (the engine rejects the whole document otherwise)
    const two = { element: 'electro', region: 'liyue' } as unknown as CustomBuff['appliesTo']
    expect(validateWorkshopItem(buff({ appliesTo: two })).issues).toEqual([
      { path: 'appliesTo', message: 'Pick only one of element, character or region' },
    ])
    expect(paths(buff({ appliesTo: {} as CustomBuff['appliesTo'] }))).toEqual(['appliesTo'])
    expect(paths(withGroup(contract({ appliesTo: two })))).toEqual(['bonuses.4.0.appliesTo'])
    const triggered = contract().timing as Extract<SetBonusEffect['timing'], { kind: 'triggered' }>
    expect(
      paths(
        withGroup(
          contract({
            timing: {
              ...triggered,
              trigger: { ...triggered.trigger, by: { character: 'Keqing', region: 'liyue' } as never },
            },
          }),
        ),
      ),
    ).toEqual(['bonuses.4.0.timing.trigger.by'])
    expect(
      paths(
        withGroup(
          contract({
            timing: { ...triggered, refreshOn: { event: 'damage', by: { element: 'pyro', region: 'liyue' } as never } },
          }),
        ),
      ),
    ).toEqual(['bonuses.4.0.timing.refreshOn.by'])
  })

  test('extra events, move filter and refresh trigger', () => {
    const triggered = contract().timing as Extract<SetBonusEffect['timing'], { kind: 'triggered' }>
    const t = (patch: Partial<typeof triggered>) => withGroup(contract({ timing: { ...triggered, ...patch } }))
    const trig = (patch: Partial<typeof triggered.trigger>) => t({ trigger: { ...triggered.trigger, ...patch } })
    expect(validateWorkshopItem(trig({ alsoOn: ['skill'] })).issues).toEqual([
      { path: 'bonuses.4.0.timing.trigger.alsoOn.0', message: '"skill" is already the main event' },
    ])
    expect(validateWorkshopItem(trig({ alsoOn: ['burst', 'burst'] })).issues).toEqual([
      { path: 'bonuses.4.0.timing.trigger.alsoOn.1', message: '"burst" is listed twice' },
    ])
    expect(paths(trig({ alsoOn: ['jump' as 'burst'] }))).toEqual(['bonuses.4.0.timing.trigger.alsoOn.0'])
    // a move filter needs damage / reaction events only
    expect(validateWorkshopItem(trig({ move: 'skill' })).issues).toEqual([
      {
        path: 'bonuses.4.0.timing.trigger.move',
        message: 'A move filter only works when every event is "deals damage" or "triggers a reaction"',
      },
    ])
    expect(validateWorkshopItem(trig({ event: 'damage', alsoOn: ['reaction'], move: 'burst' })).ok).toBe(true)
    expect(paths(trig({ event: 'damage', alsoOn: ['skill'], move: 'burst' }))).toEqual([
      'bonuses.4.0.timing.trigger.move',
    ])
    expect(paths(trig({ event: 'damage', move: 'jump' as 'burst' }))).toEqual(['bonuses.4.0.timing.trigger.move'])
    // the refresh trigger is a trigger too ("wearer" allowed in groups), only on triggered timing
    expect(paths(t({ refreshOn: { event: 'skill', by: 'wearer', move: 'skill' } }))).toEqual([
      'bonuses.4.0.timing.refreshOn.move',
    ])
    expect(paths(t({ refreshOn: { event: 'damage', by: { region: 'atlantis' as 'liyue' } } }))).toEqual([
      'bonuses.4.0.timing.refreshOn.by',
    ])
    expect(
      validateWorkshopItem(
        withGroup(
          contract({
            timing: { kind: 'permanent', refreshOn: triggered.refreshOn } as unknown as SetBonusEffect['timing'],
          }),
        ),
      ).issues,
    ).toEqual([
      { path: 'bonuses.4.0.timing.refreshOn', message: 'Refreshing the duration only works with a triggered timing' },
    ])
    // a Workshop buff has no wearer
    const b = buff({
      timing: {
        kind: 'triggered',
        trigger: { event: 'skill', by: 'any' },
        durationS: 5,
        cooldownS: 0,
        maxStacks: 1,
        refresh: 'reset',
        refreshOn: { event: 'damage', by: 'wearer' as 'any' },
      },
    })
    expect(paths(b)).toEqual(['timing.refreshOn.by'])
  })

  test('weapon passive groups take the same fields', () => {
    const g: WeaponPassiveEffect = { ...contract(), effects: [{ stat: 'dmg_', values: [30, 37.5, 45, 52.5, 60] }] }
    const w: CustomWeapon = { ...newWeapon(), id: 'wsw_c', ...meta, passive: [g] }
    expect(validateWorkshopItem(w).issues).toEqual([])
    expect(paths({ ...w, passive: [{ ...g, requires: { region: 'liyue', atLeast: 9 } }] })).toEqual([
      'passive.0.requires.atLeast',
    ])
  })
})

describe('expansion for one wearer', () => {
  test('Empyrean Sojourn 4-piece on Xiangling: three buffs, wearer resolved (refresh trigger too), stack key per set group', () => {
    const out = expandSetBonus(empyreanSojourn(), 4, setWearer('Xiangling', 'Xiangling'))
    const engine = out.map(({ id, scope, appliesTo, effects, timing, requires, stackKey }) => ({
      id,
      scope,
      appliesTo,
      effects,
      timing,
      requires,
      stackKey,
    }))
    expect(engine).toEqual([
      {
        id: 'wsa_empyrean.2.0@Xiangling',
        scope: 'character',
        appliesTo: { character: 'Xiangling' },
        effects: [{ stat: 'enerRech_', value: 20 }],
        timing: { kind: 'permanent' },
        requires: undefined,
        stackKey: undefined,
      },
      {
        id: 'wsa_empyrean.4.0@Xiangling',
        scope: 'character',
        appliesTo: { character: 'Xiangling' },
        effects: [
          { stat: 'skill_dmg_', value: 25 },
          { stat: 'burst_dmg_', value: 25 },
        ],
        timing: { kind: 'permanent' },
        requires: undefined,
        stackKey: undefined,
      },
      {
        id: 'wsa_empyrean.4.1@Xiangling',
        scope: 'team',
        appliesTo: { region: 'liyue' },
        effects: [{ stat: 'dmg_', value: 30 }],
        timing: {
          kind: 'triggered',
          trigger: { event: 'skill', by: { character: 'Xiangling' }, alsoOn: ['burst'] },
          durationS: 7,
          cooldownS: 0,
          maxStacks: 1,
          refresh: 'reset',
          refreshOn: { event: 'damage', by: { character: 'Xiangling' }, move: 'skill' },
        },
        requires: { region: 'liyue', atLeast: 2 },
        stackKey: 'wsa_empyrean.4.1',
      },
    ])
    // optional fields are absent (not undefined) when a group does not use them
    expect(Object.keys(out[0]!)).not.toContain('requires')
    expect(Object.keys(out[0]!)).not.toContain('stackKey')
    expect(out[2]!.notes).toBe(EMPYREAN_SOJOURN_4PC_TEXT)
    for (const b of out) expect(validateWorkshopItem(b).issues).toEqual([])
    // another wearer: own ids and references, the same stack key
    const zhongli = expandSetBonus(empyreanSojourn(), 4, setWearer('Zhongli', 'Zhongli'))[2]!
    expect(zhongli).toMatchObject({
      id: 'wsa_empyrean.4.1@Zhongli',
      stackKey: 'wsa_empyrean.4.1',
      timing: { refreshOn: { by: { character: 'Zhongli' } } },
    })
    // 2-piece only: no team conditions
    expect(expandSetBonus(empyreanSojourn(), 2, setWearer('Zhongli', 'Zhongli')).map((b) => b.id)).toEqual([
      'wsa_empyrean.2.0@Zhongli',
    ])
  })

  test('content JSON: the new fields in the engine shape; a noStack group without a key gets none', () => {
    const buffs = expandSetBonus(empyreanSojourn(), 4, setWearer('Xiangling', 'Xiangling'))
    const doc = JSON.parse(workshopCustomContent(buffs, { customSlots: {} })!) as { buffs: Record<string, unknown>[] }
    expect(Object.keys(doc.buffs[2]!)).toEqual([
      'id',
      'name',
      'scope',
      'appliesTo',
      'effects',
      'timing',
      'requires',
      'stackKey',
    ])
    expect(Object.keys(doc.buffs[0]!)).toEqual(['id', 'name', 'scope', 'appliesTo', 'effects', 'timing'])
    expect(doc.buffs[2]).toMatchObject({ requires: { region: 'liyue', atLeast: 2 }, stackKey: 'wsa_empyrean.4.1' })
    expect(setGroupAsBuff(contract(), 'Keqing')).not.toHaveProperty('stackKey')
    expect(setGroupAsBuff(contract({ noStack: false }), 'Keqing', 'k')).not.toHaveProperty('stackKey')
  })

  test('weapon passive groups: stack key per weapon group (not per refinement or wielder)', () => {
    const g: WeaponPassiveEffect = { ...contract(), effects: [{ stat: 'dmg_', values: [30, 37.5, 45, 52.5, 60] }] }
    const w: CustomWeapon = { ...newWeapon(), id: 'wsw_c', ...meta, passive: [newWeapon().passive[0]!, g] }
    const r1 = expandWeaponPassive(w, 1, setWearer('Xiangling', 'Xiangling'))
    const r5 = expandWeaponPassive(w, 5, setWearer('Zhongli', 'Zhongli'))
    expect(r1.map((b) => b.stackKey)).toEqual([undefined, 'wsw_c.1'])
    expect(r5[1]).toMatchObject({
      id: 'wsw_c.r5.1@Zhongli',
      stackKey: 'wsw_c.1',
      requires: { region: 'liyue', atLeast: 2 },
      effects: [{ stat: 'dmg_', value: 60 }],
    })
    expect(r5[1]!.timing).toMatchObject({
      trigger: { alsoOn: ['burst'], by: { character: 'Zhongli' } },
      refreshOn: { move: 'skill', by: { character: 'Zhongli' } },
    })
    expect(weaponUsesTeamConditions(w)).toBe(true)
    expect(weaponUsesTeamConditions(newWeapon())).toBe(false)
  })
})

describe('config lines and content JSON', () => {
  test('buffs without the new fields keep their exact JSON (Workshop buffs and expanded set groups)', () => {
    const resonance = { ...newBuff(), id: 'beta-electro-resonance', status: 'active', ...meta } as CustomBuff
    const debuff = { ...newEnemyDebuff(), id: 'wsb_def30', ...meta } as CustomBuff
    const old = (b: CustomBuff) => ({
      id: b.id,
      name: b.name,
      scope: b.scope,
      appliesTo: b.appliesTo,
      effects: b.effects,
      timing: b.timing,
    })
    expect(workshopCustomContent([resonance, debuff], { customSlots: {} })).toBe(
      JSON.stringify({ version: 1, buffs: [old(resonance), old(debuff)] }),
    )
    const set = { ...newArtifactSet(), id: 'wsa_old', ...meta, status: 'active' as const }
    const [two, four] = expandSetBonus(set, 4, setWearer('Keqing', 'Keqing'))
    expect(workshopCustomContent([two!, four!], { customSlots: {} })).toBe(
      JSON.stringify({
        version: 1,
        buffs: [
          {
            id: two!.id,
            name: two!.name,
            scope: 'character',
            appliesTo: { character: 'Keqing' },
            effects: [{ stat: 'atk_', value: 18 }],
            timing: { kind: 'permanent' },
          },
          {
            id: four!.id,
            name: four!.name,
            scope: 'character',
            appliesTo: { character: 'Keqing' },
            effects: [{ stat: 'dmg_', value: 15 }],
            timing: {
              kind: 'triggered',
              trigger: { event: 'skill', by: { character: 'Keqing' } },
              durationS: 8,
              cooldownS: 0,
              maxStacks: 2,
              refresh: 'reset',
            },
          },
        ],
      }),
    )
  })

  test('team conditions always need osim_buff (never add stats); older engines get a comment and no JSON entry', () => {
    const members: MemberKey[] = ['Xiangling', 'Zhongli', 'Bennett']
    const region = buff({ id: 'wsb_region', appliesTo: { region: 'liyue' } })
    const req = buff({ id: 'wsb_req', appliesTo: 'all', requires: { region: 'liyue', atLeast: 2 } })
    const key = buff({ id: 'wsb_key', appliesTo: 'all', stackKey: 'k' })
    const plain = buff({ id: 'wsb_plain', appliesTo: 'all' })
    for (const b of [region, req, key]) expect(buffNeedsExtension(b), b.id).toBe(true)
    expect(buffNeedsExtension(plain)).toBe(false)
    const lines = (engineOsim?: string) =>
      workshopConfigLines([region, req, key, plain], { members, engineHasOsim: true, engineOsim }).map((l) => l.text)
    const now = [
      'osim_buff("wsb_region");',
      'osim_buff("wsb_req");',
      'osim_buff("wsb_key");',
      'xiangling add stats atk%=0.2 cr=0.1;',
      'zhongli add stats atk%=0.2 cr=0.1;',
      'bennett add stats atk%=0.2 cr=0.1;',
    ]
    expect(lines()).toEqual(now)
    expect(lines('0.5.0')).toEqual(now)
    const old = lines('0.4.0')
    expect(old.filter((l) => l.startsWith('osim_buff'))).toEqual([])
    expect(old[0]).toBe(
      '# Buff: Beta · new set 4-piece was left out: its team conditions (region, team requirement, no-stack, extra trigger events, move filter or refresh) need the optimized-sim engine 0.5.0 or newer (this engine: 0.4.0)',
    )
    const ids = (engineOsim?: string) =>
      (
        JSON.parse(workshopCustomContent([region, req, key, plain], { customSlots: {}, engineOsim })!) as {
          buffs: { id: string }[]
        }
      ).buffs.map((b) => b.id)
    expect(ids('0.5.0')).toEqual(['wsb_region', 'wsb_req', 'wsb_key', 'wsb_plain'])
    expect(ids('0.4.0')).toEqual(['wsb_plain'])
  })

  test('labels, targets and member regions', () => {
    expect(appliesToLabel({ region: 'liyue' })).toBe('Liyue members')
    expect(appliesToLabel({ region: 'nodkrai' })).toBe('Nod-Krai members')
    expect(requirementLabel({ region: 'liyue', atLeast: 2 })).toBe('needs 2 Liyue members')
    expect(requirementLabel({ region: 'natlan', atLeast: 1 })).toBe('needs 1 Natlan member')
    expect(
      buffTargets(buff({ appliesTo: { region: 'liyue' } }), ['Xiangling', 'Bennett', 'Zibai', 'custom:wsc_x'], []),
    ).toEqual(['Xiangling', 'Zibai'])
    expect(memberRegions('custom:wsc_x')).toEqual([])
    expect(memberRegions('Zibai')).toEqual(['liyue', 'nodkrai'])
    expect(
      revisionChanges(
        buff() as unknown as Record<string, unknown>,
        buff({ requires: { region: 'liyue', atLeast: 2 }, stackKey: 'k' }) as unknown as Record<string, unknown>,
      ),
    ).toEqual(['Team condition changed', 'Stack key changed'])
  })

  test('usesTeamConditions: each kind of condition', () => {
    const t = {
      kind: 'triggered' as const,
      trigger: { event: 'skill' as const, by: 'any' as const },
      durationS: 5,
      cooldownS: 0,
      maxStacks: 1,
      refresh: 'reset' as const,
    }
    expect(usesTeamConditions(buff())).toBe(false)
    expect(usesTeamConditions(buff({ timing: t }))).toBe(false)
    expect(usesTeamConditions(buff({ timing: { ...t, trigger: { ...t.trigger, alsoOn: [] } } }))).toBe(false)
    expect(usesTeamConditions(buff({ appliesTo: { region: 'liyue' } }))).toBe(true)
    expect(usesTeamConditions(buff({ requires: { region: 'liyue', atLeast: 1 } }))).toBe(true)
    expect(usesTeamConditions(buff({ stackKey: 'k' }))).toBe(true)
    expect(usesTeamConditions(buff({ timing: { ...t, trigger: { ...t.trigger, by: { region: 'liyue' } } } }))).toBe(
      true,
    )
    expect(usesTeamConditions(buff({ timing: { ...t, trigger: { ...t.trigger, alsoOn: ['burst'] } } }))).toBe(true)
    expect(usesTeamConditions(buff({ timing: { ...t, trigger: { event: 'damage', by: 'any', move: 'skill' } } }))).toBe(
      true,
    )
    expect(usesTeamConditions(buff({ timing: { ...t, refreshOn: { event: 'damage', by: 'any' } } }))).toBe(true)
    const { requires: _r, ...noReq } = contract()
    expect(usesTeamConditions({ ...noReq, appliesTo: 'wearer', timing: { kind: 'permanent' }, noStack: true })).toBe(
      true,
    )
    expect(setUsesTeamConditions(empyreanSojourn())).toBe(true)
    // a text-only group does not count
    expect(setUsesTeamConditions(withGroup(contract({ effects: [] })))).toBe(false)
    expect(setUsesTeamConditions(newArtifactSet())).toBe(false)
  })

  test('engine support mentions 0.5.0', () => {
    const s = engineSupport(empyreanSojourn())
    expect(s.simulation.status).toBe('needs-extension')
    expect(s.simulation.reason).toContain('need extension 0.5.0 or newer')
    expect(engineSupport(empyreanSojourn(), { engineHasTeamConditions: false }).simulation.reason).toContain(
      'this engine build is older',
    )
    expect(engineSupport(newArtifactSet() as never).simulation.reason).not.toContain('0.5.0')
    const b = engineSupport(buff({ appliesTo: { region: 'liyue' }, requires: { region: 'liyue', atLeast: 2 } }))
    expect(b.simulation.reason).toContain('This buff uses team conditions')
    expect(b.formula.reason).toContain('needs 2 Liyue members')
  })
})

describe('formula', () => {
  const dmg = (buffs: { stat: string; value: number; target?: string }[]) => buffs.filter((b) => b.stat === 'dmg_')

  test('Liyue members get the Contract buff, others do not (Bennett, Mondstadt)', () => {
    const t = team(['Xiangling', 'Zhongli', 'Bennett'], { setOverrides: wears('Xiangling') })
    const forXiangling = setOverrideFormula(t, 'Xiangling', [empyreanSojourn()])
    expect(forXiangling.buffs).toEqual([
      { stat: 'enerRech_', value: 20 },
      { stat: 'skill_dmg_', value: 25 },
      { stat: 'burst_dmg_', value: 25 },
      { stat: 'dmg_', value: 30 },
      { stat: 'dmg_', value: 30, target: 'Zhongli' },
    ])
    expect(forXiangling.ignored).toEqual([])
    // Bennett's formula: the Liyue members (Xiangling, Zhongli) get it, Bennett himself does not
    expect(dmg(setOverrideFormula(t, 'Bennett', [empyreanSojourn()]).buffs)).toEqual([
      { stat: 'dmg_', value: 30, target: 'Xiangling' },
      { stat: 'dmg_', value: 30, target: 'Zhongli' },
    ])
  })

  test('the team condition: unmet → no Contract buff and a note; Zibai counts as Liyue', () => {
    const t = team(['Xiangling', 'Bennett'], { setOverrides: wears('Xiangling') })
    const f = setOverrideFormula(t, 'Xiangling', [empyreanSojourn()])
    expect(dmg(f.buffs)).toEqual([])
    expect(f.buffs.map((b) => b.stat)).toEqual(['enerRech_', 'skill_dmg_', 'burst_dmg_'])
    expect(f.ignored).toEqual(['Empyrean Sojourn: needs 2 Liyue members, team has 1'])
    const z = setOverrideFormula(team(['Xiangling', 'Zibai'], { setOverrides: wears('Xiangling') }), 'Xiangling', [
      empyreanSojourn(),
    ])
    expect(dmg(z.buffs)).toEqual([
      { stat: 'dmg_', value: 30 },
      { stat: 'dmg_', value: 30, target: 'Zibai' },
    ])
    // a custom member counts for nothing
    const c = setOverrideFormula(
      team(['Xiangling', 'custom:wsc_x'], { setOverrides: wears('Xiangling') }),
      'Xiangling',
      [empyreanSojourn()],
    )
    expect(dmg(c.buffs)).toEqual([])
  })

  test('two wearers: the Contract buff counts once per character; each keeps its own 2-piece and 4-piece #1', () => {
    const t = team(['Xiangling', 'Zhongli', 'Bennett'], { setOverrides: wears('Xiangling', 'Zhongli') })
    const f = setOverrideFormula(t, 'Xiangling', [empyreanSojourn()])
    expect(dmg(f.buffs)).toEqual([
      { stat: 'dmg_', value: 30 },
      { stat: 'dmg_', value: 30, target: 'Zhongli' },
    ])
    expect(f.buffs.filter((b) => b.stat === 'enerRech_')).toEqual([
      { stat: 'enerRech_', value: 20 },
      { stat: 'enerRech_', value: 20, target: 'Zhongli' },
    ])
    // the same set group without "does not stack" stacks
    const stacking = empyreanSojourn({ bonuses: { 2: [], 4: [contract({ noStack: false })] } })
    expect(dmg(setOverrideFormula(t, 'Xiangling', [stacking]).buffs)).toHaveLength(4)
  })

  test('two wielders of a beta weapon with a no-stack passive group: counted once (the first in team order)', () => {
    const g: WeaponPassiveEffect = { ...contract(), effects: [{ stat: 'dmg_', values: [30, 37.5, 45, 52.5, 60] }] }
    const w: CustomWeapon = {
      ...newWeapon('Beta · catalyst', 'catalyst'),
      id: 'wsw_c',
      status: 'active',
      ...meta,
      passive: [g],
    }
    const t = team(['Xiangling', 'Ningguang', 'Bennett'], {
      weaponOverrides: {
        Xiangling: { weaponId: 'wsw_c', refinement: 1 },
        Ningguang: { weaponId: 'wsw_c', refinement: 5 },
      },
    })
    // Xiangling is a polearm user: her override is a problem, so only Ningguang wields it
    const f = weaponOverrideFormula(t, 'Ningguang', [w])
    expect(dmg(f.buffs)).toEqual([
      { stat: 'dmg_', value: 60 },
      { stat: 'dmg_', value: 60, target: 'Xiangling' },
    ])
    const two = team(['Ningguang', 'Baizhu', 'Bennett'], {
      weaponOverrides: {
        Ningguang: { weaponId: 'wsw_c', refinement: 1 },
        Baizhu: { weaponId: 'wsw_c', refinement: 5 },
      },
    })
    expect(dmg(weaponOverrideFormula(two, 'Ningguang', [w]).buffs)).toEqual([
      { stat: 'dmg_', value: 30 },
      { stat: 'dmg_', value: 30, target: 'Baizhu' },
    ])
  })

  test('Workshop buffs: region selector, team condition and stack keys in target formulas', () => {
    const region = buff({ id: 'wsb_r', appliesTo: { region: 'liyue' }, effects: [{ stat: 'atk_', value: 10 }] })
    expect(buffToFormulaBuffs(region, { character: 'Bennett', team: ['Xiangling', 'Zhongli'] }).buffs).toEqual([
      { stat: 'atk_', value: 10, target: 'Xiangling' },
      { stat: 'atk_', value: 10, target: 'Zhongli' },
    ])
    const req = buff({
      id: 'wsb_q',
      appliesTo: 'all',
      requires: { region: 'mondstadt', atLeast: 2 },
      effects: [{ stat: 'atk_', value: 10 }],
    })
    expect(buffToFormulaBuffs(req, { character: 'Bennett', team: ['Xiangling'] })).toEqual({
      buffs: [],
      ignored: ['needs 2 Mondstadt members, team has 1'],
    })
    expect(buffToFormulaBuffs(req, { character: 'Bennett', team: ['Sucrose'] }).buffs).toEqual([
      { stat: 'atk_', value: 10, target: 'team' },
    ])
    // two Workshop buffs with the same stack key: once
    const a = buff({ id: 'wsb_a', appliesTo: 'all', stackKey: 'k', effects: [{ stat: 'atk_', value: 10 }] })
    const b = buff({ id: 'wsb_b', appliesTo: 'all', stackKey: 'k', effects: [{ stat: 'atk_', value: 10 }] })
    const f = {
      ...newTargetFormula('Bennett'),
      id: 'wst',
      ...meta,
      assumptions: { buffIds: ['wsb_a', 'wsb_b'], conditionals: {}, targetCount: 1 },
    }
    expect(targetFormulaOptions(f, 'Bennett', { items: [a, b] }).options.buffs).toEqual([
      { stat: 'atk_', value: 10, target: 'team' },
    ])
    const once = stackOnce()
    expect(once(a, [{ stat: 'atk_', value: 1 }])).toHaveLength(1)
    expect(once(a, [{ stat: 'atk_', value: 1 }])).toHaveLength(1)
    expect(once(b, [{ stat: 'atk_', value: 1 }])).toHaveLength(0)
    expect(once(buff({ id: 'wsb_c' }), [{ stat: 'atk_', value: 1 }])).toHaveLength(1)
  })
})
