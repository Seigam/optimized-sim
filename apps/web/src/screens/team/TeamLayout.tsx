// Team frame: breadcrumb + title on the left, section tabs (Overview · Script · Optimize ·
// Results) and the section's own actions on the right (EN-Team / EN-Script / EN-Optimize /
// EN-Results). Child screens render only their body; they set the title and actions with
// useTeamTitle() and <TeamHeaderActions>.
//
// The frame also owns the team-wide simulation state shown on every tab: the Simulate /
// Run again control with progress and Cancel (unless the section brings its own header
// actions, or on Overview, where the summary card has the button as in EN-Team), the
// "out of date" warning and simulation errors (config issues with line numbers,
// unsupported members).
import type { Team } from '@osim/core'
import {
  Breadcrumbs,
  Button,
  Dot,
  IconButton,
  IconEdit,
  IconPlay,
  IconRefresh,
  Notice,
  Page,
  PageHeader,
  ProgressBar,
  Spinner,
  STATUS_COLOR,
  TabNav,
  TabNavLink,
} from '@osim/ui'
import { Link, Outlet, useParams, useRouterState } from '@tanstack/react-router'
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { updateTeam, useAllWorkshopItems, useLatestRun, useTeam } from '../../data'
import { NotFound } from '../../shell/RouteStates'
import { type TeamSimulation, useSimulateTeam, useTeamStaleness } from '../../sim'
import { memberInfo } from '../teams/members'
import { simRunningText } from '../teams/simText'
import { progressFraction } from '../teams/teamsModel'

type TeamSection = 'overview' | 'script' | 'optimize' | 'results'

const SECTION_TITLE: Record<Exclude<TeamSection, 'overview'>, string> = {
  script: 'Script',
  optimize: 'Optimize',
  results: 'Results',
}

interface TeamHeaderContextValue {
  actionsNode: HTMLElement | null
  setTitle: (title: string | undefined) => void
  /** Counts mounted <TeamHeaderActions>; returns the unregister function. */
  registerActions: () => () => void
}

const TeamHeaderContext = createContext<TeamHeaderContextValue | null>(null)

/**
 * Overrides the header title of the current team section (e.g. "Optimize · Raiden Shogun").
 * Pass undefined to keep the default ("Script", "Results", or the team name on Overview).
 */
export function useTeamTitle(title: string | undefined) {
  const ctx = useContext(TeamHeaderContext)
  const setTitle = ctx?.setTitle
  useEffect(() => {
    if (!setTitle) return
    setTitle(title)
    return () => setTitle(undefined)
  }, [setTitle, title])
}

/**
 * Renders its children in the team header, right of the tabs (e.g. iterations select +
 * Simulate on Script; Copy config / Share link / Run again on Results).
 * While a section shows its own header actions, the frame's Simulate control is hidden
 * (put <TeamSimulateControl/> among your actions to keep it).
 */
export function TeamHeaderActions({ children }: { children: ReactNode }) {
  const ctx = useContext(TeamHeaderContext)
  const register = ctx?.registerActions
  useEffect(() => register?.(), [register])
  if (!ctx?.actionsNode) return null
  return createPortal(children, ctx.actionsNode)
}

function sectionOf(pathname: string): TeamSection {
  // /teams/<id>/<section>/…
  const seg = pathname.split('/')[3]
  return seg === 'script' || seg === 'optimize' || seg === 'results' ? seg : 'overview'
}

