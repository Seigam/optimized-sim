import { describe, expect, it } from 'vitest'
import {
  commentOutDecorativeLines,
  decorationChar,
  decorativeHintMessage,
  decorativeLineHints,
  decorativeLines,
  isDecorativeLine,
  removeSetupStatements,
  scanScriptSetup,
  scriptSetupKey,
} from './script'

describe('scanScriptSetup', () => {
  it('finds top-level char / add / target / energy / options statements', () => {
    const text = [
      'keq char lvl=90/90 cons=0 talent=9,9,9;',
      'keq add weapon="mistsplitterreforged" refine=1 lvl=90/90;',
      'xilonen add stats atk=100; # experiment',
      'options iteration=500 swap_delay=10;',
      'energy every interval=480,720 amount=1;',
      'target lvl=100 resist=0.1',
      '  pos=0,2.4;',
      'active keq;',
      'keq skill, burst;',
    ].join('\n')
    const scan = scanScriptSetup(text)
    expect(scan.characters).toEqual(['keq'])
    expect(scan.target).toBe(true)
    expect(scan.energy).toBe(true)
    expect(scan.options).toEqual({ iterations: 500, swapDelay: 10 })
    expect(scan.statements.map((s) => [s.kind, s.name ?? '', s.line, s.endLine])).toEqual([
      ['char', 'keq', 1, 1],
      ['add', 'keq', 2, 2],
      ['add', 'xilonen', 3, 3],
      ['options', '', 4, 4],
      ['energy', '', 5, 5],
      ['target', '', 6, 7],
    ])
  })

  it('skips comments, strings, blocks and decorative lines', () => {
    const text = [
      '# keqing char lvl=90/90;',
      '// target lvl=100;',
      '---------- SETUP ----------',
      'nicole char lvl=90/90 cons=0 talent=1,1,1;',
      'print("durin char lvl=1;");',
      'while 1 {',
      '  options iteration=3;',
      '  keqing skill;',
      '}',
      'fn f() { target lvl=1; }',
    ].join('\n')
    const scan = scanScriptSetup(text)
    expect(scan.characters).toEqual(['nicole'])
    expect(scan.target).toBe(false)
    expect(scan.options).toBeNull()
    expect(scan.statements).toHaveLength(1)
  })

  it('reads later options per key and frame_defaults', () => {
    expect(scanScriptSetup('options iteration=100;\noptions iteration=200;').options).toEqual({ iterations: 200 })
    expect(scanScriptSetup('options frame_defaults=human;').options).toEqual({ swapDelay: 8 })
    expect(scanScriptSetup('options frame_defaults=human swap_delay=3;').options).toEqual({ swapDelay: 3 })
  })

  it('has a key that only changes with what the script overrides', () => {
    const a = scriptSetupKey(scanScriptSetup('keq char lvl=90/90;\nkeq skill;'))
    expect(scriptSetupKey(scanScriptSetup('keq char lvl=90/90;\nkeq skill; keq burst;'))).toBe(a)
    expect(scriptSetupKey(scanScriptSetup('keq skill;'))).not.toBe(a)
  })
})

describe('removeSetupStatements', () => {
  it('removes the chosen statements and the lines they leave empty', () => {
    const text = [
      'keq char lvl=90/90;',
      'keq add stats atk=1; # main',
      'xilonen add stats atk=1;',
      'target lvl=100',
      '  pos=0,0;',
      'active keq; options iteration=5;',
      'keq skill;',
      '',
    ].join('\n')
    const out = removeSetupStatements(text, (s) => s.name === 'keq' || s.kind === 'target' || s.kind === 'options')
    expect(out).toBe(['xilonen add stats atk=1;', 'active keq;', 'keq skill;', ''].join('\n'))
    expect(removeSetupStatements(text, () => false)).toBe(text)
  })

  it('does not leave a stack of blank lines where blocks were', () => {
    const text = [
      'a char x;',
      'a add y;',
      '',
      'b char x;',
      '',
      'options iteration=5;',
      '',
      'active a;',
      '',
      'a skill;',
      '',
    ].join('\n')
    expect(removeSetupStatements(text, (s) => s.kind !== 'options')).toBe(
      ['options iteration=5;', '', 'active a;', '', 'a skill;', ''].join('\n'),
    )
    expect(removeSetupStatements(text, (s) => s.kind === 'options')).toBe(
      ['a char x;', 'a add y;', '', 'b char x;', '', 'active a;', '', 'a skill;', ''].join('\n'),
    )
  })
})

describe('decorative lines', () => {
  const rotation = [
    'active nicole;',
    '',
    '---------- OPENING ----------',
    'nicole skill;',
    '  ==== loop ====',
    'while 1 {',
    '  *** inside ***',
    '  nicole skill;',
    '}',
    '- single dash',
    '',
    '# note',
    'nicole burst;',
  ].join('\n')

  it('recognizes runs of -, = and * without a statement', () => {
    expect(isDecorativeLine('---------- OPENING ----------')).toBe(true)
    expect(isDecorativeLine('  ====')).toBe(true)
    expect(isDecorativeLine('*** x ***')).toBe(true)
    expect(isDecorativeLine('- single dash')).toBe(false)
    expect(isDecorativeLine('-- x; nicole skill;')).toBe(false)
    expect(isDecorativeLine('//---------- x')).toBe(false)
    expect(isDecorativeLine('  - 2;')).toBe(false)
    expect(decorationChar('- single dash')).toBe('-')
    expect(decorationChar('  - 2;')).toBeUndefined()
    expect(decorativeLines(rotation)).toEqual([3, 5, 7])
  })

  it('comments them out without moving any line', () => {
    const fixed = commentOutDecorativeLines(rotation)
    expect(fixed.split('\n')).toHaveLength(rotation.split('\n').length)
    expect(fixed.split('\n')[2]).toBe('# ---------- OPENING ----------')
    expect(fixed.split('\n')[4]).toBe('  # ==== loop ====')
    expect(decorativeLines(fixed)).toEqual([])
    expect(fixed.split('\n')[9]).toBe('- single dash') // not a run: left for the user
  })

  it('points an error on the next statement back at the decorative line', () => {
    // gcsim reports the line after the decorative one ("no prefix parse function for nicole")
    expect(decorativeLineHints(rotation, [4])).toEqual([{ line: 3, char: '-', fixable: true }])
    // blank and comment lines in between are skipped; the error line itself can be the culprit
    expect(decorativeLineHints(rotation, [13])).toEqual([{ line: 10, char: '-', fixable: false }])
    expect(decorativeLineHints(rotation, [5])).toEqual([{ line: 5, char: '=', fixable: true }])
    expect(decorativeLineHints(rotation, [1, 9, 0])).toEqual([])
    expect(decorativeHintMessage(40, '-')).toBe(
      "Line 40 starts with '-': gcsim reads it as a minus sign, not a comment. Start comment lines with # or //.",
    )
  })
})
