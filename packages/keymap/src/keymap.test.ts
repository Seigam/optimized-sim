import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  type ArtifactSetKey,
  allArtifactSetKeys,
  allCharacterKeys,
  allTravelerKeys,
  allWeaponKeys,
  type CharacterKey,
  type WeaponKey,
} from '@genshin-optimizer/gi/consts'
import { describe, expect, test } from 'vitest'
import {
  gcsimArtifactSetAliases,
  gcsimArtifactSetDeclaredOnly,
  gcsimCharacterAliases,
  gcsimCharacterDeclaredOnly,
  gcsimCharacterKeys,
  gcsimCharacterRegions,
  gcsimWeaponAliases,
  gcsimWeaponDeclaredOnly,
} from './gcsim.gen'
import {
  artifactSetExceptions,
  characterExceptions,
  engineCharacterFacts,
  engineOnlyCharacter,
  engineOnlyCharacters,
  fromGcsimArtifactSet,
  fromGcsimCharacter,
  fromGcsimWeapon,
  gcsimKeys,
  gcsimRegionsOf,
  gcsimStatKeys,
  isUnsupported,
  mappedGoStatKeys,
  normalizeKey,
  toGcsimArtifactSet,
  toGcsimCharacter,
  toGcsimStat,
  toGcsimWeapon,
  type Unsupported,
  unsupportedArtifactSets,
  unsupportedCharacters,
  unsupportedWeapons,
  weaponExceptions,
} from './index'

type Table = Readonly<Partial<Record<string, string>>>

interface Kind {
  name: string
  goKeys: readonly string[]
  implemented: ReadonlySet<string>
  /** every gcsim key a GO key yields (travelers: both genders) */
  toGcsim: (key: string) => (string | Unsupported)[]
  fromGcsim: (key: string) => string | undefined
  exceptions: Table
  unsupported: Table
  aliases: Readonly<Record<string, string>>
  declaredOnly: readonly string[]
}

const isTraveler = (k: string) => (allTravelerKeys as readonly string[]).includes(k)

const kinds: Kind[] = [
  {
    name: 'characters',
    goKeys: allCharacterKeys,
    implemented: new Set(gcsimKeys.characters),
    toGcsim: (k) =>
      isTraveler(k)
        ? [toGcsimCharacter(k, { gender: 'F' }), toGcsimCharacter(k, { gender: 'M' })]
        : [toGcsimCharacter(k)],
    fromGcsim: fromGcsimCharacter,
    exceptions: characterExceptions,
    unsupported: unsupportedCharacters,
    aliases: gcsimCharacterAliases,
    declaredOnly: gcsimCharacterDeclaredOnly,
  },
  {
    name: 'weapons',
    goKeys: allWeaponKeys,
    implemented: new Set(gcsimKeys.weapons),
    toGcsim: (k) => [toGcsimWeapon(k)],
    fromGcsim: fromGcsimWeapon,
    exceptions: weaponExceptions,
    unsupported: unsupportedWeapons,
    aliases: gcsimWeaponAliases,
    declaredOnly: gcsimWeaponDeclaredOnly,
  },
  {
    name: 'artifact sets',
    goKeys: allArtifactSetKeys,
    implemented: new Set(gcsimKeys.artifactSets),
    toGcsim: (k) => [toGcsimArtifactSet(k)],
    fromGcsim: fromGcsimArtifactSet,
    exceptions: artifactSetExceptions,
    unsupported: unsupportedArtifactSets,
    aliases: gcsimArtifactSetAliases,
    declaredOnly: gcsimArtifactSetDeclaredOnly,
  },
]

