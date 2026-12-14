// Workshop › Buff (EN-Workshop-Buff): scope, who gets it, effects, when (permanent / triggered),
// the impact on a chosen team member in the formula engine, and the exact engine lines / JSON.
import { EFFECT_EXTRAS_MIN_OSIM, TEAM_CONDITIONS_MIN_OSIM } from '@osim/config-gen'
import {
  type BuffEffect,
  type BuffTiming,
  type BuffTrigger,
  type CustomBuff,
  type MemberKey,
  osimVersionAtLeast,
  type Region,
  type Team,
  type WorkshopItem,
} from '@osim/core'
import {
  type CharacterKey,
  characterElement,
  characterName,
  characterRegions,
  computeCharacterStats,
  computeTarget,
  type FormulaOptions,
  isTravelerKey,
  listFormulaTargets,
} from '@osim/inventory'
import {
  Button,
  cn,
  Dot,
  elementColor,
  Field,
  IconButton,
  IconClose,
  Input,
  NumberInput,
  Page,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Radio,
  RadioGroup,
  Segmented,
  Select,
  type SelectOption,
} from '@osim/ui'
import {
  appliesToLabel,
  buffNeedsExtension,
  buffToFormulaBuffs,
  ELEMENTS,
  ENGINE_STAT_KEYS,
  elementLabel,
  engineBoundMembers,
  engineSupport,
  isEnemyStatKey,
  isExtraEffectKey,
  isPercentKey,
  regionLabel,
  statLabel,
  workshopConfigLines,
  workshopCustomContent,
} from '@osim/workshop'
import { type ReactNode, useMemo, useState } from 'react'
import { useCharacters, useEngineOsim, useInventoryVersion } from '../../data'
import {
  ConfigLines,
  fmt,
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

export function WorkshopBuffScreen() {
  const ed = useWorkshopEditor('buff')
  if (ed.state !== 'ready') return <WorkshopEditorFallback kind="buff" state={ed.state} />
  return <BuffEditor ed={ed} />
}

/**
 * A character reference: GO key, a custom character's Workshop id or "self" (passives). The engine
 * accepts all three; @osim/core types the field as CharacterKey, so the other two are cast.
 */
export const charRef = (ref: string) => ref as CharacterKey

const SCOPE_LABEL = { character: 'Character buff', team: 'Team buff', enemy: 'Enemy debuff' } as const

/** Stat keys in the order people look for them. */
export const COMMON_KEYS = [
  'atk_',
  'atk',
  'hp_',
  'hp',
  'def_',
  'def',
  'eleMas',
  'enerRech_',
  'energy',
  'critRate_',
  'critDMG_',
  'heal_',
  'dmg_',
  'elemental_dmg_',
  ...ELEMENTS.map((e) => `${e}_dmg_`),
  'physical_dmg_',
  'normal_dmg_',
  'charged_dmg_',
  'plunging_dmg_',
  'skill_dmg_',
  'burst_dmg_',
]
export const STAT_ORDER = [
  ...COMMON_KEYS,
  ...ENGINE_STAT_KEYS.filter(
    (k) => !COMMON_KEYS.includes(k) && k !== 'all_dmg_' && k !== 'all_dmgInc' && k !== 'enemyDefRed_',
  ),
]
/**
 * Stat options of an effect row. `triggered`: the timing is triggered — "Energy restored (per trigger)" is only offered
 * then (it is given each time the effect fires). Keys of engine 0.6.0 say so in the hint.
 */
export const statOptions = (enemyOnly: boolean, triggered = true): SelectOption[] =>
  STAT_ORDER.filter((k) => (!enemyOnly || isEnemyStatKey(k)) && (triggered || k !== 'energy')).map((k) => ({
    value: k,
    label: statLabel(k),
    hint: isExtraEffectKey(k) ? `engine ${EFFECT_EXTRAS_MIN_OSIM}+` : isPercentKey(k) ? '%' : undefined,
  }))

const DEFAULT_TRIGGERED: Extract<BuffTiming, { kind: 'triggered' }> = {
  kind: 'triggered',
  trigger: { event: 'burst', by: 'any' },
  durationS: 10,
  cooldownS: 0,
  maxStacks: 1,
  refresh: 'reset',
}

/** Owned characters (no Travelers) and Workshop characters as reference options; "self" first when `withSelf`. */
export function useCharacterOptions(allItems: readonly WorkshopItem[], withSelf: boolean): SelectOption[] {
  const owned = useCharacters()
  return useMemo(() => {
    const goChars = owned
      .map((c) => c.key as CharacterKey)
      .filter((k) => !isTravelerKey(k))
      .map((k) => ({ value: k, label: characterName(k), dot: elementColor(characterElement(k)) }))
      .sort((a, b) => a.label.localeCompare(b.label))
    const custom = allItems
      .filter((i) => i.kind === 'character')
      .map((c) => ({
        value: c.id,
        label: c.name,
        hint: 'Workshop',
        dot: c.kind === 'character' ? elementColor(c.base.element) : undefined,
      }))
    return [
      ...(withSelf ? [{ value: 'self', label: 'The character itself', hint: 'passive' }] : []),
      ...custom,
      ...goChars,
    ]
  }, [owned, allItems, withSelf])
}

function BuffEditor({ ed }: { ed: WorkshopEditor<'buff'> }) {
  const d = ed.draft
  const v = ed.validation
  const set = (patch: Partial<CustomBuff>) => ed.update((x) => ({ ...x, ...patch }))
  const engineOsim = useEngineOsim()
  const support = engineSupport(d, {
    engineHasOsim: engineOsim === undefined ? undefined : engineOsim !== null,
    engineHasTeamConditions:
      engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, TEAM_CONDITIONS_MIN_OSIM),
    engineHasEffectExtras:
      engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, EFFECT_EXTRAS_MIN_OSIM),
  })
  const used = ed.usedByTeams
  const status =
    d.status === 'off'
      ? 'off'
      : used.length
        ? `${d.status === 'active' ? 'active' : 'used'} in ${used.length} ${used.length === 1 ? 'team' : 'teams'}`
        : d.status
  const [previewTeamId, setPreviewTeamId] = useState<string>('')
  const previewTeam = ed.teams.find((t) => t.id === previewTeamId)
  const members = (previewTeam?.members ?? ['RaidenShogun']) as Team['members']

  // custom characters are passed along so a passive buff shows who attaches it
  const lines = workshopConfigLines([d, ...ed.allItems.filter((i) => i.kind === 'character')], {
    members,
    engineHasOsim: true,
  }).map((l) => l.text)
  const json = buffNeedsExtension(d)
    ? workshopCustomContent([{ ...d, status: d.status === 'off' ? 'draft' : d.status }], { customSlots: {} })
    : null

  return (
    <Page gap={16}>
      <WorkshopHeader ed={ed} context={`${SCOPE_LABEL[d.scope]} · ${status}`} />
      <IssuesNotice issues={v.issues} />
      <WorkshopColumns
        asideBasis={280}
        main={
          <>
            <ScopeCard ed={ed} />
            <WsCard title="Effects" gap={10}>
              {d.effects.map((e, i) => (
                <EffectRow
                  key={i}
                  effect={e}
                  enemyOnly={d.scope === 'enemy'}
                  timing={d.timing}
                  error={issueAt(v, `effects.${i}`)}
                  onChange={(n) => set({ effects: d.effects.map((x, j) => (j === i ? n : x)) })}
                  onRemove={() => set({ effects: d.effects.filter((_, j) => j !== i) })}
                />
              ))}
              {issueAt(v, 'effects') && d.effects.length === 0 && (
                <span className="text-12 text-danger">{issueAt(v, 'effects')}</span>
              )}
              <Button
                variant="dashed"
                size="sm"
                className="self-start"
                onClick={() =>
                  set({
                    effects: [
                      ...d.effects,
                      d.scope === 'enemy' ? { stat: 'def_shred_', value: 10 } : { stat: 'atk_', value: 10 },
                    ],
                  })
                }
              >
                + add effect
              </Button>
            </WsCard>
            <WhenCard ed={ed} />
            <TeamCard ed={ed} />
          </>
        }
        aside={
          <>
            <ImpactCard ed={ed} teamId={previewTeamId} onTeam={setPreviewTeamId} />
            <WsCard title="Engine equivalent" gap={10}>
              <SupportRow title="Optimize by target" line={support.formula} />
              <SupportRow title="Simulation" line={support.simulation} />
              <ConfigLines lines={lines} label="Lines sent to the simulation" tone="jade" />
              <span className="text-12 text-muted">
                {previewTeam
                  ? `Lines for ${previewTeam.name}.`
                  : 'Lines for a sample team (Raiden Shogun); pick a team in the effect preview.'}
              </span>
              {json && (
                <details className="text-12 text-muted">
                  <summary className="cursor-pointer font-semibold text-text-2">
                    JSON sent with registerCustomContent
                  </summary>
                  <pre className="m-0 mt-2 max-h-[280px] overflow-auto rounded-chip bg-rail p-2.5 font-mono text-11 leading-[1.5] text-code">
                    {JSON.stringify(JSON.parse(json), null, 2)}
                  </pre>
                </details>
              )}
            </WsCard>
            <NoteCard value={d.notes} onChange={(notes) => set({ notes })} />
          </>
        }
      />
    </Page>
  )
}

