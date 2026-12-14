// Post-run diagnostics for the script editor: failed actions of the last run → the rotation lines that
// script those actions ("Xingqiu burst waited for energy …" on `xingqiu skill, burst, attack;`).
import { canonicalCharacterKey, type ResultContext } from './characters'
import { type FailureNote, failureNotes } from './failures'
import { asResult } from './read'

export interface ActionOccurrence {
  /** 1-based line in the config */
  line: number
  /** 1-based column of the action name (or of the character key for whole-statement marks) */
  column: number
  /** length of the marked text */
  length: number
  /** team index (order of `char` lines) */
  charIndex: number
  /** config key as written ("raiden") */
  key: string
  action: string
}

export interface RotationDiagnostic {
  line: number
  column: number
  endColumn: number
  severity: 'warning' | 'info'
  message: string
  charIndex: number
  action: string
  /** trimmed text of the line, to find it again after edits */
  lineText: string
  note: FailureNote
}

const CHAR_LINE = /^\s*([A-Za-z_][\w-]*)\s+char\b/
const STATEMENT_HEAD = /^(\s*)([A-Za-z_][\w-]*)(\s+)/
const ACTION_TOKEN = /^(\s*)([A-Za-z_][\w-]*)/

/** Team keys in config order (`<key> char …` lines), as written in the config. */
export function configTeamKeys(config: string): string[] {
  const out: string[] = []
  for (const line of config.split(/\r?\n/)) {
    const m = CHAR_LINE.exec(stripComment(line))
    if (m?.[1] && !out.includes(m[1])) out.push(m[1])
  }
  return out
}

/** The line without a trailing `#` or `//` comment (string-aware). */
function stripComment(line: string): string {
  let inString = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"' && line[i - 1] !== '\\') inString = !inString
    if (inString) continue
    if (c === '#' || (c === '/' && line[i + 1] === '/')) return line.slice(0, i)
  }
  return line
}

/** Splits at top-level separators (not inside [], (), {} or strings), keeping offsets. */
function splitTop(text: string, sep: string, offset: number): { text: string; offset: number }[] {
  const out: { text: string; offset: number }[] = []
  let depth = 0
  let inString = false
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"' && text[i - 1] !== '\\') inString = !inString
    if (inString) continue
    if (c === '[' || c === '(' || c === '{') depth++
    else if (c === ']' || c === ')' || c === '}') depth = Math.max(0, depth - 1)
    else if (c === sep && depth === 0) {
      out.push({ text: text.slice(start, i), offset: offset + start })
      start = i + 1
    }
  }
  out.push({ text: text.slice(start), offset: offset + start })
  return out
}

/**
 * Every scripted action of a team member: `xingqiu skill, burst, attack;` gives three occurrences. Lines before
 * `fromLine` (setup / experiment) are skipped; `char` / `add` statements are never actions.
 */
export function actionOccurrences(
  config: string,
  opts: { fromLine?: number; teamKeys?: readonly string[] } = {},
): ActionOccurrence[] {
  const keys = opts.teamKeys ?? configTeamKeys(config)
  const canon = keys.map((k) => canonicalCharacterKey(k))
  const indexOf = (k: string) => {
    const i = keys.indexOf(k)
    return i >= 0 ? i : canon.indexOf(canonicalCharacterKey(k))
  }
  const out: ActionOccurrence[] = []
  const lines = config.split(/\r?\n/)
  lines.forEach((raw, i) => {
    const lineNo = i + 1
    if (opts.fromLine !== undefined && lineNo < opts.fromLine) return
    const code = stripComment(raw)
    // statements end at ";" (also split at "{" / "}" so `while 1 { raiden skill; }` works on one line)
    for (const part of splitTop(code.replace(/[{}]/g, ';'), ';', 0)) {
      const head = STATEMENT_HEAD.exec(part.text)
      if (!head) continue
      const [, lead = '', key = '', gap = ''] = head
      const charIndex = indexOf(key)
      if (charIndex < 0) continue
      const restStart = lead.length + key.length + gap.length
      const rest = part.text.slice(restStart)
      const first = ACTION_TOKEN.exec(rest)?.[2]
      if (first === 'char' || first === 'add') continue
      for (const item of splitTop(rest, ',', part.offset + restStart)) {
        const tok = ACTION_TOKEN.exec(item.text)
        if (!tok?.[2]) continue
        out.push({
          line: lineNo,
          column: item.offset + (tok[1]?.length ?? 0) + 1,
          length: tok[2].length,
          charIndex,
          key,
          action: tok[2],
        })
      }
    }
  })
  return out
}

function matches(note: FailureNote, occ: ActionOccurrence): boolean {
  if (occ.charIndex !== note.characterIndex) return false
  switch (note.reason) {
    case 'insufficient_stamina':
      return occ.action === 'charge' || occ.action === 'dash'
    case 'swap_cd':
      return true
    default:
      return occ.action === note.action
  }
}

/**
 * Failed actions of a run, placed on the rotation lines that script them. `config` is the full config the run used
 * (Run.config); `rotationFromLine` (GeneratedConfig.regions.rotation.from) skips setup lines. A failure whose action
 * is not found in the script is left out (it is still in failureNotes / the run warnings).
 */
export function diagnoseRotation(
  result: unknown,
  config: string,
  opts: { rotationFromLine?: number; ctx?: ResultContext } = {},
): RotationDiagnostic[] {
  const text = config || asResult(result).config_file || ''
  const occurrences = actionOccurrences(
    text,
    opts.rotationFromLine !== undefined ? { fromLine: opts.rotationFromLine } : {},
  )
  const lines = text.split(/\r?\n/)
  const out: RotationDiagnostic[] = []
  for (const note of failureNotes(result, opts.ctx)) {
    let hits = occurrences.filter((o) => matches(note, o))
    // swap waits: mark only the first statement of each line that swaps to the character
    if (note.reason === 'swap_cd') {
      const seen = new Set<number>()
      hits = hits.filter((o) => {
        if (seen.has(o.line)) return false
        seen.add(o.line)
        return true
      })
    }
    for (const o of hits) {
      const isSwap = note.reason === 'swap_cd'
      const column = isSwap ? Math.max(1, (lines[o.line - 1] ?? '').search(/\S/) + 1) : o.column
      const length = isSwap ? o.key.length : o.length
      out.push({
        line: o.line,
        column,
        endColumn: column + length,
        severity: note.severity,
        message: note.message,
        charIndex: o.charIndex,
        action: o.action,
        lineText: (lines[o.line - 1] ?? '').trim(),
        note,
      })
    }
  }
  return out.sort((a, b) => a.line - b.line || a.column - b.column)
}

/**
 * Moves diagnostics computed on an older config onto the current one: a diagnostic keeps its line when the text
 * there is unchanged, else it goes to the nearest line with the same text; it is dropped when that text is gone.
 */
export function relocateDiagnostics<T extends { line: number; lineText: string }>(
  diags: readonly T[],
  currentText: string,
): T[] {
  const lines = currentText.split(/\r?\n/).map((l) => l.trim())
  const out: T[] = []
  for (const d of diags) {
    if (lines[d.line - 1] === d.lineText) {
      out.push(d)
      continue
    }
    let best = -1
    lines.forEach((l, i) => {
      if (l === d.lineText && (best < 0 || Math.abs(i + 1 - d.line) < Math.abs(best + 1 - d.line))) best = i
    })
    if (best >= 0) out.push({ ...d, line: best + 1 })
  }
  return out
}
