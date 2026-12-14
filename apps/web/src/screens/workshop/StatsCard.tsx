// Workshop character › "Stats": the artifact stats the character gets in every team (Typical / Custom / None) and the
// custom stat grid (percent fields show percentages, store fractions). Also the grid used to edit a team script's own
// stats line ("Stats in teams").
import type { CustomCharacterSetup } from '@osim/core'
import { Button, Field, IconChevronDown, NumberInput, Segmented } from '@osim/ui'
import { customStatValues, elementLabel, type SetupStatsMode, setupStatsMode, typicalStats } from '@osim/workshop'
import { fmt, WsCard } from './shared'
import {
  fromFieldValue,
  namesText,
  type StatField,
  type StatsCopySource,
  type StatValues,
  statFields,
  statsSummary,
  toFieldValue,
  withStatValue,
} from './statsModel'

const MODES: { value: SetupStatsMode; label: string }[] = [
  { value: 'typical', label: 'Typical' },
  { value: 'custom', label: 'Custom' },
  { value: 'none', label: 'None' },
]

/**
 * The stat grid: HP / ATK / DEF (flat), their %, Energy Recharge, Elemental Mastery, CRIT Rate / DMG and the own
 * element's DMG Bonus; the other elements, Physical and Healing behind "More stats". Values are gcsim units (fractions
 * for % stats); an emptied field (or 0) removes the stat.
 */
export function StatGrid({
  element,
  values,
  onChange,
  label,
  error,
}: {
  element: string
  values: StatValues
  onChange: (next: Record<string, number>) => void
  /** accessible name of the group, e.g. "Pingmo's custom stats" */
  label: string
  error?: string | undefined
}) {
  const { main, more } = statFields(element, values)
  const moreSet = more.filter((f) => (values[f.key] ?? 0) !== 0).length
  const input = (f: StatField) => (
    <Field key={f.key} label={f.label} hint={f.hint}>
      <NumberInput
        size="sm"
        nullable
        placeholder="0"
        value={toFieldValue(f.key, values[f.key])}
        trailing={f.percent ? '%' : undefined}
        format={(n) => fmt(n, f.percent ? 2 : 1)}
        onValueChange={(n) => onChange(withStatValue(values, f.key, n === null ? null : fromFieldValue(f.key, n)))}
      />
    </Field>
  )
  const grid = 'grid gap-2.5'
  const cols = { gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))' }
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2.5">
      <div className={grid} style={cols}>
        {main.map(input)}
      </div>
      <details className="group" open={moreSet > 0 ? true : undefined}>
        <summary className="cursor-pointer list-none text-12 font-semibold text-muted hover:text-text">
          <span className="inline-flex items-center gap-1.5">
            <IconChevronDown size={12} className="-rotate-90 transition-transform group-open:rotate-0" />
            More stats{moreSet > 0 ? ` · ${moreSet} set` : ''}
          </span>
        </summary>
        <div className={`${grid} pt-2.5`} style={cols}>
          {more.map(input)}
        </div>
      </details>
      {error && <span className="text-12 text-danger">{error}</span>}
    </div>
  )
}

export interface StatsCardProps {
  /** the character's name ("Pingmo") */
  name: string
  /** its element ("hydro") */
  element: string
  /** the draft's team setup */
  setup: CustomCharacterSetup
  onChange: (patch: Partial<CustomCharacterSetup>) => void
  /** teams whose script writes the character's stats ("Copy from <team>") */
  copySources: readonly StatsCopySource[]
  /** teams whose script writes its own stats line for the character (Workshop stats add up with it there) */
  addUpTeams?: readonly string[]
  /** a validation problem of the custom stats */
  error?: string | undefined
}

/** The "Stats" card: Typical / Custom / None, the custom grid, "Start from typical" and "Copy from <team>". */
export function StatsCard({ name, element, setup, onChange, copySources, addUpTeams = [], error }: StatsCardProps) {
  const mode = setupStatsMode(setup)
  const custom = setup.customStats ?? {}
  const empty = Object.keys(customStatValues(custom)).length === 0
  const addsStats = mode === 'typical' || (mode === 'custom' && !empty)
  return (
    <WsCard
      title="Stats"
      gap={10}
      actions={
        <Segmented
          aria-label="Stats"
          size="sm"
          value={mode}
          onValueChange={(stats) => onChange({ stats })}
          options={MODES}
        />
      }
    >
      <span className="text-12 leading-[1.45] text-muted">
        These artifact stats go into every team with {name}. A team's script can add its own “add stats” line for {name}{' '}
        on top: the two add up.
      </span>
      {addsStats && addUpTeams.length > 0 && (
        <span role="note" className="text-13 leading-[1.5] text-warn">
          {namesText(addUpTeams)} {addUpTeams.length === 1 ? 'writes' : 'write'} {name}'s stats in{' '}
          {addUpTeams.length === 1 ? 'its' : 'their'} script: there these stats come on top of the script's line, so{' '}
          {name} would get both. To keep each team's own stats, leave this on None and edit them under “Stats in teams”.
        </span>
      )}
      {mode === 'typical' && (
        <span className="text-13 leading-[1.5] text-text-2">
          5★ main stats (HP flower, ATK plume, ATK% sands, {elementLabel(element)} DMG goblet, CRIT Rate circlet) and
          typical substats: {statsSummary(typicalStats(element))}.
        </span>
      )}
      {mode === 'none' && (
        <span className="text-13 leading-[1.5] text-text-2">
          No artifact stats from the Workshop: {name} only has the stats a team's script writes.
        </span>
      )}
      {mode === 'custom' && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button size="xs" onClick={() => onChange({ customStats: typicalStats(element) })}>
              Start from typical
            </Button>
            {copySources.map((c) => (
              <Button key={c.teamId} size="xs" onClick={() => onChange({ customStats: { ...c.stats } })}>
                Copy from {c.teamName}
              </Button>
            ))}
          </div>
          <StatGrid
            element={element}
            values={custom}
            onChange={(customStats) => onChange({ customStats })}
            label={`${name}'s custom stats`}
            error={error}
          />
          <span className="text-12 leading-[1.45] text-muted">
            {empty ? 'Nothing entered yet: no stats line is written. ' : ''}% stats as in the game (74.65 = 74.65%), up to
            two decimals; Energy Recharge without the base 100%. Saved with the item (Save at the top).
          </span>
        </>
      )}
    </WsCard>
  )
}