export function TeamLayout() {
  const { teamId } = useParams({ from: '/teams/$teamId' })
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const section = sectionOf(pathname)
  const team = useTeam(teamId)
  const [actionsNode, setActionsNode] = useState<HTMLElement | null>(null)
  const [title, setTitle] = useState<string | undefined>(undefined)
  const [sectionActions, setSectionActions] = useState(0)

  const registerActions = useCallback(() => {
    setSectionActions((n) => n + 1)
    return () => setSectionActions((n) => n - 1)
  }, [])
  const ctx = useMemo<TeamHeaderContextValue>(
    () => ({ actionsNode, setTitle, registerActions }),
    [actionsNode, registerActions],
  )

  if (team === null) return <NotFound />

  const teamName = team?.name ?? ''

  const eyebrow =
    section === 'overview' ? (
      <Breadcrumbs>
        <Link to="/teams">All teams</Link>
      </Breadcrumbs>
    ) : (
      <Breadcrumbs>
        <Link to="/teams">All teams</Link>
        <Link to="/teams/$teamId" params={{ teamId }}>
          {teamName || 'Team'}
        </Link>
      </Breadcrumbs>
    )

  let heading: ReactNode
  if (title !== undefined) heading = title
  else if (section !== 'overview') heading = SECTION_TITLE[section]
  else if (team) heading = <EditableTeamName team={team} />
  else heading = <span className="sr-only">Loading team</span>

  const showSimulate = team !== undefined && sectionActions === 0 && section !== 'overview'

  return (
    <TeamHeaderContext.Provider value={ctx}>
      <Page>
        <PageHeader
          eyebrow={eyebrow}
          title={heading}
          actions={
            <>
              <TabNav aria-label="Team sections">
                <TabNavLink asChild>
                  <Link to="/teams/$teamId" params={{ teamId }} activeOptions={{ exact: true, includeSearch: false }}>
                    Overview
                  </Link>
                </TabNavLink>
                <TabNavLink asChild active={section === 'script'}>
                  <Link to="/teams/$teamId/script" params={{ teamId }}>
                    Script
                  </Link>
                </TabNavLink>
                <TabNavLink asChild active={section === 'optimize'}>
                  <Link to="/teams/$teamId/optimize" params={{ teamId }}>
                    Optimize
                  </Link>
                </TabNavLink>
                <TabNavLink asChild active={section === 'results'}>
                  <Link to="/teams/$teamId/results" params={{ teamId }}>
                    Results
                  </Link>
                </TabNavLink>
              </TabNav>
              {/* Section actions are portalled in here (display: contents keeps the flex row). */}
              <div ref={setActionsNode} className="contents" />
              {showSimulate && team && <TeamSimulateControl teamId={teamId} disabled={team.members.length === 0} />}
            </>
          }
        />
        {team === undefined ? (
          <div className="flex justify-center py-16">
            <Spinner size={24} label="Loading team" />
          </div>
        ) : (
          <>
            <TeamRunStatus teamId={teamId} section={section} />
            <Outlet />
          </>
        )}
      </Page>
    </TeamHeaderContext.Provider>
  )
}

// ---------------------------------------------------------------------------
// Title
// ---------------------------------------------------------------------------

/** The team name as the Overview title; the pencil (or a click on the name) edits it inline. */
function EditableTeamName({ team }: { team: Team }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(team.name)
  const [error, setError] = useState<string | null>(null)
  /** set by Escape, and while a save is in flight (Enter followed by blur saves once) */
  const cancelled = useRef(false)
  const saving = useRef(false)

  const start = () => {
    cancelled.current = false
    setDraft(team.name)
    setError(null)
    setEditing(true)
  }

  const save = async () => {
    if (cancelled.current || saving.current) return
    const name = draft.trim()
    if (!name || name === team.name) {
      setEditing(false)
      return
    }
    saving.current = true
    try {
      await updateTeam(team.id, { name })
      setEditing(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      saving.current = false
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void save()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      cancelled.current = true
      setEditing(false)
    }
  }

  if (editing) {
    return (
      <span className="flex flex-col gap-1">
        <input
          // biome-ignore lint/a11y/noAutofocus: the user just asked to edit the name
          autoFocus
          aria-label="Team name"
          aria-invalid={error ? true : undefined}
          value={draft}
          maxLength={80}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => void save()}
          onFocus={(e) => e.currentTarget.select()}
          className="-ml-2 h-10 w-full max-w-[640px] rounded-tile-sm border border-jade bg-bg px-2 text-28 font-extrabold tracking-[-0.01em] text-text outline-none"
        />
        <span className="text-12 font-normal tracking-normal text-muted">
          {error ? <span className="text-danger">{error}</span> : 'Enter to save · Esc to cancel'}
        </span>
      </span>
    )
  }
  return (
    <span className="group inline-flex max-w-full items-center gap-1.5">
      {/* Mouse shortcut; keyboard and screen reader users use the pencil button next to it. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: mouse shortcut, the pencil button is the accessible control */}
      <span className="min-w-0 cursor-text break-words" title="Click to rename" onClick={start}>
        {team.name}
      </span>
      <IconButton
        label="Rename team"
        icon={<IconEdit size={16} />}
        size="md"
        onClick={start}
        className="opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
      />
    </span>
  )
}

// ---------------------------------------------------------------------------
// Simulation control + status
// ---------------------------------------------------------------------------

export interface TeamSimulateControlProps {
  teamId: string
  /** e.g. a team without members */
  disabled?: boolean | undefined
  /** Header size (lg, 44 px) by default. */
  size?: 'md' | 'lg' | undefined
}