/** Splits keys into mapped / explicitly unsupported / unaccounted (neither: a keymap bug). */
function classify(kind: Kind, keys: Iterable<string>) {
  const mapped: string[] = []
  const unsupported: string[] = []
  const unaccounted: string[] = []
  for (const key of keys) {
    const results = kind.toGcsim(key)
    if (results.every((r) => !isUnsupported(r) && kind.implemented.has(r))) mapped.push(key)
    else if (results.every(isUnsupported) && kind.unsupported[key] !== undefined) unsupported.push(key)
    else unaccounted.push(`${key} → ${results.map((r) => (isUnsupported(r) ? 'unsupported' : r)).join(' / ')}`)
  }
  return { mapped, unsupported, unaccounted }
}

describe.each(kinds)('$name', (kind) => {
  test('every GO key maps to an implemented gcsim key or is in the unsupported table', () => {
    const { unaccounted } = classify(kind, kind.goKeys)
    expect(
      unaccounted,
      `GO ${kind.name} with no gcsim mapping and no unsupported entry: ${unaccounted.join(', ')}`,
    ).toEqual([])
  })

  test('every exception targets an implemented gcsim key and is needed', () => {
    const bad = Object.entries(kind.exceptions).filter(
      ([goKey, target]) => target === undefined || !kind.implemented.has(target) || normalizeKey(goKey) === target,
    )
    expect(bad, `bad ${kind.name} exceptions (target not implemented, or redundant): ${bad.join('; ')}`).toEqual([])
  })

  test('nothing in the unsupported table actually maps', () => {
    const stale = Object.keys(kind.unsupported).filter(
      (k) => !kind.goKeys.includes(k) || kind.implemented.has(normalizeKey(k)) || kind.exceptions[k] !== undefined,
    )
    expect(stale, `unsupported ${kind.name} entries that map now or are not GO keys: ${stale.join(', ')}`).toEqual([])
  })

  test('round trip GO → gcsim → GO for every supported key', () => {
    const broken: string[] = []
    for (const key of kind.goKeys) {
      for (const r of kind.toGcsim(key)) {
        if (isUnsupported(r)) continue
        const back = kind.fromGcsim(r)
        if (back !== key) broken.push(`${key} → ${r} → ${back}`)
      }
    }
    expect(broken, `round trips that do not return the GO key: ${broken.join(', ')}`).toEqual([])
  })

  test('every implemented gcsim key and parser alias maps back to a GO key (characters: or is engine-only)', () => {
    // characters the engine has and GO lacks (beta characters) are listed by engineOnlyCharacters()
    const engineOnly = new Set(kind.name === 'characters' ? engineOnlyCharacters().map((c) => c.key) : [])
    const orphans = [...kind.implemented, ...Object.keys(kind.aliases)].filter(
      (k) => kind.fromGcsim(k) === undefined && !engineOnly.has(k) && !engineOnly.has(kind.aliases[k] ?? ''),
    )
    expect(orphans, `gcsim ${kind.name} keys/aliases with no GO key: ${orphans.join(', ')}`).toEqual([])
  })

  test('every key declared in the engine enum is implemented', () => {
    expect(kind.declaredOnly, `declared but not registered in engine/: ${kind.declaredOnly.join(', ')}`).toEqual([])
  })
})

describe('user fixture (fixtures/user-go-database.json)', () => {
  // The user's private account data: only keys are read, nothing is printed but unsupported key names.
  const good = JSON.parse(readFileSync(resolve(process.cwd(), 'fixtures/user-go-database.json'), 'utf8')) as {
    characters?: { key: string }[]
    weapons?: { key: string }[]
    artifacts?: { setKey: string }[]
  }
  const used: Record<string, Set<string>> = {
    characters: new Set((good.characters ?? []).map((c) => c.key)),
    weapons: new Set((good.weapons ?? []).map((w) => w.key)),
    'artifact sets': new Set((good.artifacts ?? []).map((a) => a.setKey).filter(Boolean)),
  }
  const report = kinds.map((kind) => {
    const keys = used[kind.name] ?? new Set<string>()
    return { kind, keys, ...classify(kind, keys) }
  })

  test.for(report)(
    '$kind.name: every key is covered (unsupported: $unsupported)',
    async ({ kind, keys, mapped, unsupported, unaccounted }, { annotate }) => {
      expect(keys.size).toBeGreaterThan(0)
      if (unsupported.length) await annotate(unsupported.map((k) => kind.unsupported[k]).join('; '))
      expect(
        unaccounted,
        `fixture ${kind.name} with no mapping and no unsupported entry: ${unaccounted.join(', ')}` +
          ` (explicitly unsupported: ${unsupported.join(', ') || 'none'})`,
      ).toEqual([])
      expect(mapped.length + unsupported.length).toBe(keys.size)
    },
  )
})

