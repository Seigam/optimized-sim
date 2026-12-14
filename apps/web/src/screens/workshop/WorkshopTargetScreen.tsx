// Workshop › Target formula (EN-Workshop-Target): terms (hit × multiplier, mode), conditions
// assumed active (GO conditionals, Workshop buffs, enemy, targets counted), the read-only formula
// preview and the live value of the current build. The optimizer's "by target" mode uses it.
import type { CustomBuff, CustomEnemy, TargetFormula, TargetTerm } from '@osim/core'
import {
  type CharacterKey,
  type ConditionalInfo,
  characterElement,
  characterName,
  conditionalRecordKey,
  type FormulaTarget,
  isTravelerKey,
} from '@osim/inventory'
import {
  Badge,
  Button,
  cn,
  Dot,
  elementColor,
  Field,
  IconButton,
  IconChevronDown,
  IconClose,
  Input,
  NumberInput,
  Page,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  Select,
  type SelectOption,
  STATUS_COLOR,
  Switch,
} from '@osim/ui'
import {
  elementLabel,
  engineBoundMembers,
  engineSupport,
  evaluateTargetFormula,
  type FormulaTokenKind,
  formulaPreview,
  statLabel,
  targetFormulaOptions,
} from '@osim/workshop'
import { Link } from '@tanstack/react-router'
import { useId, useMemo, useState } from 'react'
import {
  useCharacterStats,
  useCharacters,
  useFormulaConditionals,
  useFormulaTargets,
  useInventory,
  useInventoryVersion,
} from '../../data'
import {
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

export function WorkshopTargetScreen() {
  const ed = useWorkshopEditor('target')
  if (ed.state !== 'ready') return <WorkshopEditorFallback kind="target" state={ed.state} />
  return <TargetEditor ed={ed} />
}

const MODE_OPTIONS = [
  { value: 'avg', label: 'Average' },
  { value: 'crit', label: 'On crit' },
  { value: 'noncrit', label: 'No crit' },
] as const

const TOKEN_CLASS: Record<FormulaTokenKind, string> = {
  kw: 'text-code-keyword',
  fn: 'text-jade',
  num: 'text-warn',
  cm: 'text-code-comment',
  def: 'text-code',
  ref: 'text-electro',
  ws: 'text-jade-soft',
}

function TargetEditor({ ed }: { ed: WorkshopEditor<'target'> }) {
  const d = ed.draft
  const v = ed.validation
  const set = (patch: Partial<TargetFormula>) => ed.update((x) => ({ ...x, ...patch }))
  const setAssumptions = (patch: Partial<TargetFormula['assumptions']>) =>
    set({ assumptions: { ...d.assumptions, ...patch } })
  const owned = useCharacters()
  const version = useInventoryVersion()
  const ownedKeys = useMemo<CharacterKey[]>(
    () => owned.map((c) => c.key as CharacterKey).filter((k) => !isTravelerKey(k)),
    [owned],
  )
  const isOwned = ownedKeys.includes(d.character)

  // team context for the editor's live value (not stored: the optimizer uses its own team)
  const teamsWithChar = ed.teams.filter((t) => t.members.includes(d.character))
  const [teamId, setTeamId] = useState<string | undefined>(undefined)
  const team = ed.teams.find((t) => t.id === (teamId ?? teamsWithChar[0]?.id))
  const teamMembers = (team?.members ?? []).filter(
    (m) => m !== d.character && ownedKeys.includes(m as CharacterKey),
  ) as CharacterKey[]
  // Workshop members simulated by an engine character (Pingmo) count for team requirements
  const engineMembers = engineBoundMembers(team?.members ?? [], ed.allItems)

  const evaluation = useMemo(
    () => (isOwned ? evaluateTargetFormula(d, { items: ed.allItems, team: teamMembers, engineMembers }) : undefined),
    [d, ed.allItems, teamMembers.join(','), engineMembers.join(','), isOwned, version],
  )
  const mainOptions = useMemo(
    () => targetFormulaOptions(d, d.character, { items: ed.allItems, team: teamMembers, engineMembers }).options,
    [d, ed.allItems, teamMembers.join(','), engineMembers.join(',')],
  )
  const stats = useCharacterStats(isOwned ? d.character : undefined, mainOptions)
  const preview = formulaPreview(d, ed.allItems)
  const support = engineSupport(d)
  const on = d.terms.filter((t) => t.enabled).length
  const wsCount = d.assumptions.buffIds.length + (d.assumptions.enemyId ? 1 : 0)
  const valid = v.ok && (evaluation?.ok ?? false)

  const charOptions: SelectOption[] = ownedKeys
    .map((k) => ({ value: k, label: characterName(k), dot: elementColor(characterElement(k)) }))
    .sort((a, b) => a.label.localeCompare(b.label))

  return (
    <Page gap={16}>
      <WorkshopHeader
        ed={ed}
        hideSource
        context={`Target formula · ${team ? `evaluated in ${team.name}` : 'used by the optimizer (By target)'}`}
        badges={
          <>
            <Select
              aria-label="Character"
              size="sm"
              variant="ghost"
              className="h-6 rounded-chip-sm border-0 bg-raised px-2 text-12"
              value={d.character}
              onValueChange={(k) => set({ character: k as CharacterKey })}
              options={
                isOwned ? charOptions : [{ value: d.character, label: characterName(d.character) }, ...charOptions]
              }
            />
            {wsCount > 0 && (
              <Badge tone="jade">
                uses {wsCount} Workshop {wsCount === 1 ? 'item' : 'items'}
              </Badge>
            )}
          </>
        }
      />
      <IssuesNotice issues={v.issues} />
      <WorkshopColumns
        asideBasis={300}
        main={
          <>
            <WsCard title="Terms" meta="Target = sum of the terms that are on · hit × multiplier">
              {d.terms.map((t, i) => (
                <TermRow
                  key={i}
                  term={t}
                  charOptions={charOptions}
                  teamMembers={[d.character, ...teamMembers]}
                  evaluation={evaluation?.terms[i]}
                  error={issueAt(v, `terms.${i}`)}
                  onChange={(n) => set({ terms: d.terms.map((x, j) => (j === i ? n : x)) })}
                  onRemove={() => set({ terms: d.terms.filter((_, j) => j !== i) })}
                />
              ))}
              {issueAt(v, 'terms') && <span className="text-12 text-danger">{issueAt(v, 'terms')}</span>}
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="dashed"
                  size="sm"
                  onClick={() =>
                    set({
                      terms: [
                        ...d.terms,
                        {
                          enabled: true,
                          source: d.character,
                          hit: `${d.character}.burst.dmg`,
                          multiplier: 1,
                          mode: 'avg',
                        },
                      ],
                    })
                  }
                >
                  + Add hit
                </Button>
                <span className="text-12 text-muted">
                  Any hit from the formula engine's character data, of this character or a teammate
                </span>
              </div>
            </WsCard>
            <ConditionsCard
              ed={ed}
              character={isOwned ? d.character : undefined}
              options={mainOptions}
              teamId={team?.id}
              onTeam={setTeamId}
              setAssumptions={setAssumptions}
            />
            <WsCard
              title="Formula preview"
              actions={
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 text-13 font-semibold',
                    valid ? 'text-jade' : 'text-danger',
                  )}
                >
                  <Dot color={valid ? STATUS_COLOR.ok : STATUS_COLOR.error} size={7} />
                  {valid ? 'Valid' : 'Invalid'} · {on} of {d.terms.length} terms on
                </span>
              }
              gap={10}
            >
              <figure
                aria-label="Formula"
                className="m-0 overflow-x-auto rounded-tile-sm bg-rail px-3.5 py-3 font-mono text-[12.5px] leading-5"
              >
                {preview.map((line, i) => (
                  <div key={i} className="whitespace-pre">
                    {line.map((tok, j) => (
                      <span key={j} className={TOKEN_CLASS[tok.kind]}>
                        {tok.text}
                      </span>
                    ))}
                  </div>
                ))}
              </figure>
              <span className="text-12 text-muted">Read-only · written from the terms and conditions above</span>
            </WsCard>
          </>
        }
        aside={
          <>
            <WsCard title="Current build">
              {!isOwned ? (
                <span className="text-13 text-muted">
                  {characterName(d.character)} is not in the inventory; import or add the character to evaluate the
                  formula.
                </span>
              ) : (
                <>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[32px] leading-[1.15] font-extrabold tracking-[-0.01em]">
                      {evaluation ? fmt(evaluation.value) : '—'}
                    </span>
                    <span className="text-12 text-muted">
                      {characterName(d.character)} · current equipment{team ? ` · ${team.name}` : ''}
                    </span>
                  </div>
                  {evaluation && (
                    <div className="flex flex-wrap gap-1.5">
                      {(['avg', 'crit', 'noncrit'] as const).map((m) => (
                        <span
                          key={m}
                          className={cn(
                            'inline-flex h-[26px] items-center gap-1.5 rounded-chip-sm px-[9px] text-12 font-semibold',
                            m === 'avg' ? 'bg-jade-tint' : 'bg-raised',
                          )}
                        >
                          <span className={m === 'avg' ? 'text-jade-soft' : 'text-muted'}>
                            {MODE_OPTIONS.find((o) => o.value === m)?.label}
                          </span>
                          {fmt(evaluation.byMode[m])}
                        </span>
                      ))}
                    </div>
                  )}
                  {stats && (
                    <div className="text-12 text-muted">
                      CR {fmt(stats['critRate_'] ?? 0, 1)}% · CD {fmt(stats['critDMG_'] ?? 0, 1)}% · ER{' '}
                      {fmt(stats['enerRech_'] ?? 0)}%
                    </div>
                  )}
                  {evaluation?.warnings.map((w) => (
                    <span key={w} className="text-12 text-warn">
                      {w}
                    </span>
                  ))}
                  <div className="flex flex-col gap-2 border-t border-line pt-3 text-12 leading-[1.45] text-muted">
                    <span>
                      Rank builds by this formula in Optimize › <strong className="text-text-2">By target</strong>, or
                      use it as the prefilter of a simulation run.
                    </span>
                    {team && (
                      <Link
                        to="/teams/$teamId/optimize"
                        params={{ teamId: team.id }}
                        className="font-semibold text-jade hover:underline"
                      >
                        Open Optimize for {team.name}
                      </Link>
                    )}
                  </div>
                </>
              )}
            </WsCard>
            <WsCard title="Engine support" gap={10}>
              <SupportRow title="Optimize by target" line={support.formula} />
              <SupportRow title="Simulation" line={support.simulation} />
              <div className="rounded-tile-sm bg-raised px-3 py-2.5 text-13 leading-[1.5] text-text-2">
                Formula targets ignore rotation and energy. A build that wins here can lose in simulation when its
                Energy Recharge falls short. Recommended:{' '}
                <strong className="text-text">Prefilter by target + verify by simulation</strong>.
              </div>
            </WsCard>
            <NoteCard value={d.notes} onChange={(notes) => set({ notes })} />
          </>
        }
      />
    </Page>
  )
}

