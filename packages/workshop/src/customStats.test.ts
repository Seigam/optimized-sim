// A Workshop character's artifact stats setting: typical (unchanged lines), custom (one line from `customStats`), none;
// the values the setting puts into the config (previews), validation, history summaries.
import type { CustomCharacter, CustomCharacterSetup } from '@osim/core'
import { gcsimStatKeys } from '@osim/keymap'
import { describe, expect, test } from 'vitest'
import {
  CUSTOM_STAT_KEYS,
  customCharacterSetup,
  customStatLabel,
  customStatsLine,
  customStatValues,
  formatStatValue,
  newCustomCharacter,
  revisionChanges,
  revisionSnapshot,
  setupStats,
  setupStatsMode,
  typicalStats,
  validateWorkshopItem,
} from './index'
import { pingmoCharacter } from './testing'

const meta = { version: 1, createdAt: 1, updatedAt: 1 }

/** Pingmo (bound to the engine) with this stats setting. */
const pingmoWith = (setup: Partial<CustomCharacterSetup>): CustomCharacter => {
  const p = pingmoCharacter()
  return { ...p, simulation: { ...p.simulation, setup: { ...p.simulation.setup, ...setup } } }
}

/** Keqing's beta-team stats for Pingmo, as the roll optimizer tuned them. */
const TUNED = {
  hp: 5079,
  atk: 329,
  'atk%': 0.4659,
  'hydro%': 0.466,
  er: 0.2751,
  cr: 0.7465,
  cd: 1.2716,
  'hp%': 0.105,
  'def%': 0.073,
  def: 44,
}

describe('custom stats line', () => {
  test('one line in a fixed key order; zeros, undefined and unknown keys left out', () => {
    const stats = { cd: 1.2716, cr: 0.7465, er: 0.2751, 'hydro%': 0.466, def: 44, hp: 5079, em: 0, 'hp%': undefined }
    expect(customStatsLine('pingmo', stats)).toBe(
      'pingmo add stats hp=5079 def=44 er=0.2751 cr=0.7465 cd=1.2716 hydro%=0.466;',
    )
    expect(customStatsLine('pingmo', { cr: 0, cd: 0 })).toBeUndefined()
    expect(customStatsLine('pingmo', {})).toBeUndefined()
    expect(customStatsLine('pingmo', undefined)).toBeUndefined()
    expect(customStatsLine('pingmo', { bogus: 3, cr: 0.5 })).toBe('pingmo add stats cr=0.5;')
  })

  test('values are written like the roll optimizer writes them (4 decimals, 1 for flat), so they read back the same', () => {
    expect(formatStatValue('cr', 0.74651234)).toBe('0.7465')
    expect(formatStatValue('cr', 0.1 + 0.2)).toBe('0.3')
    expect(formatStatValue('em', 186.54)).toBe('186.5')
    expect(formatStatValue('hp', 4780)).toBe('4780')
    expect(formatStatValue('cd', -0.00001)).toBe('0')
    expect(formatStatValue('er', -0.05)).toBe('-0.05')
    // a value that rounds to 0 is left out like a 0
    expect(customStatsLine('pingmo', { cr: 0.00001, cd: 0.5 })).toBe('pingmo add stats cd=0.5;')
    // what the line writes is what customStatValues returns
    expect(customStatValues({ cr: 0.74651234, em: 186.54, cd: 0 })).toEqual({ em: 186.5, cr: 0.7465 })
  })

  test('every gcsim add stats key, each once', () => {
    expect([...CUSTOM_STAT_KEYS].sort()).toEqual([...gcsimStatKeys].sort())
    expect(customStatLabel('cr')).toBe('CRIT Rate')
    expect(customStatLabel('hydro%')).toBe('Hydro DMG Bonus')
    expect(customStatLabel('phys%')).toBe('Physical DMG Bonus')
    expect(customStatLabel('er')).toBe('Energy Recharge')
  })
})

