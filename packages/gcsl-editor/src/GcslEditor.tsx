// The gcsl script editor: the generated setup / experiment / options lines are shown read-only
// around the editable rotation. The component is controlled by `rotation` and emits only the
// rotation text.
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, indentOnInput, indentUnit } from '@codemirror/language'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { Annotation, Compartment, EditorSelection, EditorState, type Extension, Transaction } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { type Ref, useEffect, useImperativeHandle, useRef } from 'react'
import { type ActionDetailFn, actionDetailFacet, charactersField, setCharacters } from './context'
import { cursorContext } from './cursor'
import { lineDecorations, nameColors, statusGutter } from './decorations'
import {
  composeDoc,
  editableRange,
  lockBypass,
  lockField,
  lockFilter,
  lockInfoFor,
  rotationOfState,
  setFoldExpanded,
  setLock,
} from './doc'
import { formatRotation } from './formatCommand'
import { actionInsertion } from './insertAction'
import { issuesField, issuesTransaction } from './issues'
import { type GcslCompletion, gcslCompletionSource } from './language/autocomplete'
import { gcsl } from './language/language'
import { gcslTheme } from './theme'
import type { CursorContext, EditorCharacter, EditorIssue, LockedConfig } from './types'

export interface GcslEditorHandle {
  /** Formats the rotation (gcsim's formatter; whitespace only). */
  format(): void
  /** Inserts at the cursor when it is in the rotation, else at the end of the rotation. */
  insertAtCursor(text: string): void
  /**
   * Adds an action of a character where the cursor is: appended to that character's open statement on the
   * cursor line (`xiangling skill` → `xiangling skill, burst`), as `key action;` on an empty line, or as a new
   * statement line below otherwise.
   */
  insertAction(characterKey: string, action: string): void
  focus(): void
  /** Scrolls a doc line into view (opening the collapsed setup if needed) and puts the cursor there. */
  revealLine(line: number): void
}

export interface GcslEditorProps {
  ref?: Ref<GcslEditorHandle>
  /** The generated config around the rotation; null → only the rotation, numbered from 1. */
  locked: LockedConfig | null
  /** Controlled rotation text. */
  rotation: string
  onRotationChange: (rotation: string) => void
  issues?: EditorIssue[]
  characters?: EditorCharacter[]
  /** Extra detail per character action in the completion list ("Guoba · ready in 4.2 s"). */
  actionDetail?: ActionDetailFn
  onCursorContext?: (ctx: CursorContext) => void
  'aria-label'?: string
  className?: string
  /** px; the editor grows with its content above this. */
  minHeight?: number
}

/** Marks transactions made from props, so they are not echoed through onRotationChange. */
const fromProps = Annotation.define<boolean>()

const EMPTY_ISSUES: EditorIssue[] = []
const EMPTY_CHARACTERS: EditorCharacter[] = []

function lockedKey(locked: LockedConfig | null): string {
  return locked ? JSON.stringify([locked.text, locked.regions, locked.lineSources ?? null]) : ''
}

function charactersKey(characters: readonly EditorCharacter[]): string {
  return JSON.stringify(characters.map((c) => [c.key, c.name, c.element ?? '', c.aliases ?? []]))
}

function sizing(minHeight: number | undefined): Extension {
  return minHeight ? EditorView.theme({ '.cm-content, .cm-gutter': { minHeight: `${minHeight}px` } }) : []
}

/** The smallest replacement that turns `current` into `next`, offset by `base`. */
function changeBetween(current: string, next: string, base: number) {
  let from = 0
  const max = Math.min(current.length, next.length)
  while (from < max && current[from] === next[from]) from++
  let end = 0
  while (end < max - from && current[current.length - 1 - end] === next[next.length - 1 - end]) end++
  return { from: base + from, to: base + current.length - end, insert: next.slice(from, next.length - end) }
}

