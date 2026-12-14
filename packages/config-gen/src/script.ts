// Setup statements written in the rotation text. gcsim reads the whole config as one program, so a pasted
// gcsim config brings its own `<char> char|add …;`, `target …;`, `energy …;` and `options …;` lines. config-gen
// leaves out what the script already declares (buildTeamConfig), so the team runs as the pasted config does
// in gcsim instead of declaring every character, enemy and option twice.
//
// Also the "decorative line" helpers: gcsim's lexer only treats `#` and `//` as comments, so a line such as
// `---------- OPENER ----------` is read as minus signs and joins the next statement.

export type ScriptSetupKind = 'char' | 'add' | 'target' | 'energy' | 'options'

export interface ScriptSetupStatement {
  kind: ScriptSetupKind
  /** character name as written (`keq`); char / add only */
  name?: string
  /** 1-based first and last line in the rotation text */
  line: number
  endLine: number
  /** offsets in the rotation text: the first token … after the closing `;` */
  from: number
  to: number
}

/** Values the script's `options` lines set (gcsim: per key, the later statement wins). */
export interface ScriptOptionValues {
  iterations?: number
  swapDelay?: number
}

export interface ScriptSetupScan {
  statements: ScriptSetupStatement[]
  /** names declared with `<name> char …;` (as written), first appearance order */
  characters: string[]
  target: boolean
  energy: boolean
  /** null when the script has no `options` line */
  options: ScriptOptionValues | null
}

interface Tok {
  text: string
  kind: 'word' | 'str' | 'punct'
  from: number
  to: number
  line: number
}

const WORD = /[\p{L}\p{N}_.%]/u

/** A line of only `---` / `===` / `***` runs and text (no statement): reads as operators in gcsim. */
export function isDecorativeLine(line: string): boolean {
  return /^\s*[-=*]{2,}/.test(line) && !/[;{}]/.test(line)
}

/** A line whose code starts with `-`, `=` or `*` and does not end a statement (it runs into the next line). */
export function decorationChar(line: string): '-' | '=' | '*' | undefined {
  const t = line.trim()
  const c = t[0]
  if (c !== '-' && c !== '=' && c !== '*') return undefined
  if (/[;{}]/.test(stripLineComment(t))) return undefined
  return c
}

function stripLineComment(line: string): string {
  let inString = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inString = !inString
    if (inString) continue
    if (c === '#' || (c === '/' && line[i + 1] === '/')) return line.slice(0, i)
  }
  return line
}

/** Tokens of the rotation at gcsim's level of detail that the scan needs (comments, strings and decorative lines skipped). */
function tokenize(text: string): Tok[] {
  const out: Tok[] = []
  let line = 1
  let i = 0
  let lineStart = true
  while (i < text.length) {
    if (lineStart) {
      lineStart = false
      const end = text.indexOf('\n', i)
      const lineText = text.slice(i, end < 0 ? text.length : end)
      // decorative lines are skipped so the scan does not depend on them being fixed first
      if (isDecorativeLine(lineText)) {
        i = end < 0 ? text.length : end
        continue
      }
    }
    const c = text[i] ?? ''
    if (c === '\n') {
      line++
      i++
      lineStart = true
      continue
    }
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (c === '#' || (c === '/' && text[i + 1] === '/')) {
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end
      continue
    }
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"' && text[j] !== '\n') j++
      out.push({ text: text.slice(i, j + 1), kind: 'str', from: i, to: Math.min(j + 1, text.length), line })
      i = j + 1
      continue
    }
    if (WORD.test(c)) {
      let j = i + 1
      while (j < text.length && WORD.test(text[j] ?? '')) j++
      out.push({ text: text.slice(i, j), kind: 'word', from: i, to: j, line })
      i = j
      continue
    }
    out.push({ text: c, kind: 'punct', from: i, to: i + 1, line })
    i++
  }
  return out
}

// gcsim keywords and character names are case-sensitive (lowercase), so the scan compares them as written
const isWord = (t: Tok | undefined, text?: string): t is Tok =>
  t !== undefined && t.kind === 'word' && (text === undefined || t.text === text)

function optionValues(stmt: Tok[], into: ScriptOptionValues): void {
  for (let k = 1; k + 2 < stmt.length; k++) {
    const key = stmt[k]
    const eq = stmt[k + 1]
    const val = stmt[k + 2]
    if (!isWord(key) || eq?.text !== '=' || !val) continue
    const n = Number(val.text)
    switch (key.text) {
      case 'iteration':
        if (Number.isInteger(n) && n > 0) into.iterations = n
        break
      case 'swap_delay':
        if (Number.isInteger(n) && n >= 0) into.swapDelay = n
        break
      case 'frame_defaults':
        if (val.text === 'human') into.swapDelay = 8 // gcsim: frame_defaults=human sets the swap delay to 8
        break
      default:
    }
  }
}

/**
 * Top-level setup statements of a rotation: `<name> char|add …;`, `target …;`, `energy …;`, `options …;`.
 * Statements inside blocks (`while`, `if`, `fn` …) are not setup. `hurt` and `set_*` are left alone.
 */
