import { history, undo } from '@codemirror/commands'
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import {
  composeDoc,
  editableRange,
  lockField,
  lockFilter,
  lockInfoFor,
  rotationOf,
  rotationOfState,
  setupFoldRange,
  withoutLockedHead,
  withoutLockedTail,
} from './doc'
import { sample, sampleLocked, sampleRotation } from './testing'
import type { LockedConfig } from './types'

function stateFor(locked: LockedConfig | null, rotation: string, withHistory = false) {
  const c = composeDoc(locked, rotation)
  return EditorState.create({
    doc: c.doc,
    selection: EditorSelection.cursor(c.prefixLen),
    extensions: [lockField.init(() => lockInfoFor(locked, c)), lockFilter, ...(withHistory ? [history()] : [])],
  })
}

describe('composeDoc / rotationOf', () => {
  test('splits the sample config around its rotation and round-trips', () => {
    const c = composeDoc(sampleLocked, sampleRotation)
    expect(c.firstRotationLine).toBe(32)
    expect(c.suffixLen).toBe(0)
    expect(c.doc.split('\n')[30]).toBe('# Rotation')
    expect(c.doc.split('\n')[31]).toBe('active raiden;')
    expect(rotationOf(c.doc, c.prefixLen, c.suffixLen)).toBe(sampleRotation)
    expect(c.doc).toBe(sample.replace(/\r\n?/g, '\n').replace(/\n$/, ''))
  })

  test('puts a different rotation in place of the generated one', () => {
    const c = composeDoc(sampleLocked, 'active xingqiu;\nxingqiu skill;\n')
    expect(rotationOf(c.doc, c.prefixLen, c.suffixLen)).toBe('active xingqiu;\nxingqiu skill;\n')
    expect(c.doc.split('\n')[31]).toBe('active xingqiu;')
  })

  test('empty rotation leaves an empty editable last line', () => {
    const c = composeDoc(sampleLocked, '')
    expect(c.doc.endsWith('# Rotation\n')).toBe(true)
    expect(c.prefixLen).toBe(c.doc.length)
    expect(rotationOf(c.doc, c.prefixLen, c.suffixLen)).toBe('')
  })

  test('lines after the rotation region become a locked suffix', () => {
    const locked: LockedConfig = {
      text: 'a;\n# rot\nx;\ny;\n# tail\nz;\n',
      regions: {
        setup: { from: 1, to: 1 },
        experiment: { from: 2, to: 1 },
        options: { from: 2, to: 1 },
        rotation: { from: 3, to: 4 },
      },
    }
    const c = composeDoc(locked, 'q;')
    expect(c.doc).toBe('a;\n# rot\nq;\n# tail\nz;')
    expect(c.suffix).toBe('\n# tail\nz;')
    expect(rotationOf(c.doc, c.prefixLen, c.suffixLen)).toBe('q;')
    const empty = composeDoc(locked, '')
    expect(empty.doc).toBe('a;\n# rot\n\n# tail\nz;')
    expect(rotationOf(empty.doc, empty.prefixLen, empty.suffixLen)).toBe('')
  })

  test('without a locked config the doc is just the rotation', () => {
    const c = composeDoc(null, 'active raiden;')
    expect(c).toMatchObject({ doc: 'active raiden;', prefixLen: 0, suffixLen: 0, firstRotationLine: 1 })
  })

  test('setup fold keeps the first character block visible', () => {
    const lines = sample.replace(/\r\n?/g, '\n').split('\n')
    expect(setupFoldRange(lines, { from: 1, to: 25 })).toEqual({ from: 7, to: 25 })
    expect(setupFoldRange(lines, { from: 1, to: 6 })).toBeNull()
  })

  test('line sources split into prefix and suffix notes', () => {
    const c = composeDoc(sampleLocked, sampleRotation)
    const info = lockInfoFor(sampleLocked, c)
    expect(info.prefixSources[27]).toBe('Enemy: Abyss 12-3 twins')
    expect(info.fold).toEqual({ from: 7, to: 25 })
  })
})

