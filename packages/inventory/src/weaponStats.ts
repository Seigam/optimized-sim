import { toPercent } from '@genshin-optimizer/common/util'
import type { IWeapon } from '@genshin-optimizer/gi/good'
import { charData, genshinCalculatorWithEntries, own, teamData, weaponData, withMember } from '@genshin-optimizer/gi/formula'

export interface WeaponStatLine {
  /** GO stat key (atk, critRate_, enerRech_ …) */
  key: string
  /** GO units (percent stats as percent numbers) */
  value: number
}
export interface WeaponStats {
  main: WeaponStatLine
  sub?: WeaponStatLine
}

const cache = new Map<string, WeaponStats>()

/** Base ATK and secondary stat of a weapon at its level/ascension (GO's formula). */
export function weaponStats(weapon: Pick<IWeapon, 'key' | 'level' | 'ascension' | 'refinement'>): WeaponStats {
  const k = `${weapon.key}|${weapon.level}|${weapon.ascension}|${weapon.refinement}`
  const hit = cache.get(k)
  if (hit) return hit
  // Some weapon sheets (e.g. A Thousand Floating Dreams) read the wielder's and the team's
  // elements, so compute inside a one-member team with a stand-in wielder. Base ATK and the
  // secondary stat do not depend on who holds the weapon.
  const calc = genshinCalculatorWithEntries([
    ...teamData(['0']),
    ...withMember(
      '0',
      ...charData({ key: 'Nahida', level: 90, ascension: 6, constellation: 0, talent: { auto: 1, skill: 1, burst: 1 } } as never),
      ...weaponData({ ...weapon, location: '', lock: false } as IWeapon)
    ),
  ]).withTag({ src: '0', dst: '0' } as never)
  const p = calc.compute(own.weapon.primary)
  const out: WeaponStats = { main: { key: p.meta.tag?.q ?? 'atk', value: p.val } }
  const s = calc.compute(own.weapon.secondary)
  const sk = s.meta.tag?.q
  if (sk && s.val) out.sub = { key: sk, value: toPercent(s.val, sk) }
  if (cache.size > 2000) cache.clear()
  cache.set(k, out)
  return out
}
