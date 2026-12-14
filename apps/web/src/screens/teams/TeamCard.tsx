// One team on the Teams list (EN-Teams): members, latest team DPS, freshness, share bar,
// chips, Open / Simulate and the comparison checkbox.
import type { WorkshopItem } from '@osim/core'
import { Badge, Button, Card, CharacterAvatar, Checkbox, cn, Dot, ProgressBar, ShareBar, STATUS_COLOR } from '@osim/ui'
import { engineSupport, teamWorkshopItems } from '@osim/workshop'
import { Link } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useSimulateTeam, useTeamStaleness } from '../../sim'
import { currentVersion, memberInfo, runShareSegments, type TeamRow } from './members'
import { simRunningText } from './simText'
import { fmtInt, fmtOne, formatAgo, progressFraction } from './teamsModel'

export interface TeamCardProps {
  row: TeamRow
  items: readonly WorkshopItem[] | undefined
  selected: boolean
  onToggleSelected: () => void
  now: number
}

type Tone = 'warn' | 'fresh' | 'none' | 'running' | 'error'

const TONE_TEXT: Record<Tone, string> = {
  warn: 'text-warn',
  fresh: 'text-muted',
  none: 'text-muted',
  running: 'text-jade',
  error: 'text-danger',
}
const TONE_DOT: Record<Tone, string> = {
  warn: STATUS_COLOR.warn,
  fresh: STATUS_COLOR.ok,
  none: STATUS_COLOR.idle,
  running: STATUS_COLOR.ok,
  error: STATUS_COLOR.error,
}

export function TeamCard({ row, items, selected, onToggleSelected, now }: TeamCardProps) {
  const { team, runs, script } = row
  const latest = runs[0]
  const sim = useSimulateTeam(team.id)
  const staleness = useTeamStaleness(team.id)
  const members = useMemo(() => team.members.map((m) => memberInfo(m, items)), [team.members, items])
  const segments = useMemo(() => runShareSegments(latest, members, items), [latest, members, items])

  const workshop = useMemo(() => teamWorkshopItems(team, items ?? []), [team, items])
  const needsExtension = workshop.some((i) => engineSupport(i).status === 'needs-extension')
  const version = currentVersion(script)

  let tone: Tone
  let status: string
  if (sim.running) {
    tone = 'running'
    status = simRunningText(sim)
  } else if (sim.phase === 'error') {
    tone = 'error'
    status = `Simulation failed${sim.error ? ` — ${sim.error}` : ''}`
  } else if (!latest) {
    tone = 'none'
    status = 'Not simulated yet'
  } else if (staleness.stale) {
    tone = 'warn'
    status = `Out of date — ${staleness.summary ?? 'the inputs changed since the last run'}`
  } else {
    tone = 'fresh'
    status = `Last run ${formatAgo(latest.createdAt, now)}`
  }

  return (
    <Card as="article" bordered selected={selected} aria-label={team.name} className="min-w-0">
      <div>
        <div className="flex items-start gap-2">
          <h2 className="m-0 min-w-0 flex-1 text-16 font-extrabold break-words">{team.name}</h2>
          {/* 32 px hit area around the 18 px box, as in the design */}
          {/* biome-ignore lint/a11y/noLabelWithoutControl: the Radix checkbox inside renders a <button role="checkbox">, a labelable element */}
          <label className="-mt-1.5 -mr-1.5 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-chip">
            <Checkbox
              checked={selected}
              onCheckedChange={onToggleSelected}
              aria-label={`Select ${team.name} for comparison`}
            />
          </label>
        </div>
        <div className="-mt-1 text-12 text-muted">
          {members.length ? members.map((m) => m.short).join(', ') : 'No members yet'}
        </div>
      </div>

      <div aria-hidden="true" className="grid grid-cols-4 gap-1.5">
        {Array.from({ length: 4 }, (_, i) => {
          const m = members[i]
          return m ? (
            <CharacterAvatar
              key={m.member}
              charKey={m.charKey}
              name={m.name}
              element={m.element}
              size={58}
              className="w-full!"
            />
          ) : (
            <span key={`empty${i}`} className="h-[58px] rounded-tile-sm border border-dashed border-line" />
          )
        })}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-1.5">
          <span className={cn('text-22 font-extrabold tracking-[-0.01em]', latest ? 'text-text' : 'text-muted')}>
            {latest ? fmtInt(latest.summary.teamDps.mean) : '—'}
          </span>
          <span className="text-12 text-muted">{latest ? 'team DPS' : 'no result'}</span>
        </div>
        <div
          role={tone === 'error' ? 'alert' : undefined}
          aria-live={tone === 'running' ? 'polite' : undefined}
          className={cn('flex items-start gap-[7px] text-12 leading-[1.4] font-semibold', TONE_TEXT[tone])}
        >
          <Dot
            color={TONE_DOT[tone]}
            size={7}
            className={cn('mt-[5px]', tone === 'running' && 'motion-safe:animate-pulse')}
          />
          <span className="min-w-0 break-words">{status}</span>
        </div>
      </div>

      {sim.running ? (
        <ProgressBar
          value={progressFraction(sim.progress)}
          height={6}
          label={`Simulation progress of ${team.name}`}
          valueText={`${Math.round(progressFraction(sim.progress) * 100)}%`}
        />
      ) : (
        <ShareBar segments={segments} height={6} label="DPS share" />
      )}

      <div className="flex flex-wrap gap-1.5">
        {version !== undefined && <Badge>{`Script v${version}${latest ? '' : ' · draft'}`}</Badge>}
        {latest && latest.summary.durationS > 0 && <Badge>{fmtOne(latest.summary.durationS)} s simulated</Badge>}
        {team.tags.map((t) => (
          <Badge key={t}>{t}</Badge>
        ))}
        {workshop.length > 0 && (
          <Badge tone="jade" dot={STATUS_COLOR.ok}>
            Uses Workshop content
          </Badge>
        )}
        {needsExtension && <Badge dot={STATUS_COLOR.warn}>Needs optimized-sim extension</Badge>}
      </div>

      <div className="mt-auto flex gap-2">
        <Button asChild block aria-label={`Open ${team.name}`}>
          <Link to="/teams/$teamId" params={{ teamId: team.id }}>
            Open
          </Link>
        </Button>
        {sim.running ? (
          <Button block onClick={sim.cancel} aria-label={`Cancel the simulation of ${team.name}`}>
            Cancel
          </Button>
        ) : (
          <Button
            block
            variant="soft"
            disabled={team.members.length === 0}
            onClick={() => void sim.simulate()}
            aria-label={`Simulate ${team.name}`}
          >
            Simulate
          </Button>
        )}
      </div>
    </Card>
  )
}
