// Team characters and the action-detail callback, as editor state.
import { Facet, StateEffect, StateField } from '@codemirror/state'
import type { ActionDetail, EditorCharacter } from './types'

export const setCharacters = StateEffect.define<readonly EditorCharacter[]>()

export const charactersField = StateField.define<readonly EditorCharacter[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setCharacters)) return e.value
    return value
  },
})

export type ActionDetailFn = (character: EditorCharacter, action: string) => ActionDetail | undefined

/** A getter for the current action-detail callback (the React prop may change every render). */
export const actionDetailFacet = Facet.define<() => ActionDetailFn | undefined, () => ActionDetailFn | undefined>({
  combine: (values) => values[0] ?? (() => undefined),
})

/** Finds a team character by key or alias (case-insensitive). */
export function findCharacter(characters: readonly EditorCharacter[], token: string): EditorCharacter | null {
  const t = token.toLowerCase()
  if (!t) return null
  for (const c of characters) {
    if (c.key.toLowerCase() === t) return c
    if (c.aliases?.some((a) => a.toLowerCase() === t)) return c
  }
  return null
}

/** Every key and alias of the team characters. */
export function characterWords(characters: readonly EditorCharacter[]): string[] {
  const out = new Set<string>()
  for (const c of characters) {
    if (c.key) out.add(c.key)
    for (const a of c.aliases ?? []) if (a) out.add(a)
  }
  return [...out]
}
