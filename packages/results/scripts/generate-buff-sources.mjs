// Generates packages/results/src/buffSources.generated.ts: which character / weapon / artifact set / elemental resonance
// an engine modifier key (the keys a gcsim debug sample lists on every damage line) belongs to.
//
// Run from anywhere: `node packages/results/scripts/generate-buff-sources.mjs` (paths resolve relative to this file).
// Re-run it whenever engine/ changes. `--check` writes nothing and exits 1 if the generated file is stale
// (buffSources.test.ts runs that). `--verbose` also lists unresolved calls, ownerless and ambiguous keys.
//
// What it reads (engine/ is read-only):
//   engine/internal/**/*.go          every modifier.NewBase(<key>, …) / modifier.NewBaseWithHitlag(<key>, …) call (stat,
//                                    attack, react, cooldown, heal mods and enemy resist / def mods all take their key
//                                    from one of these); the owner is the Register{Char,Weapon,Set}Func(keys.X …) of the
//                                    call's package, or — for a shared package without one (weapons/common, the
//                                    Traveler's common/<element>) — of the registering packages that import it (and
//                                    use an exported name of the call's file, when it has any)
//   engine/pkg/simulation/*.go       SetupResonance: the resonance element is the `case attributes.X:` around the call
//   engine/pkg/simulation/imports*.go  packages linked into the simulator (a registration nobody imports never runs)
//   engine/pkg/core/keys/*.dm.go     enum identifier → gcsim key (what a sample's character_details uses)
//   engine/pkg/core/attributes/element_enumer.go  Element.String() names
// pkg/osim (Workshop content, keys "osim-…") is never read; internal/tests is skipped.
//
// The key expression is evaluated statically: string literals, `+`, package-level and local const / var / := (the
// declaration visible at the call plus later reassignments in its block), selectors into other engine packages,
// fmt.Sprintf with literal or resolved arguments, attributes.X.String(), index expressions over string array literals
// or indexed assignments, package functions that return a key expression, and function parameters through the
// arguments at the function's call sites in the package (`c.c6("attack")`, `vvfunc(…, "vvcryo")`). Anything else
// (struct fields, runtime values, parameters without call sites) is dynamic: a key with a literal prefix of at least
// MIN_TEMPLATE_PREFIX characters and dynamic parts becomes a template ("durin-c2-*", "*" = one or more characters);
// one without is unresolved and left out. A key produced by several owners is kept only when they all agree (else
// dropped as ambiguous). Character part: "-c2" / "-a4" … in the key text, else the identifiers the key came through
// (a1Key, c4Key, skillBuffKey), else the call's file (asc.go → passive, cons.go → cons, skill.go → skill …).
// Plain Node ESM, no dependencies.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../..')
const engineDir = join(repoRoot, 'engine')
const outFile = resolve(here, '../src/buffSources.generated.ts')
const goModule = 'github.com/genshinsim/gcsim'
const verbose = process.argv.includes('--verbose')

/** Shortest literal prefix a template needs (shorter ones would match unrelated keys). */
const MIN_TEMPLATE_PREFIX = 3
/** Most alternatives one key expression may expand to before it is treated as dynamic. */
const MAX_ALTS = 256

function read(path) {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
}
const rel = (p) => relative(engineDir, p).split(sep).join('/')

// ---------------------------------------------------------------------------------------------------------------
// Engine enums: keys (owner keys) and element names

/** Lines between `<header>` and the closing `}` at column 0. */
function block(src, header, file) {
  const start = src.indexOf(header)
  if (start === -1) throw new Error(`${file}: "${header}" not found`)
  const end = src.indexOf('\n}', start)
  if (end === -1) throw new Error(`${file}: unterminated block after "${header}"`)
  return src
    .slice(start + header.length, end)
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, '').trim())
    .filter(Boolean)
}

/** enum identifier → canonical gcsim key, from the parallel _XNames / _XValues arrays. */
function parseEnum(keysFile, goType) {
  const file = join(engineDir, 'pkg/core/keys', keysFile)
  const src = read(file)
  const names = block(src, `var _${goType}Names = [...]string{`, file).map((l) => {
    const m = /^"([^"]*)",$/.exec(l)
    if (!m) throw new Error(`${file}: unexpected name entry: ${l}`)
    return m[1]
  })
  const values = block(src, `var _${goType}Values = [...]${goType}{`, file).map((l) => {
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

const REGISTER_KINDS = {
  RegisterCharFunc: { kind: 'character', code: 'c', enumMap: parseEnum('character.dm.go', 'Char') },
  RegisterWeaponFunc: { kind: 'weapon', code: 'w', enumMap: parseEnum('weapon.dm.go', 'Weapon') },
  RegisterSetFunc: { kind: 'set', code: 's', enumMap: parseEnum('artifact.dm.go', 'Set') },
}
const KIND_CODE = { character: 'c', weapon: 'w', set: 's', resonance: 'r' }
const KIND_ORDER = { character: 0, weapon: 1, set: 2, resonance: 3 }

/** attributes.Element identifier → its String() ("Pyro" → "pyro"). */
function parseElements() {
  const file = join(engineDir, 'pkg/core/attributes/element_enumer.go')
  const src = read(file)
  const name = /const _ElementName = "([^"]*)"/.exec(src)?.[1]
  const index = /var _ElementIndex = \[\.\.\.\]uint8\{([^}]*)\}/
    .exec(src)?.[1]
    ?.split(',')
    .map((s) => Number(s.trim()))
  if (name === undefined || !index) throw new Error(`${file}: _ElementName / _ElementIndex not found`)
  const out = new Map()
  for (const m of src.matchAll(/_ = x\[(\w+)-\((\d+)\)\]/g)) {
    const i = Number(m[2])
    out.set(m[1], name.slice(index[i], index[i + 1]))
  }
  if (out.size === 0) throw new Error(`${file}: no element constants found`)
  return out
}
const ELEMENTS = parseElements()