describe('GO → gcsim', () => {
  test('characters', () => {
    expect(toGcsimCharacter('RaidenShogun')).toBe('raidenshogun')
    expect(toGcsimCharacter('KaedeharaKazuha')).toBe('kaedeharakazuha')
    expect(toGcsimCharacter('HuTao')).toBe('hutao')
    expect(toGcsimCharacter('Skirk')).toBe('skirk')
  })

  test('travelers depend on gender, F by default', () => {
    expect(toGcsimCharacter('TravelerElectro')).toBe('lumineelectro')
    expect(toGcsimCharacter('TravelerElectro', { gender: 'F' })).toBe('lumineelectro')
    expect(toGcsimCharacter('TravelerElectro', { gender: 'M' })).toBe('aetherelectro')
    expect(toGcsimCharacter('TravelerAnemo', { gender: undefined })).toBe('lumineanemo')
    for (const t of allTravelerKeys) {
      expect(fromGcsimCharacter(toGcsimCharacter(t, { gender: 'M' }) as string)).toBe(t)
      expect(fromGcsimCharacter(toGcsimCharacter(t, { gender: 'F' }) as string)).toBe(t)
    }
  })

  test('weapons and artifact sets', () => {
    expect(toGcsimWeapon('EngulfingLightning')).toBe('engulfinglightning')
    expect(toGcsimWeapon('DullBlade')).toBe('dullblade')
    expect(toGcsimArtifactSet('EmblemOfSeveredFate')).toBe('emblemofseveredfate')
    expect(toGcsimArtifactSet('ADayCarvedFromRisingWinds')).toBe('adaycarvedfromrisingwinds')
  })

  test('unsupported keys carry a human reason', () => {
    const r = toGcsimCharacter('Kachina')
    expect(isUnsupported(r)).toBe(true)
    expect((r as Unsupported).unsupported).toBe('Kachina is not in the simulation engine')
    expect(toGcsimArtifactSet('PrayersForWisdom')).toEqual({
      unsupported: 'Prayers for Wisdom is not in the simulation engine (1-piece set)',
    })
    expect(toGcsimWeapon('NotAWeapon')).toEqual({
      unsupported: 'NotAWeapon is not in the simulation engine (no keymap entry)',
    })
  })

  test('parser aliases are not accepted as GO keys', () => {
    // "raiden" is a gcsim alias, not a GO key: mapping it would hide a wrong GO key.
    expect(isUnsupported(toGcsimCharacter('raiden'))).toBe(true)
  })
})

