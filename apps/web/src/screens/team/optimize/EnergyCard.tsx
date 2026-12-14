// "Energy Recharge for this rotation" (Optimize screen, under the criterion cards): the ER every team member
// needs for the team's script — Workshop characters included — from the team's energy run (energyRun.ts), at the
// chosen percentile of its iterations, against the ER each has now (inventory builds, formula) or had in the run
// (Workshop characters and builds written by the script). Inventory members get an action that switches
// the optimized character (each keeps its own form); the optimizer's constraint comes from the same numbers
// (@osim/optimizer memberEnergy / energyRequirement). Members whose artifacts the script writes as one
// `<key> add stats …;` statement — and Workshop characters whose Workshop item has Typical / Custom stats while the
// script writes none — get "Optimize rolls" (the "Substat rolls · <name>" panel, RollOptimizer.tsx).
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import type { EnergyNeeds, MemberKey } from '@osim/core'
import {
  ENERGY_PERCENTILES,
  type EnergyPercentile,
  ER_SUBSTAT_ROLL,
  energyPercentileLabel,
  energyPercentilePhrase,
  isEnergyPercentile,
  type MemberEnergy,
  memberEnergy,
} from '@osim/optimizer'
import { Button, Card, CardHeader, CharacterAvatar, cn, Notice, ProgressBar, Select } from '@osim/ui'
import { nf0, nf1 } from './display'

export interface EnergyMemberInfo {
  member: MemberKey
  name: string
  /** "Raiden", "Ayaka" (the Optimize action) */
  shortName?: string | undefined
  /** GO key of an owned inventory character (it can be optimized) */
  charKey?: CharacterKey | undefined
  element?: string | undefined
  /** inventory: build from the inventory · script: build written by the script · workshop: Workshop character · missing: not in the inventory */
  kind: 'inventory' | 'script' | 'workshop' | 'missing'
  /** current formula final ER (GO units) of an inventory member */
  erNow?: number | undefined
  /**
   * Substat roll optimization (builds written by the script, Workshop characters): `ready` when the script writes the
   * member's artifacts as one `<gcsimKey> add stats …;` statement (`source` 'script') or a Workshop character's item
   * has stats the script does not override (`source` 'workshop'); otherwise why not (`fix` 'workshop': a Workshop
   * character without Workshop stats or a statement). Absent: not offered.
   */
  rolls?:
    | {
        ready: boolean
        problem?: string | undefined
        gcsimKey?: string | undefined
        source?: 'script' | 'workshop' | undefined
        fix?: 'workshop' | undefined
      }
    | undefined
}

export interface EnergyCardProps {
  members: readonly EnergyMemberInfo[]
  record: EnergyNeeds | null | undefined
  percentile: EnergyPercentile
  onPercentileChange: (p: EnergyPercentile) => void
  running: boolean
  progress?: { done: number; total: number } | undefined
  error?: string | undefined
  onCalculate: () => void
  onCancel: () => void
  /** why it cannot be calculated now (engine without the energy run, no script) */
  blocked?: string | undefined
  /** what changed since the calculation ("Script changed (v3 → v4)") */
  stale?: string | undefined
  /** the optimized character */
  selected?: CharacterKey | undefined
  onOptimize: (charKey: CharacterKey) => void
  gender?: 'F' | 'M' | undefined
  /** the latest script's rotation (tells "never bursts in this rotation" from "waits for energy") */
  rotation?: string | undefined
  /** the member whose substat rolls are being optimized (its roll panel is open) */
  rollMember?: MemberKey | undefined
  /** opens the "Substat rolls" panel of a member with a stats statement (EnergyMemberInfo.rolls.ready) */
  onOptimizeRolls?: ((member: MemberKey) => void) | undefined
}

