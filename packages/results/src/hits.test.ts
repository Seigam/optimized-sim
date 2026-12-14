import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buffGroupImpact,
  buffImpact,
  buffPart,
  buffStatText,
  chainBuffSources,
  defMultiplier,
  effectWithout,
  eventLog,
  type Hit,
  type HitBuff,
  prettyBuffKey,
  resMultiplier,
  sampleBuffSources,
  sampleHits,
} from './index'

// Slice of a debug-iteration sample (fixtures/sample-hits.json): Pingmo (0) · Keqing (1) · Durin (2) · Nicole (3).
const fixture = JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/sample-hits.json'), 'utf8')) as {
  logs: { event: string; frame: number; char_index: number; msg: string; logs: Record<string, unknown> }[]
}
// gcsim's own sample test data (older engine; fixtures/gcsim-sample.json, a copy of gcsim's
// ui/packages/components/src/SampleLog/testdata/sample.json): Bennett, Chevreuse, Fischl, Yae Miko.
const upstream: unknown = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../fixtures/gcsim-sample.json'),
    'utf8',
  ),
)

const hits = sampleHits(fixture)
const hitAt = (list: readonly Hit[], frame: number) => {
  const h = list.find((x) => x.frame === frame)
  if (!h) throw new Error(`no hit at ${frame}`)
  return h
}
const buff = (h: Hit, key: string): HitBuff => {
  const b = h.buffs.find((x) => x.key === key)
  if (!b) throw new Error(`no buff ${key} on ${h.abil}`)
  return b
}
const effect = (h: Hit, key: string): number => {
  const e = buff(h, key).effect
  if (e === null) throw new Error(`unknown effect of ${key}`)
  return e
}
/** A modified copy of the fixture: `edit` gets the log lines. */
const variant = (edit: (logs: typeof fixture.logs) => void) => {
  const copy = structuredClone(fixture)
  edit(copy.logs)
  return copy
}
const calcAt = (logs: typeof fixture.logs, frame: number) => {
  const l = logs.find((x) => x.event === 'calc' && x.frame === frame)
  if (!l) throw new Error(`no calc at ${frame}`)
  return l.logs
}
const damageAt = (logs: typeof fixture.logs, frame: number) => {
  const l = logs.find((x) => x.event === 'damage' && x.frame === frame)
  if (!l) throw new Error(`no damage at ${frame}`)
  return l
}

