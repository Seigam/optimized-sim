// One artifact card (EN-Artifacts tile): slot, level, set, main stat, substats with roll
// pips, efficiency and the wearer. Used by the Artifacts list, the Character page and the
// edit dialog preview.
import {
  artifactSetName,
  artifactSlotName,
  characterElement,
  characterName,
  formatStat,
  getInventory,
  type ICachedArtifact,
  type SubstatKey,
  statName,
} from '@osim/inventory'
import {
  ArtifactIcon,
  Checkbox,
  CharacterAvatar,
  cn,
  Dot,
  IconLock,
  IconUnlock,
  ProgressBar,
  RarityBar,
  RollPips,
} from '@osim/ui'
import { memo, type ReactNode } from 'react'
import { fmtPct } from '../characters/common'
import { ALL_SUBSTATS, artifactEfficiency, setColor, setShortName } from './artifactModel'

export interface ArtifactTileProps {
  art: ICachedArtifact
  /** substats that count for efficiency (default all) */
  counted?: readonly SubstatKey[] | undefined
  selected?: boolean | undefined
  /** shows the selection checkbox */
  onSelectChange?: ((selected: boolean) => void) | undefined
  /** whole tile opens the editor */
  onOpen?: (() => void) | undefined
  onToggleLock?: (() => void) | undefined
  /** raised: preview inside a dialog */
  tone?: 'card' | 'raised' | undefined
  /** hide the wearer row (Character page: they are all on the same character) */
  hideWearer?: boolean | undefined
  /** replaces the wearer row (e.g. Change / Unequip buttons; give them `relative z-10`) */
  footer?: ReactNode
  /** narrow tiles (Character page): set in the header, short substat names */
  compact?: boolean | undefined
  className?: string | undefined
}

const SHORT_SUB: Record<string, string> = {
  critRate_: 'CRIT Rate',
  critDMG_: 'CRIT DMG',
  enerRech_: 'ER%',
  eleMas: 'EM',
  atk_: 'ATK%',
  hp_: 'HP%',
  def_: 'DEF%',
  atk: 'ATK',
  hp: 'HP',
  def: 'DEF',
}

/** Wearer of an artifact/weapon location, as a character key + display name. */
export function wearerOf(location: string) {
  if (!location) return undefined
  const inv = getInventory()
  const key = inv.locationToCharacterKey(location as Parameters<typeof inv.locationToCharacterKey>[0])
  return { key, name: characterName(location as Parameters<typeof characterName>[0]), element: safeElement(key) }
}

function safeElement(key: string): string | undefined {
  try {
    return characterElement(key as Parameters<typeof characterElement>[0])
  } catch {
    return undefined
  }
}