/** "Optimize rolls" / "Optimizing rolls" of a member whose statement can be optimized. */
function RollsButton({
  info,
  active,
  onOptimizeRolls,
  long,
}: {
  info: EnergyMemberInfo
  active: boolean
  onOptimizeRolls: (member: MemberKey) => void
  /** names the member (the list without a calculation) */
  long?: boolean
}) {
  const who = info.shortName ?? info.name
  return (
    <Button
      size="xs"
      variant={active ? 'soft' : 'secondary'}
      aria-pressed={active}
      // the tiles' buttons all read "Optimize rolls": the name says whose (the visible text stays its start)
      aria-label={active ? `Optimizing ${who}’s rolls` : `Optimize ${who}’s rolls`}
      title={
        info.rolls?.source === 'workshop'
          ? `Moves ${who}’s substat rolls between ER, CRIT and other stats in ${who}’s Workshop stats (used by every team with ${who} that has no stats statement of its own)`
          : `Moves ${who}’s substat rolls between ER, CRIT and other stats in the script’s stats statement`
      }
      onClick={() => onOptimizeRolls(info.member)}
    >
      {active
        ? long
          ? `Optimizing ${who}’s rolls`
          : 'Optimizing rolls'
        : long
          ? `Optimize ${who}’s rolls`
          : 'Optimize rolls'}
    </Button>
  )
}

/**
 * Whether the rotation names the burst of the character with gcsim key `key` (`nicole burst`, `nicole skill, burst`,
 * `nicole attack:3, burst` …), comments left out. Conditions like `.nicole.burst.ready` alone do not count.
 */
export function rotationUsesBurst(rotation: string, key: string): boolean {
  const code = rotation.replace(/\/\/[^\n]*/g, '').replace(/#[^\n]*/g, '')
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\w.])${esc}\\s+[^;\\n{}]*\\bburst\\b`, 'm').test(code)
}

const pct = (v: number) => `${nf1.format(v)}%`
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${nf1.format(Math.abs(v))}%`
const share = (v: number) => (v > 0 && v < 0.01 ? '< 1%' : `${nf0.format(v * 100)}%`)
const dateTime = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

/** "≈ 12 ER rolls to spare" / "short ≈ 2 rolls" / "just enough". */
export function rollsText(rolls: number): string {
  const n = Math.round(Math.abs(rolls))
  if (n === 0) return rolls >= 0 ? 'just enough (< 1 ER roll to spare)' : 'short < 1 roll'
  return rolls >= 0 ? `≈ ${n} ER ${n === 1 ? 'roll' : 'rolls'} to spare` : `short ≈ ${n} ${n === 1 ? 'roll' : 'rolls'}`
}

const KIND_LABEL: Record<EnergyMemberInfo['kind'], string> = {
  inventory: 'Inventory build',
  script: 'Build from the script',
  workshop: 'Workshop character',
  missing: 'Not in the inventory',
}

function Value({
  label,
  value,
  className,
  title,
}: {
  label: string
  value: string
  className?: string | undefined
  title?: string | undefined
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5" title={title}>
      <dt className="text-11 font-semibold text-muted">{label}</dt>
      <dd className={cn('m-0 text-16 font-extrabold whitespace-nowrap', className)}>{value}</dd>
    </div>
  )
}