/**
 * "Simulate" (no run yet) / "Run again", and while a run is going: percent, running mean DPS
 * and Cancel. The state is global per team, so a run started elsewhere shows here too.
 */
export function TeamSimulateControl({ teamId, disabled, size = 'lg' }: TeamSimulateControlProps) {
  const sim = useSimulateTeam(teamId)
  const latest = useLatestRun(teamId)
  if (sim.running) return <SimRunningPill sim={sim} size={size} />
  return (
    <Button
      variant="primary"
      size={size}
      disabled={disabled}
      icon={latest ? <IconRefresh size={14} /> : <IconPlay size={12} />}
      onClick={() => void sim.simulate()}
    >
      {latest ? 'Run again' : 'Simulate'}
    </Button>
  )
}

/** Progress pill + Cancel for a running simulation. */
export function SimRunningPill({ sim, size = 'lg' }: { sim: TeamSimulation; size?: 'md' | 'lg' | undefined }) {
  const frac = progressFraction(sim.progress)
  const text = simRunningText(sim, { short: true })
  return (
    <span className="inline-flex items-center gap-2">
      <span
        role="status"
        className={
          size === 'lg'
            ? 'inline-flex h-11 min-w-[170px] flex-col justify-center gap-1 rounded-tile bg-jade-tint px-3.5'
            : 'inline-flex h-10 min-w-[150px] flex-col justify-center gap-1 rounded-tile-sm bg-jade-tint px-3'
        }
      >
        <span className="flex items-center gap-2 text-13 font-semibold whitespace-nowrap text-jade-soft">
          <Spinner size={12} />
          {text}
        </span>
        <ProgressBar value={sim.phase === 'running' ? frac : sim.phase === 'saving' ? 1 : 0} height={3} track="line" />
      </span>
      <Button size={size} onClick={sim.cancel}>
        Cancel
      </Button>
    </span>
  )
}

const MAX_ISSUES = 8

/** Below the header on every tab: simulation errors, and the out-of-date warning (Overview shows it in its summary card). */
function TeamRunStatus({ teamId, section }: { teamId: string; section: TeamSection }) {
  const sim = useSimulateTeam(teamId)
  const staleness = useTeamStaleness(teamId)
  const showStale = section !== 'overview' && staleness.stale && !sim.running
  const showError = sim.phase === 'error'
  if (!showStale && !showError) return null
  return (
    <div className="flex flex-col gap-2.5">
      {showStale && (
        <Notice shape="pill">
          {staleness.summary ? `${staleness.summary} — result is out of date` : 'The result is out of date'}
        </Notice>
      )}
      {showError && <SimErrorPanel teamId={teamId} sim={sim} showScriptLink={section !== 'script'} />}
    </div>
  )
}

function SimErrorPanel({
  teamId,
  sim,
  showScriptLink,
}: {
  teamId: string
  sim: TeamSimulation
  showScriptLink: boolean
}) {
  const items = useAllWorkshopItems()
  const issues = sim.issues ?? []
  const unsupported = sim.unsupported ?? []
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-tile-sm bg-danger-tint px-3.5 py-3 text-13 text-danger">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-semibold">
        <Dot color={STATUS_COLOR.error} />
        <span className="min-w-0 flex-1 leading-[1.4]">{sim.error ?? 'The simulation could not run.'}</span>
        {issues.length > 0 && showScriptLink && (
          <Link to="/teams/$teamId/script" params={{ teamId }} className="font-extrabold text-danger underline">
            Open the script
          </Link>
        )}
      </div>
      {issues.length > 0 && (
        <ul
          aria-label="Config issues"
          className="m-0 flex list-none flex-col gap-1 p-0 pl-[18px] font-mono text-12 text-text-2"
        >
          {issues.slice(0, MAX_ISSUES).map((issue, i) => (
            <li key={i}>
              <span className="text-danger">
                Line {issue.line}
                {issue.column != null ? `:${issue.column}` : ''}
              </span>{' '}
              {issue.message}
            </li>
          ))}
          {issues.length > MAX_ISSUES && <li className="text-muted">+{issues.length - MAX_ISSUES} more</li>}
        </ul>
      )}
      {unsupported.length > 0 && (
        <ul
          aria-label="Members the engine cannot simulate"
          className="m-0 flex list-none flex-col gap-1 p-0 pl-[18px] text-text-2"
        >
          {unsupported.map((u) => (
            <li key={u.member}>
              <strong className="font-extrabold text-text">{memberInfo(u.member, items).name}</strong>: {u.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