describe('sampleHits: parsing', () => {
  it('reads every damage line of the fixture with its calc line', () => {
    expect(hits.map((h) => [h.frame, h.charIndex, h.abil, h.element, h.amp, h.crit, h.formula?.path])).toEqual([
      [10, 3, 'Revelation: Uncreated Light', 'pyro', '', false, 'standard'],
      [139, 0, 'Sanctifying Strains', 'hydro', 'vaporize', false, 'standard'],
      [343, 1, 'electrocharged', 'electro', '', false, 'transformative'],
      [351, 2, 'overload', 'pyro', '', false, 'transformative'],
      [395, 1, 'Normal 0', 'electro', '', false, 'standard'],
      [425, 1, 'Charge 0', 'electro', '', false, 'standard'],
      [467, 2, 'Dragon of White Flame', 'pyro', 'vaporize', true, 'standard'],
      [1702, 0, 'Type 3 Pingmo Vista (Arbored Zithersong)', 'hydro', '', true, 'standard'],
      [1731, 1, 'Starward Sword (Consecutive Slash)', 'electro', '', true, 'standard'],
    ])
    for (const h of hits) {
      expect(h.formula?.lineId).toBeGreaterThan(h.id)
      expect(h.damage).toBe(h.formula?.damage)
    }
  })

  it('uses the log line index as id, like the event log', () => {
    const events = eventLog(fixture)
    for (const h of hits) expect(events[h.id]).toMatchObject({ id: h.id, type: 'damage', frame: h.frame })
  })

  it('takes the expected damage from the calc line (amplifying: the react variant)', () => {
    expect(hitAt(hits, 10).expected).toBeCloseTo(32845.60012142133, 6)
    expect(hitAt(hits, 139).expected).toBeCloseTo(125322.28095745614, 6)
    expect(hitAt(hits, 343).expected).toBeCloseTo(4730.515005098038, 6)
    expect(hitAt(hits, 467).expected).toBeCloseTo(597770.8184288869, 6)
    expect(hitAt(hits, 1731).expected).toBeCloseTo(184467.81643260946, 6)
  })

  it('collects the flat additions logged before the hit', () => {
    const n1 = hitAt(hits, 395)
    expect(n1.additions.map((a) => a.key)).toEqual([
      'pingmo cleansing consumed',
      'Durin C1 proc dmg add',
      'Nicole c4 proc dmg add',
    ])
    expect(n1.additions.reduce((s, a) => s + a.amount, 0)).toBeCloseTo(n1.formula?.flatDmg ?? 0, 6)
    const vista = hitAt(hits, 1702)
    expect(vista.additions.reduce((s, a) => s + a.amount, 0)).toBeCloseTo(7565.4032769769265, 6)
    expect(hitAt(hits, 467).additions.map((a) => a.key)).toEqual(['Nicole c4 proc dmg add'])
    expect(hitAt(hits, 343).additions).toEqual([])
    // flat additions are buffs too; "[React Bonus]" lines with nothing in them add none
    expect(n1.buffs.filter((b) => b.kind === 'flat')).toHaveLength(3)
    expect(n1.buffs.some((b) => b.kind === 'reactBonus')).toBe(false)
  })

  it('skips additions meant for another ability', () => {
    const other = variant((logs) => {
      const l = logs.find((x) => x.frame === 395 && x.msg === 'pingmo cleansing consumed')
      if (l) l.logs['abil'] = 'Something else'
    })
    expect(hitAt(sampleHits(other), 395).additions.map((a) => a.key)).toEqual([
      'Durin C1 proc dmg add',
      'Nicole c4 proc dmg add',
    ])
  })

  it('lists stat mods, attack mods and enemy mods with their stats and expiry', () => {
    const n1 = hitAt(hits, 395)
    expect(buff(n1, 'nicole-c2')).toMatchObject({
      kind: 'stat',
      expiry: 1209,
      group: 'atk',
      stats: [{ stat: 'atk', value: 300, group: 'atk' }],
    })
    expect(buff(n1, 'pingmo-c6-crit-dmg-buff')).toMatchObject({ kind: 'stat', expiry: null, group: 'crit' })
    expect(buff(n1, 'keqing-c6-attack').stats.map((s) => [s.stat, s.group])).toEqual([
      ['cd', 'crit'],
      ['electro%', 'dmg'],
    ])
    expect(buff(n1, 'pathfinders-light')).toMatchObject({ kind: 'attack', group: 'dmg' })
    expect(buff(n1, 'durin-c6')).toMatchObject({
      kind: 'enemyDef',
      expiry: 716,
      stats: [{ stat: 'enemy_def', value: -0.3 }],
    })
    expect(buff(n1, 'durin-a1-electro')).toMatchObject({
      kind: 'enemyRes',
      stats: [{ stat: 'enemy_res', value: -0.35000000000000003, element: 'electro' }],
    })
  })

  it('marks rejected mods (conditions not met) without stats or effect', () => {
    const nicole = hitAt(hits, 10)
    expect(buff(nicole, 'pingmo-c6-crit-dmg-buff')).toMatchObject({
      kind: 'stat',
      rejected: 'conditions not met',
      stats: [],
      group: 'none',
      effect: 0,
    })
    expect(buff(nicole, 'pingmo-a4')).toMatchObject({ kind: 'attack', rejected: 'conditions not met' })
    expect(buff(hitAt(hits, 1702), 'pingmo-a4').rejected).toBeUndefined()
  })

  it('ignores lines that are not hits on an enemy', () => {
    const extra = variant((logs) => {
      logs.push({ event: 'damage', frame: 2000, char_index: -1, msg: 'x', logs: { abil: 'x', damage: 5 } })
      logs.push({
        event: 'damage',
        frame: 2001,
        char_index: 0,
        msg: 'y',
        logs: { abil: 'y', damage: 0, damage_pre_shield: 9 },
      })
    })
    expect(sampleHits(extra)).toHaveLength(hits.length)
    expect(sampleHits(null)).toEqual([])
    expect(sampleHits({ logs: 'not json' })).toEqual([])
  })
})