/** A pill toggle (one of the group is on), styled like the design's "Applies to" chips. */
export function ChoiceChip({
  checked,
  onSelect,
  children,
}: {
  checked: boolean
  onSelect: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      onClick={onSelect}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-[18px] border px-3 text-13 font-semibold transition-colors',
        checked
          ? 'border-jade bg-jade-tint text-text'
          : 'border-line bg-transparent text-text-2 hover:bg-raised hover:text-text',
      )}
    >
      {children}
    </button>
  )
}

function ScopeCard({ ed }: { ed: WorkshopEditor<'buff'> }) {
  const d = ed.draft
  const set = (patch: Partial<CustomBuff>) => ed.update((x) => ({ ...x, ...patch }))
  const charOptions = useCharacterOptions(ed.allItems, true)
  const a = d.appliesTo
  const mode =
    a === 'all'
      ? 'all'
      : a === 'active'
        ? 'active'
        : 'element' in a
          ? 'element'
          : 'region' in a
            ? 'region'
            : 'character'
  const region = mode === 'region' ? (a as { region: Region }).region : undefined
  return (
    <WsCard title="Scope">
      <Segmented
        aria-label="Buff type"
        fullWidth
        size="xl"
        value={d.scope}
        onValueChange={(scope) => set({ scope })}
        options={(['character', 'team', 'enemy'] as const).map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
        className="[&_button]:h-10"
      />
      {d.scope === 'enemy' ? (
        <span className="text-12 text-muted">
          Enemy debuffs reach every enemy; only enemy DEF / RES effects are allowed.
        </span>
      ) : (
        <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1.5 p-0 text-12 font-semibold text-muted">Applies to</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            <ChoiceChip checked={mode === 'all'} onSelect={() => set({ appliesTo: 'all' })}>
              Whole team
            </ChoiceChip>
            <ChoiceChip
              checked={mode === 'element'}
              onSelect={() =>
                set({ appliesTo: { element: mode === 'element' ? (a as { element: 'electro' }).element : 'electro' } })
              }
            >
              {mode === 'element' && <Dot color={elementColor((a as { element: string }).element)} />}
              {mode === 'element' ? appliesToLabel(a) : 'Electro members only'}
            </ChoiceChip>
            <ChoiceChip checked={mode === 'region'} onSelect={() => set({ appliesTo: { region: region ?? 'liyue' } })}>
              {region ? appliesToLabel({ region }) : 'Members of a region'}
            </ChoiceChip>
            <ChoiceChip checked={mode === 'active'} onSelect={() => set({ appliesTo: 'active' })}>
              On-field character
            </ChoiceChip>
            <ChoiceChip
              checked={mode === 'character'}
              onSelect={() =>
                set({
                  appliesTo: {
                    character: charRef(
                      mode === 'character' ? (a as { character: string }).character : (charOptions[1]?.value ?? 'self'),
                    ),
                  },
                })
              }
            >
              {mode === 'character'
                ? (charOptions.find((o) => o.value === (a as { character: string }).character)?.label ??
                  (a as { character: string }).character)
                : 'Specific character…'}
            </ChoiceChip>
          </div>
          {mode === 'element' && (
            <Select
              aria-label="Element"
              size="sm"
              block={false}
              className="w-[200px]"
              value={(a as { element: string }).element}
              onValueChange={(element) => set({ appliesTo: { element: element as 'electro' } })}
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
              onValueChange={(r) => set({ appliesTo: { region: r as Region } })}
              options={REGION_OPTIONS}
            />
          )}
          {mode === 'character' && (
            <Select
              aria-label="Character"
              size="sm"
              block={false}
              className="w-[260px]"
              value={(a as { character: string }).character}
              onValueChange={(character) => set({ appliesTo: { character: charRef(character) } })}
              options={charOptions}
            />
          )}
        </fieldset>
      )}
    </WsCard>
  )
}

function effectNote(e: BuffEffect, timing: Pick<BuffTiming, 'kind'>): string {
  if (e.window)
    return e.window.fromS === 0
      ? `first ${fmt(e.window.toS, 1)} s only`
      : `from ${fmt(e.window.fromS, 1)} s to ${fmt(e.window.toS, 1)} s`
  return timing.kind === 'permanent' ? 'always' : 'while buff is active'
}

/** One effect: stat, value and an optional time window (popover). */
export function EffectRow({
  effect,
  enemyOnly,
  timing,
  error,
  onChange,
  onRemove,
}: {
  effect: BuffEffect
  enemyOnly: boolean
  /** only the kind (permanent / triggered) is read, for the "always" / "while active" note */
  timing: Pick<BuffTiming, 'kind'>
  error: string | undefined
  onChange: (e: BuffEffect) => void
  onRemove: () => void
}) {
  const pct = isPercentKey(effect.stat)
  const options = statOptions(enemyOnly, timing.kind === 'triggered')
  const known = options.some((o) => o.value === effect.stat)
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Stat"
          className="flex-[1_1_180px] text-13"
          invalid={!!error}
          value={effect.stat}
          onValueChange={(stat) => onChange({ ...effect, stat })}
          options={known ? options : [{ value: effect.stat, label: effect.stat }, ...options]}
        />
        <NumberInput
          aria-label="Value"
          className="w-[90px] shrink-0"
          inputClassName="font-extrabold"
          value={effect.value}
          format={(n) => `${n > 0 ? '+' : ''}${fmt(n, 2)}`}
          trailing={pct ? '%' : undefined}
          onValueChange={(n) => onChange({ ...effect, value: n ?? 0 })}
        />
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="min-w-0 flex-[1_1_160px] text-left text-12 text-muted hover:text-text"
              aria-label={`Time window: ${effectNote(effect, timing)} (edit)`}
            >
              {effectNote(effect, timing)}
            </button>
          </PopoverTrigger>
          <PopoverContent aria-label="Time window" className="w-[280px]">
            <div className="flex flex-col gap-3">
              <span className="text-12 leading-[1.45] text-muted">
                Limit the effect to part of the buff's duration (seconds after it starts). Without a window it lasts as
                long as the buff.
              </span>
              <div className="flex gap-2">
                <Field label="From (s)">
                  <NumberInput
                    size="sm"
                    value={effect.window?.fromS ?? 0}
                    min={0}
                    max={600}
                    step={0.5}
                    onValueChange={(n) =>
                      onChange({ ...effect, window: { fromS: n ?? 0, toS: effect.window?.toS ?? 4 } })
                    }
                  />
                </Field>
                <Field label="To (s)">
                  <NumberInput
                    size="sm"
                    value={effect.window?.toS ?? null}
                    nullable
                    min={0}
                    max={600}
                    step={0.5}
                    onValueChange={(n) =>
                      n == null
                        ? onChange(withoutWindow(effect))
                        : onChange({ ...effect, window: { fromS: effect.window?.fromS ?? 0, toS: n } })
                    }
                  />
                </Field>
              </div>
              {effect.window && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  onClick={() => onChange(withoutWindow(effect))}
                >
                  Whole duration
                </Button>
              )}
            </div>
          </PopoverContent>
        </Popover>
        <IconButton label="Remove effect" icon={<IconClose size={14} />} onClick={onRemove} />
      </div>
      {error && <span className="text-12 text-danger">{error}</span>}
    </div>
  )
}

