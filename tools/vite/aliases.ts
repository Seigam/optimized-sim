// Turns the `paths` of tsconfig.base.json into exact-match Vite aliases.
// One source of truth: tsc, Vite and Vitest all resolve @osim/* and
// @genshin-optimizer/* the same way. Exact-match regexes work for importers
// anywhere on disk (including the GO sources under genshin-optimizer-master/).
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

type Alias = { find: RegExp; replacement: string }

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
}

export function tsconfigAliases(): Alias[] {
  const raw = readFileSync(resolve(repoRoot, 'tsconfig.base.json'), 'utf8')
  const paths: Record<string, string[]> = JSON.parse(raw).compilerOptions.paths
  const out: Alias[] = []
  for (const [key, targets] of Object.entries(paths)) {
    const target = targets[0]
    if (!target) continue
    if (key.endsWith('/*')) {
      const base = key.slice(0, -2)
      const dir = resolve(repoRoot, target.slice(0, -2))
      out.push({ find: new RegExp(`^${escape(base)}/(.*)$`), replacement: `${dir.replace(/\\/g, '/')}/$1` })
    } else {
      out.push({ find: new RegExp(`^${escape(key)}$`), replacement: resolve(repoRoot, target).replace(/\\/g, '/') })
    }
  }
  // Exact keys first so "@osim/ui" never falls into the "@osim/ui/*" rule.
  return out.sort((a, b) => Number(a.find.source.includes('(.*)')) - Number(b.find.source.includes('(.*)')))
}
