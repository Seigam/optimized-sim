import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gcsimKeys } from '@osim/keymap'
import { describe, expect, test } from 'vitest'
import { type EngineBuffSource, engineBuffSource } from './buffSources'
import { packedBuffSources } from './buffSources.generated'

const char = (key: string, part?: string): EngineBuffSource =>
  part ? { owner: 'character', key, part } : { owner: 'character', key }
const weapon = (key: string): EngineBuffSource => ({ owner: 'weapon', key })
const set = (key: string): EngineBuffSource => ({ owner: 'set', key })

test('buffSources.generated.ts is up to date with engine/', () => {
  const script = resolve(process.cwd(), 'packages/results/scripts/generate-buff-sources.mjs')
  const res = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' })
  expect(res.status, `${res.stdout}${res.stderr}`).toBe(0)
})

describe('engineBuffSource', () => {
  // Owners as written in the engine source (engine/internal/…, engine/pkg/simulation/setup.go).
  test.each<[string, EngineBuffSource]>([
    ['nicole-c2', char('nicole', 'c2')], // characters/nicole/cons.go c2Key
    ['grace-of-kenosis', char('nicole', 'skill')], // characters/nicole/skill.go skillBuffKey
    ['guidance-of-theosis', char('nicole', 'a1')], // characters/nicole/asc.go a1Key
    ['keqing-a4', char('keqing', 'a4')], // characters/keqing/asc.go
    ['keqing-c6-attack', char('keqing', 'c6')], // characters/keqing/cons.go c6(src), c.c6("attack") in attack.go
    ['pingmo-grand-accord', char('pingmo', 'passive')], // characters/pingmo/asc.go grandAccordAtkKey
    ['durin-a1-pyro', char('durin', 'a1')], // characters/durin/asc.go "durin-a1-"+attributes.Pyro.String()
    ['pathfinders-light', weapon('angelosheptades')], // weapons/catalyst/angelosheptades
    ['beyond-the-chrysalis-crit-dmg', weapon('beyondthechrysalis')], // weapons/sword/beyondthechrysalis cdKey
    ['athameartis-team-buff', weapon('athameartis')], // weapons/sword/athameartis teamBuffKey
    ['athame-burst-cd', weapon('athameartis')],
    ['blade-of-the-daylight-hours-buff', weapon('athameartis')], // bladeOfDaylightHoursBuff
    ['celestialgift-4pc-active-buff', set('celestialgift')], // artifacts/celestialgift set4Key + "-active-buff"
    ['ts-4pc', set('thundersoother')], // artifacts/thundersoother
    ['a-day-carved-from-rising-winds-2pc', set('adaycarvedfromrisingwinds')],
    ['blessing-of-pastoral-winds', set('adaycarvedfromrisingwinds')],
    ['resolve-of-pastoral-winds', set('adaycarvedfromrisingwinds')],
    ['pyro-res', { owner: 'resonance', key: 'pyro' }], // pkg/simulation/setup.go SetupResonance, case attributes.Pyro
    ['geo-res', { owner: 'resonance', key: 'geo' }], // geoResKey
  ])('%s', (modKey, expected) => {
    expect(engineBuffSource(modKey)).toEqual(expected)
  })

  test.each<[string, EngineBuffSource]>([
    ['durin-c2-electro', char('durin', 'c2')], // characters/durin/cons.go "durin-c2-"+elem.String()
    ['durin-c2-pyro', char('durin', 'c2')],
    ['durin-a1-electro', char('durin', 'a1')], // characters/durin/asc.go "durin-a1-"+ele.String()
    ['keqing-c6-burst', char('keqing', 'c6')], // c.c6("burst") in burst.go
    ['nicole-c2-pyro', char('nicole', 'c2')], // characters/nicole/cons.go "nicole-c2-"+elem.String()
    ['celestialgift-4pc-holder-pyro', set('celestialgift')], // set4KeyHolder+"-"+elem.String()
    ['wolf-fang-skill', weapon('wolffang')], // w.addEvent("wolf-fang-skill", …) → NewBaseWithHitlag(name, …)
    ['vvpyro', set('viridescentvenerer')], // vvfunc(attributes.Pyro, "vvpyro")
    ['zhongli-geo', char('zhongli')], // characters/zhongli/shield.go keys[i] = fmt.Sprintf("zhongli-%v", …)
  ])('dynamic key %s', (modKey, expected) => {
    expect(engineBuffSource(modKey)).toEqual(expected)
  })

  test('unknown, shared and ownerless keys have no source', () => {
    expect(engineBuffSource('')).toBeUndefined()
    expect(engineBuffSource('not-an-engine-key')).toBeUndefined()
    expect(engineBuffSource('osim-stack-wsw_XAwhLN8TxC.0')).toBeUndefined() // Workshop content
    expect(engineBuffSource('blackcliff')).toBeUndefined() // weapons/common: every Blackcliff weapon
    expect(engineBuffSource('skyrider')).toBeUndefined() // Skyrider Sword and Skyrider Greatsword
    expect(engineBuffSource('amc-c6-anemo')).toBeUndefined() // Traveler: aetheranemo and lumineanemo
    expect(engineBuffSource('superconduct-phys-shred')).toBeUndefined() // a reaction, not one of the four owners
    expect(engineBuffSource('durin-c2-')).toBeUndefined() // "*" stands for at least one character
  })

  test('returns the same frozen object for a key', () => {
    const a = engineBuffSource('pyro-res')
    expect(a).toBe(engineBuffSource('pyro-res'))
    expect(Object.isFrozen(a)).toBe(true)
  })

  test('every modifier key of the debug sample fixture belongs to the team', () => {
    const sample = JSON.parse(readFileSync(resolve(process.cwd(), 'fixtures/sample-hits.json'), 'utf8')) as {
      character_details: { name: string; weapon: { name: string }; sets?: Record<string, number> }[]
      logs: { event: string; logs?: Record<string, unknown> }[]
    }
    const team = new Set<string>()
    for (const c of sample.character_details) {
      team.add(`character:${c.name}`)
      team.add(`weapon:${c.weapon.name}`)
      for (const s of Object.keys(c.sets ?? {})) team.add(`set:${s}`)
    }
    const isStatus = (v: unknown) =>
      Array.isArray(v) && v.some((x) => typeof x === 'string' && x.startsWith('status: '))
    const modKeys = new Set<string>()
    for (const l of sample.logs) {
      if (l.event !== 'damage') continue
      for (const [k, v] of Object.entries(l.logs ?? {})) {
        if (isStatus(v)) modKeys.add(k)
        if (k === 'pre_damage_mods' && Array.isArray(v)) for (const x of v) if (typeof x === 'string') modKeys.add(x)
      }
    }
    expect(modKeys.size).toBeGreaterThan(0)
    const outside: string[] = []
    for (const k of modKeys) {
      if (k.startsWith('osim-')) continue
      const s = engineBuffSource(k)
      if (!s || (s.owner !== 'resonance' && !team.has(`${s.owner}:${s.key}`))) outside.push(k)
    }
    expect(outside).toEqual([])
  })
})

describe('generated table', () => {
  const lines = packedBuffSources.map((l) => l.split('|'))

  test('owners are implemented gcsim keys or resonance elements; parts are known', () => {
    const owners: Record<string, readonly string[]> = {
      c: gcsimKeys.characters,
      w: gcsimKeys.weapons,
      s: gcsimKeys.artifactSets,
      r: ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro'],
    }
    const parts = new Set(['', 'skill', 'burst', 'attack', 'charge', 'plunge', 'a0', 'a1', 'a4', 'passive', 'cons'])
    for (let i = 1; i <= 6; i++) parts.add(`c${i}`)
    for (const [head = '', part = ''] of lines) {
      const kind = head.slice(0, 1)
      if (kind === 'x') continue
      expect(owners[kind], head).toBeDefined()
      expect(owners[kind], head).toContain(head.slice(1))
      expect(parts.has(part), `${head} part "${part}"`).toBe(true)
      if (kind !== 'c') expect(part, head).toBe('')
    }
  })

  test('every modifier key appears once and no key starts with osim-', () => {
    const keys = lines.flatMap(([, , ...k]) => k)
    expect(keys.length).toBeGreaterThan(500)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.filter((k) => k === '' || k.startsWith('osim-'))).toEqual([])
  })
})
