// The editor document is the full config: a locked prefix (setup, experiment, options and any
// generated lines before the rotation), the editable rotation, and a locked suffix (lines after
// the rotation region; usually none). Only the rotation can be edited.
import {
  Annotation,
  type ChangeSpec,
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import type { LockedConfig } from './types'

export interface ComposedDoc {
  doc: string
  /** characters before the rotation (the prefix ends with a newline when it is not empty) */
  prefixLen: number
  /** characters after the rotation (a newline + the suffix lines, or 0) */
  suffixLen: number
  /** 1-based doc line where the rotation starts */
  firstRotationLine: number
  /** the locked text before / after the rotation */
  prefix: string
  suffix: string
}

function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  // "a\nb\n" → the empty string after the last newline is not a line of the config.
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** Splits the generated config around its rotation region and puts `rotation` in between. */
export function composeDoc(locked: LockedConfig | null, rotation: string): ComposedDoc {
  if (!locked) return { doc: rotation, prefixLen: 0, suffixLen: 0, firstRotationLine: 1, prefix: '', suffix: '' }
  const lines = locked.text === '' ? [] : splitLines(locked.text)
  const r = locked.regions.rotation
  const from = Math.max(1, Math.min(r.from, lines.length + 1))
  const suffixStart = Math.max(from - 1, Math.min(r.to, lines.length))
  const prefixLines = lines.slice(0, from - 1)
  const suffixLines = lines.slice(suffixStart)
  const prefix = prefixLines.length ? `${prefixLines.join('\n')}\n` : ''
  const suffix = suffixLines.length ? `\n${suffixLines.join('\n')}` : ''
  return {
    doc: prefix + rotation + suffix,
    prefixLen: prefix.length,
    suffixLen: suffix.length,
    firstRotationLine: prefixLines.length + 1,
    prefix,
    suffix,
  }
}

/** The rotation part of a composed document. */
export function rotationOf(doc: string, prefixLen: number, suffixLen: number): string {
  return doc.slice(prefixLen, doc.length - suffixLen)
}

// ---------------------------------------------------------------------------
// Lock state
// ---------------------------------------------------------------------------

export interface LockInfo {
  prefixLen: number
  suffixLen: number
  firstRotationLine: number
  /** number of lines in the locked suffix (0 = none) */
  suffixLines: number
  regions: LockedConfig['regions'] | null
  /** prefix line → source note (suffix notes are keyed by their offset from the suffix start, 1-based) */
  prefixSources: Record<number, string>
  suffixSources: Record<number, string>
  /** collapsed setup fold: doc lines (prefix lines never move) */
  fold: { from: number; to: number } | null
  /** whether the fold is open */
  expanded: boolean
}

export const emptyLock: LockInfo = {
  prefixLen: 0,
  suffixLen: 0,
  firstRotationLine: 1,
  suffixLines: 0,
  regions: null,
  prefixSources: {},
  suffixSources: {},
  fold: null,
  expanded: false,
}

/** Replaces the lock info (sent together with the change that rewrites the locked text). */
export const setLock = StateEffect.define<LockInfo>()
/** Opens / closes the collapsed setup lines. */
export const setFoldExpanded = StateEffect.define<boolean>()

export const lockField = StateField.define<LockInfo>({
  create: () => emptyLock,
  update(value, tr) {
    let next = value
    for (const e of tr.effects) {
      if (e.is(setLock)) next = { ...e.value, expanded: next.expanded }
      else if (e.is(setFoldExpanded)) next = { ...next, expanded: e.value }
    }
    return next
  },
})

/** Changes carrying this annotation may rewrite the locked text (prop updates). */
export const lockBypass = Annotation.define<boolean>()

/** Lines of the setup region (first line is the header) that fold away when collapsed. */
export function setupFoldRange(
  lines: readonly string[],
  setup: { from: number; to: number },
  minLines = 9,
): { from: number; to: number } | null {
  const { from, to } = setup
  if (to - from + 1 < minLines) return null
  const text = (n: number) => lines[n - 1] ?? ''
  const firstToken = (n: number) => /^\s*([A-Za-z_][\w-]*)/.exec(text(n))?.[1] ?? ''
  let start = from
  while (start <= to && (text(start).trim() === '' || text(start).trim().startsWith('#'))) start++
  if (start > to) return null
  const key = firstToken(start)
  let cut = start + 1
  while (cut <= to && text(cut).trim() !== '' && firstToken(cut) === key) cut++
  if (to - cut + 1 < 2) return null
  return { from: cut, to }
}

/** Builds the lock info for a composed doc. */
export function lockInfoFor(locked: LockedConfig | null, composed: ComposedDoc): LockInfo {
  if (!locked) return { ...emptyLock }
  const prefixLines = composed.firstRotationLine - 1
  const suffixLines = composed.suffix ? composed.suffix.split('\n').length - 1 : 0
  const textLines = locked.text === '' ? [] : splitLines(locked.text)
  const totalLines = textLines.length
  const prefixSources: Record<number, string> = {}
  const suffixSources: Record<number, string> = {}
  for (const [k, v] of Object.entries(locked.lineSources ?? {})) {
    const n = Number(k)
    if (!Number.isFinite(n) || !v) continue
    if (n <= prefixLines) prefixSources[n] = v
    else if (n > totalLines - suffixLines) suffixSources[n - (totalLines - suffixLines)] = v
  }
  const setup = locked.regions.setup
  const fold =
    setup.to <= prefixLines
      ? setupFoldRange(textLines, setup)
      : setupFoldRange(textLines, { from: setup.from, to: Math.min(setup.to, prefixLines) })
  return {
    prefixLen: composed.prefixLen,
    suffixLen: composed.suffixLen,
    firstRotationLine: composed.firstRotationLine,
    suffixLines,
    regions: locked.regions,
    prefixSources,
    suffixSources,
    fold,
    expanded: false,
  }
}

/** [from, to] document positions of the editable rotation. */
export function editableRange(state: EditorState): { from: number; to: number } {
  const lock = state.field(lockField, false) ?? emptyLock
  return { from: lock.prefixLen, to: state.doc.length - lock.suffixLen }
}

/** Current rotation text of an editor state. */
export function rotationOfState(state: EditorState): string {
  const { from, to } = editableRange(state)
  return state.doc.sliceString(from, to)
}

/** First line number of the locked suffix in the current doc, or null. */
export function suffixStartLine(state: EditorState): number | null {
  const lock = state.field(lockField, false) ?? emptyLock
  if (!lock.suffixLines) return null
  return state.doc.lines - lock.suffixLines + 1
}

/**
 * `insert` without the copy of the locked text `head` it starts with (a DOM-read diff that began inside the locked
 * prefix). The diff may also have shifted the newline that starts `head` (seen in practice with large pastes: the
 * insert starts at the next line's text), so a copy without its leading newlines counts too. Anything else is left
 * as it is.
 */
export function withoutLockedHead(insert: string, head: string): string {
  if (!head) return insert
  if (insert.startsWith(head)) return insert.slice(head.length)
  const trimmed = head.replace(/^\n+/, '')
  if (trimmed && insert.startsWith(trimmed)) return insert.slice(trimmed.length)
  return insert
}

/** `insert` without the copy of the locked suffix text `tail` it ends with (see withoutLockedHead). */
export function withoutLockedTail(insert: string, tail: string): string {
  if (!tail) return insert
  if (insert.endsWith(tail)) return insert.slice(0, insert.length - tail.length)
  const trimmed = tail.replace(/\n+$/, '')
  if (trimmed && insert.endsWith(trimmed)) return insert.slice(0, insert.length - trimmed.length)
  return insert
}

/**
 * Keeps edits inside the rotation. Changes that touch locked text are clamped to the editable
 * window (select-all + type replaces only the rotation); changes entirely in locked text are
 * dropped. Insertions exactly at the window edges are allowed.
 */
export const lockFilter = EditorState.transactionFilter.of(
  (tr: Transaction): TransactionSpec | readonly TransactionSpec[] => {
    if (!tr.docChanged || tr.annotation(lockBypass)) return tr
    const lock = tr.startState.field(lockField, false)
    if (!lock || (lock.prefixLen === 0 && lock.suffixLen === 0)) return tr
    const lo = lock.prefixLen
    const hi = tr.startState.doc.length - lock.suffixLen
    let touched = false
    const kept: { from: number; to: number; insert: string }[] = []
    const before = tr.startState.doc
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      let insert = inserted.toString()
      if (fromA >= lo && toA <= hi) {
        kept.push({ from: fromA, to: toA, insert })
        return
      }
      touched = true
      const from = Math.max(fromA, lo)
      const to = Math.min(toA, hi)
      if (from > to) return
      if (fromA === toA) return // a pure insertion outside the window
      // A change read from the DOM (a large paste) is a text diff: with repeated lines it can start inside the locked
      // prefix (or end inside the suffix) and carry that locked text in its insert. Keep only the part for the window,
      // or the generated lines would be copied into the rotation.
      if (fromA < lo) insert = withoutLockedHead(insert, before.sliceString(fromA, Math.min(lo, toA)))
      if (toA > hi) insert = withoutLockedTail(insert, before.sliceString(Math.max(hi, fromA), toA))
      if (from === to && insert === '') return
      kept.push({ from, to, insert })
    })
    if (!touched) return tr
    const userEvent = tr.annotation(Transaction.userEvent)
    const addToHistory = tr.annotation(Transaction.addToHistory)
    const annotations = [
      ...(userEvent !== undefined ? [Transaction.userEvent.of(userEvent)] : []),
      ...(addToHistory !== undefined ? [Transaction.addToHistory.of(addToHistory)] : []),
    ]
    if (kept.length === 0) return { annotations, effects: tr.effects }
    const changes: ChangeSpec[] = kept
    const changeSet = tr.startState.changes(changes)
    const last = kept[kept.length - 1]
    const spec: TransactionSpec = {
      changes: changeSet,
      annotations,
      effects: tr.effects,
      scrollIntoView: tr.scrollIntoView,
    }
    if (tr.selection && last) {
      const end = changeSet.mapPos(last.to, 1)
      return {
        ...spec,
        selection: tr.selection.main.empty ? EditorSelection.cursor(end) : tr.startState.selection.map(changeSet),
      }
    }
    return spec
  },
)
