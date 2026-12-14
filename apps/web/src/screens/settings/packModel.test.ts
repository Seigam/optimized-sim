import type { CharacterCorrection, CustomBuff, OsimPack, Team, WorkshopItem } from '@osim/core'
import { newCorrection, newPermanentBuff, newTargetFormula, planPackImport } from '@osim/workshop'
import { empyreanSojourn, pingmoCharacter, pingmoPolearm } from '@osim/workshop/testing'
import { describe, expect, test } from 'vitest'
import {
  canImport,
  exportDialogText,
  exportSelection,
  importButtonText,
  importDialogText,
  importedText,
  itemKindLabel,
  memberNames,
  packDownloadedText,
  planSummaryText,
  reviewGroups,
  skippedTeamsText,
  switchedOffText,
  toggled,
  usedByText,
  WORKSHOP_PACK_NAME,
} from './packModel'

const saved = <T extends WorkshopItem>(draft: object, id: string, patch: object = {}): T =>
  ({ ...draft, id, version: 1, createdAt: 10, updatedAt: 10, ...patch }) as T

const contract = saved<CustomBuff>({ ...newPermanentBuff(), name: 'Contract', scope: 'team' }, 'wsb_contract')
const c2 = saved<CustomBuff>({ ...newPermanentBuff(), name: 'Keqing C2' }, 'wsb_c2')
const unused = saved<CustomBuff>({ ...newPermanentBuff(), name: 'Unused' }, 'wsb_unused')
const keqingFix = saved<CharacterCorrection>(
  { ...newCorrection('Keqing'), betaKit: true, cons: { '2': { builtIn: false, buffIds: ['wsb_c2'] } } },
  'wsx_keqing',
)
const target = saved<WorkshopItem>(
  {
    ...newTargetFormula('Keqing'),
    name: 'Keqing burst',
    assumptions: { buffIds: ['wsb_unused'], conditionals: {}, targetCount: 1 },
  },
  'wst_burst',
)
const items: WorkshopItem[] = [
  pingmoCharacter(),
  keqingFix,
  empyreanSojourn(),
  pingmoPolearm(),
  contract,
  c2,
  unused,
  target,
]

const team = (patch: Partial<Team> = {}): Team => ({
  id: 'team_beta',
  name: 'Keqing Pingmo',
  members: ['Keqing', 'custom:wsc_pingmo', 'Bennett'],
  loadouts: {},
  scriptId: 'script_beta',
  workshop: { buffIds: ['wsb_contract'], customCharacterIds: [] },
  setOverrides: {
    Keqing: {
      kind: '2+2',
      sets: [
        { kind: 'game', set: 'GladiatorsFinale' },
        { kind: 'beta', setId: 'wsa_empyrean' },
      ],
    },
  },
  weaponOverrides: { 'custom:wsc_pingmo': { weaponId: 'wsw_pingmo_polearm', refinement: 1 } },
  tags: [],
  createdAt: 1,
  updatedAt: 1,
  ...patch,
})
const national = team({
  id: 'team_nat',
  name: 'National',
  members: ['Bennett', 'Xiangling'],
  scriptId: 'script_nat',
  workshop: { buffIds: [], customCharacterIds: [] },
  setOverrides: {},
  weaponOverrides: {},
})

