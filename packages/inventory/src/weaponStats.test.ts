import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { weaponStats } from './weaponStats'

describe('weaponStats', () => {
  it('computes base ATK and the secondary stat for known weapons', () => {
    expect(weaponStats({ key: 'EngulfingLightning', level: 90, ascension: 6, refinement: 1 })).toMatchObject({
      main: { key: 'atk', value: expect.closeTo(608.07, 1) },
      sub: { key: 'enerRech_', value: expect.closeTo(55.13, 1) },
    })
    // Its sheet reads team elements; it used to throw without a team context.
    expect(weaponStats({ key: 'AThousandFloatingDreams', level: 90, ascension: 6, refinement: 1 })).toMatchObject({
      main: { key: 'atk', value: expect.closeTo(541.83, 1) },
      sub: { key: 'eleMas', value: expect.closeTo(264.61, 1) },
    })
  })

  it('works for every weapon in the user fixture', () => {
    const good = JSON.parse(readFileSync('fixtures/user-go-database.json', 'utf8')) as {
      weapons: { key: string; level: number; ascension: number; refinement: number }[]
    }
    const failed: string[] = []
    for (const w of good.weapons) {
      try {
        if (!(weaponStats(w as never).main.value > 0)) failed.push(w.key)
      } catch {
        failed.push(w.key)
      }
    }
    expect(failed).toEqual([])
  })
})
