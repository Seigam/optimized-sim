// Left column of EN-Optimize: prefilter, simulation goal, target, constraints,
// sets to try, main stats, options, the size summary and Optimize / Cancel.
import type { ArtifactSetKey } from '@genshin-optimizer/gi/consts'
import type { OptimizeJobEnergy, SetCombo } from '@osim/core'
import { energyPercentilePhrase, sameSetCombo, setComboKey, setComboLabel } from '@osim/optimizer'
import { Button, Card, Chip, cn, NumberInput, Segmented, Select, type SelectOption, Switch, Token } from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { setColor, setShortName } from './display'
import { energyConstraintState, MAIN_STAT_SLOTS, type OptimizeForm } from './form'
import { ConstraintAdder, constraintLabel, MainStatPicker, SetComboAdder } from './pickers'

function Label({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span id={id} className="text-12 font-semibold text-muted">
      {children}
    </span>
  )
}

/** A number that reads as part of a sentence ("The top 200 builds …"); commits on blur / Enter. */
function InlineNumber({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const n = Math.round(Number(draft))
    if (Number.isFinite(n) && draft.trim() !== '') onChange(Math.min(max, Math.max(min, n)))
    else setDraft(String(value))
  }
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      className="w-10 rounded-[5px] border border-line bg-bg px-1 text-center text-12 font-semibold text-text outline-none focus:border-jade"
    />
  )
}

function comboColor(c: SetCombo): string {
  switch (c.kind) {
    case 'four':
    case 'two':
      return setColor(c.set)
    case 'twoTwo':
      return setColor(c.b)
    case 'rainbow':
      return 'var(--color-dim)'
  }
}

export interface SettingsPanelProps {
  form: OptimizeForm
  update: (patch: Partial<OptimizeForm>) => void
  charName: string
  targetOptions: SelectOption[]
  sets: readonly { set: ArtifactSetKey; count: number }[]
  /** the sets to try do not apply (a set override); the reason is shown instead */
  setsDisabled?: string | undefined
  teamBuffNames: string[]
  summary: ReactNode
  running: boolean
  onRun: () => void
  onCancel: () => void
  /** why Optimize is disabled (shown under the button) */
  blocked?: string | undefined
  /** an action after the blocked message (a build written by the script: "Optimize its substat rolls instead") */
  blockedAction?: ReactNode
  /** the character's ER requirement from the team's energy run (EnergyCard), at the chosen percentile */
  rotationEr?: OptimizeJobEnergy | undefined
  /** a line under the constraints about it (out of date, not reachable, not calculated) */
  rotationErNote?: string | undefined
}

const nfEr = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })

/** "From the team's energy calculation (80% of iterations, script v4)" */
function energySource(e: OptimizeJobEnergy): string {
  const script = e.scriptVersion !== undefined ? `, script v${e.scriptVersion}` : ''
  return `From the team's energy calculation (${energyPercentilePhrase(e.percentile)}${script})`
}

