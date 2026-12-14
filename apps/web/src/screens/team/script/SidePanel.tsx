// Script side panel (EN-Script, right): add action, snippets, experiment content, last run.
import type { WorkshopItem } from '@osim/core'
import type { StoredRun } from '@osim/storage'
import { Button, Card, Dot, STATUS_COLOR, Switch, Tooltip } from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { fmtInt, fmtSignedPct } from '../results/format'
import type { ExperimentRow } from './experiment'
import type { Snippet } from './snippets'

export interface PanelCharacter {
  key: string
  name: string
  /** bows aim instead of charging */
  bow: boolean
}

const ACTIONS = ['attack', 'attack:3', 'charge', 'skill', 'burst', 'dash', 'jump']

export function AddActionCard({
  character,
  onAdd,
}: {
  character: PanelCharacter | null
  onAdd: (action: string) => void
}) {
  const actions = character?.bow ? ACTIONS.map((a) => (a === 'charge' ? 'aim' : a)) : ACTIONS
  return (
    <Card padding="sm" gap={10} aria-labelledby="add-action-title" className="p-3.5">
      <h2 id="add-action-title" className="m-0 text-15 font-extrabold">
        Add action{character ? ` · ${character.name}` : ''}
      </h2>
      <div className="flex flex-wrap gap-1.5">
        {actions.map((a) => (
          <button
            key={a}
            type="button"
            disabled={!character}
            onClick={() => onAdd(a)}
            className="h-[34px] rounded-chip border border-line bg-raised px-3 font-mono text-12 text-text transition-colors hover:border-faint disabled:cursor-not-allowed disabled:opacity-45"
          >
            {a}
          </button>
        ))}
      </div>
      <div className="text-12 text-muted">
        {character
          ? 'Actions for the character at the cursor; click to insert into the script.'
          : 'Put the cursor on a character’s line in the rotation to add its actions here.'}
      </div>
    </Card>
  )
}

export function SnippetsCard({ snippets, onUse }: { snippets: Snippet[]; onUse: (s: Snippet) => void }) {
  return (
    <Card padding="sm" gap={8} aria-labelledby="snippets-title" className="p-3.5">
      <h2 id="snippets-title" className="m-0 text-15 font-extrabold">
        Snippets
      </h2>
      {snippets.length === 0 && <div className="text-12 text-muted">Add members to the team to get snippets.</div>}
      {snippets.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onUse(s)}
          className="flex min-h-11 flex-col gap-0.5 rounded-tile-sm bg-raised px-3 py-2 text-left text-13 text-text transition-[filter] hover:brightness-125"
        >
          <span className="font-semibold">{s.title}</span>
          <span className="text-12 text-muted">{s.description}</span>
        </button>
      ))}
    </Card>
  )
}

export function ExperimentCard({
  rows,
  engineHasOsim,
  onToggle,
  busyId,
}: {
  rows: ExperimentRow[]
  engineHasOsim: boolean
  onToggle: (item: WorkshopItem, on: boolean) => void
  busyId: string | null
}) {
  return (
    <Card padding="sm" gap={10} aria-labelledby="exp-title" className="p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="exp-title" className="m-0 text-15 font-extrabold">
          Experiment content
        </h2>
        <Link
          to="/workshop/$kind"
          params={{ kind: 'buff' }}
          className="text-12 font-semibold text-jade hover:underline"
        >
          Edit in Workshop
        </Link>
      </div>
      {rows.length === 0 && (
        <div className="text-12 text-muted">
          No Workshop content yet. Buffs, enemies and custom characters made in the Workshop show up here.
        </div>
      )}
      {rows.map((r) => {
        const missing = r.needsExtension && !engineHasOsim
        const description = (
          <span className="inline-flex items-center gap-1.5">
            {missing && <Dot color={STATUS_COLOR.warn} size={7} />}
            {missing ? `${r.description} · not in this engine build` : r.description}
          </span>
        )
        const sw = (
          <Switch
            checked={r.on}
            disabled={busyId === r.item.id || (!r.on && !!r.blocked)}
            onCheckedChange={(on) => onToggle(r.item, on)}
            label={r.title}
            description={description}
            className="min-h-9"
          />
        )
        return r.blocked && !r.on ? (
          <Tooltip key={r.item.id} content={r.blocked}>
            <span>{sw}</span>
          </Tooltip>
        ) : (
          <div key={r.item.id}>{sw}</div>
        )
      })}
    </Card>
  )
}

export function LastRunCard({
  teamId,
  latest,
  previous,
}: {
  teamId: string
  latest: StoredRun | null | undefined
  previous: StoredRun | undefined
}) {
  if (!latest) {
    return (
      <Card padding="sm" className="p-3.5" gap={6}>
        <div className="text-12 text-muted">Last run</div>
        <div className="text-13 text-text-2">
          {latest === undefined ? 'Loading…' : 'Not simulated yet. Simulate to see the team DPS here.'}
        </div>
      </Card>
    )
  }
  const dps = latest.summary.teamDps.mean
  const prev = previous?.summary.teamDps.mean
  const delta = prev && prev > 0 ? (dps - prev) / prev : undefined
  return (
    <Card padding="sm" className="flex-row items-end justify-between gap-2.5 p-3.5" aria-label="Last run">
      <div>
        <div className="text-12 text-muted">Last run · script v{latest.scriptVersion}</div>
        <Link
          to="/teams/$teamId/results"
          params={{ teamId }}
          className="text-[26px] font-extrabold text-text hover:underline"
        >
          {fmtInt(dps)}
        </Link>
      </div>
      {delta !== undefined && prev !== undefined && (
        <div className="text-right">
          <div className={delta >= 0 ? 'font-extrabold text-jade' : 'font-extrabold text-danger'}>
            {fmtSignedPct(delta)}
          </div>
          <div className="text-12 text-muted">previous run {fmtInt(prev)}</div>
        </div>
      )}
    </Card>
  )
}

export function SimulatedNotice({ teamId, runId, dps }: { teamId: string; runId: string; dps: number | undefined }) {
  return (
    <Button variant="link" size="xs" asChild>
      <Link to="/teams/$teamId/results/$runId" params={{ teamId, runId }}>
        {dps !== undefined ? `Simulated · ${fmtInt(dps)} DPS · view results` : 'View results'}
      </Link>
    </Button>
  )
}
