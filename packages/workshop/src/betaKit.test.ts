// Opt-in beta kits of character fixes (CharacterCorrection.betaKit, engine osim ≥ 0.6.0, engine/OSIM.md §5.5): engine
// JSON (only when on), validation, talents.json `betaKit`, summaries / diff / history, engine support, formula form.
import type { CharacterCorrection, TalentsManifest } from '@osim/core'
import { describe, expect, test } from 'vitest'
import {
  betaKitCharacters,
  correctionBetaKitIssue,
  correctionComment,
  correctionDiff,
  correctionSummary,
  correctionToEngine,
  engineSupport,
  hasEngineEffect,
  hasFormulaEffect,
  historyEntries,
  isEmptyCorrection,
  manifestBetaKit,
  newCorrection,
  normalizeCorrection,
  restoreDraft,
  toFormulaCorrection,
  validateWorkshopItem,
  withHistory,
  workshopCustomContent,
} from './index'

const meta = { version: 1, createdAt: 1, updatedAt: 1 }
const keqing = (patch: Partial<CharacterCorrection> = {}): CharacterCorrection => ({
  ...newCorrection('Keqing'),
  id: 'wsx_keqing',
  ...meta,
  ...patch,
})
const LABEL = 'GI 7.4 beta (v7.3.50)'
const manifest = (withKit: boolean): TalentsManifest => ({
  version: 1,
  engine: 'e',
  characters: {
    keqing: { tables: [], ...(withKit ? { betaKit: { label: LABEL } } : {}) },
    raidenshogun: { tables: [] },
  },
})

describe('beta kit: engine JSON', () => {
  test('betaKit: true is written only when on; other corrections are byte-identical', () => {
    expect(correctionToEngine(keqing())).toBeNull()
    expect(correctionToEngine(keqing({ betaKit: true }))).toEqual({ character: 'Keqing', betaKit: true })
    expect(correctionToEngine(keqing({ betaKit: true }), { character: 'keqing' })).toEqual({
      character: 'keqing',
      betaKit: true,
    })
    const plain = keqing({ energyCost: 50 })
    expect(JSON.stringify(correctionToEngine(plain))).toBe('{"character":"Keqing","energyCost":50}')
    expect(JSON.stringify(correctionToEngine({ ...plain, betaKit: false }))).toBe(
      '{"character":"Keqing","energyCost":50}',
    )
    expect(JSON.stringify(correctionToEngine({ ...plain, betaKit: true }))).toBe(
      '{"character":"Keqing","energyCost":50,"betaKit":true}',
    )
  })

  test('a beta-kit-only fix reaches the content document', () => {
    const doc = JSON.parse(
      workshopCustomContent([keqing({ betaKit: true })], { customSlots: {}, gcsimKeys: { Keqing: 'keqing' } })!,
    )
    expect(doc.corrections).toEqual([{ character: 'keqing', betaKit: true }])
    expect(workshopCustomContent([keqing({ betaKit: false })], { customSlots: {} })).toBeNull()
  })

  test('engine effect, not empty, no formula effect; the formula form ignores it', () => {
    const on = keqing({ betaKit: true })
    expect(hasEngineEffect(on)).toBe(true)
    expect(isEmptyCorrection(on)).toBe(false)
    expect(hasFormulaEffect(on)).toBe(false)
    expect(toFormulaCorrection(on, manifest(true))).toEqual({ character: 'Keqing' })
    expect(isEmptyCorrection(keqing({ betaKit: false }))).toBe(true)
  })
})