export function scanScriptSetup(rotation: string): ScriptSetupScan {
  const toks = tokenize(rotation)
  const statements: ScriptSetupStatement[] = []
  const characters: string[] = []
  let target = false
  let energy = false
  let options: ScriptOptionValues | null = null
  let depth = 0
  let cur: Tok[] = []
  let inBlock = false

  const finish = (end: Tok) => {
    const stmt = cur
    cur = []
    const t0 = stmt[0]
    if (!isWord(t0)) return
    const at = { line: t0.line, endLine: end.line, from: t0.from, to: end.to }
    const head = t0.text
    if (head === 'target') {
      target = true
      statements.push({ kind: 'target', ...at })
      return
    }
    if (head === 'energy') {
      energy = true
      statements.push({ kind: 'energy', ...at })
      return
    }
    if (head === 'options') {
      options ??= {}
      optionValues(stmt, options)
      statements.push({ kind: 'options', ...at })
      return
    }
    const t1 = stmt[1]
    if (isWord(t1, 'char') || isWord(t1, 'add')) {
      const kind = t1.text as 'char' | 'add'
      statements.push({ kind, name: head, ...at })
      if (kind === 'char' && !characters.includes(head)) characters.push(head)
    }
  }

  for (const t of toks) {
    if (t.text === '{' && t.kind === 'punct') {
      if (depth === 0) {
        inBlock = true
        cur = []
      }
      depth++
      continue
    }
    if (t.text === '}' && t.kind === 'punct') {
      depth = Math.max(0, depth - 1)
      if (depth === 0) {
        inBlock = false
        cur = []
      }
      continue
    }
    if (depth > 0 || inBlock) continue
    if (t.text === ';' && t.kind === 'punct') {
      finish(t)
      continue
    }
    cur.push(t)
  }
  return { statements, characters, target, energy, options }
}

/** Stable key of what a scan overrides (regenerate the setup only when it changes). */
export function scriptSetupKey(scan: ScriptSetupScan): string {
  return JSON.stringify([scan.characters, scan.target, scan.energy, scan.options])
}

/**
 * The rotation without the setup statements `pick` selects. A line left with only blanks or a comment after
 * the removal is dropped; other lines keep their text.
 */
export function removeSetupStatements(rotation: string, pick: (s: ScriptSetupStatement) => boolean): string {
  const chosen = scanScriptSetup(rotation).statements.filter(pick)
  if (chosen.length === 0) return rotation
  const removed = new Uint8Array(rotation.length)
  for (const s of chosen) removed.fill(1, s.from, s.to)
  // rebuild line by line; a removed line break joins the statement's first and last line
  const lines: { text: string; touched: boolean }[] = []
  let buf = ''
  let touched = false
  for (let i = 0; i < rotation.length; i++) {
    const c = rotation[i] ?? ''
    if (removed[i]) {
      touched = true
      continue
    }
    if (c === '\n') {
      lines.push({ text: buf, touched })
      buf = ''
      touched = false
      continue
    }
    buf += c
  }
  lines.push({ text: buf, touched })
  // drop lines the removal emptied, and blank lines that would double up where a block of statements was
  const out: string[] = []
  let dropped = false
  for (const l of lines) {
    if (l.touched && stripLineComment(l.text).trim() === '') {
      dropped = true
      continue
    }
    const text = l.touched ? l.text.replace(/\s+$/, '') : l.text
    const blank = text.trim() === ''
    if (blank && dropped && (out.length === 0 || out[out.length - 1]?.trim() === '')) continue
    if (!blank) dropped = false
    out.push(text)
  }
  return out.join('\n')
}

/** Rotation lines (1-based) that `commentOutDecorativeLines` would change. */
export function decorativeLines(rotation: string): number[] {
  const out: number[] = []
  rotation.split('\n').forEach((l, i) => {
    if (isDecorativeLine(l)) out.push(i + 1)
  })
  return out
}

/** Prefixes every decorative line with `# ` (same number of lines, so line numbers stay put). */
export function commentOutDecorativeLines(rotation: string): string {
  return rotation
    .split('\n')
    .map((l) => (isDecorativeLine(l) ? l.replace(/^(\s*)/, '$1# ') : l))
    .join('\n')
}

export interface DecorativeHint {
  /** rotation line (1-based) of the line that starts with the operator */
  line: number
  char: '-' | '=' | '*'
  /** the quick fix (commentOutDecorativeLines) handles this line */
  fixable: boolean
}

/**
 * For engine errors on rotation lines `errorLines`: the line the error really comes from when it is a line that
 * starts with `-`, `=` or `*` (the error line itself, or the nearest code line above it; blank and comment lines
 * are skipped). One hint per line.
 */
export function decorativeLineHints(rotation: string, errorLines: readonly number[]): DecorativeHint[] {
  const lines = rotation.split('\n')
  const out: DecorativeHint[] = []
  const add = (ln: number) => {
    const ch = decorationChar(lines[ln - 1] ?? '')
    if (!ch || out.some((h) => h.line === ln)) return
    out.push({ line: ln, char: ch, fixable: isDecorativeLine(lines[ln - 1] ?? '') })
  }
  for (const raw of errorLines) {
    if (raw < 1) continue
    const at = Math.min(raw, lines.length)
    if (decorationChar(lines[at - 1] ?? '')) {
      add(at)
      continue
    }
    for (let k = at - 1; k >= 1; k--) {
      const t = (lines[k - 1] ?? '').trim()
      if (t === '' || t.startsWith('#') || t.startsWith('//')) continue
      add(k)
      break
    }
  }
  return out.sort((a, b) => a.line - b.line)
}

/** "Line 40 starts with '-': gcsim reads it as a minus sign, not a comment. Start comment lines with # or //." */
export function decorativeHintMessage(docLine: number, char: '-' | '=' | '*'): string {
  const what = char === '-' ? 'a minus sign' : 'an operator'
  return `Line ${docLine} starts with '${char}': gcsim reads it as ${what}, not a comment. Start comment lines with # or //.`
}
