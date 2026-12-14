// Generates packages/keymap/src/gcsim.gen.ts from the engine's Go sources.
//
// Run from anywhere: `node packages/keymap/scripts/generate.mjs` (paths resolve relative to this file).
// Re-run it whenever engine/ gains or loses characters, weapons or artifact sets. `--check` writes nothing and exits 1
// if the generated file is stale (keymap.test.ts runs that).
//
// Per kind (characters, weapons, artifact sets) it writes:
//   - the canonical gcsim key of every implemented key (sorted), and
//   - the parser alias map (alias → canonical), restricted to implemented keys, without identity entries,
//   - the enum keys that are declared but never registered (empty when the engine is consistent),
// plus the stat names `<char> add stats` accepts, every catalog character's engine zone as Workshop regions, and every
// catalog character's level 90/90 facts (element, weapon, rarity, base stats, ascension stat, burst energy; GO keys).
//
// Sources:
//   engine/pkg/core/keys/{character,weapon,artifact}.dm.go   enum identifier ↔ canonical string (_XNames/_XValues)
//   engine/pkg/shortcut/{character,weapon,artifact}.dm.go    alias string → enum identifier (what the config parser accepts)
//   engine/internal/**/*.go                                  Register{Char,Weapon,Set}Func(keys.X …) = implemented
//   engine/pkg/simulation/imports*.go                        packages linked into the simulator (a registration in a
//                                                            package nobody imports never runs)
//   engine/pkg/gcs/ast/keys.go                               StatKeys (add stats names)
//   engine/pkg/catalog/character.dm.go                       Key + Region (engine zone → Workshop regions), element,
//                                                            weapon, rarity, base stats + curves + promotions, energy
//   engine/pkg/catalog/curve.dm.go                           level growth curves (base stats at level 90)
// Plain Node ESM, no dependencies.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../..')
const engineDir = join(repoRoot, 'engine')
const outFile = resolve(here, '../src/gcsim.gen.ts')
const goModule = 'github.com/genshinsim/gcsim'

const kinds = [
  {
    name: 'characters',
    goType: 'Char',
    keysFile: 'character.dm.go',
    shortcutFile: 'character.dm.go',
    register: 'RegisterCharFunc',
    shortcutVar: 'CharNameToKey',
  },
  {
    name: 'weapons',
    goType: 'Weapon',
    keysFile: 'weapon.dm.go',
    shortcutFile: 'weapon.dm.go',
    register: 'RegisterWeaponFunc',
    shortcutVar: 'WeaponNameToKey',
  },
  {
    name: 'artifactSets',
    goType: 'Set',
    keysFile: 'artifact.dm.go',
    shortcutFile: 'artifact.dm.go',
    register: 'RegisterSetFunc',
    shortcutVar: 'SetNameToKey',
  },
]

function read(path) {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
}

function stripLineComment(line) {
  // Go string literals in these files never contain "//", so a plain split is safe.
  const i = line.indexOf('//')
  return i === -1 ? line : line.slice(0, i)
}

/** Lines between `<header>` and the matching closing `}` at column 0. */
function block(src, header, file) {
  const start = src.indexOf(header)
  if (start === -1) throw new Error(`${file}: "${header}" not found`)
  const end = src.indexOf('\n}', start)
  if (end === -1) throw new Error(`${file}: unterminated block after "${header}"`)
  return src
    .slice(start + header.length, end)
    .split('\n')
    .map(stripLineComment)
    .map((l) => l.trim())
    .filter(Boolean)
}

/** enum identifier → canonical string, from the parallel _XNames / _XValues arrays. */
function parseEnum(kind) {
  const file = join(engineDir, 'pkg/core/keys', kind.keysFile)
  const src = read(file)
  const names = block(src, `var _${kind.goType}Names = [...]string{`, file).map((l) => {
    const m = /^"([^"]*)",$/.exec(l)
    if (!m) throw new Error(`${file}: unexpected name entry: ${l}`)
    return m[1]
  })
  const values = block(src, `var _${kind.goType}Values = [...]${kind.goType}{`, file).map((l) => {
    const m = /^(\w+),$/.exec(l)
    if (!m) throw new Error(`${file}: unexpected value entry: ${l}`)
    return m[1]
  })
  if (names.length !== values.length) throw new Error(`${file}: ${names.length} names vs ${values.length} values`)
  const byIdent = new Map()
  values.forEach((ident, i) => {
    if (names[i]) byIdent.set(ident, names[i])
  })
  return byIdent
}

