// Small editors of the Optimize settings: constraint adder, set combo adder and
// the main stat picker (popovers).
import { type ArtifactSetKey, artSlotMainKeys } from '@genshin-optimizer/gi/consts'
import type { SetCombo, StatConstraint } from '@osim/core'
import { artifactSetName } from '@osim/inventory'
import { CONSTRAINT_STATS } from '@osim/optimizer'
import { Button, Checkbox, NumberInput, Popover, PopoverContent, PopoverTrigger, Segmented, Select } from '@osim/ui'
import { useState } from 'react'
import { mainStatShort, setColor } from './display'
import type { MainStatSlot } from './form'

const CONSTRAINT_LABEL: Record<string, string> = {
  enerRech_: 'ER',
  critRate_: 'Crit Rate',
  critDMG_: 'Crit DMG',
  atk: 'ATK',
  hp: 'HP',
  def: 'DEF',
  eleMas: 'EM',
  heal_: 'Healing',
}
const FLAT = new Set(['atk', 'hp', 'def', 'eleMas'])

export function constraintStatLabel(stat: string): string {
  const ele = /^([a-z]+)_dmg_$/.exec(stat)?.[1]
  if (ele) return `${ele[0]!.toUpperCase()}${ele.slice(1)} DMG`
  return CONSTRAINT_LABEL[stat] ?? stat
}

/** "ER ≥ 200%", "ATK ≥ 2,000" */
export function constraintLabel(c: StatConstraint): string {
  const v = new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(c.min)
  return `${constraintStatLabel(c.stat)} ≥ ${v}${FLAT.has(c.stat) ? '' : '%'}`
}

const DEFAULT_MIN: Record<string, number> = {
  enerRech_: 200,
  critRate_: 60,
  critDMG_: 120,
  atk: 2000,
  hp: 30000,
  def: 1500,
  eleMas: 200,
  heal_: 20,
}

export function ConstraintAdder({
  existing,
  onAdd,
}: {
  existing: readonly StatConstraint[]
  onAdd: (c: StatConstraint) => void
}) {
  const [open, setOpen] = useState(false)
  const free = CONSTRAINT_STATS.filter((s) => !existing.some((c) => c.stat === s))
  const [stat, setStat] = useState<string>(free[0] ?? 'enerRech_')
  const [min, setMin] = useState<number | null>(DEFAULT_MIN[stat] ?? 50)
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          const s = free[0] ?? 'enerRech_'
          setStat(s)
          setMin(DEFAULT_MIN[s] ?? 50)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="dashed" size="xs" disabled={!free.length}>
          + constraint
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Add a constraint" className="w-[260px]">
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (min === null) return
            onAdd({ stat, min })
            setOpen(false)
          }}
        >
          <span className="text-12 font-semibold text-muted">Lower bound (final stat)</span>
          <Select
            aria-label="Stat"
            size="sm"
            value={stat}
            onValueChange={(s) => {
              setStat(s)
              setMin(DEFAULT_MIN[s] ?? 50)
            }}
            options={free.map((s) => ({ value: s, label: constraintStatLabel(s) }))}
          />
          <div className="flex items-center gap-2">
            <span className="text-13 text-muted">≥</span>
            <NumberInput
              aria-label="Minimum"
              size="sm"
              value={min}
              onValueChange={setMin}
              min={0}
              step={FLAT.has(stat) ? 100 : 5}
            />
            <span className="w-5 text-13 text-muted">{FLAT.has(stat) ? '' : '%'}</span>
          </div>
          {stat === 'enerRech_' && <span className="text-12 text-muted">Energy Recharge includes the base 100%.</span>}
          <Button type="submit" variant="primary" size="sm" disabled={min === null}>
            Add
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

type ComboKind = 'four' | 'twoTwo' | 'two'

