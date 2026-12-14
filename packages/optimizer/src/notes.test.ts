import { allArtifactSlotKeys, type ArtifactSlotKey } from '@genshin-optimizer/gi/consts'
import type { OptimizeCandidate } from '@osim/core'
import { fixtureInventory } from '@osim/inventory/testing'
import { describe, expect, test } from 'vitest'
import { jobNotes, ordinal } from './notes'

describe('job notes', () => {
  const inv = fixtureInventory()
  const raiden = inv.character('RaidenShogun')!.equippedArtifacts
  const sands = (main: string) => inv.artifacts().find((a) => a.slotKey === 'sands' && a.mainStatKey === main)!.id
  const ids = (patch: Partial<Record<ArtifactSlotKey, string>>) => {
    const o = {} as Record<ArtifactSlotKey, string>
    for (const s of allArtifactSlotKeys) o[s] = patch[s] ?? raiden[s]
    return o
  }
  const cand = (p: Partial<OptimizeCandidate> & { er: number; sands: string }): OptimizeCandidate => ({
    artifactIds: ids({ sands: p.sands }),
    weaponId: '',
    stats: { enerRech_: p.er },
    ...p,
  })

  test('formula #1 that drops in simulation is explained (ER, energy waits); ties and the current build are noted', () => {
    const atkSands = sands('atk_')
    const erSands = sands('enerRech_')
    const results: OptimizeCandidate[] = [
      cand({ er: 256, sands: erSands, targetRank: 4, simRank: 1, sim: { mean: 43810, sd: 900, iterations: 1400, round: 2, energyWaitS: 0 } }),
      cand({ er: 250, sands: erSands, targetRank: 2, simRank: 2, sim: { mean: 43790, sd: 900, iterations: 1400, round: 2, energyWaitS: 0.1 } }),
      cand({ er: 214, sands: atkSands, targetRank: 1, simRank: 3, sim: { mean: 42200, sd: 900, iterations: 1400, round: 2, energyWaitS: 0.9 } }),
    ]
    const notes = jobNotes(inv, { results, targetCharacter: 'RaidenShogun', mode: 'simulation', current: cand({ er: 236, sands: atkSands, sim: { mean: 41280, sd: 900, iterations: 1400 } }) })
    expect(notes[0]).toBe(
      'The build ranked 1st by formula (ATK% sands) is 3rd in simulation: ER falls to 214% (the simulation’s best has 256%) and Raiden Shogun waits 0.9 s longer for energy per run. The formula can’t see this; the simulation can.'
    )
    expect(notes[1]).toMatch(/^#1 and #2 are statistically indistinguishable/)
    expect(notes).toHaveLength(2)
  })

  test('nothing to say for target-only results; ordinals', () => {
    expect(jobNotes(inv, { results: [cand({ er: 200, sands: sands('atk_'), targetRank: 1 })], targetCharacter: 'RaidenShogun', mode: 'target' })).toEqual([])
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st'])
  })
})
