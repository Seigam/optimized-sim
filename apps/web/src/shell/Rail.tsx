import {
  IconArtifacts,
  IconCharacters,
  IconSettings,
  IconTeams,
  IconWeapons,
  IconWorkshop,
  LogoMark,
  cn,
  type IconProps,
} from '@osim/ui'
import { Link, useRouterState } from '@tanstack/react-router'
import type { ComponentType } from 'react'

type RailPath = '/teams' | '/characters' | '/artifacts' | '/weapons' | '/workshop' | '/settings'

interface RailItem {
  to: RailPath
  label: string
  icon: ComponentType<IconProps>
  /** Path prefixes that light this item up. */
  match: string[]
}

const MAIN: RailItem[] = [
  { to: '/teams', label: 'Teams', icon: IconTeams, match: ['/teams'] },
  { to: '/characters', label: 'Characters', icon: IconCharacters, match: ['/characters'] },
  { to: '/artifacts', label: 'Artifacts', icon: IconArtifacts, match: ['/artifacts'] },
  { to: '/weapons', label: 'Weapons', icon: IconWeapons, match: ['/weapons'] },
  { to: '/workshop', label: 'Workshop', icon: IconWorkshop, match: ['/workshop'] },
]
// Import lives under Settings (EN-Import shows Settings active).
const SETTINGS: RailItem = { to: '/settings', label: 'Settings', icon: IconSettings, match: ['/settings', '/import'] }

function isActive(pathname: string, item: RailItem) {
  return item.match.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

function RailLink({ item, active, className }: { item: RailItem; active: boolean; className?: string }) {
  const Icon = item.icon
  return (
    <li className={cn('flex', className)}>
      <Link
        to={item.to}
        aria-current={active ? 'page' : undefined}
        data-active={active || undefined}
        className={cn(
          'flex h-[60px] w-[68px] flex-col items-center justify-center gap-1 rounded-tile text-nav font-semibold transition-colors',
          active ? 'bg-jade-tint text-jade' : 'text-muted hover:bg-white/[0.03] hover:text-text',
        )}
      >
        <Icon size={20} />
        {item.label}
      </Link>
    </li>
  )
}

/** The 84 px icon rail on the left of every screen. */
export function Rail() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  return (
    <nav
      aria-label="Main navigation"
      className="sticky top-0 flex h-screen w-rail shrink-0 flex-col items-center border-r border-line-soft bg-rail px-2 py-4"
    >
      <div className="mb-5 flex" title="optimized-sim">
        <LogoMark size={30} />
      </div>
      <ul className="m-0 flex flex-1 list-none flex-col items-center gap-1.5 p-0">
        {MAIN.map((item) => (
          <RailLink key={item.to} item={item} active={isActive(pathname, item)} />
        ))}
        <RailLink item={SETTINGS} active={isActive(pathname, SETTINGS)} className="mt-auto" />
      </ul>
    </nav>
  )
}
