// Keys that exist in Genshin Optimizer but not in the game: GO's own made-up test content
// (GO's source skips them too, e.g. randomizeCharacter "Do not return somnia"). The app hides
// them everywhere: inventory lists, add dialogs, Workshop templates, the simulation.
import type { CharacterKey, WeaponKey } from '@genshin-optimizer/gi/consts'

export const nonGameCharacterKeys: ReadonlySet<string> = new Set<CharacterKey>(['Somnia'])
export const nonGameWeaponKeys: ReadonlySet<string> = new Set<WeaponKey>(['QuantumCatalyst'])

export function isGameCharacterKey(key: string): boolean {
  return !nonGameCharacterKeys.has(key)
}

export function isGameWeaponKey(key: string): boolean {
  return !nonGameWeaponKeys.has(key)
}