/** alias → enum identifier, from the shortcut map the config parser uses. */
function parseShortcuts(kind) {
  const file = join(engineDir, 'pkg/shortcut', kind.shortcutFile)
  const src = read(file)
  const aliases = new Map()
  for (const l of block(src, `var ${kind.shortcutVar} = map[string]keys.${kind.goType}{`, file)) {
    const m = /^"([^"]+)":\s*keys\.(\w+),$/.exec(l)
    if (!m) throw new Error(`${file}: unexpected shortcut entry: ${l}`)
    aliases.set(m[1], m[2])
  }
  return aliases
}

function walkGoFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) walkGoFiles(p, out)
    else if (entry.name.endsWith('.go') && !entry.name.endsWith('_test.go')) out.push(p)
  }
  return out
}

/** Go import paths (relative to the module) linked into pkg/simulation. */
function importedPackages() {
  const dir = join(engineDir, 'pkg/simulation')
  const pkgs = new Set()
  for (const f of readdirSync(dir)) {
    if (!f.startsWith('imports') || !f.endsWith('.go')) continue
    for (const m of read(join(dir, f)).matchAll(/_\s+"([^"]+)"/g)) {
      if (m[1].startsWith(`${goModule}/`)) pkgs.add(m[1].slice(goModule.length + 1))
    }
  }
  return pkgs
}

/** register function name → set of enum identifiers registered in linked packages. */
function registrations(linked) {
  const found = new Map(kinds.map((k) => [k.register, new Set()]))
  const unlinked = []
  const re = /\b(RegisterCharFunc|RegisterWeaponFunc|RegisterSetFunc)\(\s*keys\.(\w+)/g
  for (const file of walkGoFiles(join(engineDir, 'internal'))) {
    const src = read(file)
    const pkg = relative(engineDir, dirname(file)).split(sep).join('/')
    for (const m of src.matchAll(re)) {
      if (linked.has(pkg)) found.get(m[1]).add(m[2])
      else unlinked.push(`${m[2]} (${pkg})`)
    }
  }
  if (unlinked.length)
    console.warn(`registered but not imported by pkg/simulation (treated as unsupported): ${unlinked.join(', ')}`)
  return found
}

const linked = importedPackages()
const registered = registrations(linked)

const result = {}
for (const kind of kinds) {
  const enumMap = parseEnum(kind)
  const regIdents = registered.get(kind.register)
  const implemented = new Set()
  for (const ident of regIdents) {
    const canonical = enumMap.get(ident)
    if (!canonical) throw new Error(`${kind.register}(keys.${ident}): not in the ${kind.goType} enum`)
    implemented.add(canonical)
  }
  const aliases = new Map()
  for (const [alias, ident] of parseShortcuts(kind)) {
    const canonical = enumMap.get(ident)
    if (!canonical) throw new Error(`shortcut "${alias}" → keys.${ident}: not in the ${kind.goType} enum`)
    if (implemented.has(canonical) && alias !== canonical) aliases.set(alias, canonical)
  }
  // invalid* is the enum sentinel; osimcustom1..4 are the Workshop's custom character slots, registered in a loop by
  // internal/characters/osimgeneric (not via keys.X) and never a GO character; osimweapon<type> are the Workshop's
  // beta weapon keys (one per weapon type), registered the same way by internal/weapons/osimweapon, never a GO weapon.
  const declaredOnly = [...enumMap.values()].filter(
    (c) =>
      !implemented.has(c) &&
      !c.startsWith('invalid') &&
      !/^osimcustom\d+$/.test(c) &&
      !/^osimweapon(sword|claymore|polearm|bow|catalyst)$/.test(c),
  )
  result[kind.name] = {
    keys: [...implemented].sort(),
    aliases: [...aliases].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    declaredOnly: declaredOnly.sort(),
  }
}

/** Stat names `<char> add stats k=v …` accepts (ast.StatKeys, the map the parser looks the key up in). */
function parseAddStatKeys() {
  const file = join(engineDir, 'pkg/gcs/ast/keys.go')
  return block(read(file), 'var StatKeys = map[string]attributes.Stat{', file).map((l) => {
    const m = /^"([^"]+)":\s*attributes\.\w+,$/.exec(l)
    if (!m) throw new Error(`${file}: unexpected StatKeys entry: ${l}`)
    return m[1]
  })
}
const addStatKeys = parseAddStatKeys()

