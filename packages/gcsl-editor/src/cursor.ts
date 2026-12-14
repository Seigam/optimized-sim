// Which character the statement at the cursor belongs to ("Add action · Xiangling").
import type { EditorState } from '@codemirror/state'
import { charactersField, findCharacter } from './context'
import { editableRange } from './doc'
import type { CursorContext } from './types'

function stripComments(text: string): string {
  return text.replace(/(#|\/\/).*$/gm, '')
}

/**
 * First token of the statement around `pos` (text since the last ; { } up to the next ;);
 * for `active <character>` the character.
 */
export function statementHead(state: EditorState, pos: number): string {
  const start = Math.max(0, pos - 2000)
  const before = stripComments(state.sliceDoc(start, pos))
  const cut = Math.max(before.lastIndexOf(';'), before.lastIndexOf('{'), before.lastIndexOf('}')) + 1
  const after = stripComments(state.sliceDoc(pos, Math.min(state.doc.length, pos + 2000)))
  const end = after.search(/[;{}]/)
  const stmt = before.slice(cut) + (end === -1 ? after : after.slice(0, end))
  const m = /^\s*([A-Za-z_][\w-]*)(?:\s+([A-Za-z_][\w-]*))?/.exec(stmt)
  if (!m) return ''
  return m[1] === 'active' ? (m[2] ?? '') : (m[1] ?? '')
}

export function cursorContext(state: EditorState): CursorContext {
  const pos = state.selection.main.head
  const { from, to } = editableRange(state)
  const head = statementHead(state, pos)
  return {
    line: state.doc.lineAt(pos).number,
    character: findCharacter(state.field(charactersField, false) ?? [], head),
    inRotation: pos >= from && pos <= to,
  }
}