describe('lock filter', () => {
  const state = stateFor(sampleLocked, sampleRotation)
  const { from: lo } = editableRange(state)

  test('typing inside the locked region does nothing', () => {
    const next = state.update({
      changes: { from: 5, insert: 'x' },
      selection: { anchor: 6 },
      userEvent: 'input.type',
    }).state
    expect(next.doc.toString()).toBe(state.doc.toString())
  })

  test('insertion at the start of the rotation works', () => {
    const next = state.update({ changes: { from: lo, insert: '# hi\n' } }).state
    expect(rotationOfState(next)).toBe(`# hi\n${sampleRotation}`)
    expect(next.doc.sliceString(0, lo)).toBe(state.doc.sliceString(0, lo))
  })

  test('select-all + type replaces only the rotation', () => {
    const tr = state.update({
      changes: { from: 0, to: state.doc.length, insert: 'raiden burst;' },
      selection: { anchor: 'raiden burst;'.length },
      userEvent: 'input.type',
    })
    expect(rotationOfState(tr.state)).toBe('raiden burst;')
    expect(tr.state.doc.sliceString(0, lo)).toBe(state.doc.sliceString(0, lo))
    expect(tr.state.selection.main.head).toBe(tr.state.doc.length)
  })

  test('backspace at the start of the first rotation line does nothing', () => {
    const next = state.update({ changes: { from: lo - 1, to: lo }, userEvent: 'delete.backward' }).state
    expect(next.doc.toString()).toBe(state.doc.toString())
  })

  test('a diff-aligned paste that re-inserts the end of the locked text does not duplicate it', () => {
    // When a large paste is read from the DOM, CodeMirror diffs old and new text; with repeated lines the diff can
    // start inside the locked prefix and carry that prefix tail in its insert. Clamping only the range would copy
    // the generated lines into the rotation.
    const tail = state.doc.sliceString(lo - 40, lo)
    const typed = '# pasted\nactive bennett;\n'
    const next = state.update({
      changes: { from: lo - 40, to: lo + 7, insert: `${tail}${typed}` },
      userEvent: 'input.paste',
    }).state
    expect(next.doc.sliceString(0, lo)).toBe(state.doc.sliceString(0, lo))
    expect(rotationOfState(next)).toBe(typed + sampleRotation.slice(7))
    // ending exactly at the boundary
    const atEdge = state.update({ changes: { from: lo - 40, to: lo, insert: `${tail}${typed}` } }).state
    expect(rotationOfState(atEdge)).toBe(typed + sampleRotation)
  })

  test('…also when the diff shifted the newline that starts the copied locked lines', () => {
    // seen in the app: the change starts at a newline inside the prefix and its insert starts at the next line's text
    const prefix = state.doc.sliceString(0, lo)
    const nl = prefix.lastIndexOf('\n', lo - 20)
    const head = prefix.slice(nl)
    expect(head.startsWith('\n')).toBe(true)
    const typed = '# pasted\nactive bennett;\n'
    const next = state.update({
      changes: { from: nl, to: lo + 7, insert: `${head.slice(1)}${typed}` },
      userEvent: 'input.type',
    }).state
    expect(next.doc.sliceString(0, lo)).toBe(prefix)
    expect(rotationOfState(next)).toBe(typed + sampleRotation.slice(7))
  })

  test('withoutLockedHead / withoutLockedTail leave unrelated inserts alone', () => {
    expect(withoutLockedHead('abc', '\nxyz\n')).toBe('abc')
    expect(withoutLockedHead('xyz\nabc', '\nxyz\n')).toBe('abc')
    expect(withoutLockedTail('abc\nxyz', '\nxyz\n')).toBe('abc')
    expect(withoutLockedTail('abc', '')).toBe('abc')
  })

  test('a deletion spanning the boundary keeps the locked text', () => {
    const next = state.update({ changes: { from: lo - 10, to: lo + 7 } }).state
    expect(next.doc.sliceString(0, lo)).toBe(state.doc.sliceString(0, lo))
    expect(rotationOfState(next)).toBe(sampleRotation.slice(7))
  })

  test('the locked suffix is protected too', () => {
    const locked: LockedConfig = {
      text: 'a;\nx;\nz;',
      regions: {
        setup: { from: 1, to: 1 },
        experiment: { from: 2, to: 1 },
        options: { from: 2, to: 1 },
        rotation: { from: 2, to: 2 },
      },
    }
    const s = stateFor(locked, 'x;')
    const end = s.doc.length
    expect(s.update({ changes: { from: end, insert: 'q' } }).state.doc.toString()).toBe('a;\nx;\nz;')
    const appended = s.update({ changes: { from: 5, insert: '\ny;' } }).state
    expect(rotationOfState(appended)).toBe('x;\ny;')
    expect(appended.doc.toString()).toBe('a;\nx;\ny;\nz;')
  })

  test('undo never touches the locked text', () => {
    let s = stateFor(sampleLocked, sampleRotation, true)
    s = s.update({ changes: { from: lo, insert: 'x' }, userEvent: 'input.type' }).state
    s = s.update({ changes: { from: 0, to: s.doc.length, insert: '' }, userEvent: 'delete' }).state
    expect(rotationOfState(s)).toBe('')
    const target = {
      state: s,
      dispatch(tr: Transaction) {
        target.state = tr.state
      },
    }
    undo(target)
    undo(target)
    expect(target.state.doc.toString()).toBe(state.doc.toString())
  })
})
