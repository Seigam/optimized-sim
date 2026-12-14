// Game-specific visuals: element marks and character / weapon / artifact images.
import type { ArtifactSetKey, ArtifactSlotKey, CharacterKey, WeaponKey } from '@genshin-optimizer/gi/consts'
import { useState, type ReactNode } from 'react'
import { Dot } from './Chip'
import { cn } from './cn'
import { elementColor, elementLabel, elementTint, rarityColor, type ElementColorKey } from './colors'
import { safeAsset, useGoAssets } from './goAssets'
import { IconArtifacts, IconWeapons } from './icons'

// ---------------------------------------------------------------------------
// Elements
// ---------------------------------------------------------------------------

const ELEMENT_GLYPH: Record<ElementColorKey, ReactNode> = {
  pyro: <path d="M12 21.5a6.5 6.5 0 006.5-6.5c0-4.3-3.2-6.4-4.6-11-1.2 2.9-2.3 4.1-4 5.3C8 10.6 5.5 12.2 5.5 15a6.5 6.5 0 006.5 6.5z" />,
  hydro: <path d="M12 3s6.5 6.8 6.5 11.5a6.5 6.5 0 01-13 0C5.5 9.8 12 3 12 3z" />,
  electro: <path d="M13.5 2.5L5 14h6.2l-1.4 7.5L19 10h-6.4z" />,
  cryo: (
    <path d="M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5M9.5 4l2.5 2 2.5-2M9.5 20l2.5-2 2.5 2M4.3 11l2.9-1.2-.4-3M19.7 13l-2.9 1.2.4 3M4.3 13l2.9 1.2-.4 3M19.7 11l-2.9-1.2.4-3" />
  ),
  anemo: <path d="M3 9h11a3 3 0 10-3-3M3 14h15a3 3 0 11-3 3M5 19h6" />,
  geo: (
    <>
      <path d="M12 2.5l8 4.75v9.5L12 21.5l-8-4.75v-9.5z" />
      <path d="M12 8l4 2.3v4.4L12 17l-4-2.3v-4.4z" />
    </>
  ),
  dendro: (
    <>
      <path d="M5 19c0-8.5 5.5-13.6 14.5-14.5C18.6 13.5 13.5 19 5 19z" />
      <path d="M5 19l8.5-8.5" />
    </>
  ),
  physical: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.6 2.6M15.8 15.8l2.6 2.6M5.6 18.4l2.6-2.6M15.8 8.2l2.6-2.6" />
    </>
  ),
}

export interface ElementIconProps {
  /** GO element key ('electro') or display name ('Electro'). */
  element: string
  size?: number | undefined
  /** Default: the element color. */
  color?: string | undefined
  /** Hide from assistive tech when the element name is already written next to it. */
  decorative?: boolean | undefined
  className?: string | undefined
}

/** Simple element glyph in the element color. */
export function ElementIcon({ element, size = 16, color, decorative, className }: ElementIconProps) {
  const key = element.toLowerCase() as ElementColorKey
  const glyph = ELEMENT_GLYPH[key] ?? <circle cx="12" cy="12" r="6" />
  return (
    <svg
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': elementLabel(element) })}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? elementColor(element)}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('shrink-0', className)}
    >
      {glyph}
    </svg>
  )
}

/** Dot in the element color (decorative). */
export function ElementDot({ element, size = 8, className }: { element: string; size?: number | undefined; className?: string | undefined }) {
  return <Dot color={elementColor(element)} size={size} className={className} />
}

export interface ElementBadgeProps {
  element: string
  /** dark: translucent black pill for portraits (default) · plain: no background */
  tone?: 'dark' | 'plain' | undefined
  className?: string | undefined
}

/** "● Electro" pill, as on character cards. */
export function ElementBadge({ element, tone = 'dark', className }: ElementBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex h-[26px] shrink-0 items-center gap-1.5 text-12 font-semibold text-text',
        tone === 'dark' && 'rounded-[13px] bg-black/40 px-2.5',
        className,
      )}
    >
      <ElementDot element={element} />
      {elementLabel(element)}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

function initialsOf(name: string) {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return (words[0] ?? '?').slice(0, 2).toUpperCase()
  return `${(words[0] ?? '')[0] ?? ''}${(words[words.length - 1] ?? '')[0] ?? ''}`.toUpperCase()
}

function radiusFor(size: number, shape: 'tile' | 'circle') {
  if (shape === 'circle') return '50%'
  return size >= 56 ? 10 : 8
}