/**
 * Engine zone of every catalog character as Workshop regions (team conditions: `{ region }` selectors, `requires`),
 * mirroring info.ConvertRegion + the osim region match: SNEZHNAYA_STAR counts as Snezhnaya, NODKRAI_ZIBAI as Liyue and
 * Nod-Krai; MAINACTOR (Travelers), FATUI, RANGER, HVISION, OMNI_SCOURGE and anything unknown match no region.
 */
const ZONE_REGIONS = {
  MONDSTADT: ['mondstadt'],
  LIYUE: ['liyue'],
  INAZUMA: ['inazuma'],
  SUMERU: ['sumeru'],
  FONTAINE: ['fontaine'],
  NATLAN: ['natlan'],
  NODKRAI: ['nodkrai'],
  SNEZHNAYA: ['snezhnaya'],
  SNEZHNAYA_STAR: ['snezhnaya'],
  NODKRAI_ZIBAI: ['liyue', 'nodkrai'],
}
/** Engine catalog enums → GO keys (element, weapon type, rarity, ascension stat). Unknown values fail the generator. */
const ELEMENTS = {
  Fire: 'pyro',
  Water: 'hydro',
  Electric: 'electro',
  Ice: 'cryo',
  Wind: 'anemo',
  Rock: 'geo',
  Grass: 'dendro',
}
const WEAPON_TYPES = {
  WEAPON_SWORD_ONE_HAND: 'sword',
  WEAPON_CLAYMORE: 'claymore',
  WEAPON_POLE: 'polearm',
  WEAPON_BOW: 'bow',
  WEAPON_CATALYST: 'catalyst',
}
const RARITIES = { QUALITY_ORANGE: 5, QUALITY_ORANGE_SP: 5, QUALITY_PURPLE: 4 }
/** FightPropType → GO stat key; `flat` stats are not percentages (no ×100). */
const ASCENSION_STATS = {
  FIGHT_PROP_HP_PERCENT: 'hp_',
  FIGHT_PROP_ATTACK_PERCENT: 'atk_',
  FIGHT_PROP_DEFENSE_PERCENT: 'def_',
  FIGHT_PROP_CRITICAL: 'critRate_',
  FIGHT_PROP_CRITICAL_HURT: 'critDMG_',
  FIGHT_PROP_CHARGE_EFFICIENCY: 'enerRech_',
  FIGHT_PROP_HEAL_ADD: 'heal_',
  FIGHT_PROP_ELEMENT_MASTERY: 'eleMas',
  FIGHT_PROP_PHYSICAL_ADD_HURT: 'physical_dmg_',
  FIGHT_PROP_FIRE_ADD_HURT: 'pyro_dmg_',
  FIGHT_PROP_WATER_ADD_HURT: 'hydro_dmg_',
  FIGHT_PROP_ELEC_ADD_HURT: 'electro_dmg_',
  FIGHT_PROP_ICE_ADD_HURT: 'cryo_dmg_',
  FIGHT_PROP_WIND_ADD_HURT: 'anemo_dmg_',
  FIGHT_PROP_ROCK_ADD_HURT: 'geo_dmg_',
  FIGHT_PROP_GRASS_ADD_HURT: 'dendro_dmg_',
}
const BASE_PROPS = new Set(['FIGHT_PROP_BASE_HP', 'FIGHT_PROP_BASE_ATTACK', 'FIGHT_PROP_BASE_DEFENSE'])

