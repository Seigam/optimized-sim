// Visual layers over the document: locked / setup line styles, line-end source notes, the
// collapsed setup row, issue line tints, the status gutter, and team character colors.
import { syntaxTree } from '@codemirror/language'
import { type EditorState, type Extension, RangeSetBuilder, StateField } from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view'
import { charactersField, characterWords, findCharacter } from './context'
import { lockField, setFoldExpanded, suffixStartLine } from './doc'
import { issuesField, worstIssueOnLine } from './issues'
import type { EditorCharacter } from './types'

const EXTENSION_RE = /\bosim_buff\b|\bosimcustom[1-4]\b/
export const EXTENSION_NOTE = 'optimized-sim extension'

// ---------------------------------------------------------------------------
// Fold label
// ---------------------------------------------------------------------------

/** Names of the characters whose lines are folded, in order of first appearance. */
export function foldedNames(lines: readonly string[], characters: readonly EditorCharacter[]): string[] {
  const names: string[] = []
  for (const text of lines) {
    const token = /^\s*([A-Za-z_][\w-]*)/.exec(text)?.[1]
    if (!token) continue
    const c = findCharacter(characters, token)
    if (c && !names.includes(c.name)) names.push(c.name)
  }
  return names
}

/** "6–17  Xingqiu, Bennett, Xiangling · 12 lines · expand" */
export function foldLabel(fromLine: number, toLine: number, names: readonly string[]): string {
  const n = toLine - fromLine + 1
  const who = names.length ? `  ${names.join(', ')}` : ''
  return `${fromLine}–${toLine}${who} · ${n} ${n === 1 ? 'line' : 'lines'} · expand`
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

class NoteWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  override eq(other: NoteWidget) {
    return other.text === this.text
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'cm-gcsl-note'
    span.textContent = this.text
    return span
  }
}

/** The collapsed setup lines: one row with a button that expands them. */
export class FoldWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly fromLine: number,
    readonly toLine: number,
    readonly names: readonly string[],
  ) {
    super()
  }
  override eq(other: FoldWidget) {
    return other.label === this.label
  }
  toDOM(view: EditorView) {
    const row = document.createElement('div')
    row.className = 'cm-gcsl-fold'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-gcsl-fold-button'
    button.textContent = this.label
    button.setAttribute('aria-expanded', 'false')
    button.setAttribute(
      'aria-label',
      `Show generated setup lines ${this.fromLine} to ${this.toLine}${this.names.length ? ` (${this.names.join(', ')})` : ''}`,
    )
    button.addEventListener('mousedown', (e) => e.preventDefault())
    button.addEventListener('click', () => view.dispatch({ effects: setFoldExpanded.of(true) }))
    row.append(button)
    return row
  }
  override get estimatedHeight() {
    return 21
  }
}

class CollapseWidget extends WidgetType {
  override eq() {
    return true
  }
  toDOM(view: EditorView) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-gcsl-collapse'
    button.textContent = 'collapse'
    button.setAttribute('aria-expanded', 'true')
    button.setAttribute('aria-label', 'Collapse the generated setup lines')
    button.addEventListener('mousedown', (e) => e.preventDefault())
    button.addEventListener('click', () => view.dispatch({ effects: setFoldExpanded.of(false) }))
    return button
  }
}

// ---------------------------------------------------------------------------
// Line decorations (state field: block widgets must come from state)
// ---------------------------------------------------------------------------

const lockedLine = Decoration.line({ class: 'cm-gcsl-locked' })
const setupLine = Decoration.line({ class: 'cm-gcsl-locked cm-gcsl-setup' })
const warnLine = Decoration.line({ class: 'cm-gcsl-line-warning' })
const errorLine = Decoration.line({ class: 'cm-gcsl-line-error' })

function buildDecorations(state: EditorState): DecorationSet {
  const lock = state.field(lockField)
  const issues = state.field(issuesField)
  const characters = state.field(charactersField)
  const doc = state.doc
  const prefixLines = lock.firstRotationLine - 1
  const suffixFrom = suffixStartLine(state)
  const setup = lock.regions?.setup
  const folded = lock.fold && !lock.expanded ? lock.fold : null
  const builder = new RangeSetBuilder<Decoration>()

  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    if (folded && n === folded.from) {
      const last = doc.line(Math.min(folded.to, doc.lines))
      const texts: string[] = []
      for (let k = folded.from; k <= folded.to && k <= doc.lines; k++) texts.push(doc.line(k).text)
      const names = foldedNames(texts, characters)
      const widget = new FoldWidget(foldLabel(folded.from, folded.to, names), folded.from, folded.to, names)
      builder.add(line.from, last.to, Decoration.replace({ widget, block: true }))
      n = folded.to
      continue
    }
    const inPrefix = n <= prefixLines
    const inSuffix = suffixFrom !== null && n >= suffixFrom
    const locked = inPrefix || inSuffix
    const issue = worstIssueOnLine(issues, n)
    const inSetup = inPrefix && setup !== undefined && n >= setup.from && n <= setup.to
    if (issue?.severity === 'error') builder.add(line.from, line.from, errorLine)
    else if (issue?.severity === 'warning') builder.add(line.from, line.from, warnLine)
    else if (locked) builder.add(line.from, line.from, inSetup ? setupLine : lockedLine)

    if (locked) {
      const source = inPrefix
        ? lock.prefixSources[n]
        : suffixFrom !== null
          ? lock.suffixSources[n - suffixFrom + 1]
          : undefined
      const note = source ?? (EXTENSION_RE.test(line.text) ? EXTENSION_NOTE : undefined)
      if (lock.fold && lock.expanded && setup && n === setup.from) {
        builder.add(line.to, line.to, Decoration.widget({ widget: new CollapseWidget(), side: 1 }))
      }
      if (note) builder.add(line.to, line.to, Decoration.widget({ widget: new NoteWidget(note), side: 2 }))
    }
  }
  return builder.finish()
}