export interface CharacterAvatarProps {
  /** GO character key (e.g. 'RaidenShogun'). Unknown keys (Workshop characters) show initials. */
  charKey?: string | undefined
  /** Display name; used for alt text and initials. */
  name: string
  /** Element (GO key or name) — sets the background tint and initials color. */
  element?: string | undefined
  /** px, default 40 */
  size?: number | undefined
  /** tile (rounded square, default) · circle */
  shape?: 'tile' | 'circle' | undefined
  /** GO image: 'iconSide' (default, side portrait) or 'icon' (front). */
  variant?: 'icon' | 'iconSide' | undefined
  /** Traveler gender. Default 'F'. */
  gender?: 'F' | 'M' | undefined
  /** Override the initials ("RS"). */
  initials?: string | undefined
  /** Hide from assistive tech when the name is written next to it (usual case). Default true. */
  decorative?: boolean | undefined
  className?: string | undefined
}

/** Character portrait on the element tint; falls back to initials (like the designs) when no image. */
export function CharacterAvatar({
  charKey,
  name,
  element,
  size = 40,
  shape = 'tile',
  variant = 'iconSide',
  gender = 'F',
  initials,
  decorative = true,
  className,
}: CharacterAvatarProps) {
  const assets = useGoAssets()
  const [broken, setBroken] = useState<string | null>(null)
  const src =
    assets && charKey ? safeAsset(() => assets.characterAsset(charKey as CharacterKey, variant, gender)) : undefined
  const showImg = src && broken !== src
  return (
    <span
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
      className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden', className)}
      style={{ width: size, height: size, borderRadius: radiusFor(size, shape), background: elementTint(element) }}
    >
      {showImg ? (
        <img
          src={src}
          alt=""
          draggable={false}
          loading="lazy"
          onError={() => setBroken(src)}
          className={cn('size-full object-cover', variant === 'iconSide' && 'scale-[1.15] object-top')}
        />
      ) : (
        <span
          className="font-extrabold tracking-[-0.03em] opacity-50"
          style={{ color: elementColor(element), fontSize: Math.max(10, Math.round(size * 0.36)) }}
        >
          {initials ?? initialsOf(name)}
        </span>
      )}
    </span>
  )
}

interface ItemIconBase {
  /** px, default 48 */
  size?: number | undefined
  rarity?: number | undefined
  /** Alt text / accessible name. Omit when the name is written next to it. */
  name?: string | undefined
  className?: string | undefined
}

function ItemTile({
  src,
  size,
  rarity,
  name,
  fallback,
  className,
}: {
  src: string | undefined
  size: number
  rarity: number | undefined
  name: string | undefined
  fallback: ReactNode
  className: string | undefined
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const showImg = src && broken !== src
  return (
    <span
      {...(name ? { role: 'img', 'aria-label': name } : { 'aria-hidden': true })}
      className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-raised', className)}
      style={{
        width: size,
        height: size,
        borderRadius: size >= 56 ? 10 : 8,
        backgroundImage:
          rarity != null ? `linear-gradient(180deg, transparent 40%, color-mix(in srgb, ${rarityColor(rarity)} 22%, transparent))` : undefined,
        boxShadow: rarity != null ? `inset 0 -2px 0 ${rarityColor(rarity)}` : undefined,
      }}
    >
      {showImg ? (
        <img src={src} alt="" draggable={false} loading="lazy" onError={() => setBroken(src)} className="size-[88%] object-contain" />
      ) : (
        <span className="text-dim">{fallback}</span>
      )}
    </span>
  )
}

export interface WeaponIconProps extends ItemIconBase {
  /** GO weapon key. Unknown keys (Workshop weapons) show a generic icon. */
  weaponKey?: string | undefined
  /** Ascended (awakened) art. Default true. */
  ascended?: boolean | undefined
}

export function WeaponIcon({ weaponKey, ascended = true, size = 48, rarity, name, className }: WeaponIconProps) {
  const assets = useGoAssets()
  const src = assets && weaponKey ? safeAsset(() => assets.weaponAsset(weaponKey as WeaponKey, ascended)) : undefined
  return (
    <ItemTile
      src={src}
      size={size}
      rarity={rarity}
      name={name}
      className={className}
      fallback={<IconWeapons size={Math.round(size * 0.45)} />}
    />
  )
}

export interface ArtifactIconProps extends ItemIconBase {
  setKey?: string | undefined
  slotKey: ArtifactSlotKey
}

export function ArtifactIcon({ setKey, slotKey, size = 48, rarity, name, className }: ArtifactIconProps) {
  const assets = useGoAssets()
  const src =
    assets && setKey ? safeAsset(() => assets.artifactAsset(setKey as ArtifactSetKey, slotKey)) : undefined
  return (
    <ItemTile
      src={src}
      size={size}
      rarity={rarity}
      name={name}
      className={className}
      fallback={<IconArtifacts size={Math.round(size * 0.45)} />}
    />
  )
}