/** Level growth curves (engine/pkg/catalog/curve.dm.go): curve name → multipliers for levels 1…N. */
function parseGrowCurves() {
  const file = join(engineDir, 'pkg/catalog/curve.dm.go')
  const out = new Map()
  let name
  for (const line of read(file).split('\n')) {
    const h = /^\tmodel\.GrowCurveType_(\w+): \{$/.exec(line)
    if (h) {
      name = h[1]
      out.set(name, [])
      continue
    }
    if (name === undefined) continue
    if (/^\t\},?$/.test(line)) {
      name = undefined
      continue
    }
    const v = /^\t\t([-+0-9.eE]+),$/.exec(line)
    if (!v) throw new Error(`${file}: unexpected line in ${name}: ${line}`)
    out.get(name).push(Number(v[1]))
  }
  if (out.size === 0) throw new Error(`${file}: no curves found`)
  return out
}

const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits
/** "AetherAnemo" → "Aether Anemo" (the engine enum identifier as a display name). */
const humanize = (ident) => ident.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')

/**
 * Every catalog character: its Workshop regions (below) and its Lv 90/90 facts as the engine computes them
 * (pkg/core/player/character/basestat.go AvatarBaseStat: base × curve[89] + the promotion with MaxLevel ≤ 90; the
 * promotion's non-base prop is the ascension stat), plus element, weapon type, rarity and burst energy.
 */
function parseCatalog() {
  const file = join(engineDir, 'pkg/catalog/character.dm.go')
  const curves = parseGrowCurves()
  const entries = []
  let cur
  const need = (v, what) => {
    if (v === undefined) throw new Error(`${file}: "${cur?.key ?? cur?.ident}" has no ${what}`)
    return v
  }
  const finish = () => {
    if (!cur) return
    const key = need(cur.key, 'Key')
    need(cur.region, 'Region')
    const curveAt = (curve, base) => {
      const c = curves.get(need(curve, 'curve'))
      if (!c || c.length < 90) throw new Error(`${file}: "${key}": unknown or short curve ${curve}`)
      return need(base, 'base stat') * c[89]
    }
    const promo = cur.promos.filter((p) => p.maxLevel <= 90).at(-1)
    const add = (prop) => promo?.props.filter((p) => p.prop === prop).reduce((s, p) => s + p.value, 0) ?? 0
    const ascProps = (promo?.props ?? []).filter((p) => !BASE_PROPS.has(p.prop))
    if (ascProps.length > 1) throw new Error(`${file}: "${key}": more than one ascension stat`)
    const asc = ascProps[0]
    let ascension = null
    if (asc) {
      const goKey = ASCENSION_STATS[asc.prop]
      if (!goKey) throw new Error(`${file}: "${key}": unknown ascension stat ${asc.prop}`)
      ascension = [goKey, round(goKey.endsWith('_') ? asc.value * 100 : asc.value, 4)]
    }
    const element = ELEMENTS[need(cur.element, 'Element')]
    const weapon = WEAPON_TYPES[need(cur.weapon, 'WeaponClass')]
    const rarity = RARITIES[need(cur.rarity, 'Rarity')]
    if (!element || !weapon || !rarity)
      throw new Error(`${file}: "${key}": unknown element / weapon / rarity ${cur.element} ${cur.weapon} ${cur.rarity}`)
    entries.push({
      key,
      regions: ZONE_REGIONS[cur.region] ?? [],
      facts: {
        name: humanize(need(cur.ident, 'enum identifier')),
        element,
        weapon,
        rarity,
        hp: round(curveAt(cur.hpCurve, cur.baseHp) + add('FIGHT_PROP_BASE_HP'), 2),
        atk: round(curveAt(cur.atkCurve, cur.baseAtk) + add('FIGHT_PROP_BASE_ATTACK'), 2),
        def: round(curveAt(cur.defCurve, cur.baseDef) + add('FIGHT_PROP_BASE_DEFENSE'), 2),
        ascension,
        burstEnergy: cur.burstEnergy ?? null,
      },
    })
    cur = undefined
  }
  const fields = [
    [/^\s+Key:\s+"([^"]+)",$/, (m) => (cur.key = m[1])],
    [/^\s+Rarity:\s+model\.QualityType_(\w+),$/, (m) => (cur.rarity = m[1])],
    [/^\s+Region:\s+model\.AssocType_ASSOC_TYPE_(\w+),$/, (m) => (cur.region = m[1])],
    [/^\s+Element:\s+model\.ElementType_(\w+),$/, (m) => (cur.element = m[1])],
    [/^\s+WeaponClass:\s+model\.WeaponType_(\w+),$/, (m) => (cur.weapon = m[1])],
    [/^\s+BaseHp:\s+([-+0-9.eE]+),$/, (m) => (cur.baseHp = Number(m[1]))],
    [/^\s+BaseAtk:\s+([-+0-9.eE]+),$/, (m) => (cur.baseAtk = Number(m[1]))],
    [/^\s+BaseDef:\s+([-+0-9.eE]+),$/, (m) => (cur.baseDef = Number(m[1]))],
    [/^\s+HpCurve:\s+model\.GrowCurveType_(\w+),$/, (m) => (cur.hpCurve = m[1])],
    [/^\s+AtkCurve:\s+model\.GrowCurveType_(\w+),$/, (m) => (cur.atkCurve = m[1])],
    [/^\s+DefCruve:\s+model\.GrowCurveType_(\w+),$/, (m) => (cur.defCurve = m[1])],
    [/^\s+MaxLevel:\s+(\d+),$/, (m) => cur.promos.push({ maxLevel: Number(m[1]), props: [] })],
    [/^\s+PropType:\s+model\.FightPropType_(\w+),$/, (m) => (cur.prop = m[1])],
    [
      /^\s+Value:\s+([-+0-9.eE]+),$/,
      (m) => {
        const p = cur.promos.at(-1)
        if (!p || cur.prop === undefined) throw new Error(`${file}: "${cur.key}": Value outside a promotion prop`)
        p.props.push({ prop: cur.prop, value: Number(m[1]) })
        cur.prop = undefined
      },
    ],
    [/^\s+BurstEnergyCost:\s+([-+0-9.eE]+),$/, (m) => (cur.burstEnergy = Number(m[1]))],
  ]
  for (const line of read(file).split('\n')) {
    const start = /^\tkeys\.(\w+): \{$/.exec(line)
    if (start) {
      finish()
      cur = { ident: start[1], promos: [] }
      continue
    }
    if (!cur) continue
    for (const [re, set] of fields) {
      const m = re.exec(line)
      if (m) {
        set(m)
        break
      }
    }
  }
  finish()
  if (entries.length === 0) throw new Error(`${file}: no characters found`)
  if (new Set(entries.map((e) => e.key)).size !== entries.length) throw new Error(`${file}: duplicate Key`)
  return entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}