function withoutWindow(e: BuffEffect): BuffEffect {
  const { window: _w, ...rest } = e
  return rest
}

function WhenCard({ ed }: { ed: WorkshopEditor<'buff'> }) {
  const d = ed.draft
  const v = ed.validation
  const t = d.timing
  const setTiming = (timing: BuffTiming) => ed.update((x) => ({ ...x, timing }))
  const charOptions = useCharacterOptions(ed.allItems, false)
  const byValue = (by: BuffTrigger['by']) =>
    by === 'any' ? 'any' : 'element' in by ? `e:${by.element}` : 'region' in by ? `r:${by.region}` : `c:${by.character}`
  const byOptions: SelectOption[] = [
    { value: 'any', label: 'any character in the team' },
    ...ELEMENTS.map((e) => ({
      value: `e:${e}`,
      label: `${withArticle(elementLabel(e))} character in the team`,
      dot: elementColor(e),
    })),
    ...REGION_BY_OPTIONS,
    ...charOptions.map((o) => ({ ...o, value: `c:${o.value}` })),
  ]
  const parseBy = (s: string): BuffTrigger['by'] =>
    s === 'any'
      ? 'any'
      : s.startsWith('e:')
        ? { element: s.slice(2) as 'electro' }
        : s.startsWith('r:')
          ? { region: s.slice(2) as Region }
          : { character: charRef(s.slice(2)) }
  const byProps = { byOptions, byValue, parseBy, validation: v }
  return (
    <WsCard title="When">
      <RadioGroup
        aria-label="Duration type"
        orientation="horizontal"
        value={t.kind}
        onValueChange={(k) => setTiming(k === 'permanent' ? { kind: 'permanent' } : DEFAULT_TRIGGERED)}
        className="gap-x-4"
      >
        <Radio value="permanent" label="Always (permanent)" />
        <Radio value="triggered" label="Triggered by an event" />
      </RadioGroup>
      {t.kind === 'triggered' && (
        <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <fieldset className="col-span-full m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 p-0 text-12 font-semibold text-muted">Trigger</legend>
            <TriggerFields
              label="Trigger"
              trigger={t.trigger}
              path="timing.trigger"
              {...byProps}
              onChange={(trigger) => setTiming({ ...t, trigger })}
            />
          </fieldset>
          <Field label="Duration" error={issueAt(v, 'timing.durationS')}>
            <NumberInput
              value={t.durationS}
              min={0}
              max={600}
              step={0.5}
              align="left"
              format={(n) => `${fmt(n, 2)} s`}
              onValueChange={(n) => setTiming({ ...t, durationS: n ?? 0 })}
            />
          </Field>
          <Field label="Cooldown" error={issueAt(v, 'timing.cooldownS')}>
            <NumberInput
              value={t.cooldownS}
              min={0}
              max={600}
              step={0.5}
              align="left"
              format={(n) => `${fmt(n, 2)} s`}
              onValueChange={(n) => setTiming({ ...t, cooldownS: n ?? 0 })}
            />
          </Field>
          <Field label="Max stacks" error={issueAt(v, 'timing.maxStacks')}>
            <NumberInput
              value={t.maxStacks}
              min={1}
              max={100}
              align="left"
              onValueChange={(n) => setTiming({ ...t, maxStacks: Math.round(n ?? 1) })}
            />
          </Field>
          <Field label="When it triggers again">
            <Select
              value={t.refresh}
              onValueChange={(refresh) => setTiming({ ...t, refresh: refresh as typeof t.refresh })}
              options={[
                { value: 'reset', label: 'Restart duration' },
                { value: 'extend', label: 'Add duration' },
                { value: 'ignore', label: 'Keep expiry' },
              ]}
            />
          </Field>
          <div className="col-span-full flex flex-col">
            <RefreshOnEditor
              label="Trigger"
              refreshOn={t.refreshOn}
              defaultTrigger={(): BuffTrigger => ({ event: 'damage', by: t.trigger.by })}
              path="timing.refreshOn"
              {...byProps}
              onChange={(refreshOn) => {
                if (refreshOn) return setTiming({ ...t, refreshOn })
                const { refreshOn: _r, ...rest } = t
                setTiming(rest)
              }}
            />
          </div>
        </div>
      )}
    </WsCard>
  )
}

