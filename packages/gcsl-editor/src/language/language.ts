// gcsl language support: gcsim's Lezer grammar + the H-theme highlight style.
import {
  HighlightStyle,
  type IndentContext,
  indentService,
  LanguageSupport,
  LRLanguage,
  syntaxHighlighting,
} from '@codemirror/language'
import { styleTags, tags as t } from '@lezer/highlight'
import { parser } from './parser.gen'

export const gcslLanguage = LRLanguage.define({
  name: 'gcsl',
  parser: parser.configure({
    props: [
      styleTags({
        LineComment: t.lineComment,
        Number: t.number,
        StringLiteral: t.string,
        Keyword: t.keyword,
        Bool: t.bool,
        CharacterName: t.className,
        ActionName: t.function(t.variableName),
        StatName: t.attributeName,
        ElementName: t.atom,
        Identifier: t.variableName,
        Operator: t.operator,
        Punctuation: t.punctuation,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: '#' },
    closeBrackets: { brackets: ['(', '[', '{', '"'] },
    indentOnInput: /^\s*\}$/,
  },
})

/**
 * Token colors of the design (EN-Script): comments, keywords, numbers and strings are colored;
 * names, actions and stats use the default code color. Team character names and `osim_buff`
 * are colored by decorations (see decorations.ts), so className / variableName stay unstyled here.
 */
export const gcslHighlightStyle = HighlightStyle.define([
  { tag: t.lineComment, color: 'var(--color-code-comment)' },
  { tag: t.keyword, color: 'var(--color-code-keyword)' },
  { tag: t.bool, color: 'var(--color-code-keyword)' },
  { tag: t.number, color: 'var(--color-warn)' },
  { tag: t.string, color: 'var(--color-code-string)' },
])

function leadingColumns(text: string, unit: number): number {
  let col = 0
  for (const ch of text) {
    if (ch === ' ') col++
    else if (ch === '\t') col += unit
    else break
  }
  return col
}

/**
 * Brace indentation (the grammar is a flat token list, so it has no indent rules): a line
 * starts at the indentation of the previous non-blank line, one unit deeper after a line that
 * ends with `{`, one unit shallower when it starts with `}`.
 */
export function gcslIndent(cx: IndentContext, pos: number): number | null {
  const cur = cx.lineAt(pos, 1)
  let prev: { text: string; from: number } | null = cx.lineAt(pos, -1)
  if (prev.from === cur.from) prev = cur.from > 0 ? cx.lineAt(cur.from - 1, -1) : null
  while (prev && prev.text.trim() === '' && prev.from > 0) prev = cx.lineAt(prev.from - 1, -1)
  if (!prev) return 0
  const code = prev.text.replace(/(#|\/\/).*$/, '').trimEnd()
  let indent = leadingColumns(prev.text, cx.unit)
  if (code.endsWith('{')) indent += cx.unit
  if (/^\s*\}/.test(cx.textAfterPos(pos, 1))) indent -= cx.unit
  return Math.max(0, indent)
}

export function gcsl(): LanguageSupport {
  return new LanguageSupport(gcslLanguage, [syntaxHighlighting(gcslHighlightStyle), indentService.of(gcslIndent)])
}