// ---------------------------------------------------------------------------------------------------------------
// Go source model: comments blanked, string bodies masked (same offsets), literal values kept by offset

/**
 * `masked` has the same length as `src`: comments become spaces (newlines kept) and the bodies of string / rune
 * literals become "_", so structural regexes never see code-like text inside strings or comments. `lits` maps the
 * offset of every string literal's opening quote to its decoded value and end offset.
 */
function lex(src) {
  const out = src.split('')
  const lits = new Map()
  const n = src.length
  let i = 0
  while (i < n) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') out[i++] = ' '
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2)
      const stop = close === -1 ? n : close + 2
      for (; i < stop; i++) if (src[i] !== '\n') out[i] = ' '
      continue
    }
    if (c === '"' || c === "'") {
      const start = i
      let value = ''
      i++
      while (i < n && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') {
          const e = src[i + 1]
          value += e === 'n' ? '\n' : e === 't' ? '\t' : e
          out[i] = '_'
          out[i + 1] = '_'
          i += 2
          continue
        }
        value += src[i]
        out[i++] = '_'
      }
      if (c === '"') lits.set(start, { value, end: i + 1 })
      i++
      continue
    }
    if (c === '`') {
      const start = i
      const close = src.indexOf('`', i + 1)
      const stop = close === -1 ? n : close
      for (i = start + 1; i < stop; i++) if (src[i] !== '\n') out[i] = '_'
      lits.set(start, { value: src.slice(start + 1, stop), end: stop + 1 })
      i = stop + 1
      continue
    }
    i++
  }
  return { masked: out.join(''), lits }
}

/** Matching `{ … }` pairs of the masked source, by opening offset. */
function braceBlocks(masked) {
  const blocks = []
  const stack = []
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] === '{') stack.push(i)
    else if (masked[i] === '}') {
      const open = stack.pop()
      if (open !== undefined) blocks.push({ open, close: i })
    }
  }
  return blocks.sort((a, b) => a.open - b.open)
}

const packages = new Map()

/** A Go package directory (engine-relative path), loaded on first use; undefined when it has no Go files. */
function loadPackage(pkgRel) {
  if (packages.has(pkgRel)) return packages.get(pkgRel)
  const dir = join(engineDir, pkgRel)
  let entries = []
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {}
  const goFiles = entries
    .filter((e) => e.isFile() && e.name.endsWith('.go') && !e.name.endsWith('_test.go'))
    .map((e) => e.name)
    .sort()
  if (goFiles.length === 0) {
    packages.set(pkgRel, undefined)
    return undefined
  }
  const pkg = { rel: pkgRel, files: [], name: undefined }
  packages.set(pkgRel, pkg)
  for (const name of goFiles) {
    const path = join(dir, name)
    const src = read(path)
    const { masked, lits } = lex(src)
    const file = { pkg, path, rel: rel(path), base: name, src, masked, lits, blocks: braceBlocks(masked) }
    file.defsCache = new Map()
    pkg.name ??= /^package\s+(\w+)/m.exec(masked)?.[1]
    file.importsRaw = parseImports(file)
    pkg.files.push(file)
  }
  return pkg
}