export const ArtifactTile = memo(function ArtifactTile({
  art,
  counted = ALL_SUBSTATS,
  selected,
  onSelectChange,
  onOpen,
  onToggleLock,
  tone = 'card',
  hideWearer,
  footer,
  compact,
  className,
}: ArtifactTileProps) {
  const eff = artifactEfficiency(art, counted)
  const wearer = wearerOf(art.location)
  const slotName = artifactSlotName(art.slotKey, true)
  const setName = artifactSetName(art.setKey)
  const raised = tone === 'raised'
  const openLabel = `Edit ${setName} ${slotName}, ${statName(art.mainStatKey)} +${art.level}`
  const opener = (label: ReactNode, cls: string) =>
    onOpen ? (
      <button
        type="button"
        onClick={onOpen}
        aria-label={openLabel}
        className={cn(
          cls,
          "text-left after:absolute after:inset-0 after:content-[''] hover:text-text focus-visible:outline-none focus-visible:after:rounded-tile focus-visible:after:outline-2 focus-visible:after:outline-jade",
        )}
      >
        {label}
      </button>
    ) : (
      <span className={cls}>{label}</span>
    )
  const subs = [
    ...art.substats.filter((s) => s.key).map((s) => ({ s, inactive: false })),
    ...(art.unactivatedSubstats ?? []).filter((s) => s.key).map((s) => ({ s, inactive: true })),
  ]
  return (
    <article
      className={cn(
        'relative flex min-w-0 flex-col overflow-hidden rounded-tile border',
        raised ? 'bg-raised' : 'bg-card',
        selected ? 'border-jade shadow-[0_0_0_1px_var(--color-jade)]' : 'border-line',
        onOpen && 'transition-colors hover:border-line-strong',
        className,
      )}
    >
      <RarityBar rarity={art.rarity} height={3} />
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="flex items-center gap-2">
          {onSelectChange && (
            <Checkbox
              size="lg"
              checked={!!selected}
              onCheckedChange={onSelectChange}
              aria-label={`Select ${setName} ${slotName}`}
              className="relative z-10"
            />
          )}
          {compact ? (
            opener(`${slotName} · ${setShortName(art.setKey)}`, 'min-w-0 flex-1 truncate text-12 font-semibold text-muted')
          ) : (
            <span className="min-w-0 flex-1 truncate text-12 font-semibold text-muted">{slotName}</span>
          )}
          <span
            className={cn(
              'inline-flex h-[22px] items-center rounded-[6px] px-2 text-12 font-extrabold',
              raised ? 'bg-bg' : 'bg-raised',
            )}
          >
            +{art.level}
          </span>
        </div>
        {!compact && (
          <div className="flex items-center gap-[7px] text-13 font-semibold text-text-2">
            <Dot color={setColor(art.setKey)} />
            {opener(setName, 'min-w-0 truncate')}
          </div>
        )}
        <div className="flex items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="mt-0.5 truncate text-13 text-text-2">{statName(art.mainStatKey)}</span>
            <span className="text-22 leading-none font-extrabold">{formatStat(art.mainStatKey, art.mainStatVal)}</span>
          </div>
          <ArtifactIcon setKey={art.setKey} slotKey={art.slotKey} rarity={art.rarity} size={44} />
        </div>
        <div className={cn('flex flex-col gap-1.5 border-t pt-2', raised ? 'border-line-strong' : 'border-line')}>
          {subs.length === 0 && <span className="text-13 text-muted">No substats</span>}
          {subs.map(({ s, inactive }) => (
            <div key={`${s.key}${inactive ? '-i' : ''}`} className={cn('flex items-center gap-2 text-13', inactive && 'opacity-50')}>
              <span className="min-w-0 flex-1 truncate text-text-2">
                {compact ? (SHORT_SUB[s.key] ?? statName(s.key)) : statName(s.key)}
                {inactive && <span className="sr-only"> (inactive)</span>}
              </span>
              <RollPips rolls={s.rolls.length} />
              <strong className="w-[46px] shrink-0 text-right font-extrabold tabular-nums">{formatStat(s.key, s.value)}</strong>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1 pt-1">
          <div className="flex justify-between text-12">
            <span className="text-muted">Substat efficiency</span>
            <strong className="font-extrabold">{fmtPct(eff)}</strong>
          </div>
          <ProgressBar value={eff} track={raised ? 'bg' : 'raised'} />
        </div>
        {footer != null && (
          <div className={cn('mt-auto flex items-center gap-2 border-t pt-2', raised ? 'border-line-strong' : 'border-line')}>{footer}</div>
        )}
        {!hideWearer && footer == null && (
          <div
            className={cn(
              'mt-auto flex min-h-[42px] items-center justify-between gap-2 border-t pt-2',
              raised ? 'border-line-strong' : 'border-line',
            )}
          >
            <span className={cn('flex min-w-0 items-center gap-1.5 text-12 font-semibold', wearer ? 'text-text-2' : 'text-muted')}>
              {wearer ? (
                <>
                  <CharacterAvatar charKey={wearer.key} name={wearer.name} element={wearer.element} size={22} shape="circle" />
                  <span className="truncate">Equipped by {wearer.name}</span>
                </>
              ) : (
                'Unequipped'
              )}
            </span>
            {onToggleLock ? (
              <button
                type="button"
                aria-label="Locked"
                aria-pressed={art.lock}
                title={art.lock ? 'Locked · click to unlock' : 'Unlocked · click to lock'}
                onClick={onToggleLock}
                className={cn(
                  'relative z-10 inline-flex size-[34px] shrink-0 items-center justify-center rounded-chip border transition-colors',
                  art.lock ? 'border-jade-line bg-jade-tint text-jade' : 'border-line text-muted hover:bg-raised hover:text-text',
                )}
              >
                {art.lock ? <IconLock size={15} /> : <IconUnlock size={15} />}
              </button>
            ) : (
              <span
                role="img"
                aria-label={art.lock ? 'Locked' : 'Unlocked'}
                className={cn(
                  'inline-flex size-[30px] shrink-0 items-center justify-center rounded-chip',
                  art.lock ? 'bg-jade-tint text-jade' : 'text-muted',
                )}
              >
                {art.lock ? <IconLock size={14} /> : <IconUnlock size={14} />}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  )
})
