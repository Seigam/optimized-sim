import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from './cn'

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** Element to render. Default `section`. */
  as?: 'section' | 'article' | 'div' | 'aside' | 'li' | undefined
  /** none 0 · sm 12 px · md 16 px (default) · lg 24 px */
  padding?: 'none' | 'sm' | 'md' | 'lg' | undefined
  /** card #181B21 (default) · raised #20242C (tile inside a card) · jade (selected / highlighted) · outline (dashed placeholder) */
  tone?: 'card' | 'raised' | 'jade' | 'outline' | undefined
  /** Jade border + ring, as on selected team / artifact cards. */
  selected?: boolean | undefined
  /** Thin line border (cards in grids use one). */
  bordered?: boolean | undefined
  /** Vertical gap between children (px). Default 12. Set 0 for none. */
  gap?: 0 | 6 | 8 | 10 | 12 | 14 | 16 | 20 | undefined
}

const PAD = { none: '', sm: 'p-3', md: 'p-4', lg: 'p-6' }
const GAP: Record<number, string> = {
  0: '',
  6: 'gap-1.5',
  8: 'gap-2',
  10: 'gap-2.5',
  12: 'gap-3',
  14: 'gap-3.5',
  16: 'gap-4',
  20: 'gap-5',
}
const TONE = {
  card: 'bg-card rounded-card',
  raised: 'bg-raised rounded-tile',
  jade: 'bg-jade-tint rounded-card',
  outline: 'bg-transparent rounded-card border-[1.5px] border-dashed border-line-strong',
}

/** The basic surface: a rounded card with a column layout. */
export function Card({
  as: Tag = 'section',
  padding = 'md',
  tone = 'card',
  selected,
  bordered,
  gap = 12,
  className,
  ...rest
}: CardProps) {
  return (
    <Tag
      className={cn(
        'flex min-w-0 flex-col',
        TONE[tone],
        PAD[padding],
        GAP[gap],
        bordered && !selected && 'border border-line',
        selected && 'border border-jade shadow-[0_0_0_1px_var(--color-jade)]',
        className,
      )}
      {...rest}
    />
  )
}

export interface SectionTitleProps extends HTMLAttributes<HTMLHeadingElement> {
  as?: 'h1' | 'h2' | 'h3' | 'h4' | undefined
  /** md 16 px (default, card titles) · sm 15 px (Workshop / Settings sub-sections) · lg 20 px (side panel titles) */
  size?: 'sm' | 'md' | 'lg' | undefined
}

const TITLE_SIZE = { sm: 'text-15', md: 'text-16', lg: 'text-20' }

/** Heading used for card and section titles (800 weight). */
export function SectionTitle({ as: Tag = 'h2', size = 'md', className, ...rest }: SectionTitleProps) {
  return <Tag className={cn('m-0 font-extrabold', TITLE_SIZE[size], className)} {...rest} />
}

export interface CardHeaderProps {
  title: ReactNode
  /** Small muted text on the right (e.g. "sample data", "per 21.0 s rotation"). */
  meta?: ReactNode
  /** Controls on the right (segmented control, link, button). Shown after `meta`. */
  actions?: ReactNode
  /** Line under the title (13 px muted). */
  description?: ReactNode
  titleAs?: SectionTitleProps['as']
  titleSize?: SectionTitleProps['size']
  /** id for the heading, so the section can use aria-labelledby. */
  titleId?: string | undefined
  className?: string | undefined
}

/** Title row of a card: title (+ description) on the left, meta / actions on the right. */
export function CardHeader({
  title,
  meta,
  actions,
  description,
  titleAs,
  titleSize,
  titleId,
  className,
}: CardHeaderProps) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5', className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <SectionTitle as={titleAs} size={titleSize} id={titleId}>
          {title}
        </SectionTitle>
        {description != null && <span className="text-13 text-muted">{description}</span>}
      </div>
      {(meta != null || actions != null) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {meta != null && <span className="text-12 text-muted">{meta}</span>}
          {actions}
        </div>
      )}
    </div>
  )
}