describe('sampleHits: self-check', () => {
  it('reproduces every fixture hit, transformative and vaporize ones included', () => {
    for (const h of hits) expect([h.abil, h.approximate]).toEqual([h.abil, false])
    for (const h of hits) for (const b of h.buffs) if (!b.rejected) expect([b.key, b.effect]).not.toEqual([b.key, null])
  })

  it('reproduces the hits of the upstream gcsim sample', () => {
    const up = sampleHits(upstream)
    expect(up).toHaveLength(10)
    expect(up.filter((h) => h.approximate)).toEqual([])
    // an older engine numbered the reaction tags differently: a reaction ability without talent is still transformative
    expect(up.filter((h) => h.abil === 'overload').map((h) => h.formula?.path)).toEqual([
      'transformative',
      'transformative',
    ])
  })

  it('marks a hit whose numbers do not add up as approximate and leaves its effects unknown', () => {
    const broken = variant((logs) => {
      calcAt(logs, 395)['talent'] = 1.5
    })
    const n1 = hitAt(sampleHits(broken), 395)
    expect(n1.approximate).toBe(true)
    expect(n1.expected).toBeCloseTo(372635.8261823773, 6)
    expect(buff(n1, 'nicole-c2')).toMatchObject({ effect: null })
    expect(buff(n1, 'nicole-c2').unknown).toBeTruthy()
    expect(buff(n1, 'ts-4pc')).toMatchObject({ rejected: 'conditions not met', effect: 0 })
  })

  it('lists the buffs of a hit without a calc line, effects unknown', () => {
    const noCalc = variant((logs) => {
      const i = logs.findIndex((x) => x.event === 'calc' && x.frame === 395)
      logs.splice(i, 1)
    })
    const n1 = hitAt(sampleHits(noCalc), 395)
    expect(n1.formula).toBeNull()
    expect(n1.expected).toBeNull()
    expect(n1.buffs.length).toBe(hitAt(hits, 395).buffs.length)
    expect(buff(n1, 'nicole-c2')).toMatchObject({ group: 'atk', effect: null })
  })
})

