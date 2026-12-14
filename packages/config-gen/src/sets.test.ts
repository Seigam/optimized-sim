// Set overrides and beta sets in the generated config (Team.setOverrides, CustomArtifactSet), checked against the
// real engine build (apps/web/public/engine) where it matters.
import { allArtifactSlotKeys, type CharacterKey } from '@genshin-optimizer/gi/consts'
import { type CustomArtifactSet, defaultScriptOptions, type SetBonusEffect, type ScriptVersion, type Team } from '@osim/core'
import type { CharacterEquipment, Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { nodeRun, nodeValidate } from '@osim/sim-runtime/nodeEngine'
import { newArtifactSet } from '@osim/workshop'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildTeamConfig, engineArtifactSets, engineMissingArtifactSets, staleReasons, teamFingerprint } from './index'

const ROTATION = `active keqing;
while 1 {
  keqing skill;
  keqing attack:4;
  keqing charge;
  bennett skill;
}`
const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const group = (patch: Partial<SetBonusEffect> = {}): SetBonusEffect => ({
  text: '',
  scope: 'character',
  appliesTo: 'wearer',
  effects: [{ stat: 'electro_dmg_', value: 15 }],
  timing: { kind: 'permanent' },
  ...patch,
})
/** template set: 2pc ATK +18% permanent, 4pc triggered DMG +15% on the wearer's skill */
const beta = (patch: Partial<CustomArtifactSet> = {}): CustomArtifactSet => ({ ...newArtifactSet(), id: 'wsa_beta', ...meta, ...patch })

function team(patch: Partial<Team> = {}): Team {
  const members: Team['members'] = ['Keqing', 'Bennett']
  return {
    id: 'team_s',
    name: 'Keqing test',
    members,
    loadouts: Object.fromEntries(members.map((m) => [m, { kind: 'equipped' }])),
    scriptId: 'script_s',
    workshop: { buffIds: [], customCharacterIds: [] },
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  }
}
const version = (rotation = ROTATION): ScriptVersion => ({ n: 1, rotation, options: { ...defaultScriptOptions, iterations: 5, extraOptions: 'duration=20' }, createdAt: 0 })

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

const keqingLines = (text: string) => text.split('\n').filter((l) => l.startsWith('keqing '))