const catalog = parseCatalog()
const characterRegions = catalog.map((e) => [e.key, e.regions])

const q = (s) => `'${s}'`
const out = []
out.push('// Code generated by packages/keymap/scripts/generate.mjs; DO NOT EDIT.')
out.push('// Regenerate from the repository root: node packages/keymap/scripts/generate.mjs')
out.push('// Source: engine/pkg/core/keys/*.dm.go (canonical keys), engine/pkg/shortcut/*.dm.go (parser aliases),')
out.push(
  '// Register{Char,Weapon,Set}Func(keys.X) under engine/internal/** linked by engine/pkg/simulation (implemented),',
)
out.push(
  '// engine/pkg/gcs/ast/keys.go StatKeys (add stats names), engine/pkg/catalog/{character,curve}.dm.go (regions, facts).',
)
out.push('')
const labels = { characters: 'characters', weapons: 'weapons', artifactSets: 'artifact sets' }
const prefixes = { characters: 'Character', weapons: 'Weapon', artifactSets: 'ArtifactSet' }
for (const kind of kinds) {
  const r = result[kind.name]
  const p = prefixes[kind.name]
  out.push(`/** Canonical gcsim keys of all implemented ${labels[kind.name]} (${r.keys.length}). */`)
  out.push(`export const gcsim${p}Keys: readonly string[] = [`)
  for (const k of r.keys) out.push(`  ${q(k)},`)
  out.push(']')
  out.push('')
  out.push(`/** Config parser aliases → canonical key, implemented ${labels[kind.name]} only (${r.aliases.length}). */`)
  out.push(`export const gcsim${p}Aliases: Readonly<Record<string, string>> = {`)
  for (const [a, c] of r.aliases) out.push(`  ${/^[a-z_$][a-z0-9_$]*$/.test(a) ? a : q(a)}: ${q(c)},`)
  out.push('}')
  out.push('')
  out.push(
    `/** In the engine's ${kind.goType} enum but never registered: not simulatable (${r.declaredOnly.length}). */`,
  )
  if (r.declaredOnly.length === 0) out.push(`export const gcsim${p}DeclaredOnly: readonly string[] = []`)
  else {
    out.push(`export const gcsim${p}DeclaredOnly: readonly string[] = [`)
    for (const k of r.declaredOnly) out.push(`  ${q(k)},`)
    out.push(']')
  }
  out.push('')
}
out.push(
  `/** Stat names accepted by \`<char> add stats\` (engine/pkg/gcs/ast/keys.go StatKeys, ${addStatKeys.length}). */`,
)
out.push('export const gcsimAddStatKeys: readonly string[] = [')
for (const k of addStatKeys) out.push(`  ${q(k)},`)
out.push(']')
out.push('')
out.push(
  `/** Workshop regions of every catalog character by engine zone (engine/pkg/catalog/character.dm.go, ${characterRegions.length}); [] = none. */`,
)
out.push('export const gcsimCharacterRegions: Readonly<Record<string, readonly string[]>> = {')
for (const [k, r] of characterRegions)
  out.push(`  ${/^[a-z_$][a-z0-9_$]*$/.test(k) ? k : q(k)}: [${r.map(q).join(', ')}],`)
