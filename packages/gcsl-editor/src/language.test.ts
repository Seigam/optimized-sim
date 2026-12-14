import { CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { insertNewlineAndIndent } from '@codemirror/commands'
import { indentUnit } from '@codemirror/language'
import { EditorSelection, EditorState, Text, type Transaction } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { charactersField, setCharacters } from './context'
import { statementHead } from './cursor'
import { foldedNames, foldLabel } from './decorations'
import { composeDoc, lockField, lockInfoFor } from './doc'
import { formatGcsl } from './formatCommand'
import { issueRange, parseEngineError } from './issues'
import { type GcslCompletion, gcslCompletionSource } from './language/autocomplete'
import { sameTokens } from './language/format'
import { gcsl } from './language/language'
import { sample, sampleCharacters, sampleLocked, sampleRotation } from './testing'

describe('parseEngineError', () => {
  test('positions from "ln<line>:<col>:" lines', () => {
    expect(parseEngineError('ln6:1: expecting ; at end of char action statement, got }')).toEqual([
      {
        line: 6,
        column: 1,
        message: 'expecting ; at end of char action statement, got }',
        severity: 'error',
        source: 'gcsim',
      },
    ])
  })
  test('engine JSON, several lines and errors without a position', () => {
    const issues = parseEngineError(JSON.stringify({ error: 'ln2: bad thing\n\tconfig has no targets' }))
    expect(issues).toEqual([
      { line: 2, message: 'bad thing', severity: 'error', source: 'gcsim' },
      { line: 0, message: 'config has no targets', severity: 'error', source: 'gcsim' },
    ])
    expect(parseEngineError('invalid weapon nope')).toEqual([
      { line: 0, message: 'invalid weapon nope', severity: 'error', source: 'gcsim' },
    ])
    expect(parseEngineError('')).toEqual([])
    expect(parseEngineError(null)).toEqual([])
  })
  test('issue ranges: the word at the column, else the code of the line', () => {
    const doc = Text.of(['active raiden;', '  xingqiu skill, burst, attack; # note'])
    expect(issueRange(doc, { line: 2, column: 18, message: '', severity: 'warning' })).toEqual({
      from: 15 + 17,
      to: 15 + 22,
    })
    expect(issueRange(doc, { line: 2, message: '', severity: 'warning' })).toEqual({ from: 15 + 2, to: 15 + 31 })
    expect(issueRange(doc, { line: 0, message: '', severity: 'error' })).toBeNull()
    expect(issueRange(doc, { line: 9, message: '', severity: 'error' })).toBeNull()
  })
})

describe('formatGcsl', () => {
  test('keeps the tokens and indents with two spaces', () => {
    const src = 'active raiden;\nwhile 1 {\nraiden skill;\n      xingqiu skill,burst , attack;\n}'
    const out = formatGcsl(src)
    expect(sameTokens(src, out)).toBe(true)
    expect(out).toBe('active raiden;\nwhile 1 {\n  raiden skill;\n  xingqiu skill, burst, attack;\n}\n')
  })
  test('the sample rotation is already formatted', () => {
    expect(formatGcsl(sampleRotation)).toBe(`${sampleRotation}\n`)
  })
})

describe('completions', () => {
  function complete(src: string, explicit = false) {
    const pos = src.indexOf('|')
    const rotation = src.slice(0, pos) + src.slice(pos + 1)
    const c = composeDoc(sampleLocked, rotation)
    let state = EditorState.create({
      doc: c.doc,
      selection: EditorSelection.cursor(c.prefixLen + pos),
      extensions: [gcsl(), lockField.init(() => lockInfoFor(sampleLocked, c)), charactersField],
    })
    state = state.update({ effects: setCharacters.of(sampleCharacters) }).state
    const result = gcslCompletionSource(
      new CompletionContext(state, c.prefixLen + pos, explicit),
    ) as CompletionResult | null
    return result && { from: result.from - c.prefixLen, options: result.options as GcslCompletion[] }
  }

  test('after a team character: that character’s actions in its own section', () => {
    const r = complete('while 1 {\n  xiangling |')
    expect(r).not.toBeNull()
    const actions =
      r?.options.filter((o) => typeof o.section === 'object' && o.section.name === 'Xiangling actions') ?? []
    expect(actions.map((o) => o.label).slice(0, 5)).toEqual(['skill', 'burst', 'attack', 'charge', 'dash'])
    expect(actions.find((o) => o.label === 'dash')?.gcslDetail).toBe('dash · cancels animation')
    expect(r?.options.map((o) => o.label)).toContain('add')
  })

  test('typing an action after a character', () => {
    const r = complete('xingqiu skill, bu|')
    expect(r?.from).toBe('xingqiu skill, '.length)
    expect(r?.options.map((o) => o.label)).toContain('burst')
  })

  test('statement start: team first, plus keywords and optimized-sim names', () => {
    const r = complete('|', true)
    const labels = r?.options.map((o) => o.label) ?? []
    expect(labels.slice(0, 4)).toEqual(['raiden', 'xingqiu', 'xiangling', 'bennett'])
    expect(labels).toContain('osim_buff')
    expect(labels).toContain('osimcustom1')
    expect(labels).toContain('while')
  })

  test('nothing in comments or without typing at a plain position', () => {
    expect(complete('# raid|')).toBeNull()
    expect(complete('options |')).toBeNull()
  })

  test('nothing inside the locked lines', () => {
    const c = composeDoc(sampleLocked, sampleRotation)
    const state = EditorState.create({
      doc: c.doc,
      extensions: [gcsl(), lockField.init(() => lockInfoFor(sampleLocked, c)), charactersField],
    })
    expect(gcslCompletionSource(new CompletionContext(state, 10, true))).toBeNull()
  })
})

describe('fold label and cursor statement', () => {
  test('fold label names the folded characters', () => {
    const lines = sample.replace(/\r\n?/g, '\n').split('\n').slice(6, 25)
    const names = foldedNames(lines, sampleCharacters)
    expect(names).toEqual(['Xingqiu', 'Xiangling', 'Bennett'])
    expect(foldLabel(7, 25, names)).toBe('7–25  Xingqiu, Xiangling, Bennett · 19 lines · expand')
    expect(foldLabel(6, 6, [])).toBe('6–6 · 1 line · expand')
  })

  test('statement head at the cursor', () => {
    const doc = 'while 1 {\n  raiden skill;\n  xiangling \n}'
    const state = EditorState.create({ doc })
    expect(statementHead(state, doc.indexOf('xiangling ') + 10)).toBe('xiangling')
    expect(statementHead(state, doc.indexOf('skill'))).toBe('raiden')
    expect(statementHead(state, doc.indexOf('  raiden'))).toBe('raiden')
  })
})

describe('indentation', () => {
  function enterAt(doc: string, pos: number): string {
    const target = {
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(pos),
        extensions: [gcsl(), indentUnit.of('  ')],
      }),
      dispatch(tr: Transaction) {
        target.state = tr.state
      },
    }
    insertNewlineAndIndent(target)
    return target.state.doc.toString()
  }

  test('Enter keeps the indentation and goes one level deeper after {', () => {
    expect(enterAt('while 1 {\n  raiden skill;\n}', 'while 1 {\n  raiden skill;'.length)).toBe(
      'while 1 {\n  raiden skill;\n  \n}',
    )
    expect(enterAt('while 1 {', 9)).toBe('while 1 {\n  ')
    expect(enterAt('active raiden;', 14)).toBe('active raiden;\n')
  })

  test('active <character> belongs to that character', () => {
    const state = EditorState.create({ doc: 'active raiden;' })
    expect(statementHead(state, 3)).toBe('raiden')
  })
})