describe('sampleHits: per-buff effects', () => {
  it('nicole-c2 (+300 ATK) on Keqing N1: talent × 300 through the rest of the formula', () => {
    const n1 = hitAt(hits, 395)
    const f = n1.formula
    if (!f) throw new Error('no formula')
    const byHand = 0.9325349999999999 * 300 * (1 + 2.716) * 0.7987220447284344 * 1.25 * (1 + 0.843 * 4.796023999999999)
    expect(effect(n1, 'nicole-c2')).toBeCloseTo(byHand, 6)
    expect(byHand).toBeCloseTo(5234.33, 1)
    // same buff, same value: same effect
    expect(effect(n1, 'guidance-of-theosis')).toBeCloseTo(byHand, 6)
  })

  it('durin-c6 (−30% DEF) on Durin burst: the DEF multiplier without it', () => {
    const q = hitAt(hits, 467)
    const without = defMultiplier(100, 110, -0.3, 0.7)
    const withIt = defMultiplier(100, 110, -0.6, 0.7)
    expect(withIt).toBeCloseTo(0.8880994671403197, 12)
    expect(effect(q, 'durin-c6')).toBeCloseTo(597770.8184288869 * (1 - without / withIt), 4)
  })

  it('a DEF shred does nothing on a hit that ignores DEF (Electro-Charged)', () => {
    const ec = hitAt(hits, 343)
    expect(buff(ec, 'durin-c6')).toMatchObject({ group: 'enemyDef', effect: 0 })
  })

  it('nicole-c2-pyro (−25% Pyro RES) on Nicole: RES −15% → +10%', () => {
    const n = hitAt(hits, 10)
    expect(resMultiplier(-0.15)).toBeCloseTo(1.075, 12)
    expect(resMultiplier(0.1)).toBeCloseTo(0.9, 12)
    expect(effect(n, 'nicole-c2-pyro')).toBeCloseTo(32845.60012142133 * (1 - 0.9 / 1.075), 4)
    // on a transformative hit too (overload: RES −50% → −25%)
    expect(effect(hitAt(hits, 351), 'nicole-c2-pyro')).toBeCloseTo(5757.156625 * (1 - 1.125 / 1.25), 6)
  })

  it('a flat addition (Nicole C4 on Nicole): its amount through DMG, DEF, RES and the average crit', () => {
    const n = hitAt(hits, 10)
    const byHand = 4142.477564552927 * 1.98 * 0.6134969325153374 * 1.075 * (1 + 0.276 * 0.7869999999999999)
    expect(effect(n, 'Nicole c4 proc dmg add')).toBeCloseTo(byHand, 6)
    expect(buff(n, 'Nicole c4 proc dmg add')).toMatchObject({ kind: 'flat', group: 'flat' })
  })

  it('CRIT: CRIT DMG scales the crit part, CRIT Rate the crit chance', () => {
    const n1 = hitAt(hits, 395)
    // pingmo-c6 +100% CRIT DMG: pre-crit × CRIT Rate × 1
    expect(effect(n1, 'pingmo-c6-crit-dmg-buff')).toBeCloseTo(73890.98994093803 * 0.8430000000000001 * 1, 6)
    // keqing-a4 (ER, EM, +15% CRIT Rate) on the burst slash: only the CRIT Rate counts
    const q = hitAt(hits, 1731)
    expect(effect(q, 'keqing-a4')).toBeCloseTo(31363.48023325478 * 0.15 * 4.916024, 4)
  })

  it('DMG bonus of the hit element only; other elements and ER have no effect', () => {
    const vape = hitAt(hits, 139)
    // +40% Hydro DMG on a vaporize hit: the bonus share, the reaction multiplier included
    expect(effect(vape, 'celestialgift-4pc-active-buff')).toBeCloseTo(125322.28095745614 * (0.4 / (1 + 2.196)), 4)
    expect(buff(vape, 'celestialgift-4pc-holder-pyro')).toMatchObject({ group: 'none', effect: 0 })
    expect(buff(vape, 'osim-wsa_bol6l1y2h-.2.0@custom:wsc_o76EId5noh')).toMatchObject({ group: 'none', effect: 0 })
    // a buff to all seven elements counts once, for the hit's element
    const ca = hitAt(hits, 425)
    expect(effect(ca, 'osim-stack-wsw_XAwhLN8TxC.1')).toBeCloseTo(571280.0165280735 * (0.48 / (1 + 3.606)), 4)
  })

  it('leaves a CRIT Rate buff unknown when the logged CRIT Rate is capped at 100%', () => {
    const capped = variant((logs) => {
      const c = calcAt(logs, 467)
      const pc = c['pre_crit_dmg'] as number
      const cd = c['cd'] as number
      c['cr'] = 1
      c['avg_crit_dmg'] = pc * (1 + cd)
      c['avg_crit_dmg_react'] = pc * (1 + cd) * 1.5
    })
    const q = hitAt(sampleHits(capped), 467)
    expect(q.approximate).toBe(false)
    expect(buff(q, 'resolve-of-pastoral-winds')).toMatchObject({ group: 'crit', effect: null })
    expect(buff(q, 'resolve-of-pastoral-winds').unknown).toMatch(/CRIT Rate/)
    expect(buff(q, 'athame-burst-cd').effect).not.toBeNull()
  })

  it('recomputes the EM bonus of an amplifying hit', () => {
    const emBonus = (em: number) => (2.78 * em) / (1400 + em)
    const withEm = variant((logs) => {
      damageAt(logs, 139).logs['test-em'] = ['status: added', 'expiry_frame: -1', 'em: 100']
      const c = calcAt(logs, 139)
      const amp = 2 * (1 + emBonus(100))
      c['em'] = 100
      c['em_bonus'] = emBonus(100)
      c['amp_mult_total'] = amp
      c['avg_crit_dmg_react'] = (c['avg_crit_dmg'] as number) * amp
      c['damage'] = (c['pre_crit_dmg'] as number) * amp
      damageAt(logs, 139).logs['damage'] = c['damage']
    })
    const vape = hitAt(sampleHits(withEm), 139)
    expect(vape.approximate).toBe(false)
    const e = vape.expected ?? 0
    expect(buff(vape, 'test-em').group).toBe('reaction')
    expect(effect(vape, 'test-em')).toBeCloseTo(e - e / (1 + emBonus(100)), 4)
    // EM on Electro-Charged is part of the reaction's flat damage: unknown
  })

  it('leaves EM unknown on transformative hits', () => {
    const withEm = variant((logs) => {
      damageAt(logs, 343).logs['test-em'] = ['status: added', 'expiry_frame: -1', 'em: 100']
    })
    const ec = hitAt(sampleHits(withEm), 343)
    expect(buff(ec, 'test-em')).toMatchObject({ group: 'reaction', effect: null })
  })

  it('leaves unknown stats unknown', () => {
    const odd = variant((logs) => {
      damageAt(logs, 395).logs['strange'] = ['status: added', 'expiry_frame: -1', 'mystery%: 0.5']
    })
    expect(buff(hitAt(sampleHits(odd), 395), 'strange')).toMatchObject({ group: 'other', effect: null })
  })
})

