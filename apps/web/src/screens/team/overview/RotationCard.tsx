// Rotation (EN-Team): one row per member with action chips placed by frame and faded bars for
// how long skill / burst effects stay on the field; "Script" goes to the script editor.
import type { WorkshopItem } from '@osim/core'
import type { StoredRun } from '@osim/storage'
import { elementColor, Spinner, TabNav, TabNavLink } from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { type RunTimeline, type TimelineRow, useRunTimeline } from '../../../sim'
import { type MemberInfo, memberInfo } from '../../teams/members'
import { formatDuration, spanStyle, timelineSummary, timeTicksForWidth, trackWidthPx } from './timeline'

const LABEL_W = 88

export interface RotationCardProps {
  teamId: string
  run: StoredRun | null | undefined
  members: readonly MemberInfo[]
  items: readonly WorkshopItem[] | undefined
}

export function RotationCard({ teamId, run, members, items }: RotationCardProps) {
  const titleId = useId()
  const timeline = useRunTimeline(run)

  let content: ReactNode
  if (run === undefined || (run?.sampleRef && timeline === undefined)) {
    content = (
      <div className="flex flex-1 items-center justify-center py-10">
        <Spinner size={22} label="Loading the timeline" />
      </div>
    )
  } else if (run === null) {
    content = <Placeholder>Simulate the team to see who acts when.</Placeholder>
  } else if (!timeline) {
    content = (
      <Placeholder>
        This run has no event sample, so there is no timeline. Run the simulation again to record one.
      </Placeholder>
    )
  } else if (timeline.rows.length === 0 || timeline.frames <= 0) {
    content = <Placeholder>No actions were recorded in this run.</Placeholder>
  } else {
    content = <Timeline timeline={timeline} members={members} items={items} />
  }

  return (
    <section
      aria-labelledby={titleId}
      className="flex min-w-0 flex-[1.4_1_520px] flex-col gap-2.5 rounded-card bg-card p-[18px]"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="m-0 text-16 font-extrabold">
          Rotation
        </h2>
        <TabNav aria-label="Rotation view" surface="card" size="md">
          <TabNavLink asChild active>
            <Link to="/teams/$teamId" params={{ teamId }} activeOptions={{ exact: true }}>
              Timeline
            </Link>
          </TabNavLink>
          <TabNavLink asChild>
            <Link to="/teams/$teamId/script" params={{ teamId }}>
              Script
            </Link>
          </TabNavLink>
        </TabNav>
      </div>
      {content}
      <div className="text-12 text-muted">
        Faded bar: how long the effect stays on the field. Script view edits in gcsim language.
      </div>
    </section>
  )
}

function Placeholder({ children }: { children: string }) {
  return (
    <p className="m-0 flex flex-1 items-center justify-center rounded-tile-sm bg-bg px-4 py-10 text-center text-13 text-muted">
      {children}
    </p>
  )
}

/**
 * Horizontal scroll state of the timeline: whether it overflows and whether there is more to the
 * right (for the edge fade). A vertical mouse wheel scrolls it sideways until an end is reached,
 * then the page scrolls as usual.
 */
function useSideScroll() {
  const ref = useRef<HTMLElement>(null)
  const [state, setState] = useState({ overflow: false, moreRight: false, moreLeft: false })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      const next = { overflow: max > 1, moreRight: el.scrollLeft < max - 1, moreLeft: el.scrollLeft > 1 }
      setState((s) =>
        s.overflow === next.overflow && s.moreRight === next.moreRight && s.moreLeft === next.moreLeft ? s : next,
      )
    }
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      const max = el.scrollWidth - el.clientWidth
      if (max <= 1) return
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      if ((dy < 0 && el.scrollLeft <= 0) || (dy > 0 && el.scrollLeft >= max - 1)) return
      e.preventDefault()
      el.scrollLeft += dy
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    el.addEventListener('scroll', update, { passive: true })
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', update)
      el.removeEventListener('wheel', onWheel)
    }
  }, [])
  return { ref, ...state }
}

function Timeline({
  timeline,
  members,
  items,
}: {
  timeline: RunTimeline
  members: readonly MemberInfo[]
  items: readonly WorkshopItem[] | undefined
}) {
  const { rows, frames } = timeline
  const infoOf = (row: TimelineRow) =>
    row.member ? (members.find((m) => m.member === row.member) ?? memberInfo(row.member, items)) : undefined
  const nameOf = (row: TimelineRow) => infoOf(row)?.short ?? row.gcsimKey
  const trackPx = trackWidthPx(frames)
  const ticks = timeTicksForWidth(frames, trackPx)
  const scroll = useSideScroll()

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <section
        ref={scroll.ref}
        aria-label={`Rotation timeline, ${formatDuration(frames)}${scroll.overflow ? ', scrolls sideways' : ''}`}
        tabIndex={scroll.overflow ? 0 : undefined}
        className="overflow-x-auto overflow-y-hidden rounded-tile-sm pb-2 [scrollbar-width:thin]"
        style={
          scroll.moreRight
            ? { maskImage: 'linear-gradient(to right, #000 calc(100% - 40px), transparent 100%)' }
            : undefined
        }
      >
        <div
          role="img"
          aria-label={timelineSummary(rows, frames, nameOf)}
          className="flex flex-col gap-2.5"
          style={{ minWidth: LABEL_W + trackPx }}
        >
          <div className="flex">
            <span className="sticky left-0 z-[2] shrink-0 self-stretch bg-card" style={{ width: LABEL_W }} />
            <div className="relative h-4 flex-1 text-11 text-muted">
              {ticks.map((t) => (
                <span
                  key={t.seconds}
                  className="absolute top-0 whitespace-nowrap"
                  style={{
                    left: `${t.pct}%`,
                    transform:
                      t.align === 'start' ? undefined : t.align === 'end' ? 'translateX(-100%)' : 'translateX(-50%)',
                  }}
                >
                  {t.label}
                </span>
              ))}
            </div>
          </div>
          {rows.map((row) => {
            const color = elementColor(infoOf(row)?.element)
            return (
              <div key={row.gcsimKey} className="flex items-center">
                <span
                  className="sticky left-0 z-[2] shrink-0 self-stretch truncate bg-card pr-2 text-13 leading-[34px] font-semibold"
                  style={{ width: LABEL_W }}
                >
                  {nameOf(row)}
                </span>
                <div className="relative h-[34px] min-w-0 flex-1 overflow-hidden rounded-chip bg-bg">
                  {row.effects.map((fx, i) => (
                    <span
                      key={`fx${i}`}
                      className="absolute top-[14px] h-1.5 rounded-[3px] opacity-30"
                      style={{ ...spanStyle(fx.from, fx.to, frames), background: color }}
                    />
                  ))}
                  {row.actions
                    .filter((a) => a.frame < frames)
                    .map((a, i) => (
                      <span
                        key={`a${i}`}
                        className="absolute top-1 box-border h-[26px] min-w-1.5 overflow-hidden rounded-[6px] border-r-2 border-bg px-[5px] py-1.5 text-11 leading-[14px] font-extrabold whitespace-nowrap text-bg"
                        style={{ ...spanStyle(a.frame, Math.max(a.end, a.frame + 1), frames), background: color }}
                      >
                        {a.label}
                      </span>
                    ))}
                </div>
              </div>
            )
          })}
        </div>
      </section>
      {scroll.overflow && (
        <div className="text-12 text-muted">
          {formatDuration(frames)} in total · scroll sideways or use the mouse wheel over the timeline
        </div>
      )}
    </div>
  )
}
