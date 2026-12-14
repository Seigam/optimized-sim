// "Substat rolls · <name>" (Optimize screen, in place of the artifact settings / results columns): a member whose
// artifacts the script writes as one `<key> add stats …;` statement (a pasted gcsim config, a Workshop character such
// as Pingmo) — or a Workshop character whose stats come from its Workshop item (Typical / Custom; `workshop`). Left:
// the statement (or the Workshop stats line), main stats, movable stats, the ER floor, goal, iterations, Run / Cancel.
// Right: the rolls in the statement (now / floor / cap), progress, and the result (current → start → best, the new
// statement, Copy, "Apply to the script" / "Apply to the Workshop item"). Presentational: RollOptimizer.tsx wires it to
// the run, the script and the Workshop item.
import {
  energyPercentilePhrase,
  MAIN_STAT_CHOICES,
  type MainSlot,
  type MainStats,
  ROLL_STATS,
  type RollSearchProgress,
  type RollSpace,
  type RollStat,
  type ScriptStatsLine,
} from '@osim/optimizer'
import {
  Button,
  Card,
  CardHeader,
  Chip,
  cn,
  EmptyState,
  IconCopy,
  Notice,
  NumberInput,
  SectionTitle,
  Segmented,
  Select,
  type SelectOption,
  Spinner,
  StatTile,
  Table,
  TBody,
  Td,
  THead,
  Th,
  Tr,
} from '@osim/ui'
import { type ReactNode, useState } from 'react'
import { fmtDelta, nf0, nf1 } from './display'
import {
  type ApplyPlan,
  distributionText,
  type ErFloor,
  mainStatLabel,
  ROLL_ITERATIONS_MAX,
  ROLL_ITERATIONS_MIN,
  type RollForm,
  type RollResultView,
  type RollRow,
  rollStatLabel,
  type WorkshopApplyPlan,
  type WorkshopStatsKind,
  type WorkshopStatsTeams,
  workshopTeamsText,
} from './rollModel'
import type { RollRunPhase } from './rollRun'

const SLOTS: readonly { slot: MainSlot; label: string }[] = [
  { slot: 'sands', label: 'Sands' },
  { slot: 'goblet', label: 'Goblet' },
  { slot: 'circlet', label: 'Circlet' },
]

const pct = (v: number) => `${nf1.format(v)}%`

function Label({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span id={id} className="text-12 font-semibold text-muted">
      {children}
    </span>
  )
}

/** The statement as written / as it would be (monospace, wraps). */
function Statement({ text }: { text: string }) {
  return (
    <pre className="m-0 rounded-tile-sm border border-line bg-bg px-3 py-2.5 font-mono text-12 leading-[1.55] break-all whitespace-pre-wrap text-text-2">
      {text}
    </pre>
  )
}

export interface RollPanelEnergy {
  /** the team has an energy calculation */
  hasRecord: boolean
  /** what changed since it ("Script changed (v4 → v5)") */
  stale?: string | undefined
  running: boolean
  /** why it cannot be calculated now */
  blocked?: string | undefined
  /** the Energy card's Calculate action */
  onCalculate: () => void
}

export interface RollPanelResult {
  view: RollResultView
  /** "Team DPS" / "Pingmo DPS" */
  goalLabel: string
  bestLine: string
  /** distributions simulated */
  evaluated: number
  rounds: number
  iterations: number
  ms?: number | undefined
  seed: string
  /** the script source's plan; the Workshop source's (with `workshop`) */
  plan: ApplyPlan | WorkshopApplyPlan
}

/** (added) The Workshop source: the stats are the member's Workshop item's, used by every team with it. */
export interface RollPanelWorkshop {
  /** "Pingmo’s Workshop stats (Custom)" */
  label: string
  mode: WorkshopStatsKind
  /** the teams that get these stats (alone / on top of their script's statement); undefined while loading */
  teams: WorkshopStatsTeams | undefined
}

