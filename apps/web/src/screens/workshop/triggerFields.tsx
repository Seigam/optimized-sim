// Trigger and team-condition controls shared by the Workshop buff, beta artifact set and beta weapon screens: the
// trigger row ("When … uses skill") with extra events and the move filter, the optional "refresh the duration on"
// trigger, and the team condition ("only when the team has at least n Liyue members"). Engine extension ≥ 0.5.0 for
// everything but the plain trigger, ≥ 0.6.0 for several moves in one move filter (engine/OSIM.md §5.2).
import {
  EFFECT_EXTRAS_MIN_OSIM,
  type Region,
  type TeamRequirement,
  type TriggerEvent,
  type TriggerMove,
} from '@osim/core'
import { Button, Chip, IconButton, IconClose, NumberInput, Select, type SelectOption } from '@osim/ui'
import {
  MOVES,
  moveFilter,
  moveList,
  REACTIONS,
  REGIONS,
  regionLabel,
  TRIGGER_EVENTS,
  type ValidationResult,
} from '@osim/workshop'
import { issueAt } from './shared'

/** "When <who> <event>" wording of each trigger event. */
export const EVENT_LABEL: Record<TriggerEvent, string> = {
  burst: 'uses burst',
  skill: 'uses skill',
  normal: 'uses a normal attack',
  charged: 'uses a charged attack',
  plunge: 'plunges',
  reaction: 'triggers a reaction',
  swap: 'swaps in',
  damage: 'deals damage',
}

/** Short event names for the "Also triggers on" chips. */
const EVENT_CHIP: Record<TriggerEvent, string> = {
  burst: 'Burst',
  skill: 'Skill',
  normal: 'Normal attack',
  charged: 'Charged attack',
  plunge: 'Plunge',
  reaction: 'Reaction',
  swap: 'Swap in',
  damage: 'Damage',
}

export const REGION_OPTIONS: SelectOption[] = REGIONS.map((r) => ({ value: r, label: regionLabel(r) }))

