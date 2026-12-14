// Workshop › Artifact set (beta): a set the game / engine does not have yet. Rarity, the GO set it may stand in for,
// the 2-piece and 4-piece bonuses as effect groups relative to the wearer (Workshop-buff-like: effects, permanent or
// triggered), engine support, the exact lines one wearer gets, and the teams whose members wear it (set overrides).
// GroupEditor / AppliesTo / TimingEditor are shared with the beta weapon screen (passive groups, "wielder").
import type { ArtifactSetKey, ElementKey } from '@genshin-optimizer/gi/consts'
import { EFFECT_EXTRAS_MIN_OSIM, engineMissingArtifactSets, TEAM_CONDITIONS_MIN_OSIM } from '@osim/config-gen'
import {
  type CustomArtifactSet,
  type MemberKey,
  osimVersionAtLeast,
  type Region,
  type SetBonusEffect,
  type SetBonusTrigger,
} from '@osim/core'
import { artifactSetName, type CharacterKey, characterName, isTravelerKey } from '@osim/inventory'
import {
  ArtifactIcon,
  Badge,
  Button,
  Checkbox,
  Dot,
  elementColor,
  Field,
  IconButton,
  IconClose,
  NumberInput,
  Page,
  Radio,
  RadioGroup,
  Segmented,
  Select,
  type SelectOption,
  Textarea,
} from '@osim/ui'
import {
  appliesToLabel,
  ELEMENTS,
  elementLabel,
  engineSupport,
  expandSetBonus,
  membersUsingSet,
  osimBuffLine,
  regionLabel,
  type SetPieces,
  setWearer,
  type ValidationResult,
  workshopCustomContent,
} from '@osim/workshop'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useId, useMemo, useState } from 'react'
import { useCharacters, useEngineOsim } from '../../data'
import {
  ConfigLines,
  IssuesNotice,
  issueAt,
  NoteCard,
  SupportRow,
  useWorkshopEditor,
  WorkshopColumns,
  type WorkshopEditor,
  WorkshopEditorFallback,
  WorkshopHeader,
  WsCard,
} from './shared'
import {
  REGION_BY_OPTIONS,
  REGION_OPTIONS,
  RefreshOnEditor,
  TeamConditionEditor,
  TriggerFields,
  withArticle,
} from './triggerFields'
import { ChoiceChip, charRef, EffectRow, useCharacterOptions } from './WorkshopBuffScreen'

type Ed = WorkshopEditor<'artifactSet'>
type Timing = SetBonusEffect['timing']
type Triggered = Extract<Timing, { kind: 'triggered' }>
type TriggerBy = Triggered['trigger']['by']

export function WorkshopArtifactSetScreen() {
  const ed = useWorkshopEditor('artifactSet')
  if (ed.state !== 'ready') return <WorkshopEditorFallback kind="artifactSet" state={ed.state} />
  return <ArtifactSetEditor ed={ed} />
}

const SCOPE_LABEL = { character: 'Character', team: 'Team', enemy: 'Enemy debuff' } as const

const NEW_GROUP: SetBonusEffect = {
  text: '',
  scope: 'character',
  appliesTo: 'wearer',
  effects: [{ stat: 'atk_', value: 10 }],
  timing: { kind: 'permanent' },
}

const DEFAULT_TRIGGERED: Triggered = {
  kind: 'triggered',
  trigger: { event: 'skill', by: 'wearer' },
  durationS: 10,
  cooldownS: 0,
  maxStacks: 1,
  refresh: 'reset',
}

const safeSetName = (k: string) => {
  try {
    return artifactSetName(k as ArtifactSetKey)
  } catch {
    return k
  }
}

