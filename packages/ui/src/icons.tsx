// Hand-written stroke icons on a 24×24 grid, matching the designs' inline SVGs.
// Every icon is decorative (aria-hidden); give the surrounding control its accessible name.
import type { ReactNode, SVGProps } from 'react'

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  /** Rendered width and height in px. Default 16 (rail icons use 20). */
  size?: number | undefined
  /** Stroke width on the 24-unit grid. */
  strokeWidth?: number | undefined
}

function make(name: string, body: ReactNode, defaults: { strokeWidth?: number; fill?: string } = {}) {
  function Icon({ size = 16, strokeWidth, ...rest }: IconProps) {
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={defaults.fill ?? 'none'}
        stroke="currentColor"
        strokeWidth={strokeWidth ?? defaults.strokeWidth ?? 2}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...rest}
      >
        {body}
      </svg>
    )
  }
  Icon.displayName = name
  return Icon
}

// ---- rail ----
export const IconTeams = make(
  'IconTeams',
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
    <path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c2 .8 3.2 2.6 3.5 5.2" />
  </>,
)
export const IconCharacters = make(
  'IconCharacters',
  <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1-4.2 4-6.5 8-6.5s7 2.3 8 6.5" />
  </>,
)
export const IconArtifacts = make(
  'IconArtifacts',
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3c2 2.5 2 4.5 0 6-2-1.5-2-3.5 0-6zM21 12c-2.5 2-4.5 2-6 0 1.5-2 3.5-2 6 0zM12 21c-2-2.5-2-4.5 0-6 2 1.5 2 3.5 0 6zM3 12c2.5-2 4.5-2 6 0-1.5 2-3.5 2-6 0z" />
  </>,
)
export const IconWeapons = make(
  'IconWeapons',
  <>
    <path d="M14.5 3.5L20.5 3.5 20.5 9.5 9 21 3 15z" />
    <path d="M6 12l6 6" />
  </>,
)
export const IconWorkshop = make(
  'IconWorkshop',
  <>
    <path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 006 21h12a1.7 1.7 0 001.5-2.5L14 9V3" />
    <path d="M7.5 15h9" />
  </>,
)
export const IconSettings = make(
  'IconSettings',
  <>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </>,
)

// ---- common ----
export const IconPlus = make('IconPlus', <path d="M12 5v14M5 12h14" />, { strokeWidth: 2.5 })
export const IconMinus = make('IconMinus', <path d="M5 12h14" />, { strokeWidth: 2.5 })
export const IconPlay = make('IconPlay', <path d="M7 4.5l12 7.5-12 7.5z" />, { fill: 'currentColor', strokeWidth: 1.5 })
export const IconSearch = make(
  'IconSearch',
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </>,
)
export const IconFilter = make('IconFilter', <path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" />)
export const IconClose = make('IconClose', <path d="M6 6l12 12M18 6L6 18" />, { strokeWidth: 2.5 })
export const IconChevronDown = make('IconChevronDown', <path d="M6 9l6 6 6-6" />, { strokeWidth: 3 })
export const IconChevronUp = make('IconChevronUp', <path d="M6 15l6-6 6 6" />, { strokeWidth: 3 })
export const IconChevronLeft = make('IconChevronLeft', <path d="M15 6l-6 6 6 6" />, { strokeWidth: 3 })
export const IconChevronRight = make('IconChevronRight', <path d="M9 6l6 6-6 6" />, { strokeWidth: 3 })
export const IconArrowLeft = make('IconArrowLeft', <path d="M19 12H5M11 6l-6 6 6 6" />)
export const IconLock = make(
  'IconLock',
  <>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </>,
)
export const IconUnlock = make(
  'IconUnlock',
  <>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 017.6-1.7" />
  </>,
)
export const IconWarning = make(
  'IconWarning',
  <>
    <path d="M12 3.5l9.5 16.5h-19z" />
    <path d="M12 10v4.5M12 17.5h.01" />
  </>,
)
export const IconInfo = make(
  'IconInfo',
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.5h.01" />
  </>,
)
export const IconCheck = make('IconCheck', <path d="M5 12.5l4.5 4.5L19 7.5" />, { strokeWidth: 3.5 })
export const IconExternal = make('IconExternal', <path d="M7 17L17 7M9 7h8v8" />, { strokeWidth: 2.4 })
export const IconCopy = make(
  'IconCopy',
  <>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 012-2h8" />
  </>,
)
export const IconLink = make(
  'IconLink',
  <>
    <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
  </>,
)
export const IconRefresh = make(
  'IconRefresh',
  <>
    <path d="M20 12a8 8 0 11-2.3-5.6" />
    <path d="M20 4v5h-5" />
  </>,
  { strokeWidth: 2.6 },
)
export const IconDownload = make('IconDownload', <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />)
export const IconUpload = make('IconUpload', <path d="M12 16V5M7 10l5-5 5 5M5 20h14" />)
export const IconScan = make(
  'IconScan',
  <>
    <path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3" />
    <path d="M8 12h8" />
  </>,
)
export const IconTrash = make('IconTrash', <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />)
export const IconGrid = make(
  'IconGrid',
  <>
    <rect x="4" y="4" width="7" height="7" rx="1.5" />
    <rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" />
    <rect x="13" y="13" width="7" height="7" rx="1.5" />
  </>,
)
export const IconList = make('IconList', <path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" />)
export const IconFile = make(
  'IconFile',
  <>
    <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" />
    <path d="M14 3v5h5" />
  </>,
)
export const IconMore = make(
  'IconMore',
  <>
    <circle cx="5" cy="12" r="1.2" />
    <circle cx="12" cy="12" r="1.2" />
    <circle cx="19" cy="12" r="1.2" />
  </>,
  { strokeWidth: 2.4 },
)
export const IconEdit = make('IconEdit', <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />)

/** The optimized-sim mark: a jade diamond outline with a filled inner diamond. */
export function LogoMark({ size = 30, className }: { size?: number | undefined; className?: string | undefined }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" className={className}>
      <path d="M12 2l8 10-8 10-8-10z" fill="none" stroke="var(--color-jade)" strokeWidth="2" />
      <path d="M12 7l4 5-4 5-4-5z" fill="var(--color-jade)" />
    </svg>
  )
}