/** [alias or undefined, import path] of every import of a file. */
function parseImports(file) {
  const { masked, lits } = file
  const out = []
  const readSpec = (from, to) => {
    for (const [start, lit] of lits) {
      if (start < from || start >= to) continue
      const lineStart = masked.lastIndexOf('\n', start) + 1
      const alias = /(\w+|\.)\s*$/.exec(masked.slice(lineStart, start))?.[1]
      out.push([alias, lit.value])
    }
  }
  for (const m of masked.matchAll(/^import\s*\(/gm)) {
    const close = masked.indexOf(')', m.index)
    readSpec(m.index, close === -1 ? masked.length : close)
  }
  for (const m of masked.matchAll(/^import\s+(?:\w+\s+|\.\s+)?(?="|`)/gm)) {
    const end = masked.indexOf('\n', m.index)
    readSpec(m.index, end === -1 ? masked.length : end)
  }
  return out
}

/** alias → engine-relative package path (module packages only), by the target's package name when not aliased. */
function importsOf(file) {
  if (file.imports) return file.imports
  const map = new Map()
  for (const [alias, path] of file.importsRaw) {
    if (!path.startsWith(`${goModule}/`)) continue
    const target = path.slice(goModule.length + 1)
    const name =
      alias && alias !== '_' && alias !== '.' ? alias : (loadPackage(target)?.name ?? target.split('/').at(-1))
    map.set(name, target)
  }
  file.imports = map
  return map
}

/** Blocks enclosing offset p, innermost first. */
function enclosingBlocks(file, p) {
  return file.blocks.filter((b) => b.open < p && p < b.close).reverse()
}
function innermostBlock(file, p) {
  return enclosingBlocks(file, p)[0] ?? null
}

/** End (exclusive) of the expression starting at s: a depth-0 `;`, `,`, newline (unless the line ends in `+`) or closer. */
function exprEnd(masked, s) {
  let depth = 0
  for (let i = s; i < masked.length; i++) {
    const ch = masked[i]
    if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) return i
      depth--
    } else if (depth === 0 && (ch === ';' || ch === ',')) return i
    else if (depth === 0 && ch === '\n') {
      const before = masked.slice(s, i).trimEnd()
      if (before === '' || before.endsWith('+')) continue
      return i
    }
  }
  return masked.length
}

/**
 * Every definition of identifier `name` in a file: `decl` (`x :=`, `const x =`, `var x …`), `assign` (`x = …`; at the
 * top level these are const / var block entries) and `index` (`x[i] = …`). `val` is the value range, null when the
 * value is not a single expression of `name` (multi-assignment, `var x T` without a value).
 */
function fileDefs(file, name) {
  const cached = file.defsCache.get(name)
  if (cached) return cached
  const { masked } = file
  const defs = []
  const add = (kind, pos, valStart, extra = {}) => {
    const val = valStart === null ? null : { start: valStart, end: exprEnd(masked, valStart) }
    defs.push({ kind, pos, val, inner: innermostBlock(file, pos), file, ...extra })
  }
  const multi = (pos) => /,\s*$/.test(masked.slice(Math.max(0, pos - 40), pos))
  for (const m of masked.matchAll(new RegExp(`(?<![\\w.])${name}\\s*:=`, 'g'))) {
    add('decl', m.index, multi(m.index) ? null : m.index + m[0].length)
  }
  for (const m of masked.matchAll(new RegExp(`\\b(?:const|var)\\s+${name}\\b\\s*([\\w.\\[\\]*]*)\\s*(=(?!=))?`, 'g'))) {
    const pos = m.index + m[0].indexOf(name)
    if (m[2]) add('decl', pos, m.index + m[0].length)
    else add('decl', pos, null, { zero: m[1] === 'string' ? '' : undefined })
  }
  for (const m of masked.matchAll(new RegExp(`(?<![\\w.:])${name}\\s*(?:string\\s*)?=(?!=)`, 'g'))) {
    if (/\b(?:const|var)\s+$/.test(masked.slice(Math.max(0, m.index - 12), m.index))) continue
    add('assign', m.index, multi(m.index) ? null : m.index + m[0].length)
  }
  for (const m of masked.matchAll(new RegExp(`(?<![\\w.])${name}\\s*\\[[^\\]\\n]*\\]\\s*=(?!=)`, 'g'))) {
    add('index', m.index, m.index + m[0].length)
  }
  defs.sort((a, b) => a.pos - b.pos)
  file.defsCache.set(name, defs)
  return defs
}

/** Top-level comma-separated parts of s (offsets relative to s). */
function splitTopLevel(s) {
  const parts = []
  let depth = 0
  let start = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') depth--
    else if (ch === ',' && depth === 0) {
      parts.push({ start, end: i })
      start = i + 1
    }
  }
  if (s.slice(start).trim() !== '') parts.push({ start, end: s.length })
  return parts
}

/** Index just past the `)` matching the `(` at masked[open]. */
function closeParen(masked, open) {
  let depth = 0
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === '(') depth++
    else if (masked[i] === ')' && --depth === 0) return i + 1
  }
  return masked.length
}

/**
 * Signature of the function whose body is block b: { name, isMethod, local, params: [{ name }] }, or undefined when b
 * is not a function body. The header is the first `func` after the previous `{`, `}` or `;`; `name` of a function
 * literal is the variable it is assigned to (`vvfunc := func(…) …`), undefined when it is passed inline.
 */
