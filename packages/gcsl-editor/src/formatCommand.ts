// Format the rotation with gcsim's formatter, changing only whitespace (as gcsim's formatDocument).
import { indentUnit } from '@codemirror/language'
import type { ChangeSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { editableRange } from './doc'
import { formatGcsim, isSpace, sameTokens } from './language/format'

/** gcsim's formatter; `indent` defaults to two spaces. */
export function formatGcsl(src: string, indent = '  '): string {
  return formatGcsim(src, { indent })
}

function changedPart(gap: string, next: string, from: number): ChangeSpec[] {
  if (gap === next) return []
  let head = 0
  while (head < gap.length && gap[head] === next[head]) head++
  let tail = 0
  while (
    tail < gap.length - head &&
    tail < next.length - head &&
    gap[gap.length - 1 - tail] === next[next.length - 1 - tail]
  )
    tail++
  return [{ from: from + head, to: from + gap.length - tail, insert: next.slice(head, next.length - tail) }]
}

/** Whitespace-only changes that turn `src` into `out` (same tokens), offset by `base`. */
export function whitespaceChanges(src: string, out: string, base = 0): ChangeSpec[] {
  const changes: ChangeSpec[] = []
  let i = 0
  let j = 0
  while (i < src.length || j < out.length) {
    const from = i
    const start = j
    while (isSpace(src[i])) i++
    while (isSpace(out[j])) j++
    changes.push(...changedPart(src.slice(from, i), out.slice(start, j), base + from))
    i++
    j++
  }
  return changes
}

/** Formats the editable rotation. Returns false when nothing changed (or tokens would change). */
export function formatRotation(view: EditorView): boolean {
  const { from, to } = editableRange(view.state)
  const src = view.state.doc.sliceString(from, to)
  let out = formatGcsl(src, view.state.facet(indentUnit))
  // Keep the rotation's own trailing newline convention (the formatter always ends with one).
  if (!src.endsWith('\n') && out.endsWith('\n')) out = out.slice(0, -1)
  if (out === src || !sameTokens(src, out)) return false
  view.dispatch({ changes: whitespaceChanges(src, out, from), userEvent: 'format' })
  return true
}