/** Team condition (requires) and stack key (engine extension ≥ 0.5.0). */
function TeamCard({ ed }: { ed: WorkshopEditor<'buff'> }) {
  const d = ed.draft
  const v = ed.validation
  return (
    <WsCard title="Team conditions" gap={12}>
      <TeamConditionEditor
        value={d.requires}
        path="requires"
        validation={v}
        owner="buff's owner"
        onChange={(requires) =>
          ed.update((x) => {
            const { requires: _r, ...rest } = x
            return requires ? { ...rest, requires } : rest
          })
        }
      />
      <Field
        label="Stack key"
        error={issueAt(v, 'stackKey')}
        hint="Buffs with the same key do not stack on a character: the most recent one wins (e.g. bonuses of sets with the same name). Empty = stacks as usual."
      >
        <Input
          value={d.stackKey ?? ''}
          placeholder="e.g. empyrean-sojourn"
          onChange={(e) => {
            const stackKey = e.target.value
            ed.update((x) => {
              const { stackKey: _k, ...rest } = x
              return stackKey === '' ? rest : { ...rest, stackKey }
            })
          }}
        />
      </Field>
    </WsCard>
  )
}

// ---------------------------------------------------------------------------
// impact preview (formula engine)
// ---------------------------------------------------------------------------

