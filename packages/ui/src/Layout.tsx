// Page structure and small display pieces shared by every screen.
import { Children, Fragment, isValidElement, useId, type HTMLAttributes, type ReactNode } from 'react'
import { Dot } from './Chip'
import { cn } from './cn'
import { STATUS_COLOR } from './colors'

// ---------------------------------------------------------------------------
// Page / SidePanel
// ---------------------------------------------------------------------------

export interface PageProps extends HTMLAttributes<HTMLDivElement> {
  /** Vertical gap between page sections in px. Default 18 (designs use 16–18). */
  gap?: 14 | 16 | 18 | undefined
  /** Centered narrow column (Import uses 1000 px). */
  narrow?: number | undefined
}

/**
 * The padded content column of a screen (20 px × 24 px, sections 18 px apart, max 1680 px).
 * AppLayout does not pad its content, so screens with a side panel can sit flush:
 *   <SidePanel …/> <Page>…</Page>
 */
export function Page({ gap = 18, narrow, className, children, ...rest }: PageProps) {
  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-page min-w-0 flex-1 flex-col px-6 pt-5 pb-8',
        gap === 18 ? 'gap-[18px]' : gap === 16 ? 'gap-4' : 'gap-3.5',
        className,
      )}
      style={narrow ? { maxWidth: narrow + 48 } : undefined}
      {...rest}
    >
      {children}
    </div>
  )
}

export interface SidePanelProps extends HTMLAttributes<HTMLElement> {
  /** Accessible name of the panel region. */
  'aria-label': string
  /** px, default 270 (Workshop); Artifact filters use 272. */
  width?: number | undefined
}

/** Left column next to the rail (Workshop list, Artifact filters). Sticky, scrolls on its own. */
export function SidePanel({ width = 270, className, style, children, ...rest }: SidePanelProps) {
  return (
    <aside
      className={cn(
        'sticky top-0 flex h-screen shrink-0 flex-col gap-3.5 overflow-y-auto border-r border-line-soft bg-panel px-3.5 py-5',
        className,
      )}
      style={{ width, ...style }}
      {...rest}
    >
      {children}
    </aside>
  )
}

// ---------------------------------------------------------------------------
// PageHeader / Breadcrumbs
// ---------------------------------------------------------------------------

export interface PageHeaderProps {
  title: ReactNode
  /** Line above the title (13 px muted): breadcrumbs or context like "4 teams · Database 1". */
  eyebrow?: ReactNode
  /** Line below the title (13 px muted), e.g. "41 characters · Database 1". */
  subtitle?: ReactNode
  /** Badges / tags under the title (Workshop "Source: …", "unverified"). */
  badges?: ReactNode
  /** Right side: tabs, search, buttons. Wraps under the title on narrow screens. */
  actions?: ReactNode
  /** id for the <h1>. */
  titleId?: string | undefined
  className?: string | undefined
}

/** Screen header: eyebrow, 28 px title, subtitle / badges on the left; actions on the right, bottom-aligned. */
export function PageHeader({ title, eyebrow, subtitle, badges, actions, titleId, className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-end gap-3.5', className)}>
      <div className="min-w-0 flex-[1_1_260px]">
        {eyebrow != null && <div className="flex min-h-5 items-center text-13 text-muted">{eyebrow}</div>}
        <h1 id={titleId} className={cn('m-0 text-28 font-extrabold tracking-[-0.01em]', eyebrow != null && 'mt-0.5')}>
          {title}
        </h1>
        {subtitle != null && <div className="mt-0.5 text-13 text-muted">{subtitle}</div>}
        {badges != null && <div className="mt-1.5 flex flex-wrap gap-1.5">{badges}</div>}
      </div>
      {actions != null && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  )
}

/**
 * Breadcrumb trail: children are links (router <Link>s) or text, separated by "/".
 * The last item is the current page; give it aria-current="page" if it is a link.
 */
export function Breadcrumbs({ children, className, 'aria-label': label = 'Breadcrumb' }: { children: ReactNode; className?: string | undefined; 'aria-label'?: string | undefined }) {
  const items = Children.toArray(children)
  return (
    <nav aria-label={label} className={className}>
      <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-13 text-muted">
        {items.map((item, i) => (
          <Fragment key={isValidElement(item) && item.key != null ? item.key : i}>
            {i > 0 && (
              <li aria-hidden="true" className="select-none">
                /
              </li>
            )}
            <li className="inline-flex min-h-7 items-center [&_a:hover]:text-text [&_a]:text-muted [&_a]:transition-colors">{item}</li>
          </Fragment>
        ))}
      </ol>
    </nav>
  )
}

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------

export interface ToolbarProps extends HTMLAttributes<HTMLDivElement> {
  /** card: filter bar on a card (Characters, Weapons) · none: bare row (default) */
  surface?: 'none' | 'card' | undefined
}

/** A wrapping row of controls. On `card` it is the filter bar from the list screens. */
export function Toolbar({ surface = 'none', className, ...rest }: ToolbarProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center',
        surface === 'card' ? 'gap-x-[22px] gap-y-3 rounded-card bg-card px-3.5 py-3' : 'gap-2.5',
        className,
      )}
      {...rest}
    />
  )
}