out.push('}')
out.push('')
out.push('/**')
out.push(' * Level 90/90 facts of a catalog character as the engine computes them, GO keys and units: the engine enum')
out.push(
  ' * identifier as words ("Pingmo"; not always the game name), element, weapon type, rarity, base HP / ATK / DEF',
)
out.push(
  ' * (base × curve + ascension, 2 decimals), the ascension stat (GO key, 38.4 = 38.4%; null = none) and burst energy.',
)
out.push(' */')
out.push('export type GcsimCharacterFacts = readonly [')
out.push('  name: string,')
out.push('  element: string,')
out.push('  weapon: string,')
out.push('  rarity: 4 | 5,')
out.push('  hp: number,')
out.push('  atk: number,')
out.push('  def: number,')
out.push('  ascensionKey: string | null,')
out.push('  ascensionValue: number,')
out.push('  burstEnergy: number | null,')
out.push(']')
out.push('')
out.push(
  `/** Lv 90/90 facts of every catalog character (engine/pkg/catalog/character.dm.go + curve.dm.go, ${catalog.length}). */`,
)
out.push('export const gcsimCharacterFacts: Readonly<Record<string, GcsimCharacterFacts>> = {')
for (const { key, facts: f } of catalog) {
  const asc = f.ascension ? `${q(f.ascension[0])}, ${f.ascension[1]}` : 'null, 0'
  const row = [q(f.name), q(f.element), q(f.weapon), f.rarity, f.hp, f.atk, f.def, asc, f.burstEnergy ?? 'null'].join(
    ', ',
  )
  out.push(`  ${/^[a-z_$][a-z0-9_$]*$/.test(key) ? key : q(key)}: [${row}],`)
}
out.push('}')
const text = `${out.join('\n').trimEnd()}\n`
const outName = relative(repoRoot, outFile).split(sep).join('/')

if (process.argv.includes('--check')) {
  // Used by keymap.test.ts: fails when engine/ changed and the generated file was not refreshed.
  let current = ''
  try {
    current = read(outFile)
  } catch {}
  if (current !== text) {
    console.error(`${outName} is out of date with engine/; run: node packages/keymap/scripts/generate.mjs`)
    process.exit(1)
  }
  console.log(`${outName} is up to date`)
  process.exit(0)
}

mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, text)
console.log(
  `wrote ${outName}: ` +
    kinds
      .map(
        (k) =>
          `${result[k.name].keys.length} ${labels[k.name]} (${result[k.name].aliases.length} aliases, ${result[k.name].declaredOnly.length} declared only)`,
      )
      .join(', ') +
    `, ${addStatKeys.length} add-stats keys`,
)