describe('gcsim → GO', () => {
  test('canonical keys and parser aliases', () => {
    expect(fromGcsimCharacter('raidenshogun')).toBe<CharacterKey>('RaidenShogun')
    expect(fromGcsimCharacter('raiden')).toBe<CharacterKey>('RaidenShogun')
    expect(fromGcsimCharacter('kazuha')).toBe<CharacterKey>('KaedeharaKazuha')
    expect(fromGcsimCharacter('hutao')).toBe<CharacterKey>('HuTao')
    expect(fromGcsimCharacter('ht')).toBe<CharacterKey>('HuTao')
    expect(fromGcsimCharacter('aetherelectro')).toBe<CharacterKey>('TravelerElectro')
    expect(fromGcsimCharacter('lumineanemo')).toBe<CharacterKey>('TravelerAnemo')
    expect(fromGcsimCharacter('travelergeo')).toBe<CharacterKey>('TravelerGeo')
    expect(fromGcsimWeapon('amos')).toBe<WeaponKey>('AmosBow')
    expect(fromGcsimWeapon('engulfinglightning')).toBe<WeaponKey>('EngulfingLightning')
    expect(fromGcsimArtifactSet('cw')).toBe<ArtifactSetKey>('CrimsonWitchOfFlames')
    expect(fromGcsimArtifactSet('emblemofseveredfate')).toBe<ArtifactSetKey>('EmblemOfSeveredFate')
  })

  test('unknown keys and custom character slots', () => {
    expect(fromGcsimCharacter('osimcustom1')).toBeUndefined()
    expect(fromGcsimCharacter('nobody')).toBeUndefined()
    expect(fromGcsimWeapon('')).toBeUndefined()
  })
})

describe('stats', () => {
  test('spot checks with scale', () => {
    expect(toGcsimStat('hp')).toEqual({ key: 'hp', scale: 1 })
    expect(toGcsimStat('hp_')).toEqual({ key: 'hp%', scale: 0.01 })
    expect(toGcsimStat('atk')).toEqual({ key: 'atk', scale: 1 })
    expect(toGcsimStat('atk_')).toEqual({ key: 'atk%', scale: 0.01 })
    expect(toGcsimStat('def')).toEqual({ key: 'def', scale: 1 })
    expect(toGcsimStat('def_')).toEqual({ key: 'def%', scale: 0.01 })
    expect(toGcsimStat('eleMas')).toEqual({ key: 'em', scale: 1 })
    expect(toGcsimStat('enerRech_')).toEqual({ key: 'er', scale: 0.01 })
    expect(toGcsimStat('critRate_')).toEqual({ key: 'cr', scale: 0.01 })
    expect(toGcsimStat('critDMG_')).toEqual({ key: 'cd', scale: 0.01 })
    expect(toGcsimStat('heal_')).toEqual({ key: 'heal', scale: 0.01 })
    expect(toGcsimStat('electro_dmg_')).toEqual({ key: 'electro%', scale: 0.01 })
    expect(toGcsimStat('dendro_dmg_')).toEqual({ key: 'dendro%', scale: 0.01 })
    expect(toGcsimStat('physical_dmg_')).toEqual({ key: 'phys%', scale: 0.01 })
    expect(toGcsimStat('dmg_')).toEqual({ key: 'dmg%', scale: 0.01 })
    expect(toGcsimStat('all_dmg_')).toEqual({ key: 'dmg%', scale: 0.01 })
    expect(toGcsimStat('atkSPD_')).toEqual({ key: 'atkspd%', scale: 0.01 })
    // a GO 46.6% electro goblet → gcsim 0.466
    const s = toGcsimStat('electro_dmg_')
    expect(isUnsupported(s) ? null : 46.6 * s.scale).toBeCloseTo(0.466)
  })

  test('every mapped stat is accepted by gcsim add stats', () => {
    const accepted = new Set(gcsimStatKeys)
    const bad = mappedGoStatKeys.filter((k) => {
      const s = toGcsimStat(k)
      return isUnsupported(s) || !accepted.has(s.key)
    })
    expect(bad, `GO stats mapped to keys gcsim does not accept: ${bad.join(', ')}`).toEqual([])
    expect(mappedGoStatKeys).toHaveLength(22)
  })

  test('other stats are unsupported', () => {
    expect(isUnsupported(toGcsimStat('shield_'))).toBe(true)
    expect(isUnsupported(toGcsimStat('normal_dmg_'))).toBe(true)
    expect(isUnsupported(toGcsimStat('HP'))).toBe(true)
  })

  test('returned objects are copies', () => {
    const a = toGcsimStat('hp_') as { key: string; scale: number }
    a.scale = 5
    expect(toGcsimStat('hp_')).toEqual({ key: 'hp%', scale: 0.01 })
  })
})