describe('set overrides in the config', () => {
  it('4-piece beta: no set lines of the pieces, stats kept, osim_buff per group with sources, registered buffs', async () => {
    const plain = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: [], engineHasOsim: true })
    expect(keqingLines(plain.text)).toContain('keqing add set="thundersoother" count=4;')
    const s = beta()
    const cfg = buildTeamConfig({
      team: team({ setOverrides: { Keqing: { kind: '4pc', set: { kind: 'beta', setId: s.id } } } }),
      version: version(),
      inventory: inv,
      workshop: [s],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([])
    const lines = cfg.text.split('\n')
    expect(keqingLines(cfg.text).some((l) => l.includes('add set='))).toBe(false)
    // main stats / substats lines are unchanged
    for (const l of keqingLines(plain.text).filter((x) => x.includes('add stats'))) expect(lines).toContain(l)
    expect(lines).toContain('# Keqing · set override: Beta · new set ×4 (main stats and substats from the pieces)')
    const two = lines.indexOf('osim_buff("wsa_beta.2.0@Keqing");')
    const four = lines.indexOf('osim_buff("wsa_beta.4.0@Keqing");')
    expect(two).toBeGreaterThan(0)
    expect(four).toBeGreaterThan(two)
    expect(two + 1).toBeGreaterThanOrEqual(cfg.regions.experiment.from)
    expect(four + 1).toBeLessThanOrEqual(cfg.regions.experiment.to)
    expect(cfg.lineSources[two + 1]).toBe('Beta set: Beta · new set 2pc · Keqing')
    expect(cfg.lineSources[four + 1]).toBe('Beta set: Beta · new set 4pc · Keqing')
    const content = JSON.parse(cfg.customContent!) as { buffs: { id: string; appliesTo: unknown; timing: { trigger?: { by: unknown } } }[] }
    expect(content.buffs.map((b) => b.id)).toEqual(['wsa_beta.2.0@Keqing', 'wsa_beta.4.0@Keqing'])
    expect(content.buffs[1]).toMatchObject({ appliesTo: { character: 'Keqing' }, timing: { trigger: { by: { character: 'Keqing' } } } })
    // the engine accepts and runs it
    expect(await nodeValidate(cfg.text, cfg.customContent!)).toBeUndefined()
    const r = (await nodeRun(cfg.text, 2, '7', cfg.customContent!)) as { statistics: { dps: { mean: number } } }
    expect(r.statistics.dps.mean).toBeGreaterThan(0)
  })

  it('2+2 beta + game: one add set count=2 and the 2-piece group only', () => {
    const s = beta()
    const cfg = buildTeamConfig({
      team: team({ setOverrides: { Keqing: { kind: '2+2', sets: [{ kind: 'beta', setId: s.id }, { kind: 'game', set: 'GladiatorsFinale' }] } } }),
      version: version(),
      inventory: inv,
      workshop: [s],
      engineHasOsim: true,
    })
    expect(cfg.unsupported).toEqual([])
    expect(keqingLines(cfg.text).filter((l) => l.includes('add set='))).toEqual(['keqing add set="gladiatorsfinale" count=2;'])
    expect(cfg.text).toContain('osim_buff("wsa_beta.2.0@Keqing");')
    expect(cfg.text).not.toContain('wsa_beta.4.0')
    const src = Object.entries(cfg.lineSources).find(([, v]) => v === 'Keqing · set override')
    expect(src).toBeTruthy()
  })

  it('none: no set lines and nothing registered; other members keep theirs', () => {
    const cfg = buildTeamConfig({ team: team({ setOverrides: { Keqing: { kind: 'none' } } }), version: version(), inventory: inv, workshop: [], engineHasOsim: true })
    expect(keqingLines(cfg.text).some((l) => l.includes('add set='))).toBe(false)
    expect(cfg.customContent).toBeNull()
    const plain = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: [], engineHasOsim: true })
    const bennettSets = (t: string) => t.split('\n').filter((l) => l.startsWith('bennett add set='))
    expect(bennettSets(cfg.text)).toEqual(bennettSets(plain.text))
  })

  it('a member whose build comes from the script, or a script `add set`, is unsupported (no silent doubling)', () => {
    const s = beta()
    const ov = { Keqing: { kind: '4pc' as const, set: { kind: 'beta' as const, setId: s.id } } }
    const built = `keqing char lvl=90/90 cons=0 talent=9,9,9;
keqing add weapon="mistsplitterreforged" refine=1 lvl=90/90;
keqing add set="thundersoother" count=4;
${ROTATION}`
    const a = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(built), inventory: inv, workshop: [s], engineHasOsim: true })
    expect(a.unsupported).toHaveLength(1)
    expect(a.unsupported[0]).toMatchObject({ member: 'Keqing' })
    expect(a.unsupported[0]!.reason).toMatch(/script writes Keqing's build/)
    const added = `keqing add set="gladiatorsfinale" count=2;\n${ROTATION}`
    const b = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(added), inventory: inv, workshop: [s], engineHasOsim: true })
    expect(b.unsupported.map((u) => u.reason).join(' ')).toMatch(/the script adds a set to Keqing/)
  })

  it('a deleted, switched-off or unrunnable beta set makes the member unsupported', () => {
    const ov = { Keqing: { kind: '4pc' as const, set: { kind: 'beta' as const, setId: 'wsa_beta' } } }
    const gone = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(), inventory: inv, workshop: [], engineHasOsim: true })
    expect(gone.unsupported[0]?.reason).toMatch(/no longer exists/)
    const off = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(), inventory: inv, workshop: [beta({ status: 'off' })], engineHasOsim: true })
    expect(off.unsupported[0]?.reason).toMatch(/switched off/)
    // without the extension: a triggered part cannot run; a plain permanent one becomes add stats
    const noExt = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(), inventory: inv, workshop: [beta()], engineHasOsim: false })
    expect(noExt.unsupported[0]?.reason).toMatch(/need the optimized-sim engine extension/)
    const plainSet = beta({ bonuses: { 2: [group()], 4: [] } })
    const plain = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(), inventory: inv, workshop: [plainSet], engineHasOsim: false })
    expect(plain.unsupported).toEqual([])
    expect(plain.text).toContain('keqing add stats electro%=0.15;')
    expect(plain.customContent).toBeNull()
    // talent-multiplier effects need 0.3.0
    const mv = beta({ bonuses: { 2: [group({ effects: [{ stat: 'skill_mv_', value: 20 }] })], 4: [] } })
    const old = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(), inventory: inv, workshop: [mv], engineHasOsim: true, engineOsim: '0.2.0' })
    expect(old.unsupported[0]?.reason).toMatch(/0\.3\.0 or newer/)
    const cur = buildTeamConfig({ team: team({ setOverrides: ov }), version: version(), inventory: inv, workshop: [mv], engineHasOsim: true, engineOsim: '0.3.0' })
    expect(cur.unsupported).toEqual([])
  })
})