function ArtifactSetEditor({ ed }: { ed: Ed }) {
  const d = ed.draft
  const v = ed.validation
  const used = ed.usedByTeams
  const status =
    d.status === 'off'
      ? 'off'
      : used.length
        ? `${d.status === 'active' ? 'active' : 'used'} in ${used.length} ${used.length === 1 ? 'team' : 'teams'}`
        : d.status
  const setGroups = (part: SetPieces, groups: SetBonusEffect[]) =>
    ed.update((x) => ({ ...x, bonuses: part === 2 ? { ...x.bonuses, 2: groups } : { ...x.bonuses, 4: groups } }))

  return (
    <Page gap={16}>
      <WorkshopHeader
        ed={ed}
        context={`Artifact set · ${d.rarity}★ · ${status}`}
        badges={d.goSetKey ? <Badge tone="neutral">stands in for {safeSetName(d.goSetKey)}</Badge> : undefined}
      />
      <IssuesNotice issues={v.issues} />
      <WorkshopColumns
        asideBasis={300}
        main={
          <>
            <SetCard ed={ed} />
            <BonusCard ed={ed} part={2} onChange={(g) => setGroups(2, g)} />
            <BonusCard ed={ed} part={4} onChange={(g) => setGroups(4, g)} />
          </>
        }
        aside={
          <>
            <EngineCard ed={ed} />
            <UsedByCard ed={ed} />
            <NoteCard value={d.notes} onChange={(notes) => ed.update((x) => ({ ...x, notes }))} />
          </>
        }
      />
    </Page>
  )
}

// ---------------------------------------------------------------------------
// set card: rarity, stands in for
// ---------------------------------------------------------------------------

function SetCard({ ed }: { ed: Ed }) {
  const d = ed.draft
  const missing = useMemo(() => engineMissingArtifactSets(), [])
  const options: SelectOption[] = useMemo(() => {
    const keys: string[] = [...missing]
    if (d.goSetKey && !keys.includes(d.goSetKey)) keys.push(d.goSetKey)
    return [
      { value: 'none', label: 'None' },
      ...keys.map((k) => ({
        value: k,
        textValue: safeSetName(k),
        label: (
          <span className="inline-flex min-w-0 items-center gap-2">
            <ArtifactIcon setKey={k} slotKey="flower" size={20} className="rounded-[5px]" />
            <span className="truncate">{safeSetName(k)}</span>
          </span>
        ),
        hint: missing.includes(k as ArtifactSetKey) ? undefined : 'in the engine now',
      })),
    ]
  }, [missing, d.goSetKey])
  return (
    <WsCard title="Set">
      <div className="flex flex-wrap items-start gap-4">
        <Field label="Rarity" className="w-[160px]">
          <Segmented
            aria-label="Rarity"
            fullWidth
            value={String(d.rarity) as '4' | '5'}
            onValueChange={(r) => ed.update((x) => ({ ...x, rarity: r === '4' ? 4 : 5 }))}
            options={[
              { value: '4', label: '4★' },
              { value: '5', label: '5★' },
            ]}
          />
        </Field>
        <Field
          label="Stands in for GO set"
          className="min-w-[240px] flex-1"
          error={issueAt(ed.validation, 'goSetKey')}
          hint={
            missing.length === 0
              ? 'Every GO set is in the engine.'
              : 'Used automatically, while this set is active, for members whose real pieces have 2 or 4 of that set (the engine does not have it).'
          }
        >
          <Select
            value={d.goSetKey ?? 'none'}
            onValueChange={(k) =>
              ed.update((x) => {
                const { goSetKey: _g, ...rest } = x
                return k === 'none' ? rest : { ...rest, goSetKey: k }
              })
            }
            options={options}
          />
        </Field>
      </div>
    </WsCard>
  )
}

// ---------------------------------------------------------------------------
// 2-piece / 4-piece bonus
// ---------------------------------------------------------------------------

function BonusCard({ ed, part, onChange }: { ed: Ed; part: SetPieces; onChange: (groups: SetBonusEffect[]) => void }) {
  const groups = ed.draft.bonuses[part]
  const charOptions = useCharacterOptions(ed.allItems, false)
  const cardError = part === 2 ? ed.validation.issues.find((i) => i.path === 'bonuses')?.message : undefined
  return (
    <WsCard
      title={`${part}-piece bonus`}
      meta={part === 4 ? '4-piece adds to the 2-piece' : 'also part of the 4-piece'}
      gap={10}
    >
      {groups.length === 0 && (
        <span className="text-13 text-muted">
          {part === 4
            ? 'No 4-piece bonus yet: wearing 4 pieces gives the 2-piece bonus only.'
            : 'No 2-piece bonus yet.'}
        </span>
      )}
      {groups.map((g, i) => {
        const change = (n: SetBonusEffect) => onChange(groups.map((x, j) => (j === i ? n : x)))
        return (
          <GroupEditor
            key={i}
            validation={ed.validation}
            path={`bonuses.${part}.${i}`}
            part={`${part}-piece`}
            index={i}
            group={g}
            count={groups.length}
            charOptions={charOptions}
            effects={
              <SetBonusEffects
                group={g}
                path={`bonuses.${part}.${i}`}
                validation={ed.validation}
                onChange={(effects) => change({ ...g, effects })}
              />
            }
            onChange={change}
            onRemove={() => onChange(groups.filter((_, j) => j !== i))}
          />
        )
      })}
      {cardError && <span className="text-12 text-danger">{cardError}</span>}
      <Button variant="dashed" size="sm" className="self-start" onClick={() => onChange([...groups, NEW_GROUP])}>
        + add effect group
      </Button>
    </WsCard>
  )
}