export interface RollPanelProps {
  name: string
  form: RollForm
  onFormChange: (patch: Partial<RollForm>) => void
  /** the main stats guessed from the statement's totals */
  guess: MainStats
  /** the statement as written (script source) / the line the config gets for the Workshop stats (Workshop source) */
  line: Pick<ScriptStatsLine, 'text'>
  /** (added) the Workshop source; absent: the script's statement */
  workshop?: RollPanelWorkshop | undefined
  /** (added) script source: the member's Workshop item adds stats too (they add up with the statement here) */
  workshopAddsUp?: { mode: WorkshopStatsKind } | undefined
  space: RollSpace
  rows: readonly RollRow[]
  floor: ErFloor
  percentile: number
  energy: RollPanelEnergy
  phase: RollRunPhase
  progress?: RollSearchProgress | undefined
  error?: string | undefined
  onRun: () => void
  onCancel: () => void
  /** why Run is disabled (shown under it) */
  blocked?: string | undefined
  result?: RollPanelResult | undefined
  applying?: boolean | undefined
  onApply: () => void
  /** after Apply: "Saved as script v7", the ER calculation going out of date */
  messages?: readonly { tone: 'ok' | 'warn' | 'error'; text: string }[] | undefined
}

function ErFloorNote({
  floor,
  name,
  percentile,
  energy,
  onFormChange,
  workshop,
}: Pick<RollPanelProps, 'floor' | 'name' | 'percentile' | 'energy' | 'onFormChange' | 'workshop'>) {
  const calculate = (
    <Button
      variant="link"
      size="xs"
      className="h-auto! align-baseline"
      disabled={energy.running || !!energy.blocked}
      title={energy.blocked}
      onClick={energy.onCalculate}
    >
      {energy.running ? 'Calculating…' : energy.hasRecord ? 'Recalculate' : 'Calculate'}
    </Button>
  )
  const toggle = (erFree: boolean, label: string) => (
    <Button variant="link" size="xs" className="h-auto! align-baseline" onClick={() => onFormChange({ erFree })}>
      {label}
    </Button>
  )
  let body: ReactNode
  switch (floor.source) {
    case 'fixed':
      body = 'ER is not a movable stat: it stays as written.'
      break
    case 'energy':
      body = (
        <>
          <strong className="text-text">
            At least {nf0.format(floor.rolls ?? 0)} ER {floor.rolls === 1 ? 'roll' : 'rolls'}.
          </strong>{' '}
          {name} needs {pct(floor.required ?? 0)} ER at {energyPercentilePhrase(percentile)} (energy calculation of
          script v{floor.scriptVersion}); that run had {pct(floor.erInRun ?? 0)}
          {floor.runRolls !== undefined
            ? ` with ${nf1.format(floor.runRolls)} ER rolls in the ${workshop ? 'Workshop stats' : 'statement'}`
            : ''}
          .
        </>
      )
      break
    case 'kept':
      body = (
        <>
          {floor.reason ?? 'No energy calculation for this team yet.'}{' '}
          <strong className="text-text">
            ER keeps its {nf0.format(floor.rolls ?? 0)} whole {floor.rolls === 1 ? 'roll' : 'rolls'}
          </strong>{' '}
          ({workshop ? 'as set in the Workshop' : 'as written'}). {calculate} on the Energy card to use the rotation’s
          ER need as the floor, or {toggle(true, 'let ER move freely')}.
        </>
      )
      break
    case 'free':
      body = (
        <>
          {floor.reason ?? 'No energy calculation for this team yet.'}{' '}
          <strong className="text-text">ER moves freely</strong> (no floor): the search may trade ER rolls away even
          when the burst then waits for energy. {toggle(false, 'Keep ER as it is')} · {calculate}
        </>
      )
      break
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-tile-sm bg-raised px-3 py-2.5">
      <Label>ER floor</Label>
      <p className="m-0 text-13 leading-[1.5] text-text-2">{body}</p>
      {floor.source === 'energy' && energy.stale && (
        <Notice tone="warn" shape="inline">
          <span>
            The energy calculation is out of date ({energy.stale}): the floor may be off. {calculate}
          </span>
        </Notice>
      )}
    </div>
  )
}

function mainOptions(slot: MainSlot, value: string, guess: MainStats): SelectOption[] {
  const keys = [...(MAIN_STAT_CHOICES[slot] ?? [])]
  if (!keys.includes(value)) keys.unshift(value)
  return keys.map((k) => ({ value: k, label: mainStatLabel(k), hint: k === guess[slot] ? 'guess' : undefined }))
}