describe('beta kit: validation and talents.json', () => {
  test('betaKit must be a boolean', () => {
    expect(validateWorkshopItem(keqing({ betaKit: true })).ok).toBe(true)
    expect(validateWorkshopItem(keqing({ betaKit: false })).ok).toBe(true)
    const bad = validateWorkshopItem({ ...keqing(), betaKit: 'yes' })
    expect(bad.ok).toBe(false)
    expect(bad.issues[0]).toMatchObject({ path: 'betaKit', message: 'Beta kit must be on or off' })
  })

  test('which characters have a beta kit (talents.json betaKit); absent in older manifests', () => {
    expect(manifestBetaKit(manifest(true), 'Keqing')).toEqual({ gcsimKey: 'keqing', label: LABEL })
    expect(manifestBetaKit(manifest(true), 'RaidenShogun')).toBeUndefined()
    expect(manifestBetaKit(manifest(false), 'Keqing')).toBeUndefined()
    expect(manifestBetaKit(null, 'Keqing')).toBeUndefined()
    expect(betaKitCharacters(manifest(true))).toEqual(['keqing'])
    expect(betaKitCharacters(manifest(false))).toEqual([])
    expect(betaKitCharacters(undefined)).toEqual([])
  })

  test('a beta kit the engine does not list is an editor issue (not a schema one)', () => {
    expect(correctionBetaKitIssue(keqing({ betaKit: true }), manifest(true))).toBeUndefined()
    expect(correctionBetaKitIssue(keqing({ betaKit: true }), manifest(false))).toMatchObject({ path: 'betaKit' })
    expect(correctionBetaKitIssue(keqing({ betaKit: true }), null)).toBeUndefined()
    expect(correctionBetaKitIssue(keqing(), manifest(false))).toBeUndefined()
  })
})

describe('beta kit: summaries, history, support', () => {
  test('summary, config comment, diff, normalize', () => {
    expect(correctionSummary(keqing({ betaKit: true, energyCost: 50 }))).toEqual(['beta kit', 'energy 50'])
    expect(correctionComment(keqing({ betaKit: true }))).toBe('# Fix · Keqing: beta kit (engine correction)')
    expect(correctionDiff(keqing(), keqing({ betaKit: true }))).toEqual(['Kit: live → beta kit'])
    expect(correctionDiff(keqing({ betaKit: true }), keqing())).toEqual(['Kit: beta kit → live'])
    expect(correctionDiff(keqing(), keqing({ betaKit: false }))).toEqual([])
    expect('betaKit' in normalizeCorrection(keqing({ betaKit: false }))).toBe(false)
    expect(normalizeCorrection(keqing({ betaKit: true })).betaKit).toBe(true)
  })

  test('history keeps the field; restoring an older version brings it back', () => {
    const v1 = keqing()
    const v2 = { ...(withHistory(keqing({ betaKit: true }) as never, v1) as CharacterCorrection), version: 2 }
    expect(v2.history?.[0]?.snapshot['betaKit']).toBeUndefined()
    const v3 = { ...(withHistory(keqing() as never, v2) as CharacterCorrection), version: 3 }
    expect(v3.history?.[1]?.snapshot['betaKit']).toBe(true)
    expect((restoreDraft(v3, v3.history![1]!) as Partial<CharacterCorrection>).betaKit).toBe(true)
    expect(historyEntries(v3).map((e) => e.changes)).toEqual([
      ['Kit: beta kit → live'],
      ['Kit: live → beta kit'],
      ['Created'],
    ])
  })

  test('engine support: simulation only in the formula, needs 0.6.0 in the simulation', () => {
    const s = engineSupport(keqing({ betaKit: true }), { engineHasOsim: true, engineHasCorrections: true })
    expect(s.formula).toMatchObject({ status: 'unsupported', reason: expect.stringContaining('simulation only') })
    expect(s.simulation.reason).toContain("Simulated with the engine's beta kit (extension 0.6.0 or newer)")
    const old = engineSupport(keqing({ betaKit: true }), {
      engineHasOsim: true,
      engineHasCorrections: true,
      engineHasBetaKits: false,
    })
    expect(old.simulation.reason).toContain('older than 0.6.0 and cannot run the beta kit')
    const mixed = engineSupport(keqing({ betaKit: true, base: { atk: 400 } }), {})
    expect(mixed.formula).toMatchObject({
      status: 'partial',
      reason: expect.stringContaining('The beta kit is simulation only'),
    })
    // a fix without the beta kit reads as before
    expect(engineSupport(keqing(), {}).formula.reason).toBe('Nothing changed yet.')
  })
})