export function SetComboAdder({
  sets,
  onAdd,
}: {
  sets: readonly { set: ArtifactSetKey; count: number }[]
  onAdd: (c: SetCombo) => void
}) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ComboKind>('four')
  const [a, setA] = useState<string | undefined>(sets[0]?.set)
  const [b, setB] = useState<string | undefined>(sets[1]?.set)
  const options = sets.map((s) => ({
    value: s.set,
    label: artifactSetName(s.set),
    dot: setColor(s.set),
    hint: `${s.count}`,
  }))
  const valid = !!a && (kind !== 'twoTwo' || (!!b && b !== a))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="dashed" size="sm" className="h-[34px]">
          + set
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Add sets to try" className="w-[300px]">
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid || !a) return
            const A = a as ArtifactSetKey
            onAdd(
              kind === 'four'
                ? { kind, set: A }
                : kind === 'two'
                  ? { kind, set: A }
                  : { kind, a: A, b: b as ArtifactSetKey },
            )
            setOpen(false)
          }}
        >
          <Segmented
            aria-label="Set bonus"
            fullWidth
            size="sm"
            value={kind}
            onValueChange={setKind}
            options={[
              { value: 'four', label: '4-piece' },
              { value: 'twoTwo', label: '2 + 2' },
              { value: 'two', label: '2-piece' },
            ]}
          />
          <Select
            aria-label={kind === 'twoTwo' ? 'First set' : 'Set'}
            size="sm"
            value={a}
            onValueChange={setA}
            options={options}
          />
          {kind === 'twoTwo' && (
            <Select
              aria-label="Second set"
              size="sm"
              value={b}
              onValueChange={setB}
              options={options.filter((o) => o.value !== a)}
            />
          )}
          <span className="text-12 text-muted">
            {kind === 'four'
              ? 'At least 4 pieces of the set; the fifth piece is free.'
              : kind === 'two'
                ? 'At least 2 pieces of the set; the rest is free.'
                : '2 pieces of each set; the fifth piece is free.'}
          </span>
          <Button type="submit" variant="primary" size="sm" disabled={!valid}>
            Add
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

const SLOT_TITLE: Record<MainStatSlot, string> = { sands: 'Sands', goblet: 'Goblet', circlet: 'Circlet' }

/** "ER, ATK%" (or "Any") that opens a checkbox list of the slot's main stats. */
export function MainStatPicker({
  slot,
  value,
  onChange,
}: {
  slot: MainStatSlot
  value: readonly string[]
  onChange: (v: string[]) => void
}) {
  const all = artSlotMainKeys[slot]
  const text = value.length ? value.map(mainStatShort).join(', ') : 'Any'
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${SLOT_TITLE[slot]} main stats: ${text}`}
          className="min-w-0 truncate rounded-chip-sm text-left font-semibold text-text hover:text-jade"
        >
          {text}
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={`${SLOT_TITLE[slot]} main stats`}
        heading={`${SLOT_TITLE[slot]} main stats`}
        className="w-[230px]"
      >
        <div className="flex flex-col gap-2">
          {all.map((k) => (
            <Checkbox
              key={k}
              size="sm"
              checked={value.includes(k)}
              label={mainStatShort(k) === k ? k : mainStatLabelLong(k)}
              onCheckedChange={(on) => onChange(on ? [...value, k] : value.filter((x) => x !== k))}
            />
          ))}
          <div className="flex justify-between pt-1">
            <Button variant="link" size="xs" onClick={() => onChange([])}>
              Any
            </Button>
            <span className="text-12 text-muted">{value.length ? `${value.length} selected` : 'all allowed'}</span>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function mainStatLabelLong(k: string): string {
  const ele = /^([a-z]+)_dmg_$/.exec(k)?.[1]
  if (ele) return `${ele[0]!.toUpperCase()}${ele.slice(1)} DMG`
  return (
    (
      {
        hp_: 'HP%',
        atk_: 'ATK%',
        def_: 'DEF%',
        eleMas: 'Elemental Mastery',
        enerRech_: 'Energy Recharge',
        critRate_: 'Crit Rate',
        critDMG_: 'Crit DMG',
        heal_: 'Healing Bonus',
      } as Record<string, string>
    )[k] ?? k
  )
}