/** Where the stats being optimized come from: the Workshop item (used by every team) or the script's statement. */
function StatsSource({
  name,
  line,
  workshop,
  workshopAddsUp,
}: Pick<RollPanelProps, 'name' | 'line' | 'workshop' | 'workshopAddsUp'>) {
  if (workshop)
    return (
      <div className="flex flex-col gap-1.5">
        <Label>{workshop.label}</Label>
        <Statement text={line.text} />
        <span className="text-12 leading-[1.45] text-muted">
          {workshop.mode === 'typical'
            ? 'The line the config gets: the Typical stats’ two lines summed. Applying a result saves them as Custom stats.'
            : 'The line the config gets from the Workshop item. The team’s script has no stats statement of its own.'}
        </span>
        <Notice tone="warn" shape="inline">
          <span>
            {workshopTeamsText(name, workshop.teams)} Applying a result changes {name}’s stats in all of them.
          </span>
        </Notice>
      </div>
    )
  return (
    <div className="flex flex-col gap-1.5">
      <Label>The statement in the script</Label>
      <Statement text={line.text} />
      {workshopAddsUp && (
        <Notice tone="warn" shape="inline">
          <span>
            {name}’s Workshop item adds {workshopAddsUp.mode === 'typical' ? 'Typical' : 'Custom'} stats too: in this
            team’s config they add up with the statement. Only the statement’s rolls move, and the main stats are
            guessed from the statement alone.
          </span>
        </Notice>
      )}
    </div>
  )
}

function Settings(props: RollPanelProps) {
  const { name, form, onFormChange, guess, space, phase, onRun, onCancel, blocked, workshop } = props
  const running = phase === 'running'
  const k = form.movable.length
  const guessed = SLOTS.every(({ slot }) => form.main[slot] === guess[slot])
  const toggle = (s: RollStat) => {
    const on = form.movable.includes(s)
    onFormChange({ movable: ROLL_STATS.filter((x) => (x === s ? !on : form.movable.includes(x))) })
  }
  return (
    <Card as="section" aria-labelledby="rolls-title" className="flex-[1_1_340px]" gap={14}>
      <CardHeader
        titleId="rolls-title"
        title={`Substat rolls · ${name}`}
        description={`Moves whole average 5★ substat rolls between the stats you choose and keeps the distribution with the best simulated DPS. The roll count, the main stats and every other stat of the ${workshop ? 'Workshop stats' : 'statement'} stay.`}
      />

      <StatsSource {...props} />

      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <Label>Main stats</Label>
          {guessed ? (
            <span className="text-12 text-muted">guessed from the totals</span>
          ) : (
            <Button variant="link" size="xs" className="h-auto!" onClick={() => onFormChange({ main: { ...guess } })}>
              Back to the guess
            </Button>
          )}
        </div>
        <div className="grid grid-cols-[70px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 text-13">
          {SLOTS.map(({ slot, label }) => (
            <div key={slot} className="contents">
              <span className="text-muted">{label}</span>
              <Select
                aria-label={`${label} main stat`}
                size="sm"
                value={form.main[slot]}
                onValueChange={(v) => onFormChange({ main: { ...form.main, [slot]: v } })}
                options={mainOptions(slot, form.main[slot], guess)}
              />
            </div>
          ))}
        </div>
        <span className="text-12 leading-[1.45] text-muted">
          Flower HP and plume ATK are implied. A piece never has its main stat as a substat, which sets the caps.
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label id="rolls-movable">Movable stats</Label>
        <fieldset aria-labelledby="rolls-movable" className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
          {ROLL_STATS.map((s) => (
            <Chip key={s} shape="square" size="sm" selected={form.movable.includes(s)} onClick={() => toggle(s)}>
              {rollStatLabel(s)}
            </Chip>
          ))}
        </fieldset>
        <span className="text-12 text-muted">
          {workshop
            ? 'Rolls move only between these; the other Workshop stats stay as they are.'
            : 'Rolls move only between these; the other stats of the statement stay as written.'}
        </span>
      </div>

      <ErFloorNote {...props} />

      <div className="flex flex-col gap-1.5">
        <Label id="rolls-goal">Goal</Label>
        <Segmented
          aria-labelledby="rolls-goal"
          fullWidth
          size="xl"
          value={form.goal}
          onValueChange={(goal) => onFormChange({ goal })}
          options={[
            { value: 'team_dps', label: 'Team DPS' },
            { value: 'character_dps', label: `${name} DPS` },
          ]}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <Label id="rolls-iterations">Iterations per distribution</Label>
        <NumberInput
          aria-labelledby="rolls-iterations"
          size="sm"
          className="w-24"
          value={form.iterations}
          onValueChange={(v) => v !== null && onFormChange({ iterations: v })}
          min={ROLL_ITERATIONS_MIN}
          max={ROLL_ITERATIONS_MAX}
          step={50}
        />
      </div>

      <div className="flex flex-col gap-2.5 border-t border-line pt-3">
        <div className="text-12 leading-[1.5] text-muted">
          {nf0.format(space.total)} whole rolls among {k} {k === 1 ? 'stat' : 'stats'} · each round simulates up to{' '}
          {nf0.format(k * (k - 1))} moves × {nf0.format(form.iterations)} iterations with the same seeds, moving 4, then
          2, then 1 roll at a time.
        </div>
        {running ? (
          <Button variant="danger-outline" size="lg" onClick={onCancel} className="h-[46px] w-full">
            Cancel
          </Button>
        ) : (
          <Button variant="primary" size="lg" onClick={onRun} disabled={!!blocked} className="h-[46px] w-full text-15">
            Run
          </Button>
        )}
        {blocked && !running && <span className="text-12 text-warn">{blocked}</span>}
      </div>
    </Card>
  )
}