describe('export selection', () => {
  test('groups like the Workshop list; nothing chosen = nothing checked', () => {
    const sel = exportSelection(items, [team(), national], { items: new Set(), teams: new Set() })
    expect(sel.groups.map((g) => g.title)).toEqual([
      'Characters',
      'Character fixes',
      'Artifact sets',
      'Weapons',
      'Buffs',
      'Team buffs',
      'Target formulas',
    ])
    expect(sel.groups.find((g) => g.key === 'buff')?.rows.map((r) => r.name)).toEqual(['Keqing C2', 'Unused'])
    expect(sel.groups.flatMap((g) => g.rows).some((r) => r.checked)).toBe(false)
    expect(sel.workshopIds).toEqual([])
    expect(sel.teams).toEqual([
      { id: 'team_beta', name: 'Keqing Pingmo', members: 'Keqing · Pingmo · Bennett', checked: false, items: 6 },
      { id: 'team_nat', name: 'National', members: 'Bennett · Xiangling', checked: false, items: 0 },
    ])
  })

  test('a chosen team checks and locks the items it uses (fixes of its characters included), "used by" the team', () => {
    const sel = exportSelection(items, [team(), national], { items: new Set(), teams: new Set(['team_beta']) })
    const rows = new Map(sel.groups.flatMap((g) => g.rows).map((r) => [r.id, r]))
    for (const id of ['wsc_pingmo', 'wsx_keqing', 'wsa_empyrean', 'wsw_pingmo_polearm', 'wsb_contract', 'wsb_c2'])
      expect(rows.get(id)).toMatchObject({ checked: true, locked: true, usedBy: ['Keqing Pingmo'] })
    expect(rows.get('wsb_unused')).toMatchObject({ checked: false, locked: false })
    expect(sel.teamIds).toEqual(['team_beta'])
    expect(sel.workshopIds.sort()).toEqual(
      ['wsb_c2', 'wsb_contract', 'wsc_pingmo', 'wsa_empyrean', 'wsw_pingmo_polearm', 'wsx_keqing'].sort(),
    )
  })

  test('a chosen item checks what it refers to; it stays unlocked itself', () => {
    const sel = exportSelection(items, [team()], { items: new Set(['wst_burst']), teams: new Set() })
    const rows = new Map(sel.groups.flatMap((g) => g.rows).map((r) => [r.id, r]))
    expect(rows.get('wst_burst')).toMatchObject({ checked: true, locked: false })
    expect(rows.get('wsb_unused')).toMatchObject({ checked: true, locked: true, usedBy: ['Keqing burst'] })
    expect(sel.workshopIds.sort()).toEqual(['wsb_unused', 'wst_burst'])
  })

  test('texts and helpers', () => {
    expect(usedByText(['Keqing Pingmo'])).toBe('used by Keqing Pingmo')
    expect(usedByText(['A', 'B', 'A'])).toBe('used by A and B')
    expect(usedByText(['A', 'B', 'C', 'D'])).toBe('used by A, B and 2 more')
    expect([...toggled(new Set(['a']), 'b', true)]).toEqual(['a', 'b'])
    expect([...toggled(new Set(['a', 'b']), 'a', false)]).toEqual(['b'])
    expect(packDownloadedText('beta-2026-12-14.osim-pack.json', { workshop: 7, teams: 1 })).toBe(
      'Pack downloaded: beta-2026-12-14.osim-pack.json (7 Workshop items, 1 team).',
    )
    expect(memberNames({ members: ['RaidenShogun', 'custom:wsc_gone'] }, items)).toBe(
      'Raiden Shogun · Custom character',
    )
  })
})

