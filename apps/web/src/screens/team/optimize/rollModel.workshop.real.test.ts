// The Workshop source of the roll optimizer (rollModel.ts) over the real @osim/optimizer rolls.ts (no fakes): a
// Workshop character without a statement gets its Workshop stats as the source, the typical stats make a searchable
// space, and the best goes back as Custom stats; a statement (readable or not) keeps the script source.
import { currentDistribution, statsWithRolls } from '@osim/optimizer'
import { customStatValues, setupStats } from '@osim/workshop'
import { pingmoCharacter } from '@osim/workshop/testing'
import { describe, expect, test } from 'vitest'
import { defaultRollForm, isRollSource, memberRollSource, rollSetup, workshopApplyPlan } from './rollModel'
import { PINGMO_STATS_LINE } from './rollTesting'

const ROTATION = 'active pingmo;\nwhile 1 { pingmo skill, burst; }'

describe('the Workshop source with the real rolls.ts', () => {
  test('typical stats without a statement: a searchable space; the best saved as Custom', () => {
    const item = pingmoCharacter()
    const source = memberRollSource({ rotation: ROTATION, key: 'pingmo', item })
    if (!isRollSource(source) || source.kind !== 'workshop') throw new Error('expected the Workshop source')
    expect(source.stats).toEqual(setupStats(item))
    const form = defaultRollForm(source.stats, item.base.element)
    const { space, floor } = rollSetup({
      line: { stats: source.stats },
      key: 'pingmo',
      member: 'custom:wsc_pingmo',
      name: 'Pingmo',
      percentile: 80,
      form,
      record: null,
      workshop: { stale: undefined },
    })
    expect(space.problems).toEqual([])
    expect(space.total).toBeGreaterThan(10)
    expect(floor.source).toBe('kept')
    const now = currentDistribution(space)
    const best = customStatValues(
      statsWithRolls(source.stats, space, { ...now, cr: (now.cr ?? 0) + 1, cd: (now.cd ?? 0) - 1 }),
    )
    expect(workshopApplyPlan(item, { itemId: item.id, stats: source.stats, best })).toEqual({
      kind: 'save',
      customStats: best,
      typical: true,
    })
  })

  test('a statement in the script: the script source, with the Workshop stats on top; an unreadable one stays a problem', () => {
    const source = memberRollSource({
      rotation: `${PINGMO_STATS_LINE}\n${ROTATION}`,
      key: 'pingmo',
      item: pingmoCharacter(),
    })
    expect(source).toMatchObject({ kind: 'script', workshopAddsUp: { mode: 'typical' } })
    // an unreadable statement stays the script's problem (the Workshop stats would add up with it)
    const bad = memberRollSource({
      rotation: `pingmo add stats cr=x;\n${ROTATION}`,
      key: 'pingmo',
      item: pingmoCharacter(),
    })
    expect(isRollSource(bad)).toBe(false)
    expect(bad).toMatchObject({ problem: expect.stringMatching(/not a number/) })
    expect(bad).not.toHaveProperty('fix')
  })
})