interface Impact {
  name: string
  affected: boolean
  stats: { label: string; before: number; after: number; pct: boolean }[]
  target?: { label: string; before: number; after: number }
}

/**
 * With / without the buff for one member of a team, in the formula engine (current equipment). Workshop members bound to
 * an engine character (Pingmo) count for team requirements.
 */
function impactFor(
  buff: CustomBuff,
  charKey: CharacterKey,
  team: readonly MemberKey[],
  items: readonly WorkshopItem[],
): Impact {
  const others = team.filter((m) => m !== charKey && !m.startsWith('custom:'))
  const engineMembers = engineBoundMembers(team, items)
  const { buffs } = buffToFormulaBuffs(buff, { character: charKey, team: others, engineMembers })
  const base: FormulaOptions = { team: others }
  const withBuff: FormulaOptions = { ...base, buffs }
  const affected = buffs.length > 0
  const s0 = computeCharacterStats(charKey, base)
  const s1 = computeCharacterStats(charKey, withBuff)
  const keys = ['atk', 'hp', 'def', 'eleMas', 'enerRech_', 'critRate_', 'critDMG_', `${characterElement(charKey)}_dmg_`]
  const stats = keys
    .filter((k) => Math.abs((s1[k] ?? 0) - (s0[k] ?? 0)) > 1e-6)
    .map((k) => ({ label: statLabel(k), before: s0[k] ?? 0, after: s1[k] ?? 0, pct: k.endsWith('_') }))
  const burst = listFormulaTargets(charKey, base).find((t) => t.group === 'burst' && t.kind === 'dmg')
  const out: Impact = { name: characterName(charKey), affected, stats }
  if (burst) {
    const b0 = computeTarget(charKey, burst.id, base)
    const b1 = computeTarget(charKey, burst.id, withBuff)
    if (b0 && b1) out.target = { label: burst.label, before: b0.avg, after: b1.avg }
  }
  return out
}

