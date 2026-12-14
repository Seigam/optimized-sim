// Engine error text → ValidateIssue (engine/OSIM.md §4). Line numbers are 1-based in the full
// config; 0 means the error has no position.
import type { ValidateIssue } from '@osim/core'

/** A run or validation that failed because of the config (or the custom content). */
export class EngineError extends Error {
  readonly issues: ValidateIssue[]
  constructor(message: string, issues: ValidateIssue[]) {
    super(message)
    this.name = 'EngineError'
    this.issues = issues
  }
}

export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException ? e.name === 'AbortError' : e instanceof Error && e.name === 'AbortError'
}

export function abortError(): Error {
  return typeof DOMException === 'function'
    ? new DOMException('The run was cancelled', 'AbortError')
    : Object.assign(new Error('The run was cancelled'), { name: 'AbortError' })
}

const POSITION = /^ln(\d+):(\d+):\s*/

/**
 * Issues of an engine error message. Messages with a position (`ln6:1: …`) keep it; for the
 * others (`invalid weapon nope`) the first config line mentioning the offending word is used
 * when one can be found.
 */
export function parseEngineError(message: string, config?: string): ValidateIssue[] {
  const text = message.trim()
  const m = POSITION.exec(text)
  if (m) {
    const line = Number(m[1])
    const column = Number(m[2])
    const rest = text.slice(m[0].length)
    // upstream simulate() reports `ln1:<byte offset>` for runtime errors: turn the offset into a line
    if (line === 1 && config && column > (config.split('\n')[0]?.length ?? 0) + 1) {
      const pos = offsetToLineColumn(config, column - 1)
      if (pos) return [{ line: pos.line, column: pos.column, message: rest }]
    }
    return [{ line, column, message: rest }]
  }
  const line = config ? guessLine(text, config) : 0
  return [{ line, message: text }]
}

/** Issues of a registerCustomContent error (`{ error, items: [{ kind, id, message }] }`). */
export function parseContentError(json: string): ValidateIssue[] {
  try {
    const v = JSON.parse(json) as { error?: string; items?: { kind?: string; id?: string; message?: string }[] }
    if (Array.isArray(v.items) && v.items.length > 0)
      return v.items.map((it) => ({
        line: 0,
        message: `Workshop ${
          it.kind === 'content'
            ? 'content'
            : it.kind === 'correction'
              ? `fix for "${it.id ?? '?'}"` // id = the character key as sent (engine/OSIM.md §5.5)
              : `${it.kind ?? 'item'} "${it.id ?? '?'}"`
        }: ${it.message ?? 'invalid'}`,
      }))
    return [{ line: 0, message: `Workshop content: ${v.error ?? json}` }]
  } catch {
    return [{ line: 0, message: `Workshop content: ${json}` }]
  }
}

function offsetToLineColumn(text: string, offset: number): { line: number; column: number } | undefined {
  if (offset < 0 || offset > text.length) return undefined
  const before = text.slice(0, offset)
  const line = before.split('\n').length
  const column = offset - before.lastIndexOf('\n')
  return { line, column }
}

/** Config line (1-based) that most likely caused a position-less error, else 0. */
export function guessLine(message: string, config: string): number {
  const lines = config.split('\n')
  const candidates: string[] = []
  for (const q of message.matchAll(/"([^"]+)"|'([^']+)'/g)) candidates.push(q[1] ?? q[2] ?? '')
  // "invalid weapon nope", "unrecognized character: foo", "foo: no custom character registered"
  const last = /([A-Za-z0-9_%]+)\W*$/.exec(message)?.[1]
  if (last) candidates.push(last)
  const first = /^([a-z0-9]+):/.exec(message)?.[1]
  if (first) candidates.push(first)
  for (const c of candidates) {
    if (!c || c.length < 2) continue
    const word = new RegExp(`(^|[^A-Za-z0-9_])${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_]|$)`, 'i')
    const i = lines.findIndex((l) => word.test(l.replace(/#.*$/, '')))
    if (i >= 0) return i + 1
  }
  return 0
}
