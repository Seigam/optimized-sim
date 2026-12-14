// H-theme ("Jade") look of the editor, from docs/design/source/EN-Script.dc.html.
// Colors use the tokens of apps/web/src/styles.css (CSS variables).
import { EditorView } from '@codemirror/view'

const mono = 'var(--font-mono)'
const sans = 'var(--font-sans)'

export const gcslTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'var(--color-rail)',
      color: 'var(--color-code)',
      fontSize: '13px',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: mono, lineHeight: '21px', overflowX: 'auto' },
    '.cm-content': { padding: '10px 0', caretColor: 'var(--color-text)' },
    '.cm-content:focus-visible': { outline: 'none' },
    '.cm-line': { padding: '0 12px 0 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--color-text)' },
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
      background: 'color-mix(in srgb, var(--color-jade) 35%, transparent)',
    },
    '.cm-activeLine': { backgroundColor: '#151A20' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--color-jade) 22%, transparent)',
      color: 'inherit',
    },
    '.cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--color-danger) 25%, transparent)',
    },
    '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--color-jade) 14%, transparent)' },

    // ---- gutters ----
    '.cm-gutters': {
      backgroundColor: 'var(--color-rail)',
      color: 'var(--color-dim)',
      border: 'none',
      paddingTop: '0',
    },
    '.cm-gutter.cm-gcsl-status .cm-gutterElement': {
      width: '22px',
      textAlign: 'center',
      padding: '0',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      minWidth: '34px',
      boxSizing: 'border-box',
      textAlign: 'right',
      padding: '0 14px 0 0',
      color: 'var(--color-dim)',
    },
    '.cm-gcsl-mark': { display: 'inline-block', width: '100%', cursor: 'default', userSelect: 'none' },
    '.cm-gcsl-mark-locked': { color: 'var(--color-dim)' },
    '.cm-gcsl-mark-spacer': { visibility: 'hidden' },
    '.cm-gcsl-mark-extension': { color: 'var(--color-jade)' },
    '.cm-gcsl-mark-warning': { color: 'var(--color-warn)', fontWeight: '800', fontFamily: sans },
    '.cm-gcsl-mark-error': { color: 'var(--color-danger)', fontWeight: '800', fontFamily: sans },
    '.cm-gcsl-mark-info': { color: 'var(--color-muted)', fontFamily: sans },
    '.cm-gcsl-mark-fold': { color: 'var(--color-muted)' },

    // ---- lines ----
    '.cm-gcsl-setup': { opacity: '0.62' },
    '.cm-gcsl-line-warning': { backgroundColor: 'color-mix(in srgb, var(--color-warn) 8%, transparent)' },
    '.cm-gcsl-line-error': { backgroundColor: 'color-mix(in srgb, var(--color-danger) 10%, transparent)' },
    '.cm-gcsl-note': {
      marginLeft: '12px',
      fontFamily: sans,
      fontSize: '12px',
      fontWeight: '600',
      color: 'var(--color-code-note)',
      whiteSpace: 'nowrap',
    },
    '.cm-gcsl-fold': {
      backgroundColor: 'color-mix(in srgb, var(--color-card) 70%, var(--color-rail))',
      lineHeight: '21px',
    },
    '.cm-gcsl-fold-button, .cm-gcsl-collapse': {
      border: 'none',
      background: 'transparent',
      padding: '0',
      margin: '0',
      font: 'inherit',
      color: 'var(--color-code-note)',
      cursor: 'pointer',
      whiteSpace: 'pre',
    },
    '.cm-gcsl-fold-button': {
      fontFamily: mono,
      fontSize: '13px',
      lineHeight: '21px',
      width: '100%',
      textAlign: 'left',
    },
    '.cm-gcsl-collapse': { marginLeft: '12px', fontFamily: sans, fontSize: '12px', fontWeight: '600' },
    '.cm-gcsl-fold-button:hover, .cm-gcsl-collapse:hover': {
      color: 'var(--color-text-2)',
      textDecoration: 'underline',
    },
    '.cm-gcsl-fold-button:focus-visible, .cm-gcsl-collapse:focus-visible': {
      outline: '2px solid var(--color-jade)',
      outlineOffset: '-2px',
    },

    // ---- tokens colored by decorations ----
    '.cm-gcsl-ext': { color: 'var(--color-jade)' },
    '.cm-gcsl-el-pyro': { color: '#FF8A6E' },
    '.cm-gcsl-el-hydro': { color: 'var(--color-hydro)' },
    '.cm-gcsl-el-electro': { color: 'var(--color-electro)' },
    '.cm-gcsl-el-cryo': { color: 'var(--color-cryo)' },
    '.cm-gcsl-el-anemo': { color: 'var(--color-anemo)' },
    '.cm-gcsl-el-geo': { color: 'var(--color-geo)' },
    '.cm-gcsl-el-dendro': { color: 'var(--color-dendro)' },
    '.cm-gcsl-el-physical, .cm-gcsl-el-none': { color: 'var(--color-text-2)' },

    // ---- lint ----
    '.cm-lintRange': { backgroundImage: 'none', paddingBottom: '0' },
    '.cm-lintRange-warning': {
      textDecoration: 'underline wavy var(--color-warn)',
      textDecorationSkipInk: 'none',
      textUnderlineOffset: '3px',
    },
    '.cm-lintRange-error': {
      textDecoration: 'underline wavy var(--color-danger)',
      textDecorationSkipInk: 'none',
      textUnderlineOffset: '3px',
    },
    '.cm-lintRange-info, .cm-lintRange-hint': {
      textDecoration: 'underline dotted var(--color-muted)',
      textUnderlineOffset: '3px',
    },

    // ---- tooltips (autocomplete, lint) ----
    '.cm-tooltip': {
      backgroundColor: 'var(--color-raised)',
      border: '1px solid var(--color-line-strong)',
      borderRadius: '10px',
      boxShadow: 'var(--shadow-pop)',
      color: 'var(--color-text)',
      fontFamily: sans,
      overflow: 'hidden',
    },
    '.cm-tooltip-lint': { padding: '0', maxWidth: '420px' },
    '.cm-diagnostic': {
      padding: '7px 12px',
      fontSize: '13px',
      lineHeight: '1.4',
      borderLeft: '3px solid var(--color-muted)',
      whiteSpace: 'pre-wrap',
    },
    '.cm-diagnostic-warning': { borderLeftColor: 'var(--color-warn)' },
    '.cm-diagnostic-error': { borderLeftColor: 'var(--color-danger)' },
    '.cm-diagnosticSource': { color: 'var(--color-muted)', fontSize: '11px', opacity: '1' },
    '.cm-tooltip.cm-tooltip-autocomplete': { minWidth: '300px' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': {
      fontFamily: sans,
      maxHeight: '260px',
      maxWidth: 'min(480px, 90vw)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
      display: 'flex',
      alignItems: 'baseline',
      gap: '16px',
      padding: '7px 12px',
      fontSize: '13px',
      lineHeight: '1.3',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--color-jade-tint)',
      color: 'var(--color-text)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
      display: 'block',
      padding: '6px 12px',
      fontSize: '11px',
      fontWeight: '600',
      color: 'var(--color-muted)',
      borderBottom: '1px solid var(--color-line)',
      opacity: '1',
    },
    '.cm-completionLabel': { fontFamily: mono, fontWeight: '400', color: 'var(--color-text)' },
    '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--color-jade)' },
    '.cm-gcsl-detail': { marginLeft: 'auto', color: 'var(--color-muted)', whiteSpace: 'nowrap' },
    '.cm-gcsl-detail-warn': { color: 'var(--color-warn)' },

    // ---- search panel ----
    '.cm-panels': { backgroundColor: 'var(--color-card)', color: 'var(--color-text)', fontFamily: sans },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--color-line)' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--color-line)' },
    '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--color-warn) 25%, transparent)' },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'color-mix(in srgb, var(--color-jade) 35%, transparent)',
    },
  },
  { dark: true },
)