const delta = (a: number, b: number) => (a > 0 ? ((b - a) / a) * 100 : 0)

function ImpactRow({ impact, title }: { impact: Impact; title?: string }) {
  const changed = impact.target && Math.abs(impact.target.after - impact.target.before) > 1e-6
  return (
    <div className="flex flex-col gap-1 rounded-tile-sm bg-raised px-3 py-2.5">
      <span className="font-semibold">{title ?? impact.name}</span>
      {impact.target && changed ? (
        <span className="flex justify-between gap-2 text-13">
          <span className="text-muted">
            {impact.target.label}: {fmt(impact.target.before)} → {fmt(impact.target.after)}
          </span>
          <strong className="text-jade">
            {delta(impact.target.before, impact.target.after) >= 0 ? '+' : ''}
            {fmt(delta(impact.target.before, impact.target.after), 1)}%
          </strong>
        </span>
      ) : (
        <span className="text-13 text-muted">
          {impact.affected ? 'No change in the formula' : 'Not affected · no effect'}
        </span>
      )}
      {impact.stats.map((s) => (
        <span key={s.label} className="flex justify-between gap-2 text-12 text-muted">
          <span>{s.label}</span>
          <span>
            {fmt(s.before, s.pct ? 1 : 0)}
            {s.pct ? '%' : ''} → {fmt(s.after, s.pct ? 1 : 0)}
            {s.pct ? '%' : ''}
          </span>
        </span>
      ))}
    </div>
  )
}

