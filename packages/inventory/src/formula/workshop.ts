import { allElementWithPhyKeys, type ElementWithPhyKey } from '@genshin-optimizer/gi/consts'
import type { CustomEnemy } from '@osim/core'
import type { EnemySettings } from './types'

/** Formula enemy settings from a Workshop custom enemy (level + per-element resistance). */
export function enemySettingsFromWorkshop(enemy: Pick<CustomEnemy, 'level' | 'resist'>): EnemySettings {
  const resist: Partial<Record<ElementWithPhyKey, number>> = {}
  for (const ele of allElementWithPhyKeys) {
    const r = enemy.resist[ele]
    if (typeof r === 'number' && Number.isFinite(r)) resist[ele] = r
  }
  return { level: enemy.level, resist }
}