describe('buffImpact', () => {
  it('sums the per-hit effects of each buff over the range', () => {
    const all = buffImpact(hits)
    expect(all.hits).toBe(9)
    expect(all.approximate).toBe(0)
    expect(all.expected).toBeCloseTo(
      hits.reduce((s, h) => s + (h.expected ?? 0), 0),
      6,
    )
    expect(all.damage).toBeCloseTo(
      hits.reduce((s, h) => s + h.damage, 0),
      6,
    )
    const c2 = all.rows.find((r) => r.key === 'nicole-c2')
    const sum = hits.reduce((s, h) => s + (h.buffs.find((b) => b.key === 'nicole-c2')?.effect ?? 0), 0)
    expect(c2).toMatchObject({ kind: 'stat', present: 7, hits: 7, receivers: [0, 1, 2, 3], rejected: 0, unknown: 0 })
    expect(c2?.damage).toBeCloseTo(sum, 6)
    expect(c2?.share).toBeCloseTo(sum / all.expected, 12)
    // sorted by damage added
    const damages = all.rows.map((r) => r.damage)
    expect([...damages].sort((a, b) => b - a)).toEqual(damages)
  })

  it('counts rejected presences and hits without effect apart', () => {
    const all = buffImpact(hits)
    expect(all.rows.find((r) => r.key === 'pingmo-a4')).toMatchObject({ present: 2, rejected: 5, hits: 2 })
    // DEF shred: present on 7 hits, no effect on the two DEF-ignoring reactions
    expect(all.rows.find((r) => r.key === 'durin-c6')).toMatchObject({ present: 7, hits: 5, rejected: 0 })
    expect(all.rows.find((r) => r.key === 'celestialgift-2pc')).toMatchObject({ present: 1, hits: 0, damage: 0 })
  })

  it('filters by frame range and damage dealer', () => {
    const range = buffImpact(hits, { fromFrame: 300, toFrame: 395 })
    expect(range.hits).toBe(2)
    expect(range.byCharacter.map((t) => [t.charIndex, t.hits])).toEqual([
      [1, 1],
      [2, 1],
    ])
    const keqing = buffImpact(hits, { charIndex: 1 })
    expect(keqing.hits).toBe(4)
    expect(keqing.rows.find((r) => r.key === 'nicole-c2')?.receivers).toEqual([1])
    expect(keqing.byCharacter).toHaveLength(1)
    expect(buffImpact(hits, { fromFrame: 5000 }).rows).toEqual([])
  })
})

