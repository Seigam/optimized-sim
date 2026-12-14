// Issues (engine errors, post-run warnings) → lint diagnostics, line tints and gutter markers.
import { type Diagnostic, setDiagnostics } from '@codemirror/lint'
import { type EditorState, StateEffect, StateField, type Text, type TransactionSpec } from '@codemirror/state'
import type { EditorIssue } from './types'

const LINE_PREFIX = /^\s*ln(\d+)(?::(\d+))?:\s*(.*)$/

/**
 * Engine error text → issues. Handles the engine's `{"error": "…"}` JSON, "ln6:1: message"
 * lines (1-based, full config) and errors without a position (line 0).
 */
export function parseEngineError(message: string | null | undefined): EditorIssue[] {
  if (!message) return []
  let text = message.trim()
  if (text.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (parsed && typeof parsed === 'object' && 'error' in parsed && typeof parsed.error === 'string')
        text = parsed.error
    } catch {
      // not JSON: use as is
    }
  }
  const out: EditorIssue[] = []
  for (const raw of text.split('\n')) {
    const lineText = raw.trim()
    if (lineText === '') continue
    const m = LINE_PREFIX.exec(lineText)
    if (m) {
      const issue: EditorIssue = { line: Number(m[1]), message: m[3] ?? '', severity: 'error', source: 'gcsim' }
      if (m[2]) issue.column = Number(m[2])
      out.push(issue)
    } else {
      out.push({ line: 0, message: lineText, severity: 'error', source: 'gcsim' })
    }
  }
  return out
}

const WORD = /[\w%:.\-[\]=]+/y

/** Document range an issue underlines: the word at its column, else the line's code. */
export function issueRange(doc: Text, issue: EditorIssue): { from: number; to: number } | null {
  if (!(issue.line >= 1 && issue.line <= doc.lines)) return null
  const line = doc.line(issue.line)
  if (issue.column && issue.column >= 1) {
    const offset = Math.min(issue.column - 1, line.length)
    WORD.lastIndex = offset
    const m = WORD.exec(line.text)
    const len = m ? m[0].length : 0
    return { from: line.from + offset, to: line.from + offset + Math.max(len, offset < line.length ? 1 : 0) }
  }
  const text = line.text.replace(/\s*(#|\/\/).*$/, '')
  const start = text.length - text.trimStart().length
  const end = text.trimEnd().length
  if (end <= start) return { from: line.from, to: line.to }
  return { from: line.from + start, to: line.from + end }
}

export function toDiagnostics(doc: Text, issues: readonly EditorIssue[]): Diagnostic[] {
  const out: Diagnostic[] = []
  for (const issue of issues) {
    const range = issueRange(doc, issue)
    if (!range) continue
    out.push({
      ...range,
      severity: issue.severity,
      message: issue.message,
      ...(issue.source ? { source: issue.source } : {}),
    })
  }
  return out
}

export const setIssues = StateEffect.define<readonly EditorIssue[]>()

/** The issues shown in the editor; their lines follow edits until new issues arrive. */
export const issuesField = StateField.define<readonly EditorIssue[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setIssues)) return e.value
    if (!tr.docChanged || value.length === 0) return value
    const before = tr.startState.doc
    return value.map((issue) => {
      if (!(issue.line >= 1 && issue.line <= before.lines)) return issue
      const pos = tr.changes.mapPos(before.line(issue.line).from, 1)
      const line = tr.state.doc.lineAt(pos).number
      return line === issue.line ? issue : { ...issue, line }
    })
  },
})

const RANK = { error: 0, warning: 1, info: 2 } as const

/** The most severe issue on a line, if any. */
export function worstIssueOnLine(issues: readonly EditorIssue[], line: number): EditorIssue | undefined {
  let best: EditorIssue | undefined
  for (const i of issues) {
    if (i.line !== line) continue
    if (!best || RANK[i.severity] < RANK[best.severity]) best = i
  }
  return best
}

/** Transaction spec that stores the issues and shows them as diagnostics. */
export function issuesTransaction(state: EditorState, issues: readonly EditorIssue[]): TransactionSpec {
  const lint = setDiagnostics(state, toDiagnostics(state.doc, issues))
  const effects = lint.effects ? (Array.isArray(lint.effects) ? lint.effects : [lint.effects]) : []
  return { effects: [setIssues.of(issues), ...effects] }
}
