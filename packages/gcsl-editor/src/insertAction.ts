// "Add action" from the side panel: put `action` for a character where the cursor is.
import { indentUnit } from '@codemirror/language'
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state'
import { charactersField, findCharacter } from './context'
import { editableRange } from './doc'

function stripComment(text: string): string {
  const i = text.search(/#|\/\//)
  return i < 0 ? text : text.slice(0, i)
}

/** Indentation for a new statement line after `lineText` (one level deeper after an opening brace). */
function indentAfter(state: EditorState, lineText: string): string {
  const base = /^\s*/.exec(lineText)?.[0] ?? ''
  return stripComment(lineText).trimEnd().endsWith('{') ? base + state.facet(indentUnit) : base
}

/** Indentation for an empty line: that of the closest non-empty rotation line above (deeper after "{"). */
function indentForEmpty(state: EditorState, lineNo: number, from: number): string {
  for (let n = lineNo - 1; n >= 1; n--) {
    const line = state.doc.line(n)
    if (line.to < from) break
    if (line.text.trim() !== '') return indentAfter(state, line.text)
  }
  return ''
}

/**
 * The change for "add `action` of `characterKey`":
 * - the cursor is in a statement of that character that is not closed yet on this line → append `, action`
 *   (or ` action` right after the key);
 * - the cursor line is empty → `key action;`;
 * - otherwise → a new line `key action;` below the cursor line.
 * Outside the rotation the statement goes on a new line at the end of the rotation.
 */
export function actionInsertion(state: EditorState, characterKey: string, action: string): TransactionSpec {
  const { from, to } = editableRange(state)
  const sel = state.selection.main
  const inside = sel.head >= from && sel.head <= to
  const statement = `${characterKey} ${action};`
  if (!inside) {
    const before = state.sliceDoc(from, to)
    const sep = before === '' || before.endsWith('\n') ? '' : '\n'
    const insert = `${sep}${statement}`
    return { changes: { from: to, insert }, selection: EditorSelection.cursor(to + insert.length) }
  }
  const line = state.doc.lineAt(sel.head)
  const text = line.text
  if (text.trim() === '') {
    const indent = text === '' ? indentForEmpty(state, line.number, from) : ''
    const insert = `${indent}${statement}`
    return {
      changes: { from: sel.head, to: sel.head, insert },
      selection: EditorSelection.cursor(sel.head + insert.length),
    }
  }
  // Statement around the cursor on this line: from the last ; { } before the cursor to the next ; after it.
  const beforeCursor = stripComment(text.slice(0, sel.head - line.from))
  const start =
    Math.max(beforeCursor.lastIndexOf(';'), beforeCursor.lastIndexOf('{'), beforeCursor.lastIndexOf('}')) + 1
  const stmtBefore = beforeCursor.slice(start)
  const head = /^\s*([A-Za-z_][\w-]*)/.exec(stmtBefore)?.[1] ?? ''
  const characters = state.field(charactersField, false) ?? []
  const target = findCharacter(characters, characterKey)
  const same = head !== '' && (head === characterKey || (target !== null && findCharacter(characters, head) === target))
  if (same) {
    // Append at the end of the statement's action list (before its ";" if it has one on this line).
    const rest = stripComment(text.slice(sel.head - line.from))
    const semi = rest.indexOf(';')
    const endInLine = semi >= 0 ? sel.head - line.from + semi : stripComment(text).trimEnd().length
    const listText = text.slice(start, endInLine).trimEnd()
    const at = line.from + start + listText.length
    const onlyKey = listText.trim() === head
    const endsWithComma = listText.endsWith(',')
    const insert = onlyKey ? ` ${action}` : endsWithComma ? ` ${action}` : `, ${action}`
    const needsSemi = semi < 0
    // swallow the spaces after the list; keep one before a trailing comment
    const after = text.slice(at - line.from)
    const gap = /^[ \t]*/.exec(after)?.[0].length ?? 0
    const commentNext = /^(#|\/\/)/.test(after.slice(gap))
    const full = `${needsSemi ? `${insert};` : insert}${commentNext ? ' ' : ''}`
    return { changes: { from: at, to: at + gap, insert: full }, selection: EditorSelection.cursor(at + insert.length) }
  }
  const insert = `\n${indentAfter(state, text)}${statement}`
  return { changes: { from: line.to, insert }, selection: EditorSelection.cursor(line.to + insert.length) }
}