/** The effects of one set bonus group: stat rows, "game text only" note, "+ add effect". */
function SetBonusEffects({
  group,
  path,
  validation: v,
  onChange,
}: {
  group: SetBonusEffect
  path: string
  validation: ValidationResult
  onChange: (effects: SetBonusEffect['effects']) => void
}) {
  return (
    <>
      {group.effects.map((e, j) => (
        <EffectRow
          key={j}
          effect={e}
          enemyOnly={group.scope === 'enemy'}
          timing={group.timing}
          error={issueAt(v, `${path}.effects.${j}`)}
          onChange={(n) => onChange(group.effects.map((x, k) => (k === j ? n : x)))}
          onRemove={() => onChange(group.effects.filter((_, k) => k !== j))}
        />
      ))}
      {group.effects.length === 0 && <span className="text-12 text-muted">Game text only: not simulated.</span>}
      <Button
        variant="dashed"
        size="sm"
        className="self-start"
        onClick={() =>
          onChange([
            ...group.effects,
            group.scope === 'enemy' ? { stat: 'def_shred_', value: 10 } : { stat: 'atk_', value: 10 },
          ])
        }
      >
        + add effect
      </Button>
    </>
  )
}

/** Who holds the item, in labels: "wearer" (artifact sets) or "wielder" (weapons). The stored value is always 'wearer'. */
export type Holder = 'wearer' | 'wielder'
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** What every effect group has (set bonus parts, weapon passive parts); only the effects differ. */
export type EffectGroupBase = Omit<SetBonusEffect, 'effects'>

/**
 * One effect group relative to the holder (also used by the beta weapon screen): game text, scope, who gets it, the
 * effects (rendered by the caller: `effects`) and the timing. `part` names the group for screen readers ("2-piece",
 * "passive"); `path` is the group's validation path ("bonuses.2.0", "passive.1").
 */
