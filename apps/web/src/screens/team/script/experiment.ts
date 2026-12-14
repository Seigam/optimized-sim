// "Experiment content" switches: which Workshop buffs, enemy and custom characters the team uses.
import type { CustomBuff, MemberKey, Team, WorkshopItem } from '@osim/core'
import type { TeamPatch } from '@osim/storage'

export interface ExperimentRow {
  item: WorkshopItem
  on: boolean
  title: string
  description: string
  /** needs the optimized-sim engine extension (osim_buff / osimcustom) */
  needsExtension: boolean
  /** the switch cannot be turned on (reason shown) */
  blocked?: string
}

const PLAIN_STATS = new Set([
  'hp',
  'hp_',
  'atk',
  'atk_',
  'def',
  'def_',
  'eleMas',
  'enerRech_',
  'critRate_',
  'critDMG_',
  'heal_',
  'dmg_',
  'all_dmg_',
  'atkSPD_',
  'physical_dmg_',
  'pyro_dmg_',
  'hydro_dmg_',
  'electro_dmg_',
  'cryo_dmg_',
  'anemo_dmg_',
  'geo_dmg_',
  'dendro_dmg_',
])

/** A buff can be written as plain `add stats` lines (engine/OSIM.md §6.2); everything else needs osim_buff. */
export function buffNeedsExtension(b: CustomBuff): boolean {
  if (b.timing.kind !== 'permanent') return true
  if (b.scope === 'enemy' || b.appliesTo === 'active') return true
  // team conditions (region selector, team requirement, stack key) are osim_buff only
  if (
    b.requires !== undefined ||
    b.stackKey !== undefined ||
    (typeof b.appliesTo === 'object' && 'region' in b.appliesTo)
  )
    return true
  return b.effects.some((e) => e.window !== undefined || !PLAIN_STATS.has(e.stat))
}

function customMember(id: string): MemberKey {
  return `custom:${id}`
}

export function experimentRows(team: Team, items: readonly WorkshopItem[], max = 8): ExperimentRow[] {
  const rows: ExperimentRow[] = []
  for (const item of items) {
    switch (item.kind) {
      case 'buff': {
        const on = team.workshop.buffIds.includes(item.id)
        const ext = buffNeedsExtension(item)
        const what = item.scope === 'enemy' ? 'Enemy debuff' : item.scope === 'team' ? 'Team buff' : 'Character buff'
        rows.push({
          item,
          on,
          title: item.name,
          description: `${what} · ${ext ? 'optimized-sim extension' : 'gcsim built-in'}`,
          needsExtension: ext,
        })
        break
      }
      case 'enemy': {
        const on = team.workshop.enemyId === item.id
        const n = item.targets.length
        rows.push({
          item,
          on,
          title: item.name,
          description: `gcsim built-in · ${n} ${n === 1 ? 'target' : 'targets'}`,
          needsExtension: false,
        })
        break
      }
      case 'character': {
        const on = team.members.includes(customMember(item.id))
        const full = !on && team.members.length >= 4
        // bound to a built-in engine character (Pingmo): plain gcsim lines, no extension
        const engine = !!item.engineCharacter
        rows.push({
          item,
          on,
          title: item.name,
          description: `${engine ? 'Engine character' : 'Custom character'} · ${on ? 'in team' : 'not in team'}`,
          needsExtension: !engine,
          ...(full ? { blocked: 'The team already has 4 members' } : {}),
        })
        break
      }
      default:
        break
    }
  }
  // Selected first, then active items; "off" items only when selected.
  return rows
    .filter((r) => r.on || r.item.status !== 'off')
    .sort((a, b) => Number(b.on) - Number(a.on))
    .slice(0, max)
}

/** Team change for switching a row on or off. */
export function experimentPatch(team: Team, item: WorkshopItem, on: boolean): TeamPatch {
  const w = team.workshop
  switch (item.kind) {
    case 'buff': {
      const buffIds = on ? [...new Set([...w.buffIds, item.id])] : w.buffIds.filter((id) => id !== item.id)
      return { workshop: { ...w, buffIds } }
    }
    case 'enemy': {
      if (on) return { workshop: { ...w, enemyId: item.id } }
      const { enemyId: _drop, ...rest } = w
      return { workshop: rest }
    }
    case 'character': {
      const m = customMember(item.id)
      const members = on
        ? team.members.includes(m)
          ? team.members
          : [...team.members, m]
        : team.members.filter((x) => x !== m)
      const customCharacterIds = on
        ? [...new Set([...w.customCharacterIds, item.id])]
        : w.customCharacterIds.filter((id) => id !== item.id)
      return { members, workshop: { ...w, customCharacterIds } }
    }
    default:
      return {}
  }
}