describe('beta sets standing in for GO sets the engine lacks (goSetKey)', () => {
  /** Keqing's four Thundersoother pieces as Adventurer (a GO set the engine does not have). */
  function withAdventurer(base: Inventory): Inventory {
    const swap = (eq: CharacterEquipment | undefined) => {
      if (!eq || eq.character.key !== 'Keqing') return eq
      const artifacts = { ...eq.artifacts }
      for (const s of allArtifactSlotKeys) {
        const a = artifacts[s]
        if (a?.setKey === 'Thundersoother') artifacts[s] = { ...a, setKey: 'Adventurer' }
      }
      return { ...eq, artifacts }
    }
    const wrapped = Object.create(base) as Inventory
    wrapped.equipmentWith = (k: CharacterKey, ov) => swap(base.equipmentWith(k, ov))
    return wrapped
  }

  it('lists the missing sets; an active stand-in writes the bonus for real pieces, otherwise a note', () => {
    expect(engineMissingArtifactSets()).toContain('Adventurer')
    expect(engineMissingArtifactSets()).not.toContain('PrayersForWisdom') // a 1-piece set
    expect(engineArtifactSets()).toContain('Thundersoother')
    const adv = withAdventurer(inv)
    const none = buildTeamConfig({ team: team(), version: version(), inventory: adv, workshop: [], engineHasOsim: true })
    expect(none.text).toContain('# Adventurer 4-piece bonus skipped')
    const s = beta({ goSetKey: 'Adventurer', status: 'active' })
    const cfg = buildTeamConfig({ team: team(), version: version(), inventory: adv, workshop: [s], engineHasOsim: true })
    expect(cfg.unsupported).toEqual([])
    expect(cfg.text).toContain('# Adventurer 4-piece: Workshop beta set "Beta · new set" stands in (osim_buff below)')
    expect(cfg.text).toContain('osim_buff("wsa_beta.2.0@Keqing");')
    expect(cfg.text).toContain('osim_buff("wsa_beta.4.0@Keqing");')
    expect(Object.values(cfg.lineSources)).toContain('Beta set: Beta · new set 4pc (for Adventurer) · Keqing')
    // a draft stand-in is not used (global, like character fixes: only while active)
    const draft = buildTeamConfig({ team: team(), version: version(), inventory: adv, workshop: [beta({ goSetKey: 'Adventurer' })], engineHasOsim: true })
    expect(draft.text).not.toContain('osim_buff(')
    // pieces of a set the engine has are never replaced
    const real = buildTeamConfig({ team: team(), version: version(), inventory: inv, workshop: [beta({ goSetKey: 'Thundersoother', status: 'active' })], engineHasOsim: false })
    expect(real.text).toContain('keqing add set="thundersoother" count=4;')
    // fingerprint: the stand-in's version counts
    const fp = teamFingerprint({ team: team(), version: version(), inventory: adv, workshop: [s], engineVersion: 'e' })
    expect(fp.workshop[s.id]).toBe(1)
  })
})

describe('fingerprint', () => {
  it('overrides and their beta sets make runs out of date', () => {
    const s = beta()
    const fp = (t: Team, items = [s]) => teamFingerprint({ team: t, version: version(), inventory: inv, workshop: items, engineVersion: 'e' })
    const base = fp(team())
    expect(base.setOverrides).toBeUndefined()
    const withOv = team({ setOverrides: { Keqing: { kind: '4pc', set: { kind: 'beta', setId: s.id } } } })
    const a = fp(withOv)
    expect(a.workshop[s.id]).toBe(1)
    expect(staleReasons({ fingerprint: base, scriptVersion: 1 }, a).map((r) => r.text)).toEqual(['Keqing got a set bonus override', 'A Workshop item was added'])
    const b = fp({ ...withOv, setOverrides: { Keqing: { kind: 'none' } } })
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, b).map((r) => r.text)).toEqual(["Keqing's set bonus override changed", 'A Workshop item was removed'])
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, base).map((r) => r.text)).toContain("Keqing's set bonus override was removed")
    // a new version of the beta set
    const c = fp(withOv, [{ ...s, version: 2 }])
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, c).map((r) => r.text)).toEqual(['A Workshop item changed'])
    // unchanged
    expect(staleReasons({ fingerprint: a, scriptVersion: 1 }, fp(withOv))).toEqual([])
  })
})

describe('engine: a beta set bonus is the same as the stat', () => {
  it('a beta 2-piece Electro DMG +15% on Keqing deals exactly the damage of `add stats electro%=0.15`', async () => {
    const s = beta({ bonuses: { 2: [group()], 4: [] } })
    const solo = team({ members: ['Keqing'], loadouts: { Keqing: { kind: 'equipped' } } })
    const rotation = `active keqing;
while 1 {
  keqing skill;
  keqing attack:4;
  keqing charge;
}`
    const withBeta = buildTeamConfig({
      team: { ...solo, setOverrides: { Keqing: { kind: '4pc', set: { kind: 'beta', setId: s.id } } } },
      version: version(rotation),
      inventory: inv,
      workshop: [s],
      engineHasOsim: true,
    })
    expect(withBeta.text).toContain('osim_buff("wsa_beta.2.0@Keqing");')
    const none = buildTeamConfig({ team: { ...solo, setOverrides: { Keqing: { kind: 'none' } } }, version: version(rotation), inventory: inv, workshop: [], engineHasOsim: true })
    const withStat = none.text.replace('# Experiment · from Workshop', 'keqing add stats electro%=0.15;\n# Experiment · from Workshop')
    expect(withStat).not.toBe(none.text)
    type R = { statistics: { dps: { mean: number }; character_dps: { mean: number }[] } }
    const a = (await nodeRun(withBeta.text, 4, '11', withBeta.customContent!)) as R
    const b = (await nodeRun(withStat, 4, '11')) as R
    const c = (await nodeRun(none.text, 4, '11')) as R
    expect(a.statistics.dps.mean).toBeGreaterThan(c.statistics.dps.mean * 1.03)
    expect(a.statistics.dps.mean).toBeCloseTo(b.statistics.dps.mean, 6)
  })
})