describe('effectWithout and buffGroupImpact', () => {
  it('one buff alone gives its own effect', () => {
    let checked = 0
    for (const h of hits)
      for (const b of h.buffs) {
        if (b.rejected !== undefined) continue
        const e = effectWithout(h, (x) => x === b)
        if (b.effect === null) {
          expect(e.unknown).toBe(1)
          continue
        }
        expect(e.unknown).toBe(0)
        expect(e.effect).toBeCloseTo(b.effect, 6)
        checked++
      }
    expect(checked).toBeGreaterThan(50)
  })

  it('removes buffs together: two separate multipliers are not the sum of their effects', () => {
    const h = hitAt(hits, 395)
    const def = effect(h, 'durin-c6')
    const atk = effect(h, 'nicole-c2')
    const both = effectWithout(h, (b) => b.key === 'durin-c6' || b.key === 'nicole-c2')
    expect(both).toMatchObject({ buffs: 2, unknown: 0 })
    // D · (1 − 1 / ((1 + a)(1 + b))) = eA + eB − eA · eB / D
    expect(both.effect).toBeCloseTo(def + atk - (def * atk) / (h.expected ?? 0), 4)
    expect(both.effect).toBeLessThan(def + atk)
    expect(effectWithout(h, () => false)).toEqual({ effect: 0, buffs: 0, unknown: 0 })
  })

  it('hits without a reproduced formula are unknown', () => {
    const h = { ...hitAt(hits, 395), approximate: true }
    expect(effectWithout(h, (b) => b.key === 'nicole-c2')).toMatchObject({ effect: null, unknown: 1 })
  })

  it('groups buffs and sums the per-hit group effects', () => {
    const owner = (b: HitBuff) => b.key.split(/[- ]/)[0]?.toLowerCase()
    const all = buffGroupImpact(hits, owner)
    expect(all.hits).toBe(9)
    const nicole = all.rows.find((r) => r.group === 'nicole')
    const sum = hits.reduce((s, h) => s + (effectWithout(h, (b) => owner(b) === 'nicole').effect ?? 0), 0)
    expect(nicole?.damage).toBeCloseTo(sum, 6)
    expect(nicole?.share).toBeCloseTo(sum / all.expected, 12)
    expect(nicole?.keys).toContain('nicole-c2')
    expect(nicole?.keys).toContain('Nicole c4 proc dmg add')
    expect(nicole?.receivers).toEqual([0, 1, 2, 3])
    const damages = all.rows.map((r) => r.damage)
    expect([...damages].sort((a, b) => b - a)).toEqual(damages)
    // the keys follow buffImpact's order (damage added)
    const own = buffImpact(hits).rows.map((r) => r.key)
    for (const r of all.rows) expect(r.keys).toEqual(own.filter((k) => r.keys.includes(k)))
    // filters and groups left out
    const keqing = buffGroupImpact(hits, owner, { charIndex: 1 })
    expect(keqing.hits).toBe(4)
    expect(buffGroupImpact(hits, (b) => (owner(b) === 'durin' ? 'durin' : undefined)).rows.map((r) => r.group)).toEqual([
      'durin',
    ])
  })
})

