import type { CustomArtifactSet, SetOverride } from '@osim/core'
import { newArtifactSet } from '@osim/workshop'
import { describe, expect, test } from 'vitest'
import { formOf, overrideOf, pickableBetaSets, pickOf, setLine, withMemberOverride } from './setOverride'

const beta: CustomArtifactSet = { ...newArtifactSet(), id: 'wsa_b', version: 1, createdAt: 1, updatedAt: 1 }
const short = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').split(' ')[0]!

describe('set override form', () => {
  test('form ↔ override', () => {
    expect(formOf(undefined, { a: 'beta:wsa_b' })).toEqual({ mode: 'equipped', a: 'beta:wsa_b', b: undefined })
    expect(overrideOf({ mode: 'equipped', a: undefined, b: undefined })).toBeUndefined()
    expect(overrideOf({ mode: 'none', a: undefined, b: undefined })).toEqual({ kind: 'none' })
    expect(overrideOf({ mode: '4pc', a: 'beta:wsa_b', b: undefined })).toEqual({ kind: '4pc', set: { kind: 'beta', setId: 'wsa_b' } })
    expect(overrideOf({ mode: '4pc', a: undefined, b: undefined })).toBeNull()
    const twoTwo: SetOverride = { kind: '2+2', sets: [{ kind: 'beta', setId: 'wsa_b' }, { kind: 'game', set: 'GladiatorsFinale' }] }
    expect(overrideOf(formOf(twoTwo))).toEqual(twoTwo)
    expect(overrideOf({ mode: '2+2', a: 'game:GladiatorsFinale', b: 'game:GladiatorsFinale' })).toBeNull()
    expect(pickOf('game:')).toBeUndefined()
    expect(pickOf('nope')).toBeUndefined()
  })

  test('team overrides per member', () => {
    const ov = { kind: 'none' } as const
    expect(withMemberOverride({}, 'Keqing', ov)).toEqual({ Keqing: ov })
    expect(withMemberOverride({ setOverrides: { Keqing: ov, Bennett: ov } }, 'Keqing', undefined)).toEqual({ Bennett: ov })
    expect(withMemberOverride({ setOverrides: { Keqing: ov } }, 'Keqing', undefined)).toEqual({})
  })

  test('card line and badge', () => {
    expect(setLine(undefined, 'Thundersoother ×4', [], short)).toEqual({ text: 'Thundersoother ×4' })
    expect(setLine(undefined, undefined, [], short)).toEqual({ text: 'No set bonus' })
    expect(setLine({ kind: '4pc', set: { kind: 'beta', setId: 'wsa_b' } }, 'x', [beta], short)).toEqual({ text: 'Beta · new set ×4', badge: { text: 'Beta set', tone: 'warn' } })
    expect(setLine({ kind: '4pc', set: { kind: 'game', set: 'GladiatorsFinale' } }, 'x', [], short).badge?.text).toBe('Set override')
    const broken = setLine({ kind: '4pc', set: { kind: 'beta', setId: 'gone' } }, 'x', [], short)
    expect(broken.text).toBe('Deleted beta set ×4')
    expect(broken.badge?.tone).toBe('danger')
    expect(pickableBetaSets([beta, { ...beta, id: 'off', status: 'off' }]).map((s) => s.id)).toEqual(['wsa_b'])
  })
})