export const lineDecorations = StateField.define<DecorationSet>({
  create: (state) => buildDecorations(state),
  update(value, tr) {
    if (
      tr.docChanged ||
      tr.startState.field(lockField) !== tr.state.field(lockField) ||
      tr.startState.field(issuesField) !== tr.state.field(issuesField) ||
      tr.startState.field(charactersField) !== tr.state.field(charactersField)
    ) {
      return buildDecorations(tr.state)
    }
    return value
  },
  provide: (f) => EditorView.decorations.from(f),
})

// ---------------------------------------------------------------------------
// Status gutter: ▪ locked · ◆ extension · ! warning · × error · ⋯ folded
// ---------------------------------------------------------------------------

class StatusMarker extends GutterMarker {
  constructor(
    readonly text: string,
    readonly kind: string,
    readonly title: string,
  ) {
    super()
  }
  override eq(other: StatusMarker) {
    return other.text === this.text && other.kind === this.kind && other.title === this.title
  }
  override toDOM() {
    const span = document.createElement('span')
    span.className = `cm-gcsl-mark cm-gcsl-mark-${this.kind}`
    span.textContent = this.text
    span.title = this.title
    return span
  }
}

const foldMarker = new StatusMarker('⋯', 'fold', 'Generated setup lines (collapsed)')

function statusMarker(state: EditorState, n: number): StatusMarker | null {
  const issue = worstIssueOnLine(state.field(issuesField), n)
  if (issue?.severity === 'error') return new StatusMarker('×', 'error', issue.message)
  if (issue?.severity === 'warning') return new StatusMarker('!', 'warning', issue.message)
  if (issue?.severity === 'info') return new StatusMarker('i', 'info', issue.message)
  const text = state.doc.line(n).text
  if (EXTENSION_RE.test(text)) return new StatusMarker('◆', 'extension', 'Needs the optimized-sim engine extension')
  const lock = state.field(lockField)
  const suffixFrom = suffixStartLine(state)
  const locked = n < lock.firstRotationLine || (suffixFrom !== null && n >= suffixFrom)
  if (locked) return new StatusMarker('▪', 'locked', 'Generated line (read-only)')
  return null
}

export const statusGutter: Extension = gutter({
  class: 'cm-gcsl-status',
  lineMarker(view, line) {
    return statusMarker(view.state, view.state.doc.lineAt(line.from).number)
  },
  widgetMarker(_view, widget) {
    return widget instanceof FoldWidget ? foldMarker : null
  },
  lineMarkerChange: (update) =>
    update.startState.field(issuesField) !== update.state.field(issuesField) ||
    update.startState.field(lockField) !== update.state.field(lockField),
  initialSpacer: () => new StatusMarker('▪', 'spacer', ''),
})

// ---------------------------------------------------------------------------
// Team character names in their element color, osim_buff in jade
// ---------------------------------------------------------------------------

const ELEMENT_CLASS = new Set(['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro', 'physical'])
const extMark = Decoration.mark({ class: 'cm-gcsl-ext' })
const markCache = new Map<string, Decoration>()
function charMark(element: string | undefined): Decoration {
  const key = element && ELEMENT_CLASS.has(element.toLowerCase()) ? element.toLowerCase() : 'none'
  let mark = markCache.get(key)
  if (!mark) {
    mark = Decoration.mark({ class: `cm-gcsl-char cm-gcsl-el-${key}` })
    markCache.set(key, mark)
  }
  return mark
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function makeMatcher(characters: readonly EditorCharacter[]): MatchDecorator {
  const words = characterWords(characters)
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
  const alternatives = ['osim_buff', ...words].join('|')
  return new MatchDecorator({
    regexp: new RegExp(`\\b(?:${alternatives})\\b`, 'gi'),
    decorate(add, from, to, match, view) {
      const node = syntaxTree(view.state).resolveInner(from, 1)
      if (node.name === 'LineComment' || node.name === 'StringLiteral') return
      const text = match[0]
      if (text === 'osim_buff') {
        add(from, to, extMark)
        return
      }
      const c = findCharacter(view.state.field(charactersField), text)
      if (c) add(from, to, charMark(c.element))
    },
  })
}

export const nameColors = ViewPlugin.fromClass(
  class {
    matcher: MatchDecorator
    decorations: DecorationSet
    characters: readonly EditorCharacter[]
    constructor(view: EditorView) {
      this.characters = view.state.field(charactersField)
      this.matcher = makeMatcher(this.characters)
      this.decorations = this.matcher.createDeco(view)
    }
    update(update: ViewUpdate) {
      const characters = update.state.field(charactersField)
      if (characters !== this.characters) {
        this.characters = characters
        this.matcher = makeMatcher(characters)
        this.decorations = this.matcher.createDeco(update.view)
      } else {
        this.decorations = this.matcher.updateDeco(update, this.decorations)
      }
    }
  },
  { decorations: (v) => v.decorations },
)