function ImpactCard({
  ed,
  teamId,
  onTeam,
}: {
  ed: WorkshopEditor<'buff'>
  teamId: string
  onTeam: (id: string) => void
}) {
  const d = ed.draft
  const owned = useCharacters()
  const version = useInventoryVersion()
  const ownedKeys = useMemo(() => new Set(owned.map((c) => c.key as string)), [owned])
  const team = ed.teams.find((t) => t.id === teamId)
  const candidates = (
    team
      ? team.members.filter((m) => ownedKeys.has(m))
      : owned.map((c) => c.key as string).filter((k) => !isTravelerKey(k))
  ) as CharacterKey[]
  const preferred =
    candidates.find((k) => {
      const a = d.appliesTo
      if (typeof a === 'object' && 'element' in a) return characterElement(k) === a.element
      if (typeof a === 'object' && 'region' in a) return characterRegions(k).includes(a.region)
      if (typeof a === 'object' && 'character' in a) return k.toLowerCase() === a.character.toLowerCase()
      return true
    }) ?? candidates[0]
  const [picked, setPicked] = useState<CharacterKey | undefined>(undefined)
  const member = picked && candidates.includes(picked) ? picked : preferred
  const [all, setAll] = useState(false)

  const impact = useMemo(() => {
    if (!member) return undefined
    try {
      return impactFor(d, member, team?.members ?? [member], ed.allItems)
    } catch {
      return undefined
    }
  }, [d, member, team, version, ed.allItems])

  const allTeams = useMemo(() => {
    if (!all) return []
    return ed.teams.map((t) => {
      const keys = t.members.filter((m) => ownedKeys.has(m)) as CharacterKey[]
      let best: Impact | undefined
      for (const k of keys) {
        try {
          const im = impactFor(d, k, t.members, ed.allItems)
          if (!im.affected) continue
          const gain = im.target ? delta(im.target.before, im.target.after) : 0
          const bestGain = best?.target ? delta(best.target.before, best.target.after) : -1
          if (!best || gain > bestGain) best = im
        } catch {
          // character missing from the inventory
        }
      }
      return { team: t, impact: best }
    })
  }, [all, d, ed.teams, ownedKeys, version, ed.allItems])

  return (
    <WsCard title="Effect · formula preview" gap={10}>
      <div className="flex gap-2">
        <Select
          aria-label="Team"
          size="sm"
          value={teamId || 'none'}
          onValueChange={(id) => {
            onTeam(id === 'none' ? '' : id)
            setPicked(undefined)
          }}
          options={[{ value: 'none', label: 'No team' }, ...ed.teams.map((t) => ({ value: t.id, label: t.name }))]}
        />
        <Select
          aria-label="Character"
          size="sm"
          value={member}
          onValueChange={(k) => setPicked(k as CharacterKey)}
          placeholder="No character"
          options={candidates.map((k) => ({
            value: k,
            label: characterName(k),
            dot: elementColor(characterElement(k)),
          }))}
        />
      </div>
      {impact ? (
        <ImpactRow impact={impact} />
      ) : (
        <span className="text-13 text-muted">Import characters to preview the effect.</span>
      )}
      {all &&
        allTeams.map(({ team: t, impact: im }) =>
          im ? (
            <ImpactRow key={t.id} impact={im} title={`${t.name} · ${im.name}`} />
          ) : (
            <div key={t.id} className="flex flex-col gap-1 rounded-tile-sm bg-raised px-3 py-2.5">
              <span className="font-semibold">{t.name}</span>
              <span className="text-13 text-muted">{noEffectText(d)}</span>
            </div>
          ),
        )}
      <Button onClick={() => setAll((x) => !x)} disabled={ed.teams.length === 0}>
        {all ? 'Hide teams' : 'Try on all teams'}
      </Button>
      <span className="text-12 leading-[1.45] text-muted">
        Formula engine, current equipment; triggered buffs count as active at full stacks.
      </span>
    </WsCard>
  )
}

function noEffectText(b: CustomBuff): string {
  const a = b.appliesTo
  if (typeof a === 'object' && 'element' in a) return `No ${elementLabel(a.element)} member · no effect`
  if (typeof a === 'object' && 'region' in a) return `No ${regionLabel(a.region)} member · no effect`
  if (typeof a === 'object' && 'character' in a) return 'Character not in the team · no effect'
  return 'No effect'
}
