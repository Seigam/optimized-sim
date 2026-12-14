// `+params=[k=v,…]` on a `<key> char …;` line (gcsim: an int map; a later `+params` on the same line replaces an
// earlier one). Used for the version's starting energy (ScriptOptions.startEnergy → `start_energy=0` on every
// generated `char` line) and to read what a script's own `char` lines set.

/** `start_energy=0`: the character starts with 0 energy (gcsim's default is full; engine/pkg/core/core.go AddChar). */
export const START_ENERGY_EMPTY: Readonly<Record<string, number>> = { start_energy: 0 }

/** A `<key> char …;` statement (the line a character is declared with). */
const CHAR_STATEMENT = /^\s*[A-Za-z0-9_]+\s+char\b/
const PARAMS_LIST = /\+params\s*=\s*\[([^\]]*)\]/g

/** Whether `line` declares a character (`<key> char …;`). */
export function isCharStatement(line: string): boolean {
  return CHAR_STATEMENT.test(line)
}

/** The last `+params=[…]` list of a statement (the one gcsim keeps), or undefined. */
function lastParamsList(text: string): RegExpExecArray | undefined {
  let last: RegExpExecArray | undefined
  for (const m of text.matchAll(PARAMS_LIST)) last = m as RegExpExecArray
  return last
}

/** `k=v` entries of a params list body (`start_energy=0, beta=1` → ["start_energy=0", "beta=1"]). */
const entriesOf = (body: string): string[] =>
  body
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)

const keyOf = (entry: string): string => (entry.split('=')[0] ?? '').trim()

/**
 * The params a `char` statement sets (`+params=[start_energy=0,beta=1]` → { start_energy: 0, beta: 1 }); values gcsim
 * would refuse (not integers) are skipped. Undefined when the statement has no list (gcsim then keeps the params an
 * earlier `char` line of the same character set; a list replaces them).
 */
export function charParamsOf(statement: string): Record<string, number> | undefined {
  const list = lastParamsList(statement)
  if (!list) return undefined
  const out: Record<string, number> = {}
  for (const e of entriesOf(list[1] ?? '')) {
    const k = keyOf(e)
    const v = Number(e.slice(e.indexOf('=') + 1).trim())
    if (k && e.includes('=') && Number.isInteger(v)) out[k] = v
  }
  return out
}

/**
 * `line` with `params` set in its `+params=[…]` list when it is a `<key> char …;` statement: a list is added before
 * the `;` when the line has none; otherwise the values are merged into the list gcsim reads (a key already in it takes
 * the new value in place, new keys are appended). Any other line is returned unchanged.
 */
export function setCharParams(line: string, params: Readonly<Record<string, number>>): string {
  const set = Object.entries(params)
  if (set.length === 0 || !isCharStatement(line)) return line
  const list = lastParamsList(line)
  if (list) {
    const done = new Set<string>()
    const merged = entriesOf(list[1] ?? '').map((e) => {
      const k = keyOf(e)
      const hit = set.find(([key]) => key === k)
      if (!hit) return e
      done.add(k)
      return `${k}=${hit[1]}`
    })
    for (const [k, v] of set) if (!done.has(k)) merged.push(`${k}=${v}`)
    const at = list.index
    return `${line.slice(0, at)}+params=[${merged.join(',')}]${line.slice(at + list[0].length)}`
  }
  const add = ` +params=[${set.map(([k, v]) => `${k}=${v}`).join(',')}]`
  const end = line.indexOf(';')
  return end < 0 ? `${line}${add}` : `${line.slice(0, end)}${add}${line.slice(end)}`
}
