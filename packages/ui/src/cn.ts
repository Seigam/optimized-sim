/**
 * Joins class names, skipping falsy values. There is no tailwind-merge: a className passed
 * to a component is appended, so avoid passing utilities that fight the component's own
 * (use its props for size / variant instead).
 */
export function cn(...parts: Array<string | false | null | undefined | 0>): string {
  let out = ''
  for (const p of parts) {
    if (!p) continue
    out = out ? `${out} ${p}` : p
  }
  return out
}
