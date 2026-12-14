import { allArtifactSlotKeys, type ArtifactSlotKey } from '@genshin-optimizer/gi/consts'
import type { ICachedArtifact } from '@genshin-optimizer/gi/db'
import type { SetCombo, StatConstraint } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { fixtureInventory } from '@osim/inventory/testing'
import { beforeAll, describe, expect, test } from 'vitest'
import { type ArtifactPool, buildPool, emptyPool } from './pool'
import { buildTargetProblem } from './problem'
import { matchesSetCombos, setCountsOf } from './sets'
import { solveTargetProblem } from './solve'

let inv: Inventory
beforeAll(() => {
  inv = fixtureInventory()
})

const RAIDEN = 'RaidenShogun' as const
const BURST = 'RaidenShogun.burst.dmg'
const mainStats = { sands: ['enerRech_', 'atk_'], goblet: ['electro_dmg_', 'atk_'], circlet: ['critRate_', 'critDMG_'] }

/** Raiden's own pieces + the first `perSlot - 1` other pieces of each slot from the filtered pool. */
function smallPool(perSlot: number): ArtifactPool {
  const full = buildPool(inv.artifacts(), { charKey: RAIDEN, mainStats, excludeLocked: false, useOthersArtifacts: true })
  const own = inv.equipment(RAIDEN)!.artifacts
  const pool = emptyPool()
  for (const slot of allArtifactSlotKeys) {
    const mine = own[slot]
    const rest = full[slot].filter((a) => a.id !== mine?.id)
    pool[slot] = [...(mine && full[slot].includes(mine) ? [mine] : []), ...rest].slice(0, perSlot)
  }
  return pool
}

function* combinations(pool: ArtifactPool): Generator<Record<ArtifactSlotKey, ICachedArtifact>> {
  const slots = allArtifactSlotKeys
  const idx = slots.map(() => 0)
  if (slots.some((s) => !pool[s].length)) return
  while (true) {
    const b = {} as Record<ArtifactSlotKey, ICachedArtifact>
    slots.forEach((s, i) => {
      b[s] = pool[s][idx[i]!]!
    })
    yield b
    let i = slots.length - 1
    while (i >= 0) {
      idx[i]!++
      if (idx[i]! < pool[slots[i]!].length) break
      idx[i] = 0
      i--
    }
    if (i < 0) return
  }
}

const idsOf = (b: Record<ArtifactSlotKey, ICachedArtifact>) => {
  const o = {} as Record<ArtifactSlotKey, string>
  for (const s of allArtifactSlotKeys) o[s] = b[s].id
  return o
}