function MemberTile({
  info,
  e,
  percentile,
  selected,
  onOptimize,
  gender,
  rotation,
  rollsActive,
  onOptimizeRolls,
}: {
  info: EnergyMemberInfo
  e: MemberEnergy
  percentile: number
  selected: boolean
  onOptimize: (k: CharacterKey) => void
  gender: 'F' | 'M' | undefined
  rotation: string | undefined
  rollsActive: boolean
  onOptimizeRolls: ((member: MemberKey) => void) | undefined
}) {
  const canRoll = !!info.rolls?.ready && !!onOptimizeRolls
  const neverBursts = e.noBursts && rotation !== undefined && !!e.gcsimKey && !rotationUsesBurst(rotation, e.gcsimKey)
  const unreachableHere = e.required === null
  const short = e.margin !== undefined && e.margin < 0
  const engineNote =
    typeof e.erNeeded === 'number' && e.basis === 'formula'
      ? `In the engine's terms ${pct(e.erNeeded)} (with the ER buffs active when the particles arrived); the requirement here is measured from the build's formula ER, as the optimizer checks it.`
      : undefined
  return (
    <li
      className={cn(
        'flex min-w-0 flex-col gap-2.5 rounded-tile bg-raised p-3',
        (selected || rollsActive) && 'shadow-[inset_0_0_0_1px_var(--color-jade)]',
      )}
      aria-label={info.name}
    >
      <div className="flex items-center gap-2.5">
        <CharacterAvatar charKey={info.charKey} name={info.name} element={info.element} size={36} gender={gender} />
        <div className="flex min-w-0 flex-1 flex-col leading-[1.3]">
          <span className="truncate font-extrabold">{info.name}</span>
          <span className="text-12 text-muted">{KIND_LABEL[info.kind]}</span>
        </div>
      </div>

      {!e.samples ? (
        <span className="text-13 text-muted">Not in the last calculation: recalculate.</span>
      ) : neverBursts ? (
        <span className="text-13 leading-[1.4] text-muted">
          Does not use {info.shortName ?? info.name}’s burst in this rotation: no ER needed for it.
        </span>
      ) : e.noBursts ? (
        <span className="text-13 leading-[1.4] text-warn">
          No burst in the energy run — does the rotation wait for energy? Bursts that wait for a full gauge never go off
          when burst energy is ignored, so there is nothing to measure.
        </span>
      ) : (
        <>
          <dl className="m-0 grid grid-cols-3 gap-2">
            <Value
              label="ER needed"
              value={typeof e.required === 'number' ? pct(e.required) : '—'}
              title={engineNote}
            />
            {e.basis === 'formula' ? (
              <Value
                label="ER now"
                value={e.erNow !== undefined ? pct(e.erNow) : '—'}
                className="text-text-2"
                title="The current build's final ER (formula)"
              />
            ) : (
              <Value
                label="ER in the run"
                value={e.erNow !== undefined ? pct(e.erNow) : '—'}
                className="text-text-2"
                title="The ER the particles arrived with in the run (median over the iterations), Workshop effects included"
              />
            )}
            <Value
              label="Margin"
              value={e.margin !== undefined ? signed(e.margin) : '—'}
              className={e.margin === undefined ? 'text-muted' : short ? 'text-danger' : 'text-jade'}
            />
          </dl>
          {e.rolls !== undefined && (
            <span className={cn('text-13 font-semibold', short ? 'text-danger' : 'text-jade')}>
              {rollsText(e.rolls)}
            </span>
          )}
          {unreachableHere ? (
            <span className="text-12 leading-[1.4] text-warn">
              Not reachable by ER at {energyPercentilePhrase(percentile)}: in {share(e.unreachable)} of the iterations a
              burst gets no particle energy before it is used.
            </span>
          ) : e.unreachable > 0 ? (
            <span className="text-12 leading-[1.4] text-warn">
              Not reachable by ER in {share(e.unreachable)} of the iterations.
            </span>
          ) : null}
        </>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-0.5">
        {info.charKey && (
          <Button
            size="xs"
            variant={selected ? 'soft' : 'secondary'}
            aria-pressed={selected}
            onClick={() => info.charKey && onOptimize(info.charKey)}
          >
            {selected ? 'Optimizing' : `Optimize ${info.shortName ?? info.name}`}
          </Button>
        )}
        {canRoll && onOptimizeRolls && (
          <RollsButton info={info} active={rollsActive} onOptimizeRolls={onOptimizeRolls} />
        )}
        {!info.charKey && !canRoll && (
          <span className="text-12 leading-[1.4] text-muted" title={info.rolls?.problem}>
            {info.kind === 'workshop' ? (
              info.rolls && onOptimizeRolls ? (
                info.rolls.fix === 'workshop' ? (
                  <>
                    No artifact stats in the Workshop item. To optimize the substat rolls, choose Custom or Typical
                    stats in its Workshop item, or write them in the script as one{' '}
                    <code className="font-mono text-11 text-text-2">{info.rolls.gcsimKey ?? 'name'} add stats …;</code>{' '}
                    statement with the totals.
                  </>
                ) : (
                  <>
                    To optimize the substat rolls, write them in the script as one{' '}
                    <code className="font-mono text-11 text-text-2">{info.rolls.gcsimKey ?? 'name'} add stats …;</code>{' '}
                    statement with the totals.
                  </>
                )
              ) : (
                'Stats are set in the Workshop.'
              )
            ) : (
              'Add the character to the inventory to optimize it.'
            )}
          </span>
        )}
      </div>
    </li>
  )
}

export function EnergyCard({
  members,
  record,
  percentile,
  onPercentileChange,
  running,
  progress,
  error,
  onCalculate,
  onCancel,
  blocked,
  stale,
  selected,
  onOptimize,
  gender,
  rotation,
  rollMember,
  onOptimizeRolls,
}: EnergyCardProps) {
  const rows = record
    ? members.map((info) => ({ info, e: memberEnergy({ record, member: info.member, percentile, erNow: info.erNow }) }))
    : []
  const rollMembers = members.filter((m) => m.rolls?.ready)
  const fromWorkshop = rollMembers.filter((m) => m.rolls?.source === 'workshop').length
  const rollsLabel =
    fromWorkshop === 0
      ? 'Stats written in the script:'
      : fromWorkshop === rollMembers.length
        ? 'Workshop stats:'
        : 'Substat rolls:'
  const description = record
    ? `For script v${record.scriptVersion} · ${dateTime.format(record.createdAt)} · ${nf0.format(record.iterations)} iterations${record.includeFirstBurst ? ' · first bursts counted (the script starts with empty energy)' : ''}`
    : 'How much Energy Recharge each member needs to burst whenever the rotation asks, simulated with the team’s script (gcsim’s own ER calculation, burst energy ignored).'
  const frac = progress?.total ? progress.done / progress.total : 0
  return (
    <Card as="section" aria-labelledby="energy-title" gap={14}>
      <CardHeader
        titleId="energy-title"
        title="Energy Recharge for this rotation"
        description={description}
        actions={
          <>
            <Select
              aria-label="Iterations covered"
              size="sm"
              block={false}
              className="w-[190px]"
              value={String(percentile)}
              onValueChange={(v) => {
                const p = Number(v)
                if (isEnergyPercentile(p)) onPercentileChange(p)
              }}
              options={ENERGY_PERCENTILES.map((p) => ({ value: String(p), label: energyPercentileLabel(p) }))}
            />
            {running ? (
              <Button variant="danger-outline" size="sm" onClick={onCancel}>
                Cancel
              </Button>
            ) : (
              <Button variant={record ? 'secondary' : 'soft'} size="sm" disabled={!!blocked} onClick={onCalculate}>
                {record ? 'Recalculate' : 'Calculate'}
              </Button>
            )}
          </>
        }
      />
      {running && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap justify-between gap-2 text-13">
            <span className="font-semibold">Simulating the rotation’s energy</span>
            {progress && (
              <span className="text-muted">
                {nf0.format(progress.done)} / {nf0.format(progress.total)} iterations
              </span>
            )}
          </div>
          <ProgressBar
            value={frac}
            height={6}
            track="bg"
            label="Energy calculation progress"
            valueText={progress ? `${progress.done} of ${progress.total} iterations` : undefined}
          />
        </div>
      )}
      {error && !running && (
        <Notice tone="error" urgent>
          {error}
        </Notice>
      )}
      {blocked && !running && <Notice tone="neutral">{blocked}</Notice>}
      {stale && record && !running && (
        <Notice tone="warn" shape="inline">
          {stale} — the numbers below are from before; recalculate for the current team.
        </Notice>
      )}
      {record ? (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-2.5 p-0">
          {rows.map(({ info, e }) => (
            <MemberTile
              key={info.member}
              info={info}
              e={e}
              percentile={percentile}
              selected={!!info.charKey && info.charKey === selected}
              onOptimize={onOptimize}
              gender={gender}
              rotation={rotation}
              rollsActive={info.member === rollMember}
              onOptimizeRolls={onOptimizeRolls}
            />
          ))}
        </ul>
      ) : (
        !running &&
        !blocked && (
          <p className="m-0 text-13 leading-[1.5] text-muted">
            Calculate it once for this script: each member’s ER need shows here, and optimizing a member uses it as an
            ER constraint (one ER substat roll ≈ {nf1.format(ER_SUBSTAT_ROLL)}%).
          </p>
        )
      )}
      {!record && onOptimizeRolls && rollMembers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-12 font-semibold text-muted">{rollsLabel}</span>
          {rollMembers.map((info) => (
            <RollsButton
              key={info.member}
              info={info}
              active={info.member === rollMember}
              onOptimizeRolls={onOptimizeRolls}
              long
            />
          ))}
        </div>
      )}
    </Card>
  )
}