function Progress({ phase, progress }: Pick<RollPanelProps, 'phase' | 'progress'>) {
  const running = phase === 'running'
  return (
    <div className="flex flex-col gap-1.5 rounded-tile-sm bg-raised px-3.5 py-3" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2 text-13">
        <span className="inline-flex items-center gap-2 font-semibold">
          {running && <Spinner size={14} />}
          {running ? (progress?.phase ?? 'Starting') : 'Cancelled'}
        </span>
        {progress && (
          <span className="text-muted">
            {[
              // round 0: simulating the current rolls and moving ER to its floor
              ...(progress.round > 0 ? [`Round ${nf0.format(progress.round)}`] : []),
              `${nf0.format(progress.evaluated)} ${progress.evaluated === 1 ? 'distribution' : 'distributions'} simulated`,
              ...(running && progress.batch
                ? [`batch ${nf0.format(progress.batch.done)} / ${nf0.format(progress.batch.total)}`]
                : []),
            ].join(' · ')}
          </span>
        )}
      </div>
      {progress && (
        <span className="text-12 text-text-2">
          Best so far: {progress.bestMean !== undefined ? nf0.format(progress.bestMean) : '—'} ·{' '}
          {distributionText(progress.best, ROLL_STATS)}
        </span>
      )}
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = () => {
    const p = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('Clipboard is not available'))
    p.then(
      () => setState('copied'),
      () => setState('failed'),
    )
  }
  return (
    <Button size="xs" icon={<IconCopy size={13} />} onClick={copy}>
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
    </Button>
  )
}

function WorkshopApplyArea({
  name,
  plan,
  applying,
  onApply,
}: {
  name: string
  plan: ApplyPlan | WorkshopApplyPlan
  applying: boolean
  onApply: () => void
}) {
  switch (plan.kind) {
    case 'save':
      return (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" disabled={applying} onClick={onApply}>
            Apply to the Workshop item
          </Button>
          <span className="min-w-0 flex-[1_1_240px] text-12 leading-[1.45] text-muted">
            Saves a new version of {name}’s Workshop item with these stats as Custom stats
            {'typical' in plan && plan.typical ? ' (its Typical stats become Custom)' : ''}. Every team that uses {name}
            ’s Workshop stats gets them. Nothing changes until you apply.
          </span>
        </div>
      )
    case 'same':
      return (
        <Notice tone="neutral">
          The Workshop stats as they stand are the best distribution found: nothing to apply.
        </Notice>
      )
    case 'applied':
      return (
        <Notice tone="info">
          Applied: {name}’s Workshop item (version {plan.version}) has these stats.
        </Notice>
      )
    case 'changed':
      return <Notice tone="warn">{name}’s Workshop stats changed since this run: run again to apply a result.</Notice>
  }
}

