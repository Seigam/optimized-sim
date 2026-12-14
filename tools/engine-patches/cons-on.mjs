#!/usr/bin/env node
// Rewrites constellation checks in engine/internal/characters/** to go through
// CharWrapper.ConsOn(n) (engine/OSIM.md §5.5: constellation switches), so a constellation a
// character correction switches off is off wherever the character's code checks it.
//
//   node tools/engine-patches/cons-on.mjs            rewrite in place, print a report
//   node tools/engine-patches/cons-on.mjs --check    exit 1 if anything is left to rewrite
//
// Re-runnable and idempotent: run it again after every upstream sync (engine/OSIM-CHANGES.md).
// Rewrites, where X is the receiver (c, c.char, s.c …) and N an integer literal:
//
//   X.Base.Cons <  N   →  !X.ConsOn(N)
//   X.Base.Cons >= N   →  X.ConsOn(N)
//   X.Base.Cons >  N   →  X.ConsOn(N+1)
//   X.Base.Cons <= N   →  !X.ConsOn(N+1)
//   X.Base.Cons == 6   →  X.Base.Cons == 6 && X.ConsOn(6)   (6 is the last constellation; same result)
//
// Only when the comparison stands alone between &&, ||, parentheses, `if`/`return`/`=`/`,` and
// `{`/`)`/`,`/`;`/end of line, so the rewrite cannot change how the expression groups. Anything
// else (other `==`/`!=`, non-literal operands, indexing such as elevation[c.Base.Cons]) is left
// as it is and listed in the report. ConsOn(n) is exactly `Base.Cons >= n` while no constellation
// is switched off, so the rewrite does not change any result (tools/wasm-build/parity proves it).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const charsDir = path.join(root, 'engine', 'internal', 'characters')
const check = process.argv.includes('--check')

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith('.go')) out.push(p)
  }
  return out
}

// receiver (identifier chain), operator, literal
const CMP = /([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\.Base\.Cons(\s*)(<=|>=|==|!=|<|>)(\s*)(\d+)/g
const ANY = /Base\.Cons\b/g

/** Is the comparison alone between low-precedence neighbours? */
function standsAlone(src, start, end) {
  const before = src.slice(0, start).replace(/[ \t]+$/, '')
  const after = src.slice(end).replace(/^[ \t]+/, '')
  const prevOk =
    /(^|\n)$/.test(before) ||
    /(&&|\|\||[(,{:;!]|[^=!<>]=|\bif|\breturn|\bcase)$/.test(before)
  const nextOk = /^($|\n|\/\/|&&|\|\||[){},;:])/.test(after)
  // `!` directly before would apply to the receiver only; never seen, but be safe
  return prevOk && nextOk && !/!$/.test(before)
}

function rewriteFile(file, report) {
  const src = fs.readFileSync(file, 'utf8')
  const rel = path.relative(root, file).replaceAll('\\', '/')
  let out = ''
  let last = 0
  let changed = 0
  for (const m of src.matchAll(CMP)) {
    const [whole, recv, , op, , lit] = m
    const start = m.index
    const end = start + whole.length
    // must start at a token boundary (not `x.c.Base.Cons` matched from the middle)
    const prev = start > 0 ? src[start - 1] : ''
    if (/[\w.)\]]/.test(prev)) continue
    const n = Number(lit)
    const line = src.slice(0, start).split('\n').length
    const text = src.slice(src.lastIndexOf('\n', start) + 1, src.indexOf('\n', end) === -1 ? src.length : src.indexOf('\n', end)).trim()
    let repl = null
    if (standsAlone(src, start, end)) {
      if (op === '<') repl = `!${recv}.ConsOn(${n})`
      else if (op === '>=') repl = `${recv}.ConsOn(${n})`
      else if (op === '>') repl = `${recv}.ConsOn(${n + 1})`
      else if (op === '<=') repl = `!${recv}.ConsOn(${n + 1})`
      else if (op === '==' && n === 6) {
        // already rewritten?
        const after = src.slice(end)
        if (new RegExp(`^\\s*&&\\s*${recv.replaceAll('.', '\\.')}\\.ConsOn\\(6\\)`).test(after)) {
          report.done.push({ file: rel, line, text })
          continue
        }
        repl = `${recv}.Base.Cons == 6 && ${recv}.ConsOn(6)`
      }
    }
    if (repl === null) {
      report.left.push({ file: rel, line, text })
      continue
    }
    out += src.slice(last, start) + repl
    last = end
    changed++
    report.rewritten.push({ file: rel, line, op, from: whole, to: repl })
  }
  out += src.slice(last)

  // every Base.Cons that is not part of a comparison we handled (assignments in tests, indexing …)
  const handled = new Set()
  for (const m of out.matchAll(CMP)) handled.add(m.index + m[0].indexOf('Base.Cons'))
  for (const m of out.matchAll(ANY)) {
    if (handled.has(m.index)) continue
    const line = out.slice(0, m.index).split('\n').length
    const text = out.slice(out.lastIndexOf('\n', m.index) + 1, out.indexOf('\n', m.index) === -1 ? out.length : out.indexOf('\n', m.index)).trim()
    report.other.push({ file: rel, line, text })
  }

  if (changed > 0 && !check) fs.writeFileSync(file, out)
  return changed
}

const report = { rewritten: [], left: [], other: [], done: [] }
let files = 0
for (const f of walk(charsDir).sort()) {
  if (rewriteFile(f, report) > 0) files++
}

const byOp = {}
for (const r of report.rewritten) byOp[r.op] = (byOp[r.op] ?? 0) + 1
console.log(
  `[cons-on] ${check ? 'would rewrite' : 'rewrote'} ${report.rewritten.length} comparison(s) in ${files} file(s)` +
    (report.rewritten.length ? ` (${Object.entries(byOp).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''),
)
if (report.done.length) console.log(`[cons-on] ${report.done.length} \`== 6\` check(s) already rewritten`)
const leftAll = [...report.left, ...report.other.filter((o) => !/\.Base\.Cons\s*=[^=]/.test(o.text))]
if (leftAll.length) {
  console.log(`[cons-on] left as is (${leftAll.length}):`)
  for (const l of leftAll) console.log(`  ${l.file}:${l.line}  ${l.text}`)
}
if (process.argv.includes('--verbose')) for (const r of report.rewritten) console.log(`  ${r.file}:${r.line}  ${r.from}  →  ${r.to}`)
if (check && report.rewritten.length > 0) process.exit(1)