describe('import review', () => {
  const pack = (patch: Partial<OsimPack> = {}): OsimPack => ({
    format: 'osim-pack',
    version: 1,
    app: 'optimized-sim',
    createdAt: 1,
    name: 'Beta',
    workshop: [pingmoCharacter(), keqingFix, empyreanSojourn(), contract, c2],
    teams: [team()],
    scripts: [
      {
        id: 'script_beta',
        teamId: 'team_beta',
        versions: [{ n: 1, rotation: '', options: { iterations: 1000, swapDelay: 12 }, createdAt: 1 }],
      },
    ],
    builds: [],
    ...patch,
  })
  const opts = { now: 5000, newId: (p: string) => `${p}_x` }
  const state = (workshop: WorkshopItem[] = []) => ({
    workshop,
    teams: [],
    scripts: [],
    builds: [],
    inventoryCharacters: new Set(['Keqing']),
  })

  test('rows grouped like the Workshop list, then Teams; badges, details, notes and warnings; empty groups left out', () => {
    const plan = planPackImport(pack(), state([empyreanSojourn({ rarity: 4, version: 2 })]), opts)
    const groups = reviewGroups(plan)
    expect(groups.map((g) => g.title)).toEqual([
      'Characters',
      'Character fixes',
      'Artifact sets',
      'Buffs',
      'Team buffs',
      'Teams',
    ])
    expect(groups.flatMap((g) => g.rows.map((r) => [r.name, r.detail, r.badge.label]))).toEqual([
      ['Pingmo', 'Beta character from the engine', 'New'],
      ['Keqing fixes', 'Character fix · Keqing', 'New'],
      ['Empyrean Sojourn', 'Artifact set', 'Copy'],
      ['Keqing C2', 'Buff', 'New'],
      ['Contract', 'Team buff', 'New'],
      ['Keqing Pingmo', 'Keqing · Pingmo · Bennett · 1 script version', 'New'],
    ])
    const set = groups[2]?.rows[0]
    expect(set?.badge.tone).toBe('outline')
    expect(set?.notes).toEqual([
      'This database has another version of it; the pack\'s is added as "Empyrean Sojourn (imported)".',
    ])
    const t = groups[5]?.rows[0]
    expect(t?.notes).toEqual(['Uses "Empyrean Sojourn (imported)" for the pack\'s "Empyrean Sojourn".'])
    // the pack's polearm is missing and Bennett is not in the inventory
    expect(t?.warnings).toEqual([
      "Bennett is not in this database's inventory.",
      'Uses a Workshop item that is not in the pack or this database (wsw_pingmo_polearm).',
    ])
    expect(planSummaryText(plan.summary)).toBe('5 new · 1 copy · 2 warnings')
    expect(canImport(plan)).toBe(true)
    expect(importButtonText(plan)).toBe('Import')
    expect(importedText(plan.summary, 'Database 1')).toBe('Pack imported into Database 1: 5 new, 1 copy.')
  })

  test('Workshop scope: items only, switched-off items marked, the teams left out named, "Import N items"', () => {
    const plan = planPackImport(pack(), state([empyreanSojourn({ rarity: 4 })]), { ...opts, scope: 'workshop' })
    const groups = reviewGroups(plan)
    expect(groups.map((g) => g.key)).toEqual(['w-character', 'w-correction', 'w-artifactSet', 'w-buff', 'w-teambuff'])
    const fix = groups[1]?.rows[0]
    expect(fix).toMatchObject({ name: 'Keqing fixes', switchedOff: true })
    expect(fix?.notes).toEqual(['Arrives switched off: when on, it changes every team with Keqing.'])
    expect(groups.flatMap((g) => g.rows).filter((r) => r.switchedOff)).toHaveLength(1)
    expect(skippedTeamsText(plan.skippedTeams)).toBe(
      'This pack also has 1 team; import it in Settings › Import & export.',
    )
    expect(skippedTeamsText(3)).toBe('This pack also has 3 teams; import them in Settings › Import & export.')
    expect(skippedTeamsText(0)).toBe('')
    expect(importButtonText(plan)).toBe('Import 5 items')
    expect(planSummaryText(plan.summary)).toBe('4 new · 1 copy · 1 arrives switched off')
    expect(importedText(plan.summary, 'Database 1', 'workshop')).toBe(
      'Workshop items imported into Database 1: 4 new, 1 copy. 1 item arrived switched off: to use it, open it in the Workshop, set its status to Active and save.',
    )
    expect(switchedOffText(2)).toBe(
      '2 items arrived switched off: to use one, open it in the Workshop, set its status to Active and save.',
    )
  })

  test('dialog texts by scope', () => {
    expect(importDialogText('workshop', 'Database 2')).toEqual({
      title: 'Import Workshop items',
      text: "Adds the pack's Workshop items to Database 2. Nothing you already have is changed: items that clash with yours come in as copies named “(imported)”, and character fixes or set / weapon stand-ins arrive switched off.",
    })
    expect(importDialogText('all', 'Beta slot')).toEqual({
      title: 'Import this pack?',
      text: "Adds a pack's Workshop items and teams to Beta slot. Nothing you already have is changed: clashing items and teams come in as copies; character fixes and set / weapon stand-ins arrive switched off when this database already has teams.",
    })
    expect(exportDialogText('workshop').title).toBe('Export Workshop items')
    expect(exportDialogText('all').title).toBe('Export a pack')
    expect(WORKSHOP_PACK_NAME).toBe('Workshop items')
  })

  test('nothing to write: summary says so, Import is off', () => {
    const plan = planPackImport(pack({ teams: [], scripts: [] }), state(pack().workshop), opts)
    expect(planSummaryText(plan.summary)).toBe('Nothing to import (5 already here).')
    expect(canImport(plan)).toBe(false)
    expect(importedText(plan.summary, 'Beta slot')).toBe(
      'Nothing imported: everything in the pack is already in Beta slot.',
    )
    expect(importedText(plan.summary, 'Beta slot', 'workshop')).toBe(
      "Nothing imported: the pack's Workshop items are already in Beta slot.",
    )
    const empty = { new: 0, copied: 0, same: 0, kept: 0, warnings: 0, switchedOff: 0, skippedTeams: 0, records: 0 }
    expect(planSummaryText(empty)).toBe('Nothing to import: the pack is empty.')
    expect(planSummaryText({ ...empty, new: 1, copied: 2, kept: 1, warnings: 1, switchedOff: 2, records: 5 })).toBe(
      '1 new · 2 copies · 1 kept · 2 arrive switched off · 1 warning',
    )
  })

  test('kind labels', () => {
    expect(itemKindLabel(saved({ ...newPermanentBuff(), scope: 'enemy' }, 'wsb_e'))).toBe('Enemy debuff')
    expect(itemKindLabel(target)).toBe('Target formula')
    expect(itemKindLabel(pingmoPolearm())).toBe('Weapon')
  })
})