export function GroupEditor<G extends EffectGroupBase>({
  validation: v,
  path,
  part,
  index,
  group,
  count,
  charOptions,
  holder = 'wearer',
  effects,
  onChange,
  onRemove,
}: {
  validation: ValidationResult
  path: string
  part: string
  index: number
  group: G
  count: number
  charOptions: SelectOption[]
  holder?: Holder | undefined
  /** the effects list (rows and "+ add effect") inside the "Effects" fieldset */
  effects: ReactNode
  onChange: (g: G) => void
  onRemove: () => void
}) {
  const textId = useId()
  const title = count > 1 ? `Effect group ${index + 1}` : 'Effect group'
  const set = (patch: Partial<EffectGroupBase>) => onChange({ ...group, ...patch })
  return (
    <section
      aria-label={`${part} ${title.toLowerCase()}`}
      className="flex flex-col gap-2.5 rounded-tile-sm border border-line p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-13 font-extrabold">{title}</span>
        <IconButton label={`Remove ${part} ${title.toLowerCase()}`} icon={<IconClose size={14} />} onClick={onRemove} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={textId} className="text-12 font-semibold text-muted">
          Game text <span className="font-normal">· shown, not simulated</span>
        </label>
        <Textarea
          id={textId}
          rows={2}
          value={group.text}
          placeholder="e.g. After the equipping character uses an Elemental Skill, …"
          onChange={(e) => set({ text: e.target.value })}
          className="text-13"
          invalid={!!issueAt(v, `${path}.text`)}
        />
        {issueAt(v, `${path}.text`) && <span className="text-12 text-danger">{issueAt(v, `${path}.text`)}</span>}
      </div>
      <Segmented
        aria-label={`${part} ${title.toLowerCase()} scope`}
        size="sm"
        value={group.scope}
        onValueChange={(scope) => set({ scope })}
        options={(['character', 'team', 'enemy'] as const).map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
        className="self-start"
      />
      {group.scope === 'enemy' ? (
        <span className="text-12 text-muted">
          Enemy debuffs reach every enemy; only enemy DEF / RES effects are allowed.
        </span>
      ) : (
        <>
          <AppliesTo
            group={group}
            charOptions={charOptions}
            holder={holder}
            onChange={(appliesTo) => set({ appliesTo })}
            error={issueAt(v, `${path}.appliesTo`)}
          />
          {(group.appliesTo !== 'all' || group.widenIfWearerFrom !== undefined) && (
            <WidenEditor
              value={group.widenIfWearerFrom}
              holder={holder}
              error={issueAt(v, `${path}.widenIfWearerFrom`)}
              onChange={(r) => {
                if (r) return set({ widenIfWearerFrom: r })
                const { widenIfWearerFrom: _w, ...rest } = group
                onChange(rest as G)
              }}
            />
          )}
        </>
      )}
      {group.scope === 'enemy' && issueAt(v, `${path}.widenIfWearerFrom`) && (
        <span className="text-12 text-danger">{issueAt(v, `${path}.widenIfWearerFrom`)}</span>
      )}
      <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1 p-0 text-12 font-semibold text-muted">Effects</legend>
        {effects}
      </fieldset>
      <TimingEditor
        label={`${part} ${title.toLowerCase()}`}
        timing={group.timing}
        path={`${path}.timing`}
        validation={v}
        charOptions={charOptions}
        holder={holder}
        onChange={(timing) => set({ timing })}
      />
      <TeamConditionEditor
        value={group.requires}
        path={`${path}.requires`}
        validation={v}
        owner={holder}
        onChange={(requires) => {
          if (requires) return set({ requires })
          const { requires: _r, ...rest } = group
          onChange(rest as G)
        }}
      />
      <div className="flex flex-col gap-1">
        <Checkbox
          size="sm"
          checked={group.noStack === true}
          onCheckedChange={(on) => {
            if (on) return set({ noStack: true })
            const { noStack: _n, ...rest } = group
            onChange(rest as G)
          }}
          label={`Does not stack with the same ${holder === 'wielder' ? 'weapon' : 'set'} on another member`}
        />
        {issueAt(v, `${path}.noStack`) ? (
          <span className="text-12 text-danger">{issueAt(v, `${path}.noStack`)}</span>
        ) : (
          <span className="pl-[26px] text-12 leading-[1.45] text-muted">
            {holder === 'wielder'
              ? 'When several members wield it, this effect counts once per character (the most recent one wins).'
              : 'When several members wear it, this effect counts once per character (the most recent one wins): "bonuses of sets with the same name do not stack".'}
          </span>
        )}
      </div>
    </section>
  )
}

/**
 * "Whole team if the wearer is from [region]": when the holder is from that region, the group applies to the whole team
 * (e.g. "if the wielder is from Liyue, nearby party members also receive the bonus"). Resolved per holder in the app.
 */
function WidenEditor({
  value,
  holder,
  error,
  onChange,
}: {
  value: Region | undefined
  holder: Holder
  error: string | undefined
  onChange: (r: Region | undefined) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox
          size="sm"
          checked={value !== undefined}
          onCheckedChange={(on) => onChange(on ? (value ?? 'liyue') : undefined)}
          label={`Whole team if the ${holder} is from`}
        />
        <Select
          aria-label={`Region of the ${holder} that widens it to the whole team`}
          size="sm"
          block={false}
          className="w-[150px]"
          disabled={value === undefined}
          invalid={!!error}
          value={value ?? 'liyue'}
          onValueChange={(r) => onChange(r as Region)}
          options={REGION_OPTIONS}
        />
      </div>
      {error ? (
        <span className="text-12 text-danger">{error}</span>
      ) : (
        <span className="pl-[26px] text-12 leading-[1.45] text-muted">
          {value
            ? `When the ${holder} is a ${regionLabel(value)} character, every party member gets this effect (the ${holder} included); otherwise it applies as chosen above.`
            : 'E.g. "if the equipping character is from Liyue, nearby party members also receive the bonus".'}
        </span>
      )}
    </div>
  )
}

/**
 * "Applies to" chips of an effect group: the holder, whole team, an element, the members of a region, the on-field
 * character, one character.
 */
export function AppliesTo({
  group,
  charOptions,
  holder = 'wearer',
  onChange,
  error,
}: {
  group: Pick<SetBonusEffect, 'appliesTo'>
  charOptions: SelectOption[]
  holder?: Holder | undefined
  onChange: (a: SetBonusEffect['appliesTo']) => void
  error: string | undefined
}) {
  const a = group.appliesTo
  const mode =
    a === 'wearer'
      ? 'wearer'
      : a === 'all'
        ? 'all'
        : a === 'active'
          ? 'active'
          : 'element' in a
            ? 'element'
            : 'region' in a
              ? 'region'
              : 'character'
  const element = mode === 'element' ? (a as { element: ElementKey }).element : undefined
  const region = mode === 'region' ? (a as { region: Region }).region : undefined
  const character = mode === 'character' ? (a as { character: string }).character : undefined
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 text-12 font-semibold text-muted">Applies to</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        <ChoiceChip checked={mode === 'wearer'} onSelect={() => onChange('wearer')}>
          {capitalize(holder)}
        </ChoiceChip>
        <ChoiceChip checked={mode === 'all'} onSelect={() => onChange('all')}>
          Whole team
        </ChoiceChip>
        <ChoiceChip checked={mode === 'element'} onSelect={() => onChange({ element: element ?? 'electro' })}>
          {element && <Dot color={elementColor(element)} />}
          {element ? appliesToLabel({ element }) : 'Electro members only'}
        </ChoiceChip>
        <ChoiceChip checked={mode === 'region'} onSelect={() => onChange({ region: region ?? 'liyue' })}>
          {region ? appliesToLabel({ region }) : 'Members of a region'}
        </ChoiceChip>
        <ChoiceChip checked={mode === 'active'} onSelect={() => onChange('active')}>
          On-field character
        </ChoiceChip>
        <ChoiceChip
          checked={mode === 'character'}
          onSelect={() => onChange({ character: charRef(character ?? charOptions[0]?.value ?? 'Keqing') })}
        >
          {character ? (charOptions.find((o) => o.value === character)?.label ?? character) : 'Specific character…'}
        </ChoiceChip>
      </div>
      {element && (
        <Select
          aria-label="Element"
          size="sm"
          block={false}
          className="w-[200px]"
          value={element}
          onValueChange={(e) => onChange({ element: e as ElementKey })}
          options={ELEMENTS.map((e) => ({ value: e, label: elementLabel(e), dot: elementColor(e) }))}
        />
      )}
      {region && (
        <Select
          aria-label="Region"
          size="sm"
          block={false}
          className="w-[200px]"
          value={region}
          onValueChange={(r) => onChange({ region: r as Region })}
          options={REGION_OPTIONS}
        />
      )}
      {character !== undefined && (
        <Select
          aria-label="Character"
          size="sm"
          block={false}
          className="w-[260px]"
          value={character}
          onValueChange={(c) => onChange({ character: charRef(c) })}
          options={
            charOptions.some((o) => o.value === character)
              ? charOptions
              : [{ value: character, label: character }, ...charOptions]
          }
        />
      )}
      {error && <span className="text-12 text-danger">{error}</span>}
    </fieldset>
  )
}