export function SettingsPanel({
  form,
  update,
  charName,
  targetOptions,
  sets,
  setsDisabled,
  teamBuffNames,
  summary,
  running,
  onRun,
  onCancel,
  blocked,
  blockedAction,
  rotationEr,
  rotationErNote,
}: SettingsPanelProps) {
  const sim = form.mode === 'simulation'
  const energyState = energyConstraintState(form, rotationEr)
  const toggleCombo = (c: SetCombo) => {
    const on = form.setFilters.some((x) => sameSetCombo(x, c))
    update({ setFilters: on ? form.setFilters.filter((x) => !sameSetCombo(x, c)) : [...form.setFilters, c] })
  }
  const addCombo = (c: SetCombo) => {
    update({
      setChoices: form.setChoices.some((x) => sameSetCombo(x, c))
        ? form.setChoices
        : [
            ...form.setChoices.filter((x) => x.kind !== 'rainbow'),
            c,
            ...form.setChoices.filter((x) => x.kind === 'rainbow'),
          ],
      setFilters: form.setFilters.some((x) => sameSetCombo(x, c)) ? form.setFilters : [...form.setFilters, c],
    })
  }
  return (
    <Card as="section" aria-label="Settings" className="flex-[1_1_340px]" gap={14}>
      {sim && (
        <div className="flex items-center gap-2.5 rounded-tile-sm bg-raised px-3 py-2.5">
          <Switch
            checked={form.prefilter}
            onCheckedChange={(prefilter) => update({ prefilter })}
            label="Prefilter by target"
            description={
              <span>
                The top{' '}
                <InlineNumber
                  label="Prefilter size"
                  value={form.prefilterSize}
                  min={10}
                  max={2000}
                  onChange={(prefilterSize) => update({ prefilterSize })}
                />{' '}
                builds by formula go to simulation
              </span>
            }
          />
        </div>
      )}

      {sim && (
        <div className="flex flex-col gap-1.5">
          <Label id="opt-goal">Simulation goal</Label>
          <Segmented
            aria-labelledby="opt-goal"
            fullWidth
            size="xl"
            value={form.simGoal}
            onValueChange={(simGoal) => update({ simGoal })}
            options={[
              { value: 'team_dps', label: 'Team DPS' },
              { value: 'character_dps', label: `${charName} DPS` },
            ]}
          />
        </div>
      )}

      {(!sim || form.prefilter) && (
        <div className="flex flex-col gap-1.5">
          <Label id="opt-target">{sim ? 'Prefilter target' : 'Target'}</Label>
          <Select
            aria-labelledby="opt-target"
            size="lg"
            value={form.targetId}
            onValueChange={(targetId) => update({ targetId })}
            options={targetOptions}
            placeholder="Choose a formula"
          />
          <Link
            to="/workshop/$kind"
            params={{ kind: 'target' }}
            className="w-fit text-12 font-semibold text-jade hover:underline"
          >
            + Write a custom target formula in the Workshop
          </Link>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label>Constraints</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          {energyState === 'on' && rotationEr && (
            <Token
              dot="var(--color-jade)"
              title={energySource(rotationEr)}
              onRemove={() => update({ energyConstraint: false })}
              removeLabel="Switch off the ER from the rotation"
            >
              ER from the rotation ≥ {nfEr.format(rotationEr.min)}%
            </Token>
          )}
          {form.constraints.map((c) => (
            <Token
              key={c.stat}
              onRemove={() => update({ constraints: form.constraints.filter((x) => x !== c) })}
              removeLabel={`Remove ${constraintLabel(c)}`}
            >
              {constraintLabel(c)}
            </Token>
          ))}
          {energyState === 'off' && rotationEr && (
            <Button variant="dashed" size="xs" onClick={() => update({ energyConstraint: true })}>
              + ER from the rotation ≥ {nfEr.format(rotationEr.min)}%
            </Button>
          )}
          <ConstraintAdder
            existing={form.constraints}
            onAdd={(c) => update({ constraints: [...form.constraints, c] })}
          />
        </div>
        {energyState === 'replaced' && rotationEr && (
          <span className="text-12 text-muted">
            Your ER constraint replaces the rotation’s (≥ {nfEr.format(rotationEr.min)}%).
          </span>
        )}
        {rotationErNote && (
          <span className={cn('text-12', energyState === 'none' ? 'text-muted' : 'text-warn')}>{rotationErNote}</span>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label id="opt-sets">Sets to try</Label>
        <fieldset
          aria-labelledby="opt-sets"
          disabled={!!setsDisabled}
          className={`m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0${setsDisabled ? ' opacity-50' : ''}`}
        >
          {form.setChoices.map((c) => (
            <Chip
              key={setComboKey(c)}
              shape="square"
              size="sm"
              className="h-[34px]"
              selected={!setsDisabled && form.setFilters.some((x) => sameSetCombo(x, c))}
              disabled={!!setsDisabled}
              dot={comboColor(c)}
              onClick={() => toggleCombo(c)}
            >
              {setComboLabel(c, setShortName)}
            </Chip>
          ))}
          {!setsDisabled && <SetComboAdder sets={sets} onAdd={addCombo} />}
        </fieldset>
        <span className={setsDisabled ? 'text-12 text-warn' : 'text-12 text-muted'}>
          {setsDisabled
            ? `${setsDisabled} Every combination is tried.`
            : form.setFilters.length
              ? form.setFilters.some((c) => c.kind === 'rainbow')
                ? 'Rainbow is on: every combination is tried.'
                : 'A build qualifies when it matches any selected combination.'
              : 'Nothing selected: every combination is tried.'}
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label>Main stats</Label>
        <div className="grid grid-cols-[70px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 text-13">
          {MAIN_STAT_SLOTS.map((slot) => (
            <div key={slot} className="contents">
              <span className="text-muted">{slot[0]!.toUpperCase() + slot.slice(1)}</span>
              <MainStatPicker
                slot={slot}
                value={form.mainStats[slot]}
                onChange={(v) => update({ mainStats: { ...form.mainStats, [slot]: v } })}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Switch
          checked={form.useOthersArtifacts}
          onCheckedChange={(useOthersArtifacts) => update({ useOthersArtifacts })}
          label="Use other characters' artifacts"
        />
        <Switch
          checked={form.excludeLocked}
          onCheckedChange={(excludeLocked) => update({ excludeLocked })}
          label="Exclude locked artifacts"
        />
        <Switch
          checked={form.includeWorkshop && teamBuffNames.length > 0}
          disabled={!teamBuffNames.length}
          onCheckedChange={(includeWorkshop) => update({ includeWorkshop })}
          label={
            teamBuffNames.length
              ? `Include experiment content · ${teamBuffNames.join(', ')}`
              : 'Include experiment content (the team has none)'
          }
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <Label id="opt-count">{sim ? 'Iterations per candidate' : 'Builds to keep'}</Label>
        <NumberInput
          aria-labelledby="opt-count"
          size="sm"
          className="w-24"
          value={sim ? form.itersPerCandidate : form.resultCount}
          onValueChange={(v) => v !== null && update(sim ? { itersPerCandidate: v } : { resultCount: v })}
          min={sim ? 30 : 1}
          max={sim ? 10000 : 500}
          step={sim ? 50 : 5}
        />
      </div>

      <div className="flex flex-col gap-2.5 border-t border-line pt-3">
        <div className="text-12 leading-[1.5] text-muted">{summary}</div>
        {running ? (
          <Button variant="danger-outline" size="lg" onClick={onCancel} className="h-[46px] w-full">
            Cancel
          </Button>
        ) : (
          <Button variant="primary" size="lg" onClick={onRun} disabled={!!blocked} className="h-[46px] w-full text-15">
            Optimize
          </Button>
        )}
        {blocked && !running && (
          <span className="text-12 text-warn">
            {blocked}
            {blockedAction != null && <> {blockedAction}</>}
          </span>
        )}
      </div>
    </Card>
  )
}
