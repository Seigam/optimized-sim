// Element and rarity colors as plain values, for inline styles, SVG and canvas.
// They mirror the tokens in apps/web/src/styles.css (--color-pyro, --color-r5 …); keep both in sync.

export type ElementColorKey =
  | 'pyro'
  | 'hydro'
  | 'electro'
  | 'cryo'
  | 'anemo'
  | 'geo'
  | 'dendro'
  | 'physical'

export const ELEMENT_KEYS: readonly ElementColorKey[] = [
  'pyro',
  'hydro',
  'electro',
  'cryo',
  'anemo',
  'geo',
  'dendro',
  'physical',
]

const ELEMENT_COLOR: Record<ElementColorKey, string> = {
  pyro: '#FF6B4A',
  hydro: '#4C9BFF',
  electro: '#A77BF3',
  cryo: '#8FD6F0',
  anemo: '#5ED8B4',
  geo: '#F2C04D',
  dendro: '#9BD14B',
  physical: '#C4C9D2',
}

/** Dark background tint used behind portraits / initials of that element. */
const ELEMENT_TINT: Record<ElementColorKey, string> = {
  pyro: '#3A1F1A',
  hydro: '#172A42',
  electro: '#261E3A',
  cryo: '#16303A',
  anemo: '#15332B',
  geo: '#3A3016',
  dendro: '#22331A',
  physical: '#262A31',
}

const ELEMENT_LABEL: Record<ElementColorKey, string> = {
  pyro: 'Pyro',
  hydro: 'Hydro',
  electro: 'Electro',
  cryo: 'Cryo',
  anemo: 'Anemo',
  geo: 'Geo',
  dendro: 'Dendro',
  physical: 'Physical',
}

/** Neutral fallback for unknown keys (e.g. a Workshop character without an element yet). */
const NEUTRAL = '#9AA1AE'
const NEUTRAL_TINT = '#20242C'

export function isElementKey(key: string): key is ElementColorKey {
  return Object.hasOwn(ELEMENT_COLOR, key)
}

function norm(key: string | null | undefined): ElementColorKey | null {
  if (!key) return null
  const k = key.toLowerCase()
  return isElementKey(k) ? k : null
}

/** Element color (hex). Accepts GO keys ('electro') or display names ('Electro'). */
export function elementColor(key: string | null | undefined): string {
  const k = norm(key)
  return k ? ELEMENT_COLOR[k] : NEUTRAL
}

/** Dark element tint (hex) for portrait backgrounds. */
export function elementTint(key: string | null | undefined): string {
  const k = norm(key)
  return k ? ELEMENT_TINT[k] : NEUTRAL_TINT
}

export function elementLabel(key: string | null | undefined): string {
  const k = norm(key)
  return k ? ELEMENT_LABEL[k] : (key ?? '')
}

const RARITY_COLOR: Record<number, string> = {
  5: '#E8B04B',
  4: '#A982E0',
  3: '#5FA8D3',
  2: '#6FB28A',
  1: '#9AA1AE',
}

/** Rarity color (hex) for 1–5 stars. */
export function rarityColor(rarity: number | null | undefined): string {
  return (rarity != null ? RARITY_COLOR[rarity] : undefined) ?? NEUTRAL
}

/** Status colors for dots and text. */
export const STATUS_COLOR = {
  ok: '#3CCF9E',
  warn: '#F2B84B',
  error: '#F2706A',
  idle: '#7A8291',
} as const
export type StatusKind = keyof typeof STATUS_COLOR