describe('customCharacterSetup stats', () => {
  test('typical: the two lines unchanged, byte for byte; explicit "typical" = unset', () => {
    const lines = [
      'pingmo add stats hp=4780 atk=311 atk%=0.466 hydro%=0.466 cr=0.311;',
      'pingmo add stats atk%=0.2 cr=0.3 cd=0.8 er=0.2 em=40;',
    ]
    expect(customCharacterSetup(pingmoWith({ stats: 'typical' })).lines.slice(2)).toEqual(lines)
    const { stats: _s, ...noStats } = pingmoCharacter().simulation.setup ?? {}
    const unset = { ...pingmoCharacter(), simulation: { ...pingmoCharacter().simulation, setup: noStats } }
    expect(customCharacterSetup(unset).lines.slice(2)).toEqual(lines)
    // custom stats kept while typical is chosen do not change anything
    expect(customCharacterSetup(pingmoWith({ stats: 'typical', customStats: { cr: 0.9 } })).lines.slice(2)).toEqual(
      lines,
    )
    const hero = { ...newCustomCharacter('Keqing'), id: 'wsc_hero', ...meta } as CustomCharacter
    expect(customCharacterSetup(hero, 1).lines.slice(2)).toEqual([
      'osimcustom1 add stats hp=4780 atk=311 atk%=0.466 electro%=0.466 cr=0.311;',
      'osimcustom1 add stats atk%=0.2 cr=0.3 cd=0.8 er=0.2 em=40;',
    ])
  })

  test('none: no stats lines', () => {
    expect(customCharacterSetup(pingmoWith({ stats: 'none', customStats: { cr: 0.9 } })).lines).toEqual([
      'pingmo char lvl=90/90 cons=0 talent=9,9,9;',
      'pingmo add weapon="favoniuslance" refine=3 lvl=90/90;',
    ])
  })

  test('custom: the whole config text with one stats line (Pingmo, Lv 100 C6 1/10/10)', () => {
    const p = pingmoWith({ level: 100, cons: 6, talents: [1, 10, 10], stats: 'custom', customStats: TUNED })
    expect(customCharacterSetup(p).lines.join('\n')).toBe(
      [
        'pingmo char lvl=100/100 cons=6 talent=1,10,10;',
        'pingmo add weapon="favoniuslance" refine=3 lvl=90/90;',
        'pingmo add stats hp=5079 atk=329 def=44 hp%=0.105 atk%=0.4659 def%=0.073 er=0.2751 cr=0.7465 cd=1.2716 hydro%=0.466;',
      ].join('\n'),
    )
    // a generic custom character in its slot
    const hero = { ...newCustomCharacter('Keqing'), id: 'wsc_hero', ...meta } as CustomCharacter
    const custom = { ...hero, simulation: { ...hero.simulation, setup: { stats: 'custom' as const, customStats: { cr: 0.5 } } } }
    expect(customCharacterSetup(custom, 2).lines.at(-1)).toBe('osimcustom2 add stats cr=0.5;')
    // custom without a value: no line
    expect(customCharacterSetup(pingmoWith({ stats: 'custom', customStats: { cr: 0 } })).lines).toHaveLength(2)
  })
})

describe('setupStats', () => {
  test('typical = the two lines summed; custom = what the line writes; none = nothing', () => {
    expect(typicalStats('hydro')).toEqual({
      hp: 4780,
      atk: 311,
      'atk%': 0.666,
      er: 0.2,
      em: 40,
      cr: 0.611,
      cd: 0.8,
      'hydro%': 0.466,
    })
    expect(setupStats(pingmoWith({ stats: 'typical' }))).toEqual(typicalStats('hydro'))
    expect(setupStats(pingmoWith({ stats: 'custom', customStats: { ...TUNED, em: 0, cr: 0.74651 } }))).toEqual({
      ...TUNED,
      cr: 0.7465,
    })
    expect(setupStats(pingmoWith({ stats: 'none', customStats: TUNED }))).toEqual({})
    expect(setupStatsMode(undefined)).toBe('typical')
    expect(setupStatsMode({ stats: 'custom' })).toBe('custom')
  })
})

describe('validation', () => {
  const issues = (setup: Partial<CustomCharacterSetup> | Record<string, unknown>) =>
    validateWorkshopItem(pingmoWith(setup as Partial<CustomCharacterSetup>)).issues.map((i) => `${i.path}: ${i.message}`)

  test('custom with gcsim keys and numbers is valid', () => {
    expect(issues({ stats: 'custom', customStats: TUNED })).toEqual([])
    expect(issues({ stats: 'custom', customStats: {} })).toEqual([])
    expect(issues({ stats: 'none', customStats: { cr: 0.5 } })).toEqual([])
  })

  test('an unknown key or a value that is not a finite number is an issue at that stat', () => {
    expect(issues({ stats: 'custom', customStats: { crit: 0.5 } })).toEqual([
      `simulation.setup.customStats.crit: Custom stats: "crit" is not a gcsim stat (one of ${CUSTOM_STAT_KEYS.join(', ')})`,
    ])
    expect(issues({ stats: 'custom', customStats: { cr: Number.POSITIVE_INFINITY } })).toEqual([
      'simulation.setup.customStats.cr: Custom stats: CRIT Rate must be a number',
    ])
    expect(issues({ stats: 'custom', customStats: { cd: Number.NaN, 'hydro%': '0.4' } })).toEqual([
      'simulation.setup.customStats.cd: Custom stats: CRIT DMG must be a number',
      'simulation.setup.customStats.hydro%: Custom stats: Hydro DMG Bonus must be a number',
    ])
    expect(issues({ stats: 'random' })).toEqual(['simulation.setup.stats: Stats must be typical, custom or none'])
    expect(issues({ customStats: [1, 2] }).length).toBe(1)
  })
})

describe('history', () => {
  test('a stats setting change is named; other setup fields are "Team defaults"', () => {
    const before = revisionSnapshot({ ...pingmoWith({ stats: 'none' }), ...meta })
    const toCustom = revisionSnapshot({ ...pingmoWith({ stats: 'custom', customStats: TUNED }), ...meta })
    expect(revisionChanges(before, toCustom)).toEqual(['Stats: none → custom'])
    const edited = revisionSnapshot({ ...pingmoWith({ stats: 'custom', customStats: { ...TUNED, cr: 0.5 } }), ...meta })
    expect(revisionChanges(toCustom, edited)).toEqual(['Custom stats changed'])
    const cons = revisionSnapshot({ ...pingmoWith({ stats: 'custom', customStats: TUNED, cons: 6 }), ...meta })
    expect(revisionChanges(toCustom, cons)).toEqual(['Team defaults changed'])
    const p = pingmoWith({ stats: 'none' })
    const frames = revisionSnapshot({ ...p, simulation: { ...p.simulation, burstCost: 70 }, ...meta })
    expect(revisionChanges(before, frames)).toEqual(['Simulation values changed'])
  })
})
