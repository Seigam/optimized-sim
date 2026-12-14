// One weapon card (EN-Weapons): type, rarity, level, refinement, base ATK, secondary stat,
// wearer. Used by the Weapons list and the Character page.
import { formatStat, type ICachedWeapon, statName, weaponName, weaponRarity, weaponType, weaponTypeName } from '@osim/inventory'
import { Badge, CharacterAvatar, cn, IconLock, RarityBar, WeaponIcon } from '@osim/ui'
import { memo, type ReactNode } from 'react'
import { wearerOf } from '../artifacts/ArtifactTile'
import { fmtInt } from '../characters/common'
import { levelText, safeWeaponStats } from './weaponModel'

export interface WeaponCardProps {
  weapon: ICachedWeapon
  /** whole card opens the editor */
  onOpen?: (() => void) | undefined
  /** replaces the wearer row */
  footer?: ReactNode
  /** first line label, default "<Type> · <n>★" */
  eyebrow?: string | undefined
  /** narrow tile (Character page): smaller icon and numbers, level under the stats */
  compact?: boolean | undefined
  className?: string | undefined
}

export const WeaponCard = memo(function WeaponCard({ weapon, onOpen, footer, eyebrow, compact, className }: WeaponCardProps) {
  const rarity = weaponRarity(weapon.key)
  const stats = safeWeaponStats(weapon)
  const wearer = wearerOf(weapon.location)
  const name = weaponName(weapon.key)
  return (
    <article
      className={cn(
        'relative flex min-w-0 flex-col overflow-hidden rounded-card border border-line bg-card',
        onOpen && 'transition-colors hover:border-line-strong',
        className,
      )}
    >
      <RarityBar rarity={rarity} />
      <div className={cn('flex flex-1 flex-col gap-2', compact ? 'p-3' : 'px-4 py-3.5')}>
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-12 font-semibold text-muted">
            {eyebrow ?? (
              <>
                {weaponTypeName(weaponType(weapon.key))} · {rarity}★
              </>
            )}
          </span>
          {weapon.lock && (
            <span role="img" aria-label="Locked" className="text-jade">
              <IconLock size={13} />
            </span>
          )}
          {!compact && (
            <Badge size="sm" className="rounded-[6px] text-text-2">
              Lv {levelText(weapon.level, weapon.ascension)}
            </Badge>
          )}
          <Badge size="sm" strong className="rounded-[6px] text-text">
            R{weapon.refinement}
          </Badge>
        </div>
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {onOpen ? (
              <h2 className={cn('m-0 leading-[1.25] font-extrabold', compact ? 'text-15' : 'text-16')}>
                <button
                  type="button"
                  onClick={onOpen}
                  aria-label={`Edit ${name}`}
                  className="text-left after:absolute after:inset-0 after:content-[''] hover:text-jade-soft focus-visible:outline-none focus-visible:after:rounded-card focus-visible:after:outline-2 focus-visible:after:outline-jade"
                >
                  {name}
                </button>
              </h2>
            ) : (
              <h2 className={cn('m-0 leading-[1.25] font-extrabold', compact ? 'text-15' : 'text-16')}>{name}</h2>
            )}
            <div className="flex items-baseline gap-1.5">
              <span className={cn('leading-none font-extrabold tracking-[-0.01em]', compact ? 'text-22' : 'text-28')}>{stats ? fmtInt(stats.main.value) : '—'}</span>
              <span className="text-12 font-semibold text-muted">Base ATK</span>
            </div>
          </div>
          <WeaponIcon weaponKey={weapon.key} rarity={rarity} size={compact ? 44 : 56} />
        </div>
        <div className="flex justify-between gap-2 border-t border-line pt-2 text-13">
          {stats?.sub ? (
            <>
              <span className="text-muted">{statName(stats.sub.key)}</span>
              <strong className="font-extrabold">{formatStat(stats.sub.key, stats.sub.value)}</strong>
            </>
          ) : (
            <span className="text-muted">{stats ? 'No secondary stat' : 'Stats not available'}</span>
          )}
        </div>
        {compact && <span className="mt-auto text-12 text-muted">Lv {levelText(weapon.level, weapon.ascension)}</span>}
        <div className={cn('border-t border-line pt-2', !compact && 'mt-auto')}>
          {footer ?? (
            <span className={cn('flex min-h-[22px] items-center gap-1.5 text-12 font-semibold', wearer ? 'text-text-2' : 'text-muted')}>
              {wearer ? (
                <>
                  <CharacterAvatar charKey={wearer.key} name={wearer.name} element={wearer.element} size={22} shape="circle" />
                  <span className="truncate">Equipped by {wearer.name}</span>
                </>
              ) : (
                'Unequipped'
              )}
            </span>
          )}
        </div>
      </div>
    </article>
  )
})
