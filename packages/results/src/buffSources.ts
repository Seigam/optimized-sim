// Which character / weapon / artifact set / elemental resonance an engine modifier key belongs to: the keys a gcsim
// debug sample lists on every damage line ("pathfinders-light" → Angelos Heptades, "pyro-res" → Pyro resonance).
// The table is generated from engine/ by packages/results/scripts/generate-buff-sources.mjs (buffSources.generated.ts).

import { packedBuffSources } from './buffSources.generated'

export type EngineBuffOwner = 'character' | 'weapon' | 'set' | 'resonance'

export interface EngineBuffSource {
  owner: EngineBuffOwner
  /** gcsim key of the owner, as in a sample's character_details: character name ("keqing", "durin"),
   *  weapon.name ("angelosheptades"), a sets key ("celestialgift"); resonance: e.g. "pyro" */
  key: string
  /** characters only, when known: 'skill' | 'burst' | 'attack' | 'charge' | 'plunge' | 'a1' | 'a4' | 'a0' | 'c1'…'c6' | 'passive' | 'cons' */
  part?: string
}

const OWNER_KINDS: Readonly<Record<string, EngineBuffOwner>> = {
  c: 'character',
  w: 'weapon',
  s: 'set',
  r: 'resonance',
}

interface Template {
  /** literal pieces around the "*" wildcards (each "*" = one or more characters) */
  pieces: string[]
  /** total literal length: the longest matching template wins */
  literal: number
  pattern: string
  source: EngineBuffSource | undefined
}

interface Table {
  exact: Map<string, EngineBuffSource | undefined>
  templates: Template[]
}

let table: Table | undefined

/** Unpacks the generated lines once ("<kind><owner key>|<part>|<mod key>|…"; kind "x" = keys without an owner). */
function load(): Table {
  if (table) return table
  const exact = new Map<string, EngineBuffSource | undefined>()
  const templates: Template[] = []
  for (const line of packedBuffSources) {
    const [head = '', part = '', ...keys] = line.split('|')
    const owner = OWNER_KINDS[head.slice(0, 1)]
    const source: EngineBuffSource | undefined = owner
      ? Object.freeze(part ? { owner, key: head.slice(1), part } : { owner, key: head.slice(1) })
      : undefined
    for (const key of keys) {
      if (!key.includes('*')) {
        exact.set(key, source)
        continue
      }
      const pieces = key.split('*')
      templates.push({ pieces, literal: pieces.join('').length, pattern: key, source })
    }
  }
  templates.sort((a, b) => b.literal - a.literal || (a.pattern < b.pattern ? -1 : a.pattern > b.pattern ? 1 : 0))
  table = { exact, templates }
  return table
}

/** Glob match where every "*" stands for one or more characters. */
function matches(pieces: readonly string[], key: string): boolean {
  const first = pieces[0] ?? ''
  const last = pieces[pieces.length - 1] ?? ''
  if (!key.startsWith(first)) return false
  let pos = first.length
  for (let i = 1; i < pieces.length - 1; i++) {
    const piece = pieces[i] ?? ''
    const at = key.indexOf(piece, pos + 1)
    if (at === -1) return false
    pos = at + piece.length
  }
  return key.length - last.length >= pos + 1 && key.endsWith(last)
}

/** Owner of an engine modifier key; exact match first, then the longest matching template (dynamic keys). */
export function engineBuffSource(modKey: string): EngineBuffSource | undefined {
  const { exact, templates } = load()
  if (exact.has(modKey)) return exact.get(modKey)
  for (const t of templates) if (matches(t.pieces, modKey)) return t.source
  return undefined
}
