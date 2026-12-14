// Left filter panel of the Artifacts screen (EN-Artifacts "Filters").
import {
  type ArtifactSetKey,
  artifactSetName,
  artifactSlotName,
  characterName,
  type ICachedArtifact,
  type LocationCharacterKey,
  type MainStatKey,
  type SubstatKey,
  statName,
  statShortName,
} from '@osim/inventory'
import { Button, Chip, cn, Dot, IconCheck, rarityColor, Segmented, Select, SidePanel, Slider } from '@osim/ui'
import { type ReactNode, useId, useMemo, useState } from 'react'
import { fmtInt } from '../characters/common'
import {
  ALL_SUBSTATS,
  activeFilterCount,
  type ArtifactListFilter,
  defaultArtifactListFilter,
  EFFICIENCY_PRESETS,
  mainStatsForSlots,
  setColor,
  setCounts,
  SLOT_ORDER,
} from './artifactModel'

const SETS_SHOWN = 7

export interface ArtifactFiltersProps {
  all: readonly ICachedArtifact[]
  filter: ArtifactListFilter
  onChange: (patch: Partial<ArtifactListFilter>) => void
  onReset: () => void
}

function toggle<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
}

export function ArtifactFilters({ all, filter, onChange, onReset }: ArtifactFiltersProps) {
  const [allSets, setAllSets] = useState(false)
  const sets = useMemo(() => setCounts(all), [all])
  const rarities = useMemo(() => [...new Set(all.map((a) => a.rarity))].sort((a, b) => b - a), [all])
  const wearers = useMemo(() => {
    const m = new Map<LocationCharacterKey, number>()
    for (const a of all) if (a.location) m.set(a.location, (m.get(a.location) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => characterName(a[0]).localeCompare(characterName(b[0]), 'en'))
  }, [all])
  const shownSets = allSets ? sets : sets.filter((s, i) => i < SETS_SHOWN || filter.sets.includes(s.setKey))
  const hidden = sets.length - shownSets.length
  const mains = mainStatsForSlots(filter.slots)
  const active = activeFilterCount(filter)

  return (
    <SidePanel aria-label="Artifact filters" width={272} className="gap-[18px]">
      <div className="flex items-center justify-between">
        <span className="text-20 font-extrabold">Filters</span>
        <Button variant="link" size="sm" onClick={onReset} disabled={active === 0} className="h-9 px-2.5!">
          Reset all
        </Button>
      </div>

      <Group label="Set" aside={filter.sets.length ? `${filter.sets.length} of ${sets.length} selected` : `${sets.length} sets`}>
        {(labelId) => (
          <>
            <fieldset aria-labelledby={labelId} className="m-0 min-w-0 border-0 p-0 flex flex-col gap-0.5">
              {shownSets.map(({ setKey, count }) => (
                <SetRow
                  key={setKey}
                  setKey={setKey}
                  count={count}
                  checked={filter.sets.includes(setKey)}
                  onToggle={() => onChange({ sets: toggle(filter.sets, setKey) })}
                />
              ))}
            </fieldset>
            {(hidden > 0 || allSets) && sets.length > SETS_SHOWN && (
              <button
                type="button"
                onClick={() => setAllSets((v) => !v)}
                className="h-8 self-start rounded-chip px-2 text-12 font-semibold text-muted hover:bg-raised hover:text-text"
              >
                {allSets ? 'Show fewer sets' : `Show ${hidden} more sets`}
              </button>
            )}
          </>
        )}
      </Group>

      <Group label="Slot">
        {(labelId) => (
          <fieldset aria-labelledby={labelId} className="m-0 min-w-0 border-0 p-0 flex flex-wrap gap-1.5">
            {SLOT_ORDER.map((s) => (
              <Chip
                key={s}
                shape="square"
                size="sm"
                className="h-[34px] px-[11px] text-13"
                selected={filter.slots.includes(s)}
                onClick={() => onChange({ slots: toggle(filter.slots, s), mainStat: '' })}
              >
                {artifactSlotName(s, true)}
              </Chip>
            ))}
          </fieldset>
        )}
      </Group>

      <Group label="Main stat">
        {() => (
          <Select
            aria-label="Main stat"
            value={filter.mainStat || 'any'}
            onValueChange={(v) => onChange({ mainStat: v === 'any' ? '' : (v as MainStatKey) })}
            options={[{ value: 'any', label: 'Any main stat' }, ...mains.map((k) => ({ value: k, label: statName(k) }))]}
            className="text-13"
          />
        )}
      </Group>

      {rarities.length > 1 && (
        <Group label="Rarity">
          {(labelId) => (
            <fieldset aria-labelledby={labelId} className="m-0 min-w-0 border-0 p-0 flex gap-1.5">
              {rarities.map((r) => (
                <Chip
                  key={r}
                  shape="square"
                  size="sm"
                  className="h-[34px] px-3 text-13"
                  dot={rarityColor(r)}
                  dotShape="square"
                  selected={filter.rarities.includes(r)}
                  onClick={() => onChange({ rarities: toggle(filter.rarities, r) })}
                  aria-label={`${r} stars`}
                >
                  {r}★
                </Chip>
              ))}
            </fieldset>
          )}
        </Group>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex justify-between px-1 text-12 font-semibold">
          <span className="text-muted">Level</span>
          <span>{filter.levelMin === filter.levelMax ? `+${filter.levelMin}` : `+${filter.levelMin} to +${filter.levelMax}`}</span>
        </div>
        <Slider
          value={[filter.levelMin, filter.levelMax]}
          onValueChange={([lo, hi]) => onChange({ levelMin: lo ?? 0, levelMax: hi ?? 20 })}
          min={0}
          max={20}
          step={1}
          thumbLabels={['Lowest level', 'Highest level']}
          formatValue={(v) => `+${v}`}
          marks={[0, 4, 8, 12, 16, 20].map((v) => ({ value: v, label: `+${v}` }))}
        />
      </div>

      <Group label="Equipped">
        {(labelId) => (
          <Segmented
            aria-labelledby={labelId}
            fullWidth
            value={filter.equipped}
            onValueChange={(v) => onChange({ equipped: v, ...(v === 'unequipped' ? { location: '' } : {}) })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'equipped', label: 'Equipped' },
              { value: 'unequipped', label: 'Unequipped', grow: 1.3 },
            ]}
          />
        )}
      </Group>

      {wearers.length > 0 && (
        <Group label="Worn by">
          {() => (
            <Select
              aria-label="Worn by"
              value={filter.location || 'any'}
              onValueChange={(v) => onChange({ location: v === 'any' ? '' : (v as LocationCharacterKey), ...(v !== 'any' ? { equipped: 'all' } : {}) })}
              options={[
                { value: 'any', label: 'Anyone' },
                ...wearers.map(([loc, n]) => ({ value: loc, label: characterName(loc), hint: String(n) })),
              ]}
              className="text-13"
            />
          )}
        </Group>
      )}

      <Group label="Lock">
        {(labelId) => (
          <Segmented
            aria-labelledby={labelId}
            fullWidth
            value={filter.lock}
            onValueChange={(v) => onChange({ lock: v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'locked', label: 'Locked' },
              { value: 'unlocked', label: 'Unlocked' },
            ]}
          />
        )}
      </Group>

      <Group label="Has substat" hint="Shows artifacts with any of the selected substats.">
        {(labelId) => (
          <fieldset aria-labelledby={labelId} className="m-0 min-w-0 border-0 p-0 flex flex-wrap gap-1.5">
            {ALL_SUBSTATS.map((k) => (
              <Chip
                key={k}
                size="sm"
                className="text-12"
                selected={filter.substats.includes(k)}
                onClick={() => onChange({ substats: toggle(filter.substats, k as SubstatKey) })}
                aria-label={statName(k)}
              >
                {substatChipLabel(k)}
              </Chip>
            ))}
          </fieldset>
        )}
      </Group>

      <div className="flex flex-col gap-2">
        <div className="flex justify-between px-1 text-12 font-semibold">
          <span className="text-muted">Efficiency at least</span>
          <span>{filter.minEfficiency > 0 ? `${Math.round(filter.minEfficiency * 100)}%` : 'any'}</span>
        </div>
        <Slider
          value={[Math.round(filter.minEfficiency * 100)]}
          onValueChange={([v]) => onChange({ minEfficiency: (v ?? 0) / 100 })}
          min={0}
          max={100}
          step={5}
          thumbLabels={['Lowest efficiency']}
          formatValue={(v) => `${v}%`}
          marks={[0, 25, 50, 75, 100].map((v) => ({ value: v, label: `${v}%` }))}
        />
        <Select
          aria-label="Substats that count for efficiency"
          prefix="Counts:"
          value={filter.counted}
          onValueChange={(v) => onChange({ counted: v })}
          options={EFFICIENCY_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
          size="sm"
          className="mt-1 text-13"
        />
      </div>
      <p className="m-0 px-1 text-12 leading-[1.45] text-muted">
        {fmtInt(all.length)} artifacts in this database. Filters stay while you move between screens.
      </p>
    </SidePanel>
  )
}

function substatChipLabel(k: SubstatKey): string {
  if (k === 'critRate_') return 'CRIT Rate'
  if (k === 'critDMG_') return 'CRIT DMG'
  return statShortName(k)
}

function Group({ label, aside, hint, children }: { label: string; aside?: string; hint?: string; children: (labelId: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between px-1 text-12 font-semibold text-muted">
        <span id={id}>{label}</span>
        {aside && <span>{aside}</span>}
      </div>
      {children(id)}
      {hint && <span className="px-1 text-12 text-muted">{hint}</span>}
    </div>
  )
}

// The whole row toggles (as in the design), so the row itself is the checkbox.
function SetRow({ setKey, count, checked, onToggle }: { setKey: ArtifactSetKey; count: number; checked: boolean; onToggle: () => void }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a styled row checkbox (button with role, like Radix's checkbox)
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className={cn(
        'flex min-h-9 items-center gap-[9px] rounded-chip px-2 py-1.5 text-left text-13 font-semibold text-text transition-colors',
        checked ? 'bg-subtle' : 'hover:bg-subtle',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-[4px] border-2',
          checked ? 'border-jade bg-jade text-on-jade' : 'border-faint',
        )}
      >
        {checked && <IconCheck size={10} strokeWidth={4} />}
      </span>
      <Dot color={setColor(setKey)} />
      <span className="min-w-0 flex-1 leading-[1.3]">{artifactSetName(setKey)}</span>
      <span className="shrink-0 text-12 font-medium text-muted">{fmtInt(count)}</span>
    </button>
  )
}

export function resetFilter(): ArtifactListFilter {
  return { ...defaultArtifactListFilter }
}