function ApplyArea({
  name,
  plan,
  applying,
  onApply,
}: {
  name: string
  plan: ApplyPlan | WorkshopApplyPlan
  applying: boolean
  onApply: () => void
}) {
  switch (plan.kind) {
    case 'save':
      return (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" disabled={applying} onClick={onApply}>
            Apply to the script
          </Button>
          <span className="min-w-0 flex-[1_1_240px] text-12 leading-[1.45] text-muted">
            Saves a new script version with this statement. Nothing in the script changes until you apply.
          </span>
        </div>
      )
    case 'same':
      return (
        <Notice tone="neutral">The statement as it stands is the best distribution found: nothing to apply.</Notice>
      )
    case 'applied':
      return <Notice tone="info">Applied: script v{plan.version} has this statement.</Notice>
    case 'changed':
      return (
        <Notice tone="warn">
          {name}’s statement in the script changed since this run: run again to apply a result.
        </Notice>
      )
  }
}

function Result({
  name,
  result,
  applying,
  onApply,
  workshop,
}: {
  name: string
  result: RollPanelResult
  applying: boolean
  onApply: () => void
  workshop: boolean
}) {
  const { view } = result
  const best = view.columns.length - 1
  const meta = [
    `${nf0.format(result.evaluated)} distributions`,
    `${nf0.format(result.iterations)} iterations each`,
    `${nf0.format(result.rounds)} ${result.rounds === 1 ? 'round' : 'rounds'}`,
    ...(result.ms !== undefined ? [`${nf1.format(result.ms / 1000)} s`] : []),
  ].join(' · ')
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <SectionTitle as="h3" size="sm">
          Result · {result.goalLabel}
        </SectionTitle>
        <span className="text-12 text-muted" title={`Seed ${result.seed}`}>
          {meta}
        </span>
      </div>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2 p-0">
        {view.columns.map((c) => (
          <li key={c.id} aria-label={c.label} className="contents">
            <StatTile
              label={c.label}
              value={nf0.format(c.eval.mean)}
              valueColor={c.id === 'best' && (c.vsCurrent ?? 0) > 0 ? 'var(--color-jade)' : undefined}
              sub={`± ${nf0.format(c.eval.sd)} sd${c.vsCurrent !== undefined ? ` · ${fmtDelta(c.vsCurrent)} vs. current` : ''}`}
            />
          </li>
        ))}
      </ul>
      <Table aria-label="Rolls per stat" minWidth={460} density="sm">
        <THead>
          <Tr>
            <Th>Stat</Th>
            {view.columns.map((c) => (
              <Th key={c.id} align="right">
                {c.label}
              </Th>
            ))}
            <Th align="right">Best value</Th>
          </Tr>
        </THead>
        <TBody>
          {view.rows.map((r) => (
            <Tr key={r.stat}>
              <Th scope="row">{r.label}</Th>
              {r.rolls.map((n, i) => (
                <Td
                  key={view.columns[i]?.id ?? i}
                  align="right"
                  strong={i === best}
                  className={cn(i === best && r.delta > 0 && 'text-jade', i === best && r.delta < 0 && 'text-warn')}
                >
                  {n !== undefined ? nf0.format(n) : '—'}
                  {i === best && r.delta !== 0 && (
                    <span className="ml-1 text-11 font-medium text-muted">
                      {r.delta > 0 ? '+' : '−'}
                      {nf0.format(Math.abs(r.delta))}
                    </span>
                  )}
                </Td>
              ))}
              <Td align="right" muted>
                {r.bestValue}
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label>{workshop ? 'The new Workshop stats' : 'The new statement'}</Label>
          <CopyButton text={result.bestLine} />
        </div>
        <Statement text={result.bestLine} />
      </div>
      {workshop ? (
        <WorkshopApplyArea name={name} plan={result.plan} applying={applying} onApply={onApply} />
      ) : (
        <ApplyArea name={name} plan={result.plan} applying={applying} onApply={onApply} />
      )}
    </div>
  )
}

export function RollPanel(props: RollPanelProps) {
  const { name, rows, space, phase, progress, error, result, applying, onApply, messages, workshop } = props
  const running = phase === 'running'
  const where = workshop ? 'the Workshop stats' : 'the statement'
  return (
    <div className="flex flex-wrap items-start gap-3.5">
      <Settings {...props} />
      <Card as="section" aria-label="Substat roll results" className="flex-[999_1_620px]" gap={14}>
        <div className="flex flex-col gap-1.5">
          <SectionTitle as="h3" size="sm">
            Rolls in {where}
          </SectionTitle>
          <Table aria-label={`Rolls in ${where}`} minWidth={560} density="sm">
            <THead>
              <Tr>
                <Th>Stat</Th>
                <Th align="right">{workshop ? 'In the Workshop stats' : 'In the statement'}</Th>
                <Th align="right">One roll</Th>
                <Th align="right">Rolls now</Th>
                <Th align="right">Floor</Th>
                <Th align="right">Cap</Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.stat}>
                  <Th scope="row">{r.label}</Th>
                  <Td align="right">{r.value}</Td>
                  <Td align="right" muted>
                    {r.roll}
                  </Td>
                  <Td align="right" strong>
                    {r.now !== undefined ? nf1.format(r.now) : '—'}
                  </Td>
                  <Td align="right" className={cn(r.floor ? 'text-text' : 'text-muted')}>
                    {r.floor !== undefined ? nf0.format(r.floor) : '—'}
                  </Td>
                  <Td align="right" muted>
                    {r.cap !== undefined ? nf0.format(r.cap) : '—'}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <span className="text-12 leading-[1.45] text-muted">
            Average 5★ rolls. The fractions stay where they are; the search moves the {nf0.format(space.total)} whole
            rolls.
          </span>
        </div>

        {space.problems.map((p) => (
          <Notice key={p} tone="warn">
            {p}
          </Notice>
        ))}
        {space.notes?.map((n) => (
          <Notice key={n} tone="neutral">
            {n}
          </Notice>
        ))}
        {(running || (phase === 'cancelled' && progress)) && <Progress phase={phase} progress={progress} />}
        {phase === 'cancelled' && !progress && <Notice tone="neutral">Cancelled before any result.</Notice>}
        {phase === 'error' && error && (
          <Notice tone="error" urgent>
            {error}
          </Notice>
        )}
        {result ? (
          <Result name={name} result={result} applying={!!applying} onApply={onApply} workshop={!!workshop} />
        ) : (
          !running &&
          phase !== 'error' &&
          phase !== 'cancelled' && (
            <EmptyState
              className="min-h-[200px]"
              title="No result yet"
              description={
                workshop
                  ? `Pick the stats to move and press Run. Every distribution is simulated with the team's script and ${name}'s Workshop stats replaced; the best one can be applied to the Workshop item as a new version.`
                  : "Pick the stats to move and press Run. Every distribution is simulated with the team's script; the best one can be applied to the script as a new version."
              }
            />
          )
        )}
        {messages?.map((m) => (
          <Notice key={m.text} tone={m.tone === 'ok' ? 'info' : m.tone} urgent={m.tone === 'error'}>
            {m.text}
          </Notice>
        ))}
      </Card>
    </div>
  )
}

/**
 * The panel of a member without a readable statement (and without Workshop stats to optimize): what is missing and
 * what to write — `fix` 'workshop': a Workshop character can also get Custom / Typical stats in its Workshop item.
 */
export function RollPanelMissing({
  name,
  problem,
  gcsimKey,
  fix,
}: {
  name: string
  problem: string
  gcsimKey: string | undefined
  fix?: 'workshop' | undefined
}) {
  const example = (
    <code className="font-mono text-12 text-text-2">
      {gcsimKey ?? '<name>'} add stats hp=4780 atk=311 er=0.518 cr=0.311 cd=0.622 …;
    </code>
  )
  return (
    <Card as="section" aria-labelledby="rolls-title" gap={14}>
      <CardHeader titleId="rolls-title" title={`Substat rolls · ${name}`} />
      <Notice tone="warn">{problem}</Notice>
      {fix === 'workshop' ? (
        <p className="m-0 text-13 leading-[1.5] text-muted">
          To optimize {name}’s substat rolls, choose Custom or Typical stats under “Stats” in {name}’s Workshop item
          (every team with {name} that has no stats statement of its own gets them), or write {name}’s artifacts in this
          team’s script as one statement with the totals (main stats and substats summed), for example {example}
        </p>
      ) : (
        <p className="m-0 text-13 leading-[1.5] text-muted">
          To optimize {name}’s substat rolls, write {name}’s artifacts in the script as one statement with the totals
          (main stats and substats summed), for example {example}
        </p>
      )}
    </Card>
  )
}
