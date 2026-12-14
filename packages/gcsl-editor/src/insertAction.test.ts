import { indentUnit } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { charactersField, setCharacters } from './context'
import { composeDoc, lockField, lockFilter, lockInfoFor, rotationOfState } from './doc'
import { actionInsertion } from './insertAction'
import { sampleCharacters, sampleLocked } from './testing'

function stateWith(rotation: string, cursorMarker = '|') {
  const at = rotation.indexOf(cursorMarker)
  const rot = rotation.replace(cursorMarker, '')
  const c = composeDoc(sampleLocked, rot)
  const s = EditorState.create({
    doc: c.doc,
    selection: EditorSelection.cursor(c.prefixLen + Math.max(0, at)),
    extensions: [lockField.init(() => lockInfoFor(sampleLocked, c)), lockFilter, charactersField, indentUnit.of('  ')],
  })
  return s.update({ effects: setCharacters.of(sampleCharacters) }).state
}

function run(rotation: string, key: string, action: string) {
  const s = stateWith(rotation)
  const next = s.update(actionInsertion(s, key, action)).state
  const out = rotationOfState(next)
  const cursor = next.selection.main.head - (next.doc.length - out.length)
  return `${out.slice(0, cursor)}|${out.slice(cursor)}`
}

describe('actionInsertion', () => {
  test('completes a statement that only has the character key', () => {
    expect(run('while 1 {\n  xiangling |\n}', 'xiangling', 'skill')).toBe('while 1 {\n  xiangling skill|;\n}')
  })

  test('appends to the open statement of the same character', () => {
    expect(run('while 1 {\n  xiangling skill|;\n}', 'xiangling', 'burst')).toBe(
      'while 1 {\n  xiangling skill, burst|;\n}',
    )
    expect(run('xingqiu skill, |', 'xingqiu', 'burst')).toBe('xingqiu skill, burst|;')
  })

  test('writes a full statement on an empty line, indented like the block', () => {
    expect(run('while 1 {\n  raiden skill;\n|\n}', 'bennett', 'burst')).toBe(
      'while 1 {\n  raiden skill;\n  bennett burst;|\n}',
    )
  })

  test('adds a new line for another character', () => {
    expect(run('while 1 {\n  raiden skill;|\n}', 'xiangling', 'burst')).toBe(
      'while 1 {\n  raiden skill;\n  xiangling burst;|\n}',
    )
  })

  test('outside the rotation it appends to the end of the rotation', () => {
    const s0 = stateWith('active raiden;')
    const s = s0.update({ selection: EditorSelection.cursor(0) }).state
    const next = s.update(actionInsertion(s, 'raiden', 'skill')).state
    expect(rotationOfState(next)).toBe('active raiden;\nraiden skill;')
  })
})
