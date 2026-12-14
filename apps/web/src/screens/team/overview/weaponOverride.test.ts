import type { CustomWeapon } from '@osim/core'
import { newWeapon } from '@osim/workshop'
import { describe, expect, test } from 'vitest'
import {
  pickableBetaWeapons,
  weaponFormOf,
  weaponLine,
  weaponOverrideOf,
  withMemberWeaponOverride,
} from './weaponOverride'

const sword: CustomWeapon = { ...newWeapon(), id: 'wsw_s', version: 1, createdAt: 1, updatedAt: 1 }
const bow: CustomWeapon = { ...newWeapon('Beta bow', 'bow'), id: 'wsw_b', version: 1, createdAt: 1, updatedAt: 1 }

describe('weapon override form', () => {
  test('form ↔ override', () => {
    expect(weaponFormOf(undefined)).toEqual({ weaponId: '', refinement: 1 })
    expect(weaponOverrideOf({ weaponId: '', refinement: 3 })).toBeUndefined()
    expect(weaponOverrideOf(weaponFormOf({ weaponId: 'wsw_s', refinement: 4 }))).toEqual({
      weaponId: 'wsw_s',
      refinement: 4,
    })
    expect(weaponOverrideOf({ weaponId: 'wsw_s', refinement: 9 as never })).toEqual({
      weaponId: 'wsw_s',
      refinement: 5,
    })
  })

  test('team overrides per member', () => {
    const ov = { weaponId: 'wsw_s', refinement: 1 } as const
    expect(withMemberWeaponOverride({}, 'Keqing', ov)).toEqual({ Keqing: ov })
    expect(withMemberWeaponOverride({ weaponOverrides: { Keqing: ov, Bennett: ov } }, 'Keqing', undefined)).toEqual({
      Bennett: ov,
    })
    expect(withMemberWeaponOverride({ weaponOverrides: { Keqing: ov } }, 'Keqing', undefined)).toEqual({})
  })

  test("pickable weapons: the member's type, not switched off", () => {
    const off = { ...sword, id: 'wsw_off', status: 'off' as const }
    expect(pickableBetaWeapons([sword, bow, off], 'sword').map((w) => w.id)).toEqual(['wsw_s'])
    expect(pickableBetaWeapons([sword, bow, off], undefined).map((w) => w.id)).toEqual(['wsw_s', 'wsw_b'])
  })

  test('card line and badge', () => {
    expect(weaponLine(undefined, 'Beyond the Chrysalis R5', [sword])).toEqual({ text: 'Beyond the Chrysalis R5' })
    const ok = weaponLine({ weaponId: 'wsw_s', refinement: 5 }, 'Beyond the Chrysalis R5', [sword], 'Keqing')
    expect(ok.text).toBe('Beta · new sword R5')
    expect(ok.badge).toMatchObject({ text: 'Beta weapon', tone: 'warn' })
    const gone = weaponLine({ weaponId: 'wsw_x', refinement: 2 }, 'x', [sword], 'Keqing')
    expect(gone).toMatchObject({ text: 'Deleted beta weapon R2', badge: { tone: 'danger' } })
    expect(weaponLine({ weaponId: 'wsw_b', refinement: 1 }, 'x', [bow], 'Keqing').badge?.title).toMatch(/is a Bow/)
  })
})