test('isUnsupported', () => {
  expect(isUnsupported({ unsupported: 'x' })).toBe(true)
  expect(isUnsupported('raidenshogun')).toBe(false)
  expect(isUnsupported(null)).toBe(false)
  expect(isUnsupported({ unsupported: 1 })).toBe(false)
})

test('engine zones as Workshop regions (team conditions)', () => {
  // every implemented character has an entry; only known region names
  for (const k of gcsimCharacterKeys) expect(gcsimCharacterRegions[k], k).toBeDefined()
  const known = new Set(['mondstadt', 'liyue', 'inazuma', 'sumeru', 'fontaine', 'natlan', 'nodkrai', 'snezhnaya'])
  for (const r of Object.values(gcsimCharacterRegions).flat()) expect(known.has(r), r).toBe(true)
  expect(gcsimRegionsOf('Xiangling')).toEqual(['liyue'])
  expect(gcsimRegionsOf('Zibai')).toEqual(['liyue', 'nodkrai'])
  expect(gcsimRegionsOf('Tartaglia')).toEqual([])
  expect(gcsimRegionsOf('Sandrone')).toEqual(['snezhnaya'])
  expect(gcsimRegionsOf('TravelerElectro')).toEqual([])
  expect(gcsimRegionsOf('NotACharacter')).toBeUndefined()
})

describe('engine catalog facts and engine-only characters', () => {
  test('Lv 90/90 facts match GO for real characters', () => {
    expect(engineCharacterFacts('keqing')).toMatchObject({
      key: 'keqing',
      element: 'electro',
      weapon: 'sword',
      rarity: 5,
      regions: ['liyue'],
      hp: 13103.12,
      atk: 322.89,
      def: 799.3,
      ascensionStat: { key: 'critDMG_', value: 38.4 },
      burstEnergy: 40,
    })
    // parser alias, flat ascension stat
    expect(engineCharacterFacts('kazuha')).toMatchObject({
      key: 'kaedeharakazuha',
      ascensionStat: { key: 'eleMas', value: 115.2 },
    })
    expect(engineCharacterFacts('nobody')).toBeUndefined()
    // every implemented character has facts with GO element / weapon keys
    for (const k of gcsimCharacterKeys) expect(engineCharacterFacts(k), k).toBeDefined()
  })

  test('engine-only = implemented without a GO key (no custom slots, no travelers): Pingmo', () => {
    const keys = engineOnlyCharacters().map((c) => c.key)
    expect(keys).toContain('pingmo')
    for (const k of keys) {
      expect(fromGcsimCharacter(k), k).toBeUndefined()
      expect(k).not.toMatch(/^(osimcustom|aether|lumine)/)
    }
    // GI 7.4 beta (docs/beta/pingmo-7.3.50.md): 5★ Hydro polearm, Liyue, Lv 90 HP 12368 / ATK 359 / DEF 811, CRIT DMG 38.4%
    const p = engineOnlyCharacter('pingmo')
    expect(p).toEqual({
      key: 'pingmo',
      name: 'Pingmo',
      element: 'hydro',
      weapon: 'polearm',
      rarity: 5,
      regions: ['liyue'],
      hp: 12368.37,
      atk: 358.77,
      def: 810.82,
      ascensionStat: { key: 'critDMG_', value: 38.4 },
      burstEnergy: 55,
    })
    expect([p?.hp, p?.atk, p?.def].map((v) => Math.round(v ?? 0))).toEqual([12368, 359, 811])
    expect(engineOnlyCharacter('keqing')).toBeUndefined()
  })
})

test('gcsim.gen.ts is up to date with engine/', () => {
  const script = resolve(process.cwd(), 'packages/keymap/scripts/generate.mjs')
  const res = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' })
  expect(res.status, `${res.stdout}${res.stderr}`).toBe(0)
})
