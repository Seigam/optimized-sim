// Script snippets for the side panel, built from the team's gcsim keys.

export interface SnippetCharacter {
  /** gcsim key as used in the config */
  key: string
  name: string
}

export interface Snippet {
  id: string
  title: string
  description: string
  /** replace: becomes the whole rotation · insert: goes in at the cursor */
  mode: 'replace' | 'insert'
  text: string
}

const firstName = (name: string) => name.split(' ')[0] ?? name

/**
 * Three snippets as in the design: a full loop, a guarded burst for the character at the cursor, and a single
 * burst test for the first member. Empty when the team has no simulatable members.
 */
export function teamSnippets(team: readonly SnippetCharacter[], atCursor: SnippetCharacter | null): Snippet[] {
  const first = team[0]
  if (!first) return []
  const target = atCursor ?? team[team.length - 1] ?? first
  const loop = [`active ${first.key};`, 'while 1 {', ...team.map((c) => `  ${c.key} skill, burst;`), '}'].join('\n')
  return [
    {
      id: 'loop',
      title: 'Skill and burst loop',
      description: `${team.length} ${team.length === 1 ? 'character' : 'characters'} · replaces the rotation`,
      mode: 'replace',
      text: `${loop}\n`,
    },
    {
      id: 'safe-burst',
      title: `${firstName(target.name)} safe burst`,
      description: 'burst only when it is ready (energy and cooldown)',
      mode: 'insert',
      text: `if .${target.key}.burst.ready {\n  ${target.key} burst;\n}\n`,
    },
    {
      id: 'burst-test',
      title: 'Single burst test',
      description: `${firstName(first.name)} burst window only · replaces the rotation`,
      mode: 'replace',
      text: `active ${first.key};\n${first.key} skill, burst;\nwhile 1 {\n  ${first.key} attack;\n}\n`,
    },
  ]
}