/**
 * Permanent / triggered timing of an effect group: the trigger (by the holder, anyone, an element, a region or a
 * character; extra events, move filter), duration, cooldown, stacks, refresh, and the optional refresh trigger.
 */
export function TimingEditor({
  label,
  timing: t,
  path,
  validation: v,
  charOptions,
  holder = 'wearer',
  onChange,
}: {
  label: string
  timing: Timing
  path: string
  validation: ValidationResult
  charOptions: SelectOption[]
  holder?: Holder | undefined
  onChange: (t: Timing) => void
}) {
  const byValue = (by: TriggerBy) =>
    by === 'any' || by === 'wearer'
      ? by
      : 'element' in by
        ? `e:${by.element}`
        : 'region' in by
          ? `r:${by.region}`
          : `c:${by.character}`
  const byOptions: SelectOption[] = [
    { value: 'wearer', label: `the ${holder}` },
    { value: 'any', label: 'any character in the team' },
    ...ELEMENTS.map((e) => ({
      value: `e:${e}`,
      label: `${withArticle(elementLabel(e))} character in the team`,
      dot: elementColor(e),
    })),
    ...REGION_BY_OPTIONS,
    ...charOptions.map((o) => ({ ...o, value: `c:${o.value}` })),
  ]
  const parseBy = (s: string): TriggerBy =>
    s === 'any' || s === 'wearer'
      ? s
      : s.startsWith('e:')
        ? { element: s.slice(2) as ElementKey }
        : s.startsWith('r:')
          ? { region: s.slice(2) as Region }
          : { character: charRef(s.slice(2)) }
  const byProps = { byOptions, byValue, parseBy, validation: v }
  return (
    <div className="flex flex-col gap-2.5">
      <RadioGroup
        aria-label={`${label} timing`}
        orientation="horizontal"
        value={t.kind}
        onValueChange={(k) => onChange(k === 'permanent' ? { kind: 'permanent' } : DEFAULT_TRIGGERED)}
        className="gap-x-4"
      >
        <Radio value="permanent" label="Always (permanent)" />
        <Radio value="triggered" label="Triggered by an event" />
      </RadioGroup>
      {t.kind === 'triggered' && (
        <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <fieldset className="col-span-full m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 p-0 text-12 font-semibold text-muted">Trigger</legend>
            <TriggerFields
              label="Trigger"
              trigger={t.trigger}
              path={`${path}.trigger`}
              {...byProps}
              onChange={(trigger) => onChange({ ...t, trigger })}
            />
          </fieldset>
          <Field label="Duration" error={issueAt(v, `${path}.durationS`)}>
            <NumberInput
              value={t.durationS}
              min={0}
              max={600}
              step={0.5}
              align="left"
              format={(n) => `${fmtS(n)} s`}
              onValueChange={(n) => onChange({ ...t, durationS: n ?? 0 })}
            />
          </Field>
          <Field label="Cooldown" error={issueAt(v, `${path}.cooldownS`)}>
            <NumberInput
              value={t.cooldownS}
              min={0}
              max={600}
              step={0.5}
              align="left"
              format={(n) => `${fmtS(n)} s`}
              onValueChange={(n) => onChange({ ...t, cooldownS: n ?? 0 })}
            />
          </Field>
          <Field label="Max stacks" error={issueAt(v, `${path}.maxStacks`)}>
            <NumberInput
              value={t.maxStacks}
              min={1}
              max={100}
              align="left"
              onValueChange={(n) => onChange({ ...t, maxStacks: Math.round(n ?? 1) })}
            />
          </Field>
          <Field label="When it triggers again">
            <Select
              value={t.refresh}
              onValueChange={(refresh) => onChange({ ...t, refresh: refresh as Triggered['refresh'] })}
              options={[
                { value: 'reset', label: 'Restart duration' },
                { value: 'extend', label: 'Add duration' },
                { value: 'ignore', label: 'Keep expiry' },
              ]}
            />
          </Field>
          <div className="col-span-full flex flex-col">
            <RefreshOnEditor
              label={label}
              refreshOn={t.refreshOn}
              defaultTrigger={(): SetBonusTrigger => ({ event: 'damage', by: t.trigger.by })}
              path={`${path}.refreshOn`}
              {...byProps}
              onChange={(refreshOn) => {
                if (refreshOn) return onChange({ ...t, refreshOn })
                const { refreshOn: _r, ...rest } = t
                onChange(rest)
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

const fmtS = (n: number) => new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(n)

// ---------------------------------------------------------------------------
// aside: engine equivalent, used by
// ---------------------------------------------------------------------------

function EngineCard({ ed }: { ed: Ed }) {
  const d = ed.draft
  const engineOsim = useEngineOsim()
  const teamOk = engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, TEAM_CONDITIONS_MIN_OSIM)
  const support = engineSupport(d, {
    engineHasOsim: engineOsim === undefined ? undefined : engineOsim !== null,
    engineHasTeamConditions: teamOk,
    engineHasEffectExtras:
      engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, EFFECT_EXTRAS_MIN_OSIM),
  })
  const owned = useCharacters()
  const keys = useMemo(
    (): CharacterKey[] =>
      owned
        .map((c) => c.key as CharacterKey)
        .filter((k) => !isTravelerKey(k))
        .sort((a, b) => characterName(a).localeCompare(characterName(b))),
    [owned],
  )
  const [picked, setPicked] = useState<CharacterKey | undefined>(undefined)
  const wearer: CharacterKey =
    picked && keys.includes(picked) ? picked : keys.includes('Keqing') ? 'Keqing' : (keys[0] ?? 'Keqing')
  const [pieces, setPieces] = useState<SetPieces>(4)

  const preview = useMemo(() => {
    const buffs = expandSetBonus(d, pieces, setWearer(wearer, characterName(wearer)))
    const lines: string[] = []
    const groups = pieces === 4 ? ([2, 4] as const) : ([2] as const)
    for (const part of groups)
      d.bonuses[part].forEach((g, i) => {
        if (g.effects.length === 0)
          lines.push(`# ${part}pc${d.bonuses[part].length > 1 ? ` #${i + 1}` : ''}: game text only (not simulated)`)
      })
    lines.push(...buffs.map((b) => osimBuffLine(b)))
    // the JSON as the engine would get it (an "off" set is shown as if it were on)
    const json = buffs.length
      ? workshopCustomContent(
          buffs.map((b) => ({ ...b, status: 'active' as const })),
          { customSlots: {} },
        )
      : null
    return { lines, json }
  }, [d, pieces, wearer])

  return (
    <WsCard title="Engine equivalent" gap={10}>
      <SupportRow title="Optimize by target" line={support.formula} />
      <SupportRow title="Simulation" line={support.simulation} />
      <div className="flex gap-2">
        <Select
          aria-label="Wearer"
          size="sm"
          value={wearer}
          onValueChange={(k) => setPicked(k as CharacterKey)}
          options={(keys.length ? keys : (['Keqing'] as CharacterKey[])).map((k) => ({
            value: k,
            label: characterName(k),
          }))}
        />
        <Segmented
          aria-label="Pieces"
          size="sm"
          value={String(pieces) as '2' | '4'}
          onValueChange={(p) => setPieces(p === '2' ? 2 : 4)}
          options={[
            { value: '2', label: '2pc' },
            { value: '4', label: '4pc' },
          ]}
          className="shrink-0"
        />
      </div>
      <ConfigLines lines={preview.lines} label="Lines sent to the simulation" tone="jade" />
      <span className="text-12 leading-[1.45] text-muted">
        Lines for {characterName(wearer)} wearing it ({pieces}-piece{pieces === 4 ? ' = 2-piece + 4-piece' : ''}), in
        the experiment region. Without the engine extension, permanent plain stats are written as add stats lines
        instead.
      </span>
      {preview.json && (
        <details className="text-12 text-muted">
          <summary className="cursor-pointer font-semibold text-text-2">JSON sent with registerCustomContent</summary>
          <pre className="m-0 mt-2 max-h-[280px] overflow-auto rounded-chip bg-rail p-2.5 font-mono text-11 leading-[1.5] text-code">
            {JSON.stringify(JSON.parse(preview.json), null, 2)}
          </pre>
        </details>
      )}
    </WsCard>
  )
}

function memberName(m: MemberKey, ed: Ed): string {
  if (m.startsWith('custom:'))
    return ed.allItems.find((i) => i.id === m.slice('custom:'.length))?.name ?? 'Workshop character'
  try {
    return characterName(m as CharacterKey)
  } catch {
    return m
  }
}

function UsedByCard({ ed }: { ed: Ed }) {
  const d: CustomArtifactSet = ed.draft
  const uses = ed.teams
    .map((team) => ({ team, members: membersUsingSet(team, d.id) }))
    .filter((u) => u.members.length > 0)
  return (
    <WsCard
      title="Used by"
      meta={uses.length ? `${uses.length} ${uses.length === 1 ? 'team' : 'teams'}` : undefined}
      gap={8}
    >
      {uses.length === 0 ? (
        <span className="text-13 leading-[1.45] text-muted">
          Not used yet. On a team page, open a member's set line to put it on someone.
        </span>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {uses.map(({ team, members }) => (
            <li key={team.id} className="flex flex-col gap-0.5 rounded-tile-sm bg-raised px-3 py-2">
              <Link
                to="/teams/$teamId"
                params={{ teamId: team.id }}
                className="text-13 font-semibold text-text hover:underline"
              >
                {team.name}
              </Link>
              <span className="text-12 text-muted">{members.map((m) => memberName(m, ed)).join(', ')}</span>
            </li>
          ))}
        </ul>
      )}
    </WsCard>
  )
}