// ---------------------------------------------------------------------------
// terms
// ---------------------------------------------------------------------------

function TermRow({
  term,
  charOptions,
  teamMembers,
  evaluation,
  error,
  onChange,
  onRemove,
}: {
  term: TargetTerm
  charOptions: SelectOption[]
  teamMembers: CharacterKey[]
  evaluation: { hitValue: number | undefined; value: number; error?: string } | undefined
  error: string | undefined
  onChange: (t: TargetTerm) => void
  onRemove: () => void
}) {
  const targets = useFormulaTargets(term.source as CharacterKey, { team: teamMembers.filter((m) => m !== term.source) })
  const hit = targets?.find((t) => t.id === term.hit)
  const fg = term.enabled ? 'text-text' : 'text-muted'
  const hitLabel = hit ? hitDisplay(hit) : term.hit
  const note =
    error ??
    evaluation?.error ??
    (!term.enabled
      ? `Off${evaluation?.hitValue !== undefined ? ` · ${fmt(evaluation.hitValue)} per hit` : ''}`
      : undefined)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Switch
        checked={term.enabled}
        onCheckedChange={(enabled) => onChange({ ...term, enabled })}
        aria-label={`Count ${characterName(term.source)} · ${hitLabel}`}
      />
      <HitPicker
        term={term}
        label={hitLabel}
        targets={targets}
        charOptions={charOptions}
        onChange={onChange}
        className={fg}
      />
      <span aria-hidden="true" className="font-extrabold text-muted">
        ×
      </span>
      <NumberInput
        aria-label={`Multiplier for ${hitLabel}`}
        className="w-[60px] shrink-0"
        inputClassName={cn('font-extrabold', fg)}
        value={term.multiplier}
        min={0}
        max={50}
        step={0.5}
        onValueChange={(n) => onChange({ ...term, multiplier: n ?? 1 })}
      />
      <Segmented
        aria-label={`Value mode for ${hitLabel}`}
        size="lg"
        value={term.mode}
        onValueChange={(mode) => onChange({ ...term, mode })}
        options={MODE_OPTIONS}
        className="[&_button]:px-2.5 [&_button]:text-12"
      />
      <IconButton label={`Remove ${hitLabel}`} icon={<IconClose size={14} />} onClick={onRemove} />
      {note && (
        <span
          className={cn(
            'flex-[1_1_100%] pl-[42px] text-12 leading-[1.45]',
            error || evaluation?.error ? 'text-danger' : 'text-muted',
          )}
        >
          {note}
        </span>
      )}
    </div>
  )
}