/** "a Pyro", "an Electro", "an Inazuma": the indefinite article for a label. */
export const withArticle = (word: string): string => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`)

/** "Who triggers it" options for the regions: `r:<region>` values ("a Liyue character in the team"). */
export const REGION_BY_OPTIONS: SelectOption[] = REGIONS.map((r) => ({
  value: `r:${r}`,
  label: `${withArticle(regionLabel(r))} character in the team`,
}))

/** Short move names for the "Only hits of" chips. */
const MOVE_CHIP: Record<TriggerMove, string> = {
  normal: 'Normal Attack',
  charged: 'Charged Attack',
  plunging: 'Plunging Attack',
  skill: 'Elemental Skill',
  burst: 'Elemental Burst',
}

/** What every trigger has (BuffTrigger, SetBonusTrigger); `by` differs. */
interface TriggerLike {
  event: TriggerEvent
  by: unknown
  reaction?: string
  alsoOn?: TriggerEvent[]
  move?: TriggerMove | TriggerMove[]
}

const hitEvent = (e: TriggerEvent) => e === 'damage' || e === 'reaction'

/**
 * A trigger kept consistent after an edit: extra events without the main event or repeats, a reaction filter only while
 * some event is a reaction (default "any"), a move filter only while every event is damage / reaction (one move as a
 * plain string, several as a list in game order: moveFilter).
 */
export function tidyTrigger<T extends TriggerLike>(t: T): T {
  const { reaction, alsoOn, move, ...rest } = t
  const also = (alsoOn ?? []).filter((e, i, all) => e !== t.event && all.indexOf(e) === i)
  const events = [t.event, ...also]
  const m = moveFilter(moveList(move))
  return {
    ...rest,
    ...(events.includes('reaction') ? { reaction: reaction ?? 'any' } : {}),
    ...(also.length ? { alsoOn: also } : {}),
    ...(m !== undefined && events.every(hitEvent) ? { move: m } : {}),
  } as T
}

/** The first issue at `path` that is not under one of `except` (those are shown next to their own control). */
function issueOutside(v: ValidationResult, path: string, except: string[]): string | undefined {
  return v.issues.find(
    (i) =>
      (i.path === path || i.path.startsWith(`${path}.`)) &&
      !except.some((x) => i.path === `${path}.${x}` || i.path.startsWith(`${path}.${x}.`)),
  )?.message
}

/**
 * One trigger: "When [who] [event] [reaction]", "Also triggers on" chips for the other events, and "Only hits of" (a move)
 * when every event is damage / reaction. Errors from `path` (validation) are shown at the control they belong to.
 */
export function TriggerFields<T extends TriggerLike>({
  label,
  trigger,
  path,
  validation: v,
  byOptions,
  byValue,
  parseBy,
  onChange,
}: {
  /** names the controls for screen readers, e.g. "Trigger", "Refresh" */
  label: string
  trigger: T
  path: string
  validation: ValidationResult
  byOptions: SelectOption[]
  byValue: (by: T['by']) => string
  parseBy: (value: string) => T['by']
  onChange: (t: T) => void
}) {
  const set = (t: T) => onChange(tidyTrigger(t))
  const also = trigger.alsoOn ?? []
  const moves = moveList(trigger.move)
  const events = [trigger.event, ...also]
  const current = byValue(trigger.by)
  const options = byOptions.some((o) => o.value === current)
    ? byOptions
    : [{ value: current, label: current.slice(2) }, ...byOptions]
  const main = issueOutside(v, path, ['alsoOn', 'move'])
  const alsoError = issueAt(v, `${path}.alsoOn`)
  const moveError = issueAt(v, `${path}.move`)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-14 font-semibold">
        <span>When</span>
        <Select
          aria-label={`${label}: who`}
          className="w-auto min-w-[200px] flex-1"
          invalid={!!issueAt(v, `${path}.by`)}
          value={current}
          onValueChange={(s) => set({ ...trigger, by: parseBy(s) })}
          options={options}
        />
        <Select
          aria-label={`${label}: event`}
          className="w-auto min-w-[170px] flex-1"
          value={trigger.event}
          onValueChange={(event) => set({ ...trigger, event: event as TriggerEvent })}
          options={TRIGGER_EVENTS.map((e) => ({ value: e, label: EVENT_LABEL[e] }))}
        />
        {events.includes('reaction') && (
          <Select
            aria-label={`${label}: reaction`}
            className="w-[170px]"
            invalid={!!issueAt(v, `${path}.reaction`)}
            value={trigger.reaction ?? 'any'}
            onValueChange={(reaction) => set({ ...trigger, reaction })}
            options={REACTIONS.map((r) => ({ value: r, label: r === 'any' ? 'any reaction' : r }))}
          />
        )}
      </div>
      {main && <span className="text-12 text-danger">{main}</span>}
      <fieldset
        aria-label={`${label}: also triggers on`}
        className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
      >
        <span className="mr-1 text-12 font-semibold text-muted">Also triggers on</span>
        {TRIGGER_EVENTS.filter((e) => e !== trigger.event).map((e) => (
          <Chip
            key={e}
            size="sm"
            selected={also.includes(e)}
            onClick={() => set({ ...trigger, alsoOn: also.includes(e) ? also.filter((x) => x !== e) : [...also, e] })}
          >
            {EVENT_CHIP[e]}
          </Chip>
        ))}
      </fieldset>
      {alsoError && <span className="text-12 text-danger">{alsoError}</span>}
      {events.every(hitEvent) && (
        <fieldset
          aria-label={`${label}: only hits of`}
          className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
        >
          <span className="mr-1 text-12 font-semibold text-muted">Only hits of</span>
          <Chip
            size="sm"
            selected={moves.length === 0}
            onClick={() => {
              const { move: _m, ...rest } = trigger
              set(rest as T)
            }}
          >
            Any move
          </Chip>
          {MOVES.map((m) => (
            <Chip
              key={m}
              size="sm"
              selected={moves.includes(m)}
              onClick={() => {
                const next = moves.includes(m) ? moves.filter((x) => x !== m) : [...moves, m]
                const filter = moveFilter(next)
                const { move: _m, ...rest } = trigger
                set(filter === undefined ? (rest as T) : { ...trigger, move: filter })
              }}
            >
              {MOVE_CHIP[m]}
            </Chip>
          ))}
          {moves.length > 1 && (
            <span className="text-12 text-muted">any of them · engine {EFFECT_EXTRAS_MIN_OSIM}+</span>
          )}
        </fieldset>
      )}
      {moveError && <span className="text-12 text-danger">{moveError}</span>}
    </div>
  )
}

/**
 * The optional refresh trigger of a triggered timing: "+ refresh duration on another event", or the trigger with a remove
 * button. While the effect is active, the event restarts its duration (never shortens it; no new stack, cooldown ignored).
 */
export function RefreshOnEditor<T extends TriggerLike>({
  label,
  refreshOn,
  defaultTrigger,
  path,
  validation: v,
  byOptions,
  byValue,
  parseBy,
  onChange,
}: {
  label: string
  refreshOn: T | undefined
  /** what "+ refresh duration" starts with */
  defaultTrigger: () => T
  path: string
  validation: ValidationResult
  byOptions: SelectOption[]
  byValue: (by: T['by']) => string
  parseBy: (value: string) => T['by']
  onChange: (t: T | undefined) => void
}) {
  if (!refreshOn)
    return (
      <Button variant="dashed" size="sm" className="self-start" onClick={() => onChange(tidyTrigger(defaultTrigger()))}>
        + refresh duration on another event
      </Button>
    )
  return (
    <section
      aria-label={`${label}: refresh duration`}
      className="flex flex-col gap-2 rounded-chip border border-line p-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-12 leading-[1.45] text-muted">
          <span className="font-semibold text-text-2">Refresh the duration</span> · while active, this event restarts
          the duration (no new stack, cooldown ignored); while inactive it does nothing.
        </span>
        <IconButton
          label={`Remove ${label.toLowerCase()} refresh trigger`}
          icon={<IconClose size={14} />}
          onClick={() => onChange(undefined)}
        />
      </div>
      <TriggerFields
        label={`${label} refresh`}
        trigger={refreshOn}
        path={path}
        validation={v}
        byOptions={byOptions}
        byValue={byValue}
        parseBy={parseBy}
        onChange={onChange}
      />
    </section>
  )
}

/**
 * The optional team condition: "Only when the team has at least [n] [region] members" with a remove button, or
 * "+ team condition". `owner` names who counts too ("wearer", "wielder", "buff's owner").
 */
export function TeamConditionEditor({
  value,
  path,
  validation: v,
  owner,
  onChange,
}: {
  value: TeamRequirement | undefined
  path: string
  validation: ValidationResult
  owner: string
  onChange: (r: TeamRequirement | undefined) => void
}) {
  const error = issueAt(v, path)
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 text-12 font-semibold text-muted">Team condition</legend>
      {value ? (
        <div className="flex flex-wrap items-center gap-2 text-13 font-semibold">
          <span>Only when the team has at least</span>
          <NumberInput
            aria-label="Members needed"
            size="sm"
            className="w-[64px]"
            align="left"
            value={value.atLeast}
            min={1}
            max={4}
            step={1}
            invalid={!!issueAt(v, `${path}.atLeast`)}
            onValueChange={(n) => onChange({ ...value, atLeast: Math.round(n ?? 1) })}
          />
          <Select
            aria-label="Region counted"
            size="sm"
            block={false}
            className="w-[150px]"
            invalid={!!issueAt(v, `${path}.region`)}
            value={value.region}
            onValueChange={(r) => onChange({ ...value, region: r as Region })}
            options={REGION_OPTIONS}
          />
          <span>{value.atLeast === 1 ? 'member' : 'members'}</span>
          <IconButton
            label="Remove team condition"
            icon={<IconClose size={14} />}
            onClick={() => onChange(undefined)}
          />
        </div>
      ) : (
        <Button
          variant="dashed"
          size="sm"
          className="self-start"
          onClick={() => onChange({ region: 'liyue', atLeast: 2 })}
        >
          + team condition
        </Button>
      )}
      {error ? (
        <span className="text-12 text-danger">{error}</span>
      ) : (
        <span className="text-12 leading-[1.45] text-muted">
          {value
            ? `Counts every ${regionLabel(value.region)} member, the ${owner} included; with fewer the effect does nothing all run. A party "Contract" level = Liyue members.`
            : 'E.g. "when the party\'s Contract level is at least 2": the effect works only when the team has enough members of one region.'}
        </span>
      )}
    </fieldset>
  )
}
