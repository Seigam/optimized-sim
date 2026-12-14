// gcsl completions (after gcsim's editor autocomplete) + team characters, their actions with
// details, osim_buff and osimcustom1..4. Nothing is offered in locked text or comments.
import type { Completion, CompletionContext, CompletionResult, CompletionSection } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { actionDetailFacet, charactersField, findCharacter } from '../context'
import { editableRange } from '../doc'
import type { EditorCharacter } from '../types'
import { ACTIONS, CHARACTERS, ELEMENTS, KEYWORDS, OSIM_BUILTINS, OSIM_CUSTOM_KEYS, SETS, STATS, WEAPONS } from './keys'

/** Completion with the detail shown on the right of the row (rendered by the editor). */
export interface GcslCompletion extends Completion {
  gcslDetail?: string
  gcslTone?: 'muted' | 'warn'
}

/** Order and default descriptions of character actions in the "<Name> actions" list. */
export const ACTION_DETAILS: ReadonlyArray<readonly [string, string]> = [
  ['skill', 'elemental skill'],
  ['burst', 'elemental burst'],
  ['attack', 'normal attack chain'],
  ['charge', 'charged attack'],
  ['dash', 'dash · cancels animation'],
  ['jump', 'jump'],
  ['aim', 'aimed shot'],
  ['walk', 'walk'],
  ['swap', 'swap'],
  ['low_plunge', 'low plunge'],
  ['high_plunge', 'high plunge'],
]

const word =
  (type: string, detail?: string) =>
  (label: string): GcslCompletion => ({ label, type, ...(detail ? { gcslDetail: detail } : {}) })

const named = (table: Readonly<Record<string, string>>, type: string): GcslCompletion[] =>
  Object.entries(table).map(([label, key]) => ({ label, type, ...(label === key ? {} : { gcslDetail: key }) }))

const keywords = KEYWORDS.map(word('keyword'))
const builtins = OSIM_BUILTINS.map(word('function', 'optimized-sim'))
const actions = ACTIONS.map(word('function', 'action'))
const stats = STATS.map(word('property', 'stat'))
const elements = ELEMENTS.map(word('constant', 'element'))
const allCharacters = [
  ...named(Object.fromEntries(Object.entries(CHARACTERS).filter(([k]) => !OSIM_CUSTOM_KEYS.includes(k))), 'class'),
  ...OSIM_CUSTOM_KEYS.map(word('class', 'custom character')),
]
const weapons = named(WEAPONS, 'type')
const sets = named(SETS, 'type')
const addTargets = ['weapon', 'set', 'stats', 'params'].map(word('keyword'))
const charCommands = ['char', 'add'].map(word('keyword'))

const TEAM: CompletionSection = { name: 'Team', rank: 0 }
const OTHER: CompletionSection = { name: 'gcsl', rank: 2 }

const WORD = /[a-zA-Z_][\w\-%]*/
const VALID_FOR = /^[\w\-%]*$/

function statementBefore(context: CompletionContext): string {
  const start = Math.max(0, context.pos - 2000)
  const code = context.state.sliceDoc(start, context.pos).replace(/(#|\/\/).*$/gm, '')
  return code.slice(Math.max(code.lastIndexOf(';'), code.lastIndexOf('{'), code.lastIndexOf('}')) + 1)
}

function hasUnclosedString(stmt: string) {
  return (stmt.match(/"/g)?.length ?? 0) % 2 === 1
}

/** "attack:3" → "attack", "skill[hold=1]" → "skill". */
function bareAction(w: string): string {
  return w.replace(/\[.*$/, '').replace(/:.*$/, '')
}

function teamOptions(team: readonly EditorCharacter[]): GcslCompletion[] {
  return team.map((c, i) => ({ label: c.key, type: 'class', gcslDetail: c.name, section: TEAM, boost: 50 - i }))
}

function actionOptions(state: CompletionContext['state'], character: EditorCharacter): GcslCompletion[] {
  const section: CompletionSection = { name: `${character.name} actions`, rank: 0 }
  const detailFn = state.facet(actionDetailFacet)()
  return ACTION_DETAILS.map(([action, fallback], i) => {
    const extra = detailFn?.(character, action)
    const option: GcslCompletion = {
      label: action,
      type: 'function',
      section,
      boost: 40 - i,
      gcslDetail: extra?.detail ?? fallback,
    }
    if (extra?.tone) option.gcslTone = extra.tone
    return option
  })
}

function withSection(options: GcslCompletion[], section: CompletionSection): GcslCompletion[] {
  return options.map((o) => ({ ...o, section }))
}

function optionsFor(context: CompletionContext, stmt: string, partial: string): readonly GcslCompletion[] {
  const team = context.state.field(charactersField, false) ?? []
  const words = stmt
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
  if (partial !== '') words.pop()
  const teamKeys = new Set(team.flatMap((c) => [c.key, ...(c.aliases ?? [])]))
  const others = allCharacters.filter((o) => !teamKeys.has(o.label))

  if (words.length === 0) {
    return [...teamOptions(team), ...withSection([...keywords, ...builtins, ...others], OTHER)]
  }
  const first = words[0] ?? ''
  const second = words[1] ?? ''
  const third = words[2] ?? ''
  if (first === 'active') return [...teamOptions(team), ...withSection(others, OTHER)]
  const member = findCharacter(team, first)
  const known = member !== null || Object.hasOwn(CHARACTERS, first)
  if (!known) return withSection([...keywords, ...builtins, ...allCharacters, ...actions, ...stats, ...elements], OTHER)

  const charActions = member ? actionOptions(context.state, member) : actions
  if (words.length === 1) return [...charActions, ...withSection(charCommands, OTHER)]
  if (second === 'add') {
    if (words.length === 2) return addTargets
    if (third === 'stats') return stats
    return []
  }
  if (ACTIONS.includes(bareAction(second))) return charActions
  return withSection([...keywords, ...builtins, ...allCharacters, ...actions, ...stats, ...elements], OTHER)
}

export function gcslCompletionSource(context: CompletionContext): CompletionResult | null {
  const { from, to } = editableRange(context.state)
  if (context.pos < from || context.pos > to) return null
  const node = syntaxTree(context.state).resolveInner(context.pos, -1)
  if (node.name === 'LineComment') return null
  const stmt = statementBefore(context)

  const quoted = /\b(weapon|set)\s*=\s*"(\w*)$/.exec(stmt)
  if (quoted) {
    const typed = quoted[2] ?? ''
    return { from: context.pos - typed.length, options: quoted[1] === 'weapon' ? weapons : sets, validFor: /^\w*$/ }
  }
  if (node.name === 'StringLiteral' || hasUnclosedString(stmt)) return null

  const before = context.matchBefore(WORD)
  if (!before && !context.explicit) {
    // Right after "<character> " or "<character> skill, " offer the character's actions without typing.
    const words = stmt
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
    const team = context.state.field(charactersField, false) ?? []
    const afterChar = words.length === 1 && /\s$/.test(stmt)
    const afterComma =
      words.length > 1 && /,\s*$/.test(stmt) && ACTIONS.includes(bareAction(words[words.length - 1] ?? ''))
    if (!findCharacter(team, words[0] ?? '') || !(afterChar || afterComma)) return null
  }
  const partial = before?.text ?? ''
  const options = optionsFor(context, stmt, partial)
  if (options.length === 0) return null
  return { from: before?.from ?? context.pos, options, validFor: VALID_FOR }
}
