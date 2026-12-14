import { createContext, useContext, type HTMLAttributes, type ReactNode, type TdHTMLAttributes, type ThHTMLAttributes } from 'react'
import { cn } from './cn'

// Plain tables styled like the designs: muted 12 px header, 13 px body, 1 px row lines, no
// outer border (the table sits in a Card). Usage:
//
//   <Table aria-labelledby="recent-title" minWidth={760}>
//     <THead><Tr><Th>Team</Th><Th align="right">Team DPS</Th></Tr></THead>
//     <TBody>
//       <Tr><Th scope="row">Raiden National</Th><Td align="right" strong>41,280</Td></Tr>
//     </TBody>
//   </Table>

type Density = 'md' | 'sm'
const DensityContext = createContext<Density>('md')

export interface TableProps extends HTMLAttributes<HTMLTableElement> {
  /** md: 11 px row padding (default) · sm: 9 px (dense tables) */
  density?: Density | undefined
  /** Below this width the table scrolls horizontally inside its wrapper. */
  minWidth?: number | undefined
  /** Class for the scroll wrapper. */
  wrapperClassName?: string | undefined
  /** Outlined box with rounded corners and a darker header (Import changes table). */
  framed?: boolean | undefined
}

export function Table({ density = 'md', minWidth, wrapperClassName, framed, className, style, ...rest }: TableProps) {
  return (
    <DensityContext.Provider value={density}>
      <div className={cn('min-w-0 overflow-x-auto', framed && 'rounded-tile border border-line', wrapperClassName)}>
        <table
          className={cn(
            'w-full border-separate border-spacing-0 text-13',
            framed && '[&_thead_th]:bg-panel',
            className,
          )}
          style={minWidth ? { minWidth, ...style } : style}
          {...rest}
        />
      </div>
    </DensityContext.Provider>
  )
}

export function THead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...props} />
}

/** Body rows; the last row has no bottom line. */
export function TBody({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn('[&>tr:last-child>*]:border-b-0', className)} {...rest} />
}

/** Footer rows (totals): bold, no lines. */
export function TFoot({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tfoot
      className={cn('[&>tr>*]:border-b-0 [&>tr>*]:font-extrabold [&>tr:first-child>*]:border-t [&>tr:first-child>*]:border-line', className)}
      {...rest}
    />
  )
}

export interface TrProps extends HTMLAttributes<HTMLTableRowElement> {
  /** Highlighted row (jade tint), e.g. the best optimizer result. */
  selected?: boolean | undefined
  /** Hover background + pointer, for clickable rows. Still give the row a real link or button for keyboard users. */
  interactive?: boolean | undefined
}

export function Tr({ selected, interactive, className, ...rest }: TrProps) {
  return (
    <tr
      data-selected={selected || undefined}
      className={cn(
        selected && '[&>*]:bg-jade-tint',
        interactive && 'cursor-pointer hover:[&>*]:bg-subtle',
        className,
      )}
      {...rest}
    />
  )
}

type Align = 'left' | 'right' | 'center'
const ALIGN: Record<Align, string> = { left: 'text-left', right: 'text-right', center: 'text-center' }

interface CellOwnProps {
  align?: Align | undefined
  /** 800 weight (key numbers). */
  strong?: boolean | undefined
  muted?: boolean | undefined
  mono?: boolean | undefined
  /** Keep on one line. */
  nowrap?: boolean | undefined
}

function cellClass(density: Density, { align = 'left', strong, muted, mono, nowrap }: CellOwnProps) {
  return cn(
    'border-b border-line px-2.5 align-middle',
    density === 'md' ? 'py-[11px]' : 'py-[9px]',
    ALIGN[align],
    strong && 'font-extrabold',
    muted && 'text-muted',
    mono && 'font-mono text-12',
    nowrap && 'whitespace-nowrap',
  )
}

export interface ThProps extends Omit<ThHTMLAttributes<HTMLTableCellElement>, 'align'>, CellOwnProps {}

/**
 * Header cell. In <THead> it is the muted column header; with scope="row" in a body row it is the
 * row header (600 weight).
 */
export function Th({ align, strong, muted, mono, nowrap, className, scope, ...rest }: ThProps) {
  const density = useContext(DensityContext)
  const isRow = scope === 'row'
  return (
    <th
      scope={scope ?? 'col'}
      className={cn(
        cellClass(density, { align, strong, muted, mono, nowrap }),
        isRow ? (strong ? '' : 'font-semibold') : 'text-12 font-semibold text-muted',
        className,
      )}
      {...rest}
    />
  )
}

export interface TdProps extends Omit<TdHTMLAttributes<HTMLTableCellElement>, 'align'>, CellOwnProps {}

export function Td({ align, strong, muted, mono, nowrap, className, ...rest }: TdProps) {
  const density = useContext(DensityContext)
  return <td className={cn(cellClass(density, { align, strong, muted, mono, nowrap }), className)} {...rest} />
}

/** Muted trailing text inside a cell ("current", "45%"). */
export function CellNote({ children }: { children: ReactNode }) {
  return <span className="ml-1.5 font-medium text-muted">{children}</span>
}