const GROUP_LABEL: Record<string, string> = {
  auto: 'Normal attack',
  skill: 'Elemental Skill',
  burst: 'Elemental Burst',
  passive: 'Passive',
  constellation: 'Constellation',
  weapon: 'Weapon',
  artifact: 'Artifact set',
  other: 'Other',
}

function hitDisplay(t: FormulaTarget): string {
  const g = GROUP_LABEL[t.group]
  if (!g || t.label.startsWith('Elemental') || t.label.startsWith(g)) return t.label
  return `${g} · ${t.label}`
}

/** The 48 px "who / hit" button; opens a list of the character's formula targets. */
function HitPicker({
  term,
  label,
  targets,
  charOptions,
  onChange,
  className,
}: {
  term: TargetTerm
  label: string
  targets: FormulaTarget[] | undefined
  charOptions: SelectOption[]
  onChange: (t: TargetTerm) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const listId = useId()
  const usable = (targets ?? []).filter(
    (t) =>
      t.group !== 'stat' &&
      (t.kind === 'dmg' || t.kind === 'heal' || t.kind === 'shield' || t.kind === 'trans' || t.kind === 'swirl'),
  )
  const shown = usable.filter((t) => !q || hitDisplay(t).toLowerCase().includes(q.toLowerCase()))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Hit: ${characterName(term.source)} · ${label}`}
          className={cn(
            'flex h-12 min-w-0 flex-[1_1_220px] items-center gap-2.5 rounded-tile-sm border border-line bg-bg px-3 text-left hover:border-line-strong',
            className,
          )}
        >
          <Dot color={elementColor(characterElement(term.source))} />
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="text-12 font-semibold text-muted">{characterName(term.source)}</span>
            <span className="truncate text-13 font-semibold">{label}</span>
          </span>
          <IconChevronDown size={12} className="shrink-0 text-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label="Pick a hit" className="w-[340px]" flush>
        <div className="flex flex-col gap-2 border-b border-line p-2.5">
          <Select
            aria-label="Whose hit"
            size="sm"
            value={term.source}
            onValueChange={(k) => onChange({ ...term, source: k as CharacterKey })}
            options={charOptions}
          />
          <Input
            size="sm"
            weight="normal"
            type="search"
            placeholder="Search hits"
            aria-controls={listId}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <ul id={listId} className="m-0 max-h-[300px] list-none overflow-y-auto p-1">
          {targets === undefined && (
            <li className="px-3 py-2 text-13 text-muted">{characterName(term.source)} is not in the inventory.</li>
          )}
          {shown.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => {
                  onChange({ ...term, hit: t.id })
                  setOpen(false)
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-chip-sm px-2.5 py-1.5 text-left text-13 hover:bg-jade-tint',
                  t.id === term.hit && 'bg-jade-tint',
                )}
              >
                <span className="min-w-0">{hitDisplay(t)}</span>
                <span className="shrink-0 text-11 text-muted">{t.ele ? elementLabel(t.ele) : t.kind}</span>
              </button>
            </li>
          ))}
          {targets !== undefined && shown.length === 0 && (
            <li className="px-3 py-2 text-13 text-muted">No hits match.</li>
          )}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

// ---------------------------------------------------------------------------
// conditions
// ---------------------------------------------------------------------------

function humanize(s: string): string {
  return s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())
}

function ConditionsCard({
  ed,
  character,
  options,
  teamId,
  onTeam,
  setAssumptions,
}: {
  ed: WorkshopEditor<'target'>
  character: CharacterKey | undefined
  options: ReturnType<typeof targetFormulaOptions>['options']
  teamId: string | undefined
  onTeam: (id: string | undefined) => void
  setAssumptions: (patch: Partial<TargetFormula['assumptions']>) => void
}) {
  const d = ed.draft
  const allConds = useFormulaConditionals(character, options)
  const inv = useInventory()
  const invVersion = useInventoryVersion()
  const [showAll, setShowAll] = useState(false)
  // only the kits the team actually has: members, their weapons, their artifact sets (and anything already on)
  const relevant = useMemo(() => {
    const s = new Set<string>()
    for (const k of [character, ...((options.team ?? []) as string[])]) {
      if (!k) continue
      s.add(k)
      const eq = inv.equipment(k as CharacterKey)
      if (eq?.weapon) s.add(eq.weapon.key)
      for (const a of Object.values(eq?.artifacts ?? {})) if (a) s.add(a.setKey)
    }
    return s
  }, [character, options.team, inv, invVersion])
  const rec0 = ed.draft.assumptions.conditionals
  const isSet = (c: ConditionalInfo) => Object.keys(rec0).some((k) => k.startsWith(`${c.sheet}:${c.name}`))
  const conds = (allConds ?? []).filter((c) => showAll || relevant.has(c.sheet) || isSet(c))
  const hidden = (allConds ?? []).length - conds.length
  const buffs = ed.allItems.filter((i): i is CustomBuff => i.kind === 'buff')
  const enemies = ed.allItems.filter((i): i is CustomEnemy => i.kind === 'enemy')
  const enemy = enemies.find((e) => e.id === d.assumptions.enemyId)
  const maxTargets = Math.max(2, Math.min(4, enemy?.targets.length ?? 1))
  const targetsLabelId = useId()
  const rec = d.assumptions.conditionals

  const setCond = (c: ConditionalInfo, value: number | boolean | string | undefined) => {
    const key = conditionalRecordKey({ sheet: c.sheet, name: c.name, src: c.src === c.sheet ? undefined : c.src })
    const next = { ...rec }
    if (value === undefined || value === false || value === 0) delete next[key]
    else next[key] = value
    setAssumptions({ conditionals: next })
  }
  const condValue = (c: ConditionalInfo): number | boolean | string | undefined =>
    rec[conditionalRecordKey({ sheet: c.sheet, name: c.name, src: c.src === c.sheet ? undefined : c.src })] ??
    rec[`${c.sheet}:${c.name}`]

  return (
    <WsCard title="Conditions" meta="Assumed active while the formula is evaluated">
      <div className="flex flex-col">
        {conds.map((c) => {
          const value = condValue(c)
          const on = value !== undefined && value !== false && value !== 0
          const label = `${c.sheet === c.src ? characterName(c.src) : humanize(c.sheet)} · ${humanize(c.name)}`
          return (
            <div
              key={`${c.sheet}:${c.name}:${c.src}`}
              className="flex min-h-[52px] items-center gap-2.5 border-t border-line py-1 first:border-t-0"
            >
              <Switch
                checked={on}
                aria-label={label}
                onCheckedChange={(x) =>
                  setCond(
                    c,
                    x
                      ? c.type === 'bool'
                        ? true
                        : c.type === 'list'
                          ? (c.list?.[c.list.length - 1] ?? 1)
                          : (c.max ?? 1)
                      : undefined,
                  )
                }
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-13 font-semibold">{label}</span>
                <span className="text-12 text-muted">
                  {characterName(c.src)}
                  {c.dst ? ` → ${characterName(c.dst)}` : ' → team'}
                </span>
              </span>
              {on && c.type === 'num' && (
                <span className="flex items-center gap-2 text-12 font-semibold text-muted">
                  Stacks
                  <NumberInput
                    aria-label={`${label} stacks`}
                    className="w-[64px]"
                    inputClassName="font-extrabold"
                    value={Number(value)}
                    min={c.min ?? 0}
                    max={c.max ?? 999}
                    onValueChange={(n) => setCond(c, n ?? undefined)}
                  />
                </span>
              )}
              {on && c.type === 'list' && c.list && (
                <Select
                  aria-label={`${label} value`}
                  size="sm"
                  className="w-[140px]"
                  value={String(value)}
                  onValueChange={(x) => setCond(c, x)}
                  options={c.list.map((l) => ({ value: l, label: humanize(l) }))}
                />
              )}
            </div>
          )
        })}
        {buffs.map((b) => {
          const on = d.assumptions.buffIds.includes(b.id)
          return (
            <div key={b.id} className="flex min-h-[52px] items-center gap-2.5 border-t border-line py-1">
              <Switch
                checked={on}
                aria-label={b.name}
                onCheckedChange={(x) =>
                  setAssumptions({
                    buffIds: x ? [...d.assumptions.buffIds, b.id] : d.assumptions.buffIds.filter((id) => id !== b.id),
                  })
                }
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5 text-13 font-semibold">
                  {b.name}
                  <Badge tone="jade" size="sm" strong className="h-5 text-11">
                    Workshop
                  </Badge>
                </span>
                <span className="text-12 text-muted">
                  {b.scope === 'team' ? 'Team buff' : b.scope === 'enemy' ? 'Enemy debuff' : 'Character buff'} ·{' '}
                  {b.effects
                    .map(
                      (e) =>
                        `${statLabel(e.stat)} ${e.value > 0 ? '+' : ''}${fmt(e.value, 1)}${e.stat.endsWith('_') ? '%' : ''}`,
                    )
                    .join(', ')}
                </span>
              </span>
            </div>
          )
        })}
        {(hidden > 0 || showAll) && (
          <Button variant="link" size="xs" className="self-start" onClick={() => setShowAll((x) => !x)}>
            {showAll
              ? "Only the team's kits, weapons and sets"
              : `Show ${hidden} more conditions (sets and weapons not equipped)`}
          </Button>
        )}
        {conds.length === 0 && buffs.length === 0 && (
          <span className="text-13 text-muted">
            No conditions for this character{character ? '' : ' (not in the inventory)'}.
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-3 border-t border-line pt-3">
        <Field label="Team (for teammate buffs)" className="flex-[1_1_200px]">
          <Select
            value={teamId ?? 'none'}
            onValueChange={(id) => onTeam(id === 'none' ? undefined : id)}
            options={[{ value: 'none', label: 'Solo' }, ...ed.teams.map((t) => ({ value: t.id, label: t.name }))]}
          />
        </Field>
        <Field label="Enemy" className="flex-[2_1_260px]" error={issueAt(ed.validation, 'assumptions.enemyId')}>
          <Select
            value={d.assumptions.enemyId ?? 'default'}
            onValueChange={(id) =>
              ed.update((x) => {
                const { enemyId: _e, ...rest } = x.assumptions
                return { ...x, assumptions: id === 'default' ? { ...rest, targetCount: 1 } : { ...rest, enemyId: id } }
              })
            }
            options={[
              { value: 'default', label: 'Default enemy', hint: 'Lv 100 · 10% RES' },
              ...enemies.map((e) => ({
                value: e.id,
                label: e.name,
                hint: `Lv ${e.level} · ${e.targets.length} ${e.targets.length === 1 ? 'target' : 'targets'}`,
              })),
            ]}
          />
        </Field>
        <div className="flex flex-[1_1_180px] flex-col gap-1.5">
          <span id={targetsLabelId} className="text-12 font-semibold text-muted">
            Targets counted
          </span>
          <Segmented
            aria-labelledby={targetsLabelId}
            fullWidth
            size="xl"
            value={String(d.assumptions.targetCount)}
            onValueChange={(n) => setAssumptions({ targetCount: Number(n) })}
            options={Array.from({ length: maxTargets }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
          />
          <span className="text-12 text-muted">
            {d.assumptions.targetCount === 1
              ? 'Primary target only, like a single-target sheet'
              : `Every hit counted on ${d.assumptions.targetCount} targets`}
          </span>
        </div>
        <Field label="Reaction" className="flex-[1_1_160px]">
          <Select
            value={d.assumptions.reaction ?? 'none'}
            onValueChange={(r) =>
              ed.update((x) => {
                const { reaction: _r, ...rest } = x.assumptions
                return { ...x, assumptions: r === 'none' ? rest : { ...rest, reaction: r } }
              })
            }
            options={[
              { value: 'none', label: 'None' },
              { value: 'vaporize', label: 'Vaporize' },
              { value: 'melt', label: 'Melt' },
              { value: 'aggravate', label: 'Aggravate' },
              { value: 'spread', label: 'Spread' },
            ]}
          />
        </Field>
      </div>
      {enemy && (
        <span className="text-12 text-muted">
          {enemy.name}: Lv {enemy.level} ·{' '}
          {Object.entries(enemy.resist)
            .filter(([, r]) => Math.abs(r - 0.1) > 1e-9)
            .map(([e, r]) => `${elementLabel(e)} RES ${fmt(r * 100)}%`)
            .join(' · ') || 'all RES 10%'}
        </span>
      )}
    </WsCard>
  )
}