const detailOption = {
  render(completion: GcslCompletion) {
    if (!completion.gcslDetail) return null
    const span = document.createElement('span')
    span.className = completion.gcslTone === 'warn' ? 'cm-gcsl-detail cm-gcsl-detail-warn' : 'cm-gcsl-detail'
    span.textContent = completion.gcslDetail
    return span
  },
  position: 80,
}

export function GcslEditor({
  ref,
  locked,
  rotation,
  onRotationChange,
  issues = EMPTY_ISSUES,
  characters = EMPTY_CHARACTERS,
  actionDetail,
  onCursorContext,
  'aria-label': ariaLabel = 'gcsl script',
  className,
  minHeight,
}: GcslEditorProps) {
  const parentRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onRotationChange)
  onChangeRef.current = onRotationChange
  const onCursorRef = useRef(onCursorContext)
  onCursorRef.current = onCursorContext
  const detailRef = useRef(actionDetail)
  detailRef.current = actionDetail
  /** What the editor currently shows, so prop echoes are not re-applied. */
  const applied = useRef({ lockedKey: lockedKey(locked), rotation, charactersKey: '' })
  const compartments = useRef({ sizing: new Compartment(), label: new Compartment() }).current
  /** Latest props, for (re)creating the view (StrictMode mounts twice). */
  const latest = useRef({ locked, rotation, minHeight, ariaLabel })
  latest.current = { locked, rotation, minHeight, ariaLabel }

  useImperativeHandle(
    ref,
    () => ({
      format() {
        const view = viewRef.current
        if (view) formatRotation(view)
      },
      insertAtCursor(text: string) {
        const view = viewRef.current
        if (!view) return
        const { from, to } = editableRange(view.state)
        const sel = view.state.selection.main
        const inside = sel.from >= from && sel.to <= to
        const at = inside ? { from: sel.from, to: sel.to } : { from: to, to }
        view.dispatch({
          changes: { from: at.from, to: at.to, insert: text },
          selection: EditorSelection.cursor(at.from + text.length),
          scrollIntoView: true,
          userEvent: 'input',
        })
        view.focus()
      },
      insertAction(characterKey: string, action: string) {
        const view = viewRef.current
        if (!view) return
        const spec = actionInsertion(view.state, characterKey, action)
        view.dispatch({ ...spec, scrollIntoView: true, userEvent: 'input' })
        view.focus()
      },
      focus() {
        viewRef.current?.focus()
      },
      revealLine(line: number) {
        const view = viewRef.current
        if (!view) return
        const doc = view.state.doc
        const n = Math.max(1, Math.min(line, doc.lines))
        const lock = view.state.field(lockField)
        const hidden = lock.fold && !lock.expanded && n >= lock.fold.from && n <= lock.fold.to
        const pos = doc.line(n).from
        view.dispatch({
          selection: EditorSelection.cursor(pos),
          effects: [...(hidden ? [setFoldExpanded.of(true)] : []), EditorView.scrollIntoView(pos, { y: 'center' })],
        })
        view.focus()
      },
    }),
    [],
  )

  // Create the view once.
  useEffect(() => {
    const { locked: l0, rotation: r0, minHeight: h0, ariaLabel: a0 } = latest.current
    const composed = composeDoc(l0, r0)
    // A fresh view has no characters / issues yet: let the effects below apply them again.
    applied.current = { lockedKey: lockedKey(l0), rotation: r0, charactersKey: '' }
    let cursorTimer: ReturnType<typeof setTimeout> | undefined
    const view = new EditorView({
      ...(parentRef.current ? { parent: parentRef.current } : {}),
      state: EditorState.create({
        doc: composed.doc,
        selection: EditorSelection.cursor(composed.prefixLen),
        extensions: [
          lockField.init(() => lockInfoFor(l0, composed)),
          charactersField,
          issuesField,
          actionDetailFacet.of(() => detailRef.current),
          lockFilter,
          statusGutter,
          lineNumbers(),
          lineDecorations,
          nameColors,
          history(),
          drawSelection(),
          highlightActiveLine(),
          indentOnInput(),
          indentUnit.of('  '),
          EditorState.tabSize.of(2),
          bracketMatching(),
          closeBrackets(),
          highlightSelectionMatches(),
          gcsl(),
          autocompletion({ override: [gcslCompletionSource], icons: false, addToOptions: [detailOption] }),
          gcslTheme,
          compartments.sizing.of(sizing(h0)),
          compartments.label.of(EditorView.contentAttributes.of({ 'aria-label': a0 })),
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...completionKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const next = rotationOfState(update.state)
              const prev = applied.current.rotation
              applied.current.rotation = next
              const external = update.transactions.some((tr) => tr.annotation(fromProps))
              if (!external && next !== prev) onChangeRef.current(next)
            }
            if ((update.selectionSet || update.docChanged) && onCursorRef.current) {
              clearTimeout(cursorTimer)
              const state = update.state
              cursorTimer = setTimeout(() => onCursorRef.current?.(cursorContext(state)), 60)
            }
          }),
        ],
      }),
    })
    viewRef.current = view
    if (onCursorRef.current) onCursorRef.current(cursorContext(view.state))
    return () => {
      clearTimeout(cursorTimer)
      view.destroy()
      viewRef.current = null
    }
  }, [compartments])

  // Locked part and rotation from props.
  const key = lockedKey(locked)
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (key !== applied.current.lockedKey) {
      applied.current.lockedKey = key
      const lock = view.state.field(lockField)
      const current = rotationOfState(view.state)
      const composed = composeDoc(locked, current)
      const len = view.state.doc.length
      const oldPrefix = view.state.doc.sliceString(0, lock.prefixLen)
      const oldSuffix = view.state.doc.sliceString(len - lock.suffixLen, len)
      const changes = []
      if (oldPrefix !== composed.prefix) changes.push({ from: 0, to: lock.prefixLen, insert: composed.prefix })
      if (oldSuffix !== composed.suffix) changes.push({ from: len - lock.suffixLen, to: len, insert: composed.suffix })
      // A cursor in the rotation keeps its place in the rotation (a new prefix would otherwise push a cursor at
      // the rotation start into the locked text).
      const head = view.state.selection.main.head
      const inRotation = head >= lock.prefixLen && head <= len - lock.suffixLen
      const selection = inRotation ? EditorSelection.cursor(head - lock.prefixLen + composed.prefixLen) : undefined
      view.dispatch({
        changes,
        ...(selection ? { selection } : {}),
        effects: setLock.of(lockInfoFor(locked, composed)),
        annotations: [lockBypass.of(true), fromProps.of(true), Transaction.addToHistory.of(false)],
      })
    }
    const current = rotationOfState(view.state)
    if (rotation !== current) {
      const { from } = editableRange(view.state)
      applied.current.rotation = rotation
      view.dispatch({ changes: changeBetween(current, rotation, from), annotations: fromProps.of(true) })
    }
  }, [key, locked, rotation])

  // Team characters.
  const cKey = charactersKey(characters)
  useEffect(() => {
    const view = viewRef.current
    if (!view || cKey === applied.current.charactersKey) return
    applied.current.charactersKey = cKey
    view.dispatch({ effects: setCharacters.of(characters) })
    if (onCursorRef.current) onCursorRef.current(cursorContext(view.state))
  }, [cKey, characters])

  // Issues.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch(issuesTransaction(view.state, issues))
  }, [issues])

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.sizing.reconfigure(sizing(minHeight)) })
  }, [compartments, minHeight])

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.label.reconfigure(EditorView.contentAttributes.of({ 'aria-label': ariaLabel })),
    })
  }, [compartments, ariaLabel])

  return <div ref={parentRef} className={className} data-gcsl-editor="" />
}
