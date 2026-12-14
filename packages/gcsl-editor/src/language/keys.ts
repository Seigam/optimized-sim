// gcsl vocabulary. keys.gen.json and names/*.dm.json are copied from gcsim's editor package
// (gcsim-main/ui/packages/editor/src/language); the optimized-sim additions are below.
import data from './keys.gen.json'
import artifacts from './names/artifact.dm.json'
import characters from './names/character.dm.json'
import weapons from './names/weapon.dm.json'

/** optimized-sim gcsl built-ins (engine/OSIM.md §6.3). */
export const OSIM_BUILTINS: readonly string[] = ['osim_buff']

/** Custom character keys of the optimized-sim extension (slots 1–4). */
export const OSIM_CUSTOM_KEYS: readonly string[] = ['osimcustom1', 'osimcustom2', 'osimcustom3', 'osimcustom4']

export const KEYWORDS: readonly string[] = data.keywords
export const STATS: readonly string[] = data.stats
export const ELEMENTS: readonly string[] = data.elements
export const ACTIONS: readonly string[] = data.actions

/**
 * Keywords that are options of a statement (`lvl=`, `cons=`, `refine=` …), not statements. The
 * design shows them in the default code color, so the highlighter treats them as plain names.
 */
export const OPTION_WORDS: ReadonlySet<string> = new Set([
  'lvl',
  'cons',
  'talent',
  'refine',
  'count',
  'resist',
  'particle_threshold',
  'particle_drop_count',
  'particle_element',
])

/** alias → canonical gcsim key (e.g. "raiden" → "raidenshogun"), plus the osimcustom slots. */
export const CHARACTERS: Readonly<Record<string, string>> = {
  ...(characters as Record<string, string>),
  ...Object.fromEntries(OSIM_CUSTOM_KEYS.map((k) => [k, k])),
}
/** alias → canonical gcsim weapon key. */
export const WEAPONS: Readonly<Record<string, string>> = weapons as Record<string, string>
/** alias → canonical gcsim artifact set key. */
export const SETS: Readonly<Record<string, string>> = artifacts as Record<string, string>
