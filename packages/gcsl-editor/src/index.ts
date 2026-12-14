// @osim/gcsl-editor — CodeMirror 6 editor for gcsim's config language (gcsl).
// The generated setup / experiment / options lines are shown read-only around the editable
// rotation; the editor emits only the rotation text. Grammar, keys and formatter come from
// gcsim's own editor package (gcsim-main/ui/packages/editor).

export { cursorContext, statementHead } from './cursor'
export { EXTENSION_NOTE, foldedNames, foldLabel } from './decorations'
export { type ComposedDoc, composeDoc, rotationOf, setupFoldRange } from './doc'
export { formatGcsl } from './formatCommand'
export { GcslEditor, type GcslEditorHandle, type GcslEditorProps } from './GcslEditor'
export { issueRange, parseEngineError, toDiagnostics } from './issues'
export { ACTION_DETAILS, gcslCompletionSource } from './language/autocomplete'
export {
  ACTIONS,
  CHARACTERS,
  ELEMENTS,
  KEYWORDS,
  OSIM_BUILTINS,
  OSIM_CUSTOM_KEYS,
  SETS,
  STATS,
  WEAPONS,
} from './language/keys'
export { gcsl, gcslHighlightStyle, gcslLanguage } from './language/language'
export type { ActionDetail, CursorContext, EditorCharacter, EditorIssue, IssueSeverity, LockedConfig } from './types'