/** Label + a group of controls inside a Toolbar ("Element [chips]"). The group is labelled for screen readers. */
export function ToolbarGroup({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string | undefined }) {
  const id = useId()
  return (
    <div className={cn('flex flex-wrap items-center gap-2.5', className)}>
      <span id={id} className="text-12 font-semibold text-muted">
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex flex-wrap items-center gap-1.5">
        {children}
      </div>
    </div>
  )
}

/** Muted note pushed to the right end of a Toolbar. */
export function ToolbarNote({ children, className }: { children: ReactNode; className?: string | undefined }) {
  return <span className={cn('ml-auto text-12 text-muted', className)}>{children}</span>
}

// ---------------------------------------------------------------------------
// KeyValue / StatLine / StatTile
// ---------------------------------------------------------------------------

export interface KeyValueItem {
  key: string
  label: ReactNode
  value: ReactNode
}

export interface KeyValueProps {
  items: KeyValueItem[]
  /** Width of the label column in px. Default 180. */
  labelWidth?: number | undefined
  /** Gap between rows in px. Default 8. */
  rowGap?: number | undefined
  className?: string | undefined
}

/** Two-column definition list (Settings › About, Optimize main stats). */
export function KeyValue({ items, labelWidth = 180, rowGap = 8, className }: KeyValueProps) {
  return (
    <dl
      className={cn('m-0 grid content-start items-baseline gap-x-4 text-13', className)}
      style={{ gridTemplateColumns: `minmax(0, ${labelWidth}px) minmax(0, 1fr)`, rowGap }}
    >
      {items.map((it) => (
        <Fragment key={it.key}>
          <dt className="text-muted">{it.label}</dt>
          <dd className="m-0 font-semibold">{it.value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}

export interface StatLineProps {
  label: ReactNode
  value: ReactNode
  /** row: label left, value right (artifact substats) · inline: small raised chip "CR 68.4" */
  layout?: 'row' | 'inline' | undefined
  /** Something between label and value (e.g. <RollPips/>). Row layout only. */
  middle?: ReactNode
  /** Monospace value (code-like numbers). Default: Manrope with tabular figures, as the designs. */
  mono?: boolean | undefined
  /** Value weight 800 (default) or 600. */
  strong?: boolean | undefined
  className?: string | undefined
}

/** A stat label with its value. Numbers use tabular figures so columns line up. */
export function StatLine({ label, value, layout = 'row', middle, mono, strong = true, className }: StatLineProps) {
  if (layout === 'inline') {
    return (
      <span className={cn('inline-flex h-[26px] items-center gap-[5px] rounded-chip bg-raised px-[9px] text-12', className)}>
        <span className="text-muted">{label}</span>
        <strong className={cn('font-semibold tabular-nums', mono && 'font-mono')}>{value}</strong>
      </span>
    )
  }
  return (
    <div className={cn('flex items-center gap-2 text-13', className)}>
      <span className="min-w-0 flex-1 truncate text-text-2">{label}</span>
      {middle}
      <strong className={cn('shrink-0 text-right tabular-nums', strong ? 'font-extrabold' : 'font-semibold', mono && 'font-mono')}>
        {value}
      </strong>
    </div>
  )
}

export interface StatTileProps {
  label: ReactNode
  value: ReactNode
  /** Third line (12 px muted). */
  sub?: ReactNode
  /** sm: 11/13 px (character card stats) · md: 12/18 px (character stats grid) · lg: 12/30 px KPI on a card */
  size?: 'sm' | 'md' | 'lg' | undefined
  /** raised tile (default) or card (KPI row on the page) */
  tone?: 'raised' | 'card' | undefined
  /** Value color, e.g. 'var(--color-jade)'. */
  valueColor?: string | undefined
  className?: string | undefined
}

const TILE = {
  sm: { box: 'rounded-chip px-2 py-[5px] gap-px', label: 'text-11 font-semibold', value: 'text-13 font-semibold' },
  md: { box: 'rounded-tile-sm px-2.5 py-2 gap-0.5', label: 'text-12', value: 'text-18 font-extrabold' },
  lg: { box: 'rounded-card px-4 py-3.5 gap-1', label: 'text-12 font-semibold', value: 'text-28 font-extrabold leading-none tracking-[-0.01em] min-h-9 flex items-end' },
}

/** Stacked label / value tile — stat grids and KPI figures. */
export function StatTile({ label, value, sub, size = 'md', tone = 'raised', valueColor, className }: StatTileProps) {
  const t = TILE[size]
  return (
    <div className={cn('flex min-w-0 flex-col', tone === 'raised' ? 'bg-raised' : 'bg-card', t.box, className)}>
      <span className={cn('text-muted', t.label)}>{label}</span>
      <span className={cn('whitespace-nowrap tabular-nums', t.value)} style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </span>
      {sub != null && <span className="text-12 text-muted">{sub}</span>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// EmptyState / Notice / misc
// ---------------------------------------------------------------------------

export interface EmptyStateProps {
  title: ReactNode
  description?: ReactNode
  /** Icon shown in a small card-colored tile above the title. */
  icon?: ReactNode
  /** Buttons / links. */
  action?: ReactNode
  /** dashed: the dashed "New team" placeholder tile · plain: no border (default) */
  tone?: 'plain' | 'dashed' | undefined
  className?: string | undefined
}

export function EmptyState({ title, description, icon, action, tone = 'plain', className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2.5 p-4 text-center text-13 text-muted',
        tone === 'dashed' && 'min-h-[220px] rounded-card border-[1.5px] border-dashed border-line-strong',
        className,
      )}
    >
      {icon != null && (
        <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-tile bg-card text-jade">
          {icon}
        </span>
      )}
      <span className="text-15 font-extrabold text-text">{title}</span>
      {description != null && <span className="max-w-[320px] leading-[1.5]">{description}</span>}
      {action != null && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

export interface NoticeProps {
  /** warn (default): amber band · info: jade · error: red · neutral: raised */
  tone?: 'warn' | 'info' | 'error' | 'neutral' | undefined
  children: ReactNode
  /** Link or button at the end. */
  action?: ReactNode
  /** Use role="alert" for errors that appear after an action; default role="status". */
  urgent?: boolean | undefined
  /** pill: compact rounded label (Results "out of date") · band: full-width row (default) */
  shape?: 'band' | 'pill' | 'inline' | undefined
  className?: string | undefined
}

const NOTICE_TONE = {
  warn: { box: 'bg-warn-tint text-warn', text: 'text-warn', dot: STATUS_COLOR.warn },
  info: { box: 'bg-jade-tint text-jade-soft', text: 'text-jade', dot: STATUS_COLOR.ok },
  error: { box: 'bg-danger-tint text-danger', text: 'text-danger', dot: STATUS_COLOR.error },
  neutral: { box: 'bg-raised text-text-2', text: 'text-text-2', dot: STATUS_COLOR.idle },
}

/**
 * Status message with a leading dot: band (dialog footers), pill (next to a header) or inline
 * (no background, colored text — "Bennett's artifact changed — result is out of date").
 */
export function Notice({ tone = 'warn', children, action, urgent, shape = 'band', className }: NoticeProps) {
  const t = NOTICE_TONE[tone]
  return (
    <div
      role={urgent ? 'alert' : 'status'}
      className={cn(
        'flex items-center gap-2.5 text-13 font-semibold',
        shape === 'band' && cn('rounded-tile-sm px-3 py-2.5', t.box),
        shape === 'pill' && cn('inline-flex h-7 w-fit rounded-[14px] px-3', t.box),
        shape === 'inline' && cn('gap-2', t.text),
        className,
      )}
    >
      <Dot color={t.dot} />
      <span className="min-w-0 flex-1 leading-[1.4]">{children}</span>
      {action != null && <span className="shrink-0 font-extrabold [&_a]:underline">{action}</span>}
    </div>
  )
}

/** Text only for screen readers. */
export function VisuallyHidden({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>
}

/** Small spinning ring (loading). Decorative unless given a label. */
export function Spinner({ size = 20, label, className }: { size?: number | undefined; label?: string | undefined; className?: string | undefined }) {
  return (
    <span
      {...(label ? { role: 'status', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn('inline-block shrink-0 rounded-full border-2 border-line-strong border-t-jade motion-safe:animate-[osim-spin_0.8s_linear_infinite]', className)}
      style={{ width: size, height: size }}
    />
  )
}