function funcSignature(file, b) {
  file.sigCache ??= new Map()
  if (file.sigCache.has(b.open)) return file.sigCache.get(b.open)
  const { masked } = file
  let from = b.open - 1
  while (from >= 0 && !'{};'.includes(masked[from])) from--
  const slice = masked.slice(from + 1, b.open)
  const f = /\bfunc\b/.exec(slice)
  let sig
  if (f) {
    const start = from + 1 + f.index
    let i = start + 4
    const skip = () => {
      while (i < b.open && /\s/.test(masked[i])) i++
    }
    const group = () => {
      const end = closeParen(masked, i)
      const inner = masked.slice(i + 1, end - 1)
      i = end
      return inner
    }
    skip()
    let name
    let isMethod = false
    let local = false
    let params
    if (masked[i] === '(') {
      const first = group()
      skip()
      const m = /^(\w+)\s*\(/.exec(masked.slice(i, b.open))
      if (m && m[1] !== 'func') {
        isMethod = true
        name = m[1]
        i += m[0].length - 1
        params = group()
      } else {
        local = true
        params = first
        name = /(\w+)\s*:?=\s*$/.exec(masked.slice(Math.max(0, start - 80), start))?.[1]
      }
    } else {
      const m = /^(\w+)\s*\(/.exec(masked.slice(i, b.open))
      if (m) {
        name = m[1]
        i += m[0].length - 1
        params = group()
      }
    }
    if (params !== undefined) {
      const list = splitTopLevel(params).map((r) => ({ name: /^\s*(\w+)/.exec(params.slice(r.start, r.end))?.[1] }))
      sig = { name, isMethod, local, params: list }
    }
  }
  file.sigCache.set(b.open, sig)
  return sig
}

/**
 * Definitions of `name` visible at offset p: the nearest declaration in an enclosing block (with the later
 * reassignments in that block), { param } for a parameter of an enclosing function, else the package-level ones,
 * else 'none'.
 */
function resolveIdent(file, name, p) {
  const defs = fileDefs(file, name)
  for (const b of enclosingBlocks(file, p)) {
    const decl = defs.filter((d) => d.kind === 'decl' && d.pos < p && d.inner === b).at(-1)
    if (decl) {
      const later = defs.filter(
        (d) => (d.kind === 'assign' || d.kind === 'index') && d.pos > decl.pos && d.pos < p && d.pos < b.close,
      )
      return [decl, ...later]
    }
    const sig = funcSignature(file, b)
    const index = sig?.params.findIndex((q) => q.name === name) ?? -1
    if (sig && index !== -1) return { param: { sig, index, file } }
  }
  return topLevelDefs(file.pkg, name) ?? 'none'
}

/**
 * Values parameter `index` of a function takes at its call sites in the package (in the same file for a function
 * literal): `w.addEvent("wolf-fang-skill", …)`, `vvfunc(attributes.Cryo, "vvcryo")`. Dynamic without call sites.
 */
function paramValue({ sig, index, file }) {
  if (!sig.name) return dyn()
  const re = sig.isMethod
    ? new RegExp(`\\.\\s*${sig.name}\\s*\\(`, 'g')
    : new RegExp(`(?<![\\w.])${sig.name}\\s*\\(`, 'g')
  const values = []
  for (const f of sig.local ? [file] : file.pkg.files) {
    for (const m of f.masked.matchAll(re)) {
      if (/\bfunc\s*$/.test(f.masked.slice(Math.max(0, m.index - 12), m.index))) continue
      const open = m.index + m[0].length - 1
      const end = closeParen(f.masked, open)
      const arg = splitTopLevel(f.masked.slice(open + 1, end - 1))[index]
      if (arg) values.push(evalRange(f, open + 1 + arg.start, open + 1 + arg.end))
    }
  }
  return values.length ? union(values) : dyn()
}

function topLevelDefs(pkg, name) {
  const top = []
  for (const f of pkg.files) for (const d of fileDefs(f, name)) if (d.inner === null) top.push(d)
  return top.length ? top : undefined
}

// ---------------------------------------------------------------------------------------------------------------
// Key expression evaluation. A result is { alts, idents }: alts = possible values, each a list of literal strings
// and WILD (a dynamic part); idents = identifiers the value came through (outermost first), for the `part` hint.

const WILD = null
const lit = (s) => ({ alts: [[s]], idents: [] })
const dyn = () => ({ alts: [[WILD]], idents: [] })

function normalize(alt) {
  const out = []
  for (const part of alt) {
    if (part === WILD) {
      if (out.at(-1) !== WILD) out.push(WILD)
    } else if (part !== '') {
      if (typeof out.at(-1) === 'string') out[out.length - 1] += part
      else out.push(part)
    }
  }
  return out
}
const altKey = (alt) => JSON.stringify(alt)
function dedupe(alts) {
  const seen = new Map()
  for (const a of alts) seen.set(altKey(a), a)
  return [...seen.values()]
}
function union(results) {
  const alts = dedupe(results.flatMap((r) => r.alts.map(normalize)))
  if (alts.length > MAX_ALTS) return dyn()
  return { alts, idents: results.flatMap((r) => r.idents) }
}
function concat(a, b) {
  if (a.alts.length * b.alts.length > MAX_ALTS) return { ...dyn(), idents: [...a.idents, ...b.idents] }
  const alts = []
  for (const x of a.alts) for (const y of b.alts) alts.push(normalize([...x, ...y]))
  return { alts: dedupe(alts), idents: [...a.idents, ...b.idents] }
}

/** fmt.Sprintf: verbs take the arguments' values (a single possible value) or become dynamic. */
function sprintf(format, args) {
  const alts = []
  for (const alt of format.alts) {
    let argIndex = 0
    const out = []
    for (const part of alt) {
      if (part === WILD) {
        out.push(WILD)
        continue
      }
      let last = 0
      for (const m of part.matchAll(/%(?:%|[-+# 0]*(?:\d+|\*)?(?:\.\d+)?[a-zA-Z])/g)) {
        out.push(part.slice(last, m.index))
        last = m.index + m[0].length
        if (m[0] === '%%') {
          out.push('%')
          continue
        }
        const arg = args[argIndex++]
        const verb = m[0].at(-1)
        if (arg && arg.alts.length === 1 && (verb === 'v' || verb === 's' || verb === 'd')) out.push(...arg.alts[0])
        else out.push(WILD)
      }
      out.push(part.slice(last))
    }
    alts.push(normalize(out))
  }
  return { alts: dedupe(alts), idents: [...format.idents, ...args.flatMap((a) => a.idents)] }
}

function tokenize(file, start, end) {
  const { masked, lits } = file
  const toks = []
  let i = start
  while (i < end) {
    const ch = masked[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    const l = lits.get(i)
    if (l) {
      toks.push({ t: 'str', v: l.value, pos: i })
      i = l.end
      continue
    }
    if (ch === "'") {
      let j = i + 1
      while (j < end && masked[j] !== "'") j++
      toks.push({ t: 'other', v: ch, pos: i })
      i = j + 1
      continue
    }
    const rest = masked.slice(i, end)
    const id = /^[A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*/.exec(rest)
    if (id) {
      toks.push({ t: 'id', v: id[0].replace(/\s+/g, ''), pos: i })
      i += id[0].length
      continue
    }
    const num = /^\d[\w.]*/.exec(rest)
    if (num) {
      toks.push({ t: 'num', v: num[0], pos: i })
      i += num[0].length
      continue
    }
    toks.push({ t: 'op', v: ch, pos: i })
    i++
  }
  return toks
}

const evalCache = new Map()
const evaluating = new Set()

/** Value of the Go expression masked[start, end) in file. */
function evalRange(file, start, end) {
  const cacheKey = `${file.rel}:${start}:${end}`
  const cached = evalCache.get(cacheKey)
  if (cached) return cached
  if (evaluating.has(cacheKey)) return dyn()
  evaluating.add(cacheKey)
  const result = parseExpr(file, tokenize(file, start, end))
  evaluating.delete(cacheKey)
  evalCache.set(cacheKey, result)
  return result
}

function parseExpr(file, toks) {
  let k = 0
  const peek = () => toks[k]
  const isOp = (v) => peek()?.t === 'op' && peek().v === v
  let failed = false

  /** Skip to just past the closer matching an already consumed opener. */
  function skipGroup(open, close) {
    let depth = 1
    while (k < toks.length && depth > 0) {
      const t = toks[k++]
      if (t.t === 'op' && t.v === open) depth++
      else if (t.t === 'op' && t.v === close) depth--
    }
  }
  function sum() {
    let r = term()
    while (isOp('+')) {
      k++
      r = concat(r, term())
    }
    return r
  }
  /** Call arguments after `(`; consumes the closing `)`. */
  function args() {
    const list = []
    if (isOp(')')) {
      k++
      return list
    }
    for (;;) {
      list.push(sum())
      if (isOp(',')) {
        k++
        if (isOp(')')) {
          k++
          return list
        }
        continue
      }
      if (isOp(')')) {
        k++
        return list
      }
      skipGroup('(', ')')
      list.push(dyn())
      return list
    }
  }
  /** Elements of a composite literal after `{`; consumes the closing `}`. */
  function elements() {
    const list = []
    while (k < toks.length && !isOp('}')) {
      let e = sum()
      if (isOp(':')) {
        k++
        e = sum()
      }
      list.push(e)
      if (isOp(',')) k++
      else if (!isOp('}')) {
        skipGroup('{', '}')
        return { ...union(list), list: true, partial: true }
      }
    }
    k++
    return { ...union(list), list: true }
  }
  function term() {
    const t = toks[k++]
    if (!t) {
      failed = true
      return dyn()
    }
    if (t.t === 'str') return lit(t.v)
    if (t.t === 'num') return dyn()
    if (t.t === 'op' && t.v === '(') {
      const r = sum()
      if (isOp(')')) k++
      else failed = true
      return r
    }
    if (t.t === 'op' && t.v === '[') {
      // composite literal: [N]string{…} / []string{…}
      skipGroup('[', ']')
      while (k < toks.length && !isOp('{')) k++
      if (!isOp('{')) {
        failed = true
        return dyn()
      }
      k++
      return elements()
    }
    if (t.t === 'id') {
      if (isOp('(')) {
        k++
        return call(t.v, args())
      }
      if (isOp('[')) {
        k++
        skipGroup('[', ']')
        return indexed(t.v, t.pos)
      }
      if (isOp('{')) {
        k++
        skipGroup('{', '}')
        return dyn()
      }
      return ident(t.v, t.pos)
    }
    failed = true
    return dyn()
  }

  function call(name, list) {
    if (name === 'fmt.Sprintf' && list.length > 0) return sprintf(list[0], list.slice(1))
    if (name.endsWith('.String') && list.length === 0) {
      const m = /^attributes\.(\w+)$/.exec(name.slice(0, -'.String'.length))
      if (m && ELEMENTS.has(m[1])) return lit(ELEMENTS.get(m[1]))
      return dyn()
    }
    if (/^\w+$/.test(name)) return funcReturn(file.pkg, name)
    return dyn()
  }

  function ident(name, pos) {
    if (name.includes('.')) {
      const parts = name.split('.')
      if (parts.length !== 2) return dyn()
      const target = importsOf(file).get(parts[0])
      const pkg = target === undefined ? undefined : loadPackage(target)
      if (!pkg) return dyn()
      const defs = topLevelDefs(pkg, parts[1])
      return defs
        ? definitionsValue(
            defs.filter((d) => d.kind !== 'index'),
            parts[1],
          )
        : dyn()
    }
    if (name === 'true' || name === 'false' || name === 'nil') return dyn()
    const defs = resolveIdent(file, name, pos)
    if (defs === 'none') return dyn()
    if (defs.param) {
      const r = paramValue(defs.param)
      return { ...r, idents: [name, ...r.idents] }
    }
    return definitionsValue(
      defs.filter((d) => d.kind !== 'index'),
      name,
    )
  }

  function indexed(name, pos) {
    if (name.includes('.')) return dyn()
    const defs = resolveIdent(file, name, pos)
    if (defs === 'none' || defs.param) return dyn()
    const values = []
    for (const d of defs) {
      if (!d.val) continue
      const v = evalRange(d.file, d.val.start, d.val.end)
      if (d.kind === 'index' || v.list) values.push(v)
    }
    if (values.length === 0) return dyn()
    const r = union(values)
    return { ...r, idents: [name, ...r.idents] }
  }

  const r = sum()
  if (failed || k < toks.length) return dyn()
  return r
}

/** Union of the values of some definitions of `name`. */
function definitionsValue(defs, name) {
  const values = []
  for (const d of defs) {
    if (d.val) values.push(evalRange(d.file, d.val.start, d.val.end))
    else if (d.zero !== undefined) values.push(lit(d.zero))
    else values.push(dyn())
  }
  if (values.length === 0) return dyn()
  const r = union(values)
  return { ...r, idents: [name, ...r.idents] }
}

/** A package-level function `func name(…) … { return <expr> }`: the union of its return expressions. */
function funcReturn(pkg, name) {
  const results = []
  for (const file of pkg.files) {
    for (const m of file.masked.matchAll(new RegExp(`^func\\s+${name}\\s*\\(`, 'gm'))) {
      const body = file.blocks.find((b) => b.open > m.index)
      if (!body) continue
      for (const r of file.masked.slice(body.open, body.close).matchAll(/\breturn\b/g)) {
        const start = body.open + r.index + r[0].length
        results.push(evalRange(file, start, exprEnd(file.masked, start)))
      }
    }
  }
  if (results.length === 0) return dyn()
  const r = union(results)
  return { ...r, idents: [name, ...r.idents] }
}

// ---------------------------------------------------------------------------------------------------------------
// Packages, registrations and owners

function walkDirs(dir, out = []) {
  out.push(dir)
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walkDirs(join(dir, entry.name), out)
  }
  return out
}

/** Go import paths (relative to the module) linked into pkg/simulation. */
function linkedPackages() {
  const dir = join(engineDir, 'pkg/simulation')
  const out = new Set()
  for (const f of readdirSync(dir)) {
    if (!f.startsWith('imports') || !f.endsWith('.go')) continue
    for (const m of read(join(dir, f)).matchAll(/_\s+"([^"]+)"/g)) {
      if (m[1].startsWith(`${goModule}/`)) out.add(m[1].slice(goModule.length + 1))
    }
  }
  return out
}

const linked = linkedPackages()
const internalPkgs = walkDirs(join(engineDir, 'internal'))
  .map((d) => loadPackage(rel(d)))
  .filter(Boolean)

/** package → owners it registers (linked packages only). */
const registered = new Map()
const unlinkedRegistrations = []
for (const pkg of internalPkgs) {
  const owners = []
  for (const file of pkg.files) {
    for (const m of file.masked.matchAll(/\b(RegisterCharFunc|RegisterWeaponFunc|RegisterSetFunc)\(\s*keys\.(\w+)/g)) {
      const reg = REGISTER_KINDS[m[1]]
      const key = reg.enumMap.get(m[2])
      if (!key) throw new Error(`${file.rel}: ${m[1]}(keys.${m[2]}): not in the enum`)
      owners.push({ kind: reg.kind, key })
    }
  }
  if (owners.length === 0) continue
  if (linked.has(pkg.rel)) registered.set(pkg.rel, owners)
  else unlinkedRegistrations.push(pkg.rel)
}

/** Engine-internal packages a package imports, transitively. */
function importClosure(pkgRel, seen = new Set()) {
  const pkg = loadPackage(pkgRel)
  if (!pkg) return seen
  for (const file of pkg.files) {
    for (const [, path] of file.importsRaw) {
      if (!path.startsWith(`${goModule}/internal/`)) continue
      const target = path.slice(goModule.length + 1)
      if (seen.has(target)) continue
      seen.add(target)
      importClosure(target, seen)
    }
  }
  return seen
}
/** shared package → registering packages that import it (directly or not). */
const importedBy = new Map()
for (const pkgRel of registered.keys()) {
  for (const dep of importClosure(pkgRel)) {
    if (!importedBy.has(dep)) importedBy.set(dep, [])
    importedBy.get(dep).push(pkgRel)
  }
}

/** Exported identifiers declared at the top level of a file (functions, types, consts, vars; not methods). */
function exportedIdents(file) {
  const names = new Set()
  for (const m of file.masked.matchAll(/^(?:func|type|const|var)\s+([A-Z]\w*)/gm)) names.add(m[1])
  for (const m of file.masked.matchAll(/^(?:const|var)\s*\(/gm)) {
    const end = closeParen(file.masked, file.masked.indexOf('(', m.index))
    for (const e of file.masked.slice(m.index, end).matchAll(/^\s*([A-Z]\w*)\b/gm)) names.add(e[1])
  }
  return names
}

/**
 * Owners of a call in `file`: its package's registrations; for a shared package, those of the registering packages
 * importing it — narrowed, when the file declares exported identifiers, to the direct importers that use one of them
 * (weapons/common/blackcliff.go → the Blackcliff weapons calling common.NewBlackcliff).
 */
function ownersAt(file) {
  const pkgRel = file.pkg.rel
  let owners = registered.get(pkgRel)
  if (!owners) {
    const exported = exportedIdents(file)
    const users = (importedBy.get(pkgRel) ?? []).filter((r) => {
      if (exported.size === 0) return true
      const importer = loadPackage(r)
      const direct = importer.files.filter((f) => [...importsOf(f)].some(([, target]) => target === pkgRel))
      if (direct.length === 0) return true
      return direct.some((f) => {
        const alias = [...importsOf(f)].find(([, target]) => target === pkgRel)[0]
        return [...exported].some((name) => new RegExp(`\\b${alias}\\s*\\.\\s*${name}\\b`).test(f.masked))
      })
    })
    owners = users.flatMap((r) => registered.get(r))
  }
  const byId = new Map(owners.map((o) => [ownerId(o), o]))
  return [...byId.values()]
}
const ownerId = (o) => `${KIND_CODE[o.kind]}${o.key}`

// ---------------------------------------------------------------------------------------------------------------
// Calls

const FILE_PARTS = {
  'asc.go': 'passive',
  'cons.go': 'cons',
  'skill.go': 'skill',
  'burst.go': 'burst',
  'attack.go': 'attack',
  'charge.go': 'charge',
  'aimed.go': 'charge',
  'plunge.go': 'plunge',
}
/** "-c2", "c2-", "-a4" … in the key text; or a name with the constellation glued on ("beidouc6", "kleec2"). */
const KEY_TEXT_PART = /(?:^|[-_.*])(c[1-6]|a[014])(?=[-_.*]|$)|^[a-z]+(c[1-6])$/
const IDENT_PART = /^(?:(c[1-6]|a[014])(?![0-9])|(skill|burst|attack|charge|plunge)(?![a-z]))/i

/** Character part: from the key text, else the identifiers it came through, else the call's file name. */
function characterPart(pattern, idents, fileBase) {
  const textMatch = KEY_TEXT_PART.exec(pattern)
  const fromKey = textMatch?.[1] ?? textMatch?.[2]
  if (fromKey) return fromKey
  for (const name of idents) {
    const m = IDENT_PART.exec(name)
    if (m) return (m[1] ?? m[2]).toLowerCase()
  }
  return FILE_PARTS[fileBase]
}

const stats = {
  calls: 0,
  callsUsed: 0,
  unresolved: [],
  osim: 0,
  unsupported: [],
  ownerless: new Map(), // key pattern → package
  shortTemplates: [],
}
/** key pattern ("*" = dynamic) → { owners: Map<ownerId, { owner, parts: (string|undefined)[] }>, sites } */
const keys = new Map()

function collectCalls(pkg, ownerAt) {
  for (const file of pkg.files) {
    for (const m of file.masked.matchAll(/\bmodifier\s*\.\s*NewBase(?:WithHitlag)?\s*\(/g)) {
      stats.calls++
      const start = m.index + m[0].length
      const end = exprEnd(file.masked, start)
      const line = file.masked.slice(0, m.index).split('\n').length
      const site = `${file.rel}:${line}`
      const value = evalRange(file, start, end)
      const patterns = []
      for (const alt of value.alts) {
        if (alt.length === 0) continue
        if (alt.some((p) => p?.includes('*'))) {
          // a literal "*" would read as a template wildcard
          stats.unsupported.push(`${site} ${alt.map((p) => p ?? '…').join('')}`)
          continue
        }
        if (alt.every((p) => p !== WILD)) {
          patterns.push(alt.join(''))
          continue
        }
        const prefix = typeof alt[0] === 'string' ? alt[0] : ''
        if (prefix.length < MIN_TEMPLATE_PREFIX) {
          if (prefix) stats.shortTemplates.push(`${site} ${alt.map((p) => p ?? '*').join('')}`)
          continue
        }
        patterns.push(alt.map((p) => p ?? '*').join(''))
      }
      const usable = patterns.filter((p) => {
        if (p.startsWith('osim-')) {
          stats.osim++
          return false
        }
        // "|" separates keys in the packed table; quotes and backslashes would need escaping there
        if (/[|'"\\\n]/.test(p)) {
          stats.unsupported.push(`${site} ${p}`)
          return false
        }
        return true
      })
      if (patterns.length === 0) {
        stats.unresolved.push(`${site}  ${file.src.slice(start, end).trim()}`)
        continue
      }
      if (usable.length === 0) continue
      stats.callsUsed++
      const owners = ownerAt(file, m.index)
      for (const pattern of usable) {
        if (owners.length === 0) {
          stats.ownerless.set(pattern, pkg.rel)
          continue
        }
        if (!keys.has(pattern)) keys.set(pattern, { owners: new Map(), sites: [] })
        const entry = keys.get(pattern)
        entry.sites.push(site)
        for (const owner of owners) {
          const id = ownerId(owner)
          if (!entry.owners.has(id)) entry.owners.set(id, { owner, parts: [] })
          if (owner.kind === 'character')
            entry.owners.get(id).parts.push(characterPart(pattern, value.idents, file.base))
        }
      }
    }
  }
}

for (const pkg of internalPkgs) {
  if (pkg.rel.startsWith('internal/tests')) continue
  collectCalls(pkg, (file) => ownersAt(file))
}

// Elemental resonances: calls inside SetupResonance, element = the enclosing `case attributes.X:`.
{
  const pkg = loadPackage('pkg/simulation')
  collectCalls(pkg, (file, pos) => {
    const fn = /^func SetupResonance\(/m.exec(file.masked)
    if (!fn) return []
    const body = file.blocks.find((b) => b.open > fn.index)
    if (!body || pos < body.open || pos > body.close) return []
    const cases = [...file.masked.slice(body.open, pos).matchAll(/\bcase\s+attributes\.(\w+)\s*:/g)]
    const element = ELEMENTS.get(cases.at(-1)?.[1])
    return element ? [{ kind: 'resonance', key: element }] : []
  })
}

// ---------------------------------------------------------------------------------------------------------------
// Owners per key, ambiguity, output

const exact = new Map() // key → { owner, part }
const templates = new Map()
const ambiguous = []
for (const [pattern, entry] of keys) {
  if (entry.owners.size > 1) {
    ambiguous.push(`${pattern} (${[...entry.owners.keys()].join(', ')})`)
    continue
  }
  const [{ owner, parts }] = entry.owners.values()
  const defined = [...new Set(parts.filter((p) => p !== undefined))]
  const source = { owner, part: defined.length === 1 ? defined[0] : undefined }
  ;(pattern.includes('*') ? templates : exact).set(pattern, source)
}

/** Same matching as buffSources.ts ("*" = one or more characters). */
function templateMatches(template, key) {
  const parts = template.split('*')
  const first = parts[0]
  const last = parts[parts.length - 1]
  if (!key.startsWith(first)) return false
  let pos = first.length
  for (let i = 1; i < parts.length - 1; i++) {
    const idx = key.indexOf(parts[i], pos + 1)
    if (idx === -1) return false
    pos = idx + parts[i].length
  }
  return key.length - last.length >= pos + 1 && key.endsWith(last)
}
// An ambiguous exact key must not fall through to another owner's template at lookup: list it as unknown.
const blocked = ambiguous
  .map((a) => a.slice(0, a.indexOf(' (')))
  .filter((k) => !k.includes('*') && [...templates.keys()].some((t) => templateMatches(t, k)))
  .sort()

const groups = new Map() // "<owner id>|<part>" → { owner, part, keys }
for (const map of [exact, templates]) {
  for (const [key, { owner, part }] of map) {
    const g = `${ownerId(owner)}|${part ?? ''}`
    if (!groups.has(g)) groups.set(g, { owner, part, keys: [] })
    groups.get(g).keys.push(key)
  }
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const lines = [...groups.values()]
  .sort(
    (a, b) =>
      KIND_ORDER[a.owner.kind] - KIND_ORDER[b.owner.kind] ||
      cmp(a.owner.key, b.owner.key) ||
      cmp(a.part ?? '', b.part ?? ''),
  )
  .map((g) => [ownerId(g.owner), g.part ?? '', ...g.keys.sort(cmp)].join('|'))
if (blocked.length) lines.push(['x', '', ...blocked].join('|'))

const out = []
out.push('// Code generated by packages/results/scripts/generate-buff-sources.mjs; DO NOT EDIT.')
out.push('// Regenerate from the repository root: node packages/results/scripts/generate-buff-sources.mjs')
out.push("// Source: modifier.NewBase / NewBaseWithHitlag keys under engine/internal/** (owner = the package's")
out.push('// Register{Char,Weapon,Set}Func, or that of the registering packages using a shared one) and SetupResonance')
out.push('// in engine/pkg/simulation (elemental resonances). Keys with several owners are left out.')
out.push('')
out.push('/**')
out.push(' * One line per owner and part: "<kind><owner key>|<part>|<mod key>|<mod key>…". Kind: c = character,')
out.push(
  ' * w = weapon, s = artifact set, r = elemental resonance (owner key = the element); part: characters only, may be',
)
out.push(
  ' * empty. "x" lists keys of several owners that a template would otherwise claim (they have no owner). A mod key',
)
out.push(
  ` * with "*" is a template, "*" = one or more characters. ${exact.size} exact keys, ${templates.size} templates.`,
)
out.push(' */')
out.push('export const packedBuffSources: readonly string[] = [')
for (const l of lines) out.push(`  '${l}',`)
out.push(']')
const text = `${out.join('\n')}\n`
const outName = relative(repoRoot, outFile).split(sep).join('/')

function report() {
  const ownerless = [...stats.ownerless].map(([k, p]) => `${k} (${p})`).sort()
  console.log(
    `${exact.size} exact keys, ${templates.size} templates, ${lines.length} lines, ${Buffer.byteLength(text)} bytes; ` +
      `${stats.calls} NewBase calls (${stats.callsUsed} used, ${stats.unresolved.length} unresolved, ` +
      `${stats.osim} osim keys skipped, ${stats.unsupported.length} keys with unsupported characters); ` +
      `${ambiguous.length} ambiguous keys dropped` +
      (blocked.length ? ` (${blocked.length} listed as unknown)` : '') +
      `; ${ownerless.length} keys without a character / weapon / set / resonance owner` +
      (unlinkedRegistrations.length ? `; not linked: ${unlinkedRegistrations.join(', ')}` : ''),
  )
  if (!verbose) return
  console.log(`\nunresolved calls (${stats.unresolved.length}):\n  ${stats.unresolved.join('\n  ')}`)
  console.log(`\nambiguous keys (${ambiguous.length}):\n  ${ambiguous.sort().join('\n  ')}`)
  console.log(`\nownerless keys (${ownerless.length}):\n  ${ownerless.join('\n  ')}`)
  console.log(
    `\ntemplates with a too short prefix (${stats.shortTemplates.length}):\n  ${stats.shortTemplates.join('\n  ')}`,
  )
  console.log(`\nunsupported characters (${stats.unsupported.length}):\n  ${stats.unsupported.join('\n  ')}`)
  console.log(
    `\ntemplates (${templates.size}):\n  ${[...templates].map(([t, s]) => `${t} → ${ownerId(s.owner)} ${s.part ?? ''}`).join('\n  ')}`,
  )
}

if (process.argv.includes('--check')) {
  // Used by buffSources.test.ts: fails when engine/ changed and the generated file was not refreshed.
  let current = ''
  try {
    current = read(outFile)
  } catch {}
  if (current !== text) {
    console.error(
      `${outName} is out of date with engine/; run: node packages/results/scripts/generate-buff-sources.mjs`,
    )
    process.exit(1)
  }
  console.log(`${outName} is up to date`)
  process.exit(0)
}

writeFileSync(outFile, text)
console.log(`wrote ${outName}`)
report()