describe('by target: detached formula', () => {
  test('scores match the inventory formula (computeTarget / computeCharacterStats)', () => {
    const pool = smallPool(3)
    const calc = inv.formula.build(RAIDEN)
    const problem = buildTargetProblem({ calc, objective: [{ targetId: BURST }], constraints: [], pool, setFilters: [] })
    let checked = 0
    for (const b of combinations(pool)) {
      if (checked++ % 37) continue // a spread of builds
      const s = problem.score(b)
      const opts = { equipment: { artifactIds: idsOf(b) } }
      const expected = inv.formula.computeTarget(RAIDEN, BURST, opts)!.avg
      expect(s.target).toBeCloseTo(expected, 6)
      const stats = inv.formula.computeCharacterStats(RAIDEN, opts)
      for (const k of ['atk', 'hp', 'enerRech_', 'critRate_', 'critDMG_', 'electro_dmg_', 'eleMas'])
        expect(s.stats[k]).toBeCloseTo(stats[k]!, 6)
    }
    // the current build
    const cur = problem.score(inv.equipment(RAIDEN)!.artifacts)
    expect(cur.target).toBeCloseTo(inv.formula.computeTarget(RAIDEN, BURST)!.avg, 6)
    expect(cur.stats['enerRech_']).toBeCloseTo(236.28, 1)
  })

  test('stat targets are scored in GO units', () => {
    const pool = smallPool(2)
    const calc = inv.formula.build(RAIDEN)
    const problem = buildTargetProblem({ calc, objective: [{ targetId: 'stat.enerRech_.final' }], constraints: [], pool, setFilters: [] })
    const cur = problem.score(inv.equipment(RAIDEN)!.artifacts)
    expect(cur.target).toBeCloseTo(inv.formula.computeTarget(RAIDEN, 'stat.enerRech_.final')!.avg, 6)
  })

  test('constraints are checked in GO units (ER includes the base 100%)', () => {
    const pool = smallPool(2)
    const calc = inv.formula.build(RAIDEN)
    const mk = (min: number) =>
      buildTargetProblem({ calc, objective: [{ targetId: BURST }], constraints: [{ stat: 'enerRech_', min }], pool, setFilters: [] })
    const cur = inv.equipment(RAIDEN)!.artifacts
    expect(mk(236).score(cur).ok).toBe(true)
    expect(mk(237).score(cur).ok).toBe(false)
    expect(mk(237).score(cur).failed).toEqual([{ stat: 'enerRech_', min: 237 }])
    // 60.2% CR; 14.5% Electro DMG (no Electro goblet)
    const mk2 = (el: number) =>
      buildTargetProblem({ calc, objective: [{ targetId: BURST }], constraints: [{ stat: 'critRate_', min: 60 }, { stat: 'electro_dmg_', min: el }], pool, setFilters: [] })
    expect(mk2(14).score(cur).ok).toBe(true)
    expect(mk2(15).score(cur).failed.map((c) => c.stat)).toEqual(['electro_dmg_'])
  })
})

describe('by target: solver', () => {
  const cases: { name: string; constraints: StatConstraint[]; sets: SetCombo[] }[] = [
    { name: 'no constraints, any set', constraints: [], sets: [] },
    { name: 'ER ≥ 200%', constraints: [{ stat: 'enerRech_', min: 200 }], sets: [] },
    { name: 'ER ≥ 250%, Crit Rate ≥ 50%', constraints: [{ stat: 'enerRech_', min: 250 }, { stat: 'critRate_', min: 50 }], sets: [] },
    { name: 'Emblem 4 or Emblem 2 + Gladiator 2', constraints: [{ stat: 'enerRech_', min: 200 }], sets: [{ kind: 'four', set: 'EmblemOfSeveredFate' }, { kind: 'twoTwo', a: 'EmblemOfSeveredFate', b: 'GladiatorsFinale' }] },
  ]
  for (const c of cases)
    test(`returns the true best (brute force): ${c.name}`, async () => {
      const pool = smallPool(5)
      const calc = inv.formula.build(RAIDEN)
      const problem = buildTargetProblem({ calc, objective: [{ targetId: BURST }], constraints: c.constraints, pool, setFilters: c.sets })
      // brute force over every build with the same scoring
      const all: { ids: string[]; value: number }[] = []
      let matching = 0
      for (const b of combinations(pool)) {
        if (!matchesSetCombos(setCountsOf(allArtifactSlotKeys.map((s) => b[s].setKey)), c.sets)) continue
        matching++
        const s = problem.score(b)
        if (s.ok) all.push({ ids: allArtifactSlotKeys.map((k) => b[k].id), value: s.target })
      }
      all.sort((a, b) => b.value - a.value)
      expect(problem.combinations).toBe(matching)
      const top = await solveTargetProblem(problem, { topN: 5, inline: true })
      expect(top.length).toBe(Math.min(5, all.length))
      top.forEach((t, i) => {
        expect(t.value).toBeCloseTo(all[i]!.value, 6)
      })
      if (all.length) expect(top[0]!.ids).toEqual(all[0]!.ids)
    })

  test('impossible constraints give no builds', async () => {
    const pool = smallPool(3)
    const problem = buildTargetProblem({ calc: inv.formula.build(RAIDEN), objective: [{ targetId: BURST }], constraints: [{ stat: 'enerRech_', min: 900 }], pool, setFilters: [] })
    expect(await solveTargetProblem(problem, { topN: 5, inline: true })).toEqual([])
  })
})