describe('labels and sources', () => {
  it('prettifies keys', () => {
    expect(prettyBuffKey('grace-of-kenosis')).toBe('Grace of Kenosis')
    expect(prettyBuffKey('nicole-c2')).toBe('Nicole C2')
    expect(prettyBuffKey('durin-a1-electro')).toBe('Durin A1 Electro')
    expect(prettyBuffKey('ts-4pc')).toBe('Ts 4pc')
    expect(prettyBuffKey('Nicole c4 proc dmg add', 'flat')).toBe('Nicole C4 proc dmg add')
    expect(prettyBuffKey('pingmo cleansing consumed', 'flat')).toBe('Pingmo cleansing consumed')
    expect(prettyBuffKey('osim-stack-wsw_XAwhLN8TxC.0')).toBe('osim-stack-wsw_XAwhLN8TxC.0')
    expect(buffPart('durin-c2-electro')).toBe('C2')
    expect(buffPart('celestialgift-4pc-holder-pyro')).toBe('4pc')
    expect(buffPart('grace-of-kenosis')).toBeUndefined()
  })

  it('describes buff values', () => {
    expect(buffStatText({ stat: 'electro%', value: 0.5 })).toBe('+50% Electro DMG')
    expect(buffStatText({ stat: 'atk', value: 708 })).toBe('+708 ATK')
    expect(buffStatText({ stat: 'atk%', value: 0.24 })).toBe('+24% ATK')
    expect(buffStatText({ stat: 'cd', value: 1.2 })).toBe('+120% CRIT DMG')
    expect(buffStatText({ stat: 'em', value: 80 })).toBe('+80 Elemental Mastery')
    expect(buffStatText({ stat: 'enemy_def', value: -0.3 })).toBe('−30% DEF')
    expect(buffStatText({ stat: 'enemy_res', value: -0.25, element: 'electro' })).toBe('−25% Electro RES')
    expect(buffStatText({ stat: 'flat', value: 4142.477 })).toBe('+4,142 flat DMG')
    expect(buffStatText({ stat: 'dmg%', value: 0.05946 })).toBe('+5.9% DMG Bonus')
  })

  it('resolves sources from the sample team', () => {
    const src = sampleBuffSources(fixture, {
      names: (i) => ['Pingmo', 'Keqing', 'Durin', 'Nicole'][i] ?? '?',
      weaponName: (k) => (k === 'athameartis' ? 'Athame Artis' : k === 'angelosheptades' ? 'Angelos Heptades' : k),
      setName: (k) => (k === 'celestialgift' ? 'Celestial Gift' : k),
    })
    expect(src('durin-c2-electro', 'stat')).toEqual({ owner: 'character', label: 'Durin', charIndex: 2, detail: 'C2' })
    expect(src('Nicole c4 proc dmg add', 'flat')).toEqual({
      owner: 'character',
      label: 'Nicole',
      charIndex: 3,
      detail: 'C4',
    })
    expect(src('pingmo cleansing consumed', 'flat')).toMatchObject({ owner: 'character', charIndex: 0 })
    expect(src('pyro-res', 'stat')).toEqual({ owner: 'resonance', label: 'Pyro resonance' })
    expect(src('athameartis-team-buff', 'stat')).toEqual({
      owner: 'weapon',
      label: 'Athame Artis · Durin',
      charIndex: 2,
    })
    expect(src('angelos-heptades-atk', 'stat')).toMatchObject({ owner: 'weapon', label: 'Angelos Heptades · Nicole' })
    expect(src('celestialgift-2pc', 'stat')).toEqual({
      owner: 'set',
      label: 'Celestial Gift · Nicole',
      charIndex: 3,
      detail: '2pc',
    })
    expect(src('grace-of-kenosis', 'stat')).toBeUndefined()
    expect(src('osim-stack-wsw_XAwhLN8TxC.0', 'stat')).toBeUndefined()
    const chained = chainBuffSources(
      (k) => (k === 'grace-of-kenosis' ? { owner: 'character', label: 'Nicole', charIndex: 3 } : undefined),
      undefined,
      src,
    )
    expect(chained('grace-of-kenosis', 'stat')?.label).toBe('Nicole')
    expect(chained('durin-c6', 'enemyDef')?.label).toBe('Durin')
  })
})
