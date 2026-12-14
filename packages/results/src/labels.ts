// Display names for gcsim keys that appear in results (reactions, actions, elements).

const REACTIONS: Record<string, { label: string; short: string; element?: string }> = {
  overload: { label: 'Overloaded', short: 'OL', element: 'pyro' },
  superconduct: { label: 'Superconduct', short: 'SC', element: 'cryo' },
  freeze: { label: 'Frozen', short: 'Frz', element: 'cryo' },
  'freeze-extend': { label: 'Frozen (extended)', short: 'Frz+', element: 'cryo' },
  melt: { label: 'Melt', short: 'Melt', element: 'pyro' },
  vaporize: { label: 'Vaporize', short: 'Vape', element: 'hydro' },
  'crystallize-electro': { label: 'Crystallize (Electro)', short: 'Cry', element: 'geo' },
  'crystallize-hydro': { label: 'Crystallize (Hydro)', short: 'Cry', element: 'geo' },
  'crystallize-pyro': { label: 'Crystallize (Pyro)', short: 'Cry', element: 'geo' },
  'crystallize-cryo': { label: 'Crystallize (Cryo)', short: 'Cry', element: 'geo' },
  'swirl-electro': { label: 'Swirl (Electro)', short: 'Sw-E', element: 'anemo' },
  'swirl-hydro': { label: 'Swirl (Hydro)', short: 'Sw-H', element: 'anemo' },
  'swirl-pyro': { label: 'Swirl (Pyro)', short: 'Sw-P', element: 'anemo' },
  'swirl-cryo': { label: 'Swirl (Cryo)', short: 'Sw-C', element: 'anemo' },
  electrocharged: { label: 'Electro-Charged', short: 'EC', element: 'electro' },
  shatter: { label: 'Shatter', short: 'Sh', element: 'physical' },
  burning: { label: 'Burning', short: 'Burn', element: 'pyro' },
  quicken: { label: 'Quicken', short: 'Qck', element: 'dendro' },
  aggravate: { label: 'Aggravate', short: 'Agg', element: 'electro' },
  spread: { label: 'Spread', short: 'Spr', element: 'dendro' },
  bloom: { label: 'Bloom', short: 'Bl', element: 'dendro' },
  burgeon: { label: 'Burgeon', short: 'Bg', element: 'dendro' },
  hyperbloom: { label: 'Hyperbloom', short: 'HB', element: 'dendro' },
  lunarcharged: { label: 'Lunar-Charged', short: 'LC', element: 'electro' },
  lunarbloom: { label: 'Lunar-Bloom', short: 'LB', element: 'dendro' },
  lunarcrystallize: { label: 'Lunar-Crystallize', short: 'LCr', element: 'geo' },
  'stellar-conduct': { label: 'Stellar-Conduct', short: 'StC', element: 'electro' },
  'stellar-swirl': { label: 'Stellar-Swirl', short: 'StS', element: 'anemo' },
}

function titleCase(key: string): string {
  return key
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(' ')
}

/** "electrocharged" → "Electro-Charged". Unknown keys are title-cased. */
export function reactionLabel(key: string): string {
  return REACTIONS[key]?.label ?? titleCase(key)
}

/** "electrocharged" → "EC" (table notes). */
export function reactionShort(key: string): string {
  return REACTIONS[key]?.short ?? titleCase(key)
}

/** Element whose color represents the reaction in charts ("overload" → "pyro"). */
export function reactionElement(key: string): string | undefined {
  return REACTIONS[key]?.element
}

/** True for transformative / additive reaction damage sources ("overload", "swirl-hydro"…), as logged by gcsim. */
export function isReactionKey(key: string): boolean {
  return Object.hasOwn(REACTIONS, key.toLowerCase())
}

const ACTION_LABELS: Record<string, string> = {
  attack: 'Normal attack',
  charge: 'Charged attack',
  aim: 'Aimed shot',
  skill: 'Skill',
  burst: 'Burst',
  dash: 'Dash',
  jump: 'Jump',
  walk: 'Walk',
  swap: 'Swap',
  low_plunge: 'Low plunge',
  high_plunge: 'High plunge',
}

export function actionLabel(key: string): string {
  return ACTION_LABELS[key] ?? titleCase(key)
}

/** Short action letters used on timelines (Genshin community notation). */
const ACTION_SHORT: Record<string, string> = {
  attack: 'N',
  charge: 'C',
  aim: 'A',
  skill: 'E',
  burst: 'Q',
  dash: 'D',
  jump: 'J',
  walk: 'W',
  low_plunge: 'P',
  high_plunge: 'P',
}

export function actionShort(key: string): string | undefined {
  return ACTION_SHORT[key]
}

/** Display order of elements when values tie. */
export const ELEMENT_ORDER = ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro', 'physical'] as const

export function elementName(key: string): string {
  return key === 'physical' ? 'Physical' : titleCase(key)
}
