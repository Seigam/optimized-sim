// Final-stat reads of the optimized character (GO formula), their units, and
// constraint thresholds. GO units outside, formula decimals inside:
// percent stats are percent numbers (25 = 25%) and `enerRech_` includes the
// base 100%, while the formula's final.enerRech_ is the bonus only.
import { allElementWithPhyKeys } from '@genshin-optimizer/gi/consts'
import { own, type Read } from '@genshin-optimizer/gi/formula'

const ELE_DMG = /^([a-z]+)_dmg_$/
const eleKeys = new Set<string>(allElementWithPhyKeys)
const PLAIN = ['hp', 'atk', 'def', 'eleMas', 'enerRech_', 'critRate_', 'critDMG_', 'heal_', 'incHeal_'] as const
type Plain = (typeof PLAIN)[number]
const FLAT = new Set<string>(['hp', 'atk', 'def', 'eleMas'])

/** Stats shown for every candidate (GO keys). */
export const DISPLAY_STATS: readonly string[] = [...PLAIN, ...allElementWithPhyKeys.map((e) => `${e}_dmg_`)]

/** Stats a constraint can use. */
export const CONSTRAINT_STATS: readonly string[] = [
  'enerRech_',
  'critRate_',
  'critDMG_',
  'atk',
  'hp',
  'def',
  'eleMas',
  'heal_',
  ...allElementWithPhyKeys.map((e) => `${e}_dmg_`),
]

export function isConstraintStat(stat: string): boolean {
  return CONSTRAINT_STATS.includes(stat)
}

/** The formula read of a final stat for member `src` (crit preset 0), or undefined if unknown. */
export function finalStatRead(stat: string, src = '0'): Read | undefined {
  const f = own.final
  let r: Read | undefined
  const ele = ELE_DMG.exec(stat)?.[1]
  if (ele && eleKeys.has(ele)) r = f.dmg_.with('ele', ele as never)
  else if ((PLAIN as readonly string[]).includes(stat)) r = f[stat as Plain]
  return r?.withTag({ src: src as never, preset: 'preset0' })
}

/** GO units → formula value (25 → 0.25; ER 200 → 1.0 bonus). */
export function toFormulaUnits(stat: string, value: number): number {
  if (FLAT.has(stat)) return value
  if (stat === 'enerRech_') return value / 100 - 1
  return value / 100
}

/** Formula value → GO units (inverse of toFormulaUnits). */
export function toGoUnits(stat: string, value: number): number {
  if (FLAT.has(stat)) return value
  if (stat === 'enerRech_') return (value + 1) * 100
  return value * 100
}
