// Workshop › Weapon (beta): a weapon the game / engine does not have yet. Weapon type, rarity, Lv 90 base ATK and
// secondary stat, the passive as effect groups relative to the wielder with a value per refinement (R1–R5), the GO
// weapon it may stand in for, engine support, the exact config one wielder gets, and the teams whose members wield it
// (weapon overrides). No design mockup: follows the beta artifact set screen (and shares its group editor).
import {
  BETA_WEAPONS_MIN_OSIM,
  EFFECT_EXTRAS_MIN_OSIM,
  engineMissingWeapons,
  memberGcsimKeys,
  TEAM_CONDITIONS_MIN_OSIM,
} from '@osim/config-gen'
import {
  type BuffTiming,
  type CustomWeapon,
  type MemberKey,
  osimVersionAtLeast,
  type WeaponPassiveEffect,
  type WeaponPassiveStat,
} from '@osim/core'
import { type CharacterKey, characterName, type WeaponKey, weaponName } from '@osim/inventory'
import {
  Badge,
  Button,
  Field,
  IconButton,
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
  WeaponIcon,
} from '@osim/ui'
import {
  clampRefinement,
  engineSupport,
  isPercentKey,
  membersUsingWeapon,
  memberWeaponType,
  REFINEMENTS,
  type Refinement,
  statLabel,
  type ValidationResult,
  WEAPON_SUBSTAT_KEYS,
  WEAPON_TYPES,
  weaponTypeLabel,
} from '@osim/workshop'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useCharacters, useEngineOsim, useInventory } from '../../data'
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
import { GroupEditor } from './WorkshopArtifactSetScreen'
import { statOptions, useCharacterOptions } from './WorkshopBuffScreen'
import {
  fillFromR1,
  goWeaponLv90,
  hasLv90Stats,
  isFilledFromR1,
  lv90StatsText,
  NEW_PASSIVE_GROUP,
  newPassiveStat,
  SAMPLE_WIELDER,
  standInKeys,
  typeConflicts,
  wielderKeys,
  wielderPreview,
  withGoWeapon,
  withLv90Stats,
  withRefinementValue,
  withSubstatKey,
  withSubstatValue,
  withWeaponType,
} from './weaponModel'

type Ed = WorkshopEditor<'weapon'>

export function WorkshopWeaponScreen() {
  const ed = useWorkshopEditor('weapon')
  if (ed.state !== 'ready') return <WorkshopEditorFallback kind="weapon" state={ed.state} />
  return <WeaponEditor ed={ed} />
}

const safeWeaponName = (k: string) => {
  try {
    return weaponName(k as WeaponKey)
  } catch {
    return k
  }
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

const typeName = (t: string) => weaponTypeLabel(t).toLowerCase()

function WeaponEditor({ ed }: { ed: Ed }) {
  const d = ed.draft
  const used = ed.usedByTeams
  const status =
    d.status === 'off'
      ? 'off'
      : used.length
        ? `${d.status === 'active' ? 'active' : 'used'} in ${used.length} ${used.length === 1 ? 'team' : 'teams'}`
        : d.status
  return (
    <Page gap={16}>
      <WorkshopHeader
        ed={ed}
        context={`Weapon · ${d.rarity}★ ${typeName(d.weaponType)} · ${status}`}
        badges={d.goWeaponKey ? <Badge tone="neutral">stands in for {safeWeaponName(d.goWeaponKey)}</Badge> : undefined}
      />
      <IssuesNotice issues={ed.validation.issues} />
      <WorkshopColumns
        asideBasis={300}
        main={
          <>
            <WeaponCard ed={ed} />
            <PassiveCard ed={ed} />
          </>
        }
        aside={
          <>
            <EngineCard ed={ed} />
            <WielderConfigCard ed={ed} />
            <UsedByCard ed={ed} />
            <NoteCard value={d.notes} onChange={(notes) => ed.update((x) => ({ ...x, notes }))} />
          </>
        }
      />
    </Page>
  )
}

// ---------------------------------------------------------------------------
// weapon card: type, rarity, Lv 90 stats, passive name, stands in for
// ---------------------------------------------------------------------------

const SUBSTAT_OPTIONS: SelectOption[] = [
  { value: 'none', label: 'None' },
  // statLabel already ends in "%" for percent stats ("ATK%"); the unit hint is only for the others
  ...WEAPON_SUBSTAT_KEYS.map((k) => ({
    value: k,
    label: statLabel(k),
    hint: isPercentKey(k) && !statLabel(k).endsWith('%') ? '%' : undefined,
  })),
]

function WeaponCard({ ed }: { ed: Ed }) {
  const d = ed.draft
  const v = ed.validation
  const missing = useMemo(() => engineMissingWeapons(d.weaponType), [d.weaponType])
  const goOptions: SelectOption[] = useMemo(
    () => [
      { value: 'none', label: 'None' },
      ...standInKeys(missing, d.goWeaponKey, safeWeaponName).map((k) => ({
        value: k,
        textValue: safeWeaponName(k),
        label: (
          <span className="inline-flex min-w-0 items-center gap-2">
            <WeaponIcon weaponKey={k} size={20} className="rounded-[5px]" />
            <span className="truncate">{safeWeaponName(k)}</span>
          </span>
        ),
        hint: (missing as readonly string[]).includes(k) ? undefined : 'in the engine now',
      })),
    ],
    [missing, d.goWeaponKey],
  )
  const goStats = useMemo(() => (d.goWeaponKey ? goWeaponLv90(d.goWeaponKey) : undefined), [d.goWeaponKey])
  const conflicts = typeConflicts(d, ed.teams, ed.allItems)
  const substatOptions =
    d.substat && !SUBSTAT_OPTIONS.some((o) => o.value === d.substat?.key)
      ? [...SUBSTAT_OPTIONS, { value: d.substat.key, label: d.substat.key }]
      : SUBSTAT_OPTIONS
  return (
    <WsCard title="Weapon">
      <div className="flex flex-wrap items-start gap-4">
        <Field label="Weapon type" className="min-w-[300px] flex-[2_1_420px]" error={issueAt(v, 'weaponType')}>
          <Segmented
            aria-label="Weapon type"
            fullWidth
            value={d.weaponType}
            onValueChange={(t) => ed.update((x) => withWeaponType(x, t))}
            options={WEAPON_TYPES.map((t) => ({ value: t, label: weaponTypeLabel(t) }))}
          />
        </Field>
        <Field label="Rarity" className="w-[180px]" error={issueAt(v, 'rarity')}>
          <Segmented
            aria-label="Rarity"
            fullWidth
            value={String(d.rarity) as '3' | '4' | '5'}
            onValueChange={(r) => ed.update((x) => ({ ...x, rarity: r === '3' ? 3 : r === '4' ? 4 : 5 }))}
            options={[
              { value: '3', label: '3★' },
              { value: '4', label: '4★' },
              { value: '5', label: '5★' },
            ]}
          />
        </Field>
      </div>
      {conflicts.length > 0 && (
        <span role="status" className="text-12 leading-[1.45] text-warn">
          {conflicts.map((c) => `${memberName(c.member, ed)} (${c.team.name}, ${typeName(c.type)})`).join(', ')}{' '}
          {conflicts.length === 1 ? 'wields' : 'wield'} this weapon but cannot use a {typeName(d.weaponType)}: their
          teams report it, and the next change to such a team puts the member back on the equipped weapon.
        </span>
      )}
      <div className="flex flex-wrap items-start gap-4">
        <Field label="Base ATK at Lv 90" className="w-[160px]" error={issueAt(v, 'baseAtk')}>
          <NumberInput
            value={d.baseAtk}
            min={1}
            max={2000}
            align="left"
            format={(n) => fmt(n, 2)}
            onValueChange={(n) => ed.update((x) => ({ ...x, baseAtk: n ?? x.baseAtk }))}
          />
        </Field>
        <Field
          label="Secondary stat at Lv 90"
          className="min-w-[200px] flex-[1_1_220px]"
          error={issueAt(v, 'substat.key')}
        >
          <Select
            value={d.substat?.key ?? 'none'}
            onValueChange={(k) => ed.update((x) => withSubstatKey(x, k === 'none' ? null : k))}
            options={substatOptions}
          />
        </Field>
        {d.substat && (
          <Field label="Value" className="w-[140px]" error={issueAt(v, 'substat.value')}>
            <NumberInput
              value={d.substat.value}
              min={0}
              max={1000}
              step={0.1}
              align="left"
              format={(n) => fmt(n, 2)}
              trailing={isPercentKey(d.substat.key) ? '%' : undefined}
              onValueChange={(n) => ed.update((x) => withSubstatValue(x, n ?? 0))}
            />
          </Field>
        )}
      </div>
      <Field label="Passive name" error={issueAt(v, 'passiveName')}>
        <Input
          value={d.passiveName}
          placeholder="e.g. Oath of the Lightbearer"
          onChange={(e) => ed.update((x) => ({ ...x, passiveName: e.target.value }))}
        />
      </Field>
      <div className="flex flex-col gap-2">
        <Field
          label="Stands in for GO weapon"
          error={issueAt(v, 'goWeaponKey')}
          hint={
            missing.length === 0
              ? `Every GO ${typeName(d.weaponType)} is in the engine.`
              : "Used automatically, while this weapon is active, for members who have that GO weapon equipped (the engine does not have it): at that weapon's refinement, with these Lv 90 values."
          }
        >
          <Select
            value={d.goWeaponKey ?? 'none'}
            onValueChange={(k) => ed.update((x) => withGoWeapon(x, k === 'none' ? null : k))}
            options={goOptions}
          />
        </Field>
        {d.goWeaponKey && goStats && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              size="sm"
              disabled={hasLv90Stats(d, goStats)}
              onClick={() => ed.update((x) => withLv90Stats(x, goStats))}
            >
              Use {safeWeaponName(d.goWeaponKey)}'s Lv 90 stats
            </Button>
            <span className="text-12 text-muted">
              {hasLv90Stats(d, goStats) ? 'Same as this weapon' : lv90StatsText(goStats)}
            </span>
          </div>
        )}
      </div>
    </WsCard>
  )
}

// ---------------------------------------------------------------------------
// passive: effect groups with R1–R5 values
// ---------------------------------------------------------------------------

function PassiveCard({ ed }: { ed: Ed }) {
  const d = ed.draft
  const v = ed.validation
  const groups = d.passive
  const charOptions = useCharacterOptions(ed.allItems, false)
  const setGroups = (passive: WeaponPassiveEffect[]) => ed.update((x) => ({ ...x, passive }))
  const cardError = v.issues.find((i) => i.path === 'passive')?.message
  return (
    <WsCard title="Passive" meta={d.passiveName || undefined} gap={10}>
      <span className="text-12 leading-[1.45] text-muted">
        Every effect has a value per refinement (R1–R5); a team member wields the weapon at one refinement.
      </span>
      {groups.length === 0 && (
        <span className="text-13 text-muted">
          No passive yet: the weapon only gives its base ATK and secondary stat.
        </span>
      )}
      {groups.map((g, i) => {
        const path = `passive.${i}`
        const change = (n: WeaponPassiveEffect) => setGroups(groups.map((x, j) => (j === i ? n : x)))
        return (
          <GroupEditor
            key={i}
            validation={v}
            path={path}
            part="passive"
            index={i}
            group={g}
            count={groups.length}
            charOptions={charOptions}
            holder="wielder"
            effects={
              <PassiveEffects group={g} path={path} validation={v} onChange={(effects) => change({ ...g, effects })} />
            }
            onChange={change}
            onRemove={() => setGroups(groups.filter((_, j) => j !== i))}
          />
        )
      })}
      {cardError && <span className="text-12 text-danger">{cardError}</span>}
      <Button
        variant="dashed"
        size="sm"
        className="self-start"
        onClick={() => setGroups([...groups, NEW_PASSIVE_GROUP])}
      >
        + add effect group
      </Button>
    </WsCard>
  )
}

function PassiveEffects({
  group,
  path,
  validation,
  onChange,
}: {
  group: WeaponPassiveEffect
  path: string
  validation: ValidationResult
  onChange: (effects: WeaponPassiveStat[]) => void
}) {
  return (
    <>
      {group.effects.map((e, j) => (
        <PassiveStatRow
          key={j}
          effect={e}
          enemyOnly={group.scope === 'enemy'}
          timing={group.timing}
          path={`${path}.effects.${j}`}
          validation={validation}
          onChange={(n) => onChange(group.effects.map((x, k) => (k === j ? n : x)))}
          onRemove={() => onChange(group.effects.filter((_, k) => k !== j))}
        />
      ))}
      {group.effects.length === 0 && <span className="text-12 text-muted">Game text only: not simulated.</span>}
      <Button
        variant="dashed"
        size="sm"
        className="self-start"
        onClick={() => onChange([...group.effects, newPassiveStat(group.scope === 'enemy')])}
      >
        + add effect
      </Button>
    </>
  )
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${fmt(n, 2)}`

/** One passive effect: stat, time window, a value for each refinement and "fill R2–R5 from R1". */
function PassiveStatRow({
  effect,
  enemyOnly,
  timing,
  path,
  validation: v,
  onChange,
  onRemove,
}: {
  effect: WeaponPassiveStat
  enemyOnly: boolean
  timing: Pick<BuffTiming, 'kind'>
  path: string
  validation: ValidationResult
  onChange: (e: WeaponPassiveStat) => void
  onRemove: () => void
}) {
  const pct = isPercentKey(effect.stat)
  const options = statOptions(enemyOnly, timing.kind === 'triggered')
  const known = options.some((o) => o.value === effect.stat)
  const label = statLabel(effect.stat)
  const error = issueAt(v, path)
  return (
    <div className="flex flex-col gap-1.5 rounded-chip bg-raised p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Stat"
          className="flex-[1_1_200px] text-13"
          invalid={!!issueAt(v, `${path}.stat`)}
          value={effect.stat}
          onValueChange={(stat) => onChange({ ...effect, stat })}
          options={known ? options : [{ value: effect.stat, label: effect.stat }, ...options]}
        />
        <WindowButton effect={effect} timing={timing} onChange={onChange} />
        <IconButton label="Remove effect" icon={<IconClose size={14} />} onClick={onRemove} />
      </div>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="sr-only">{label} by refinement</legend>
        <div className="grid grid-cols-5 gap-1.5">
          {REFINEMENTS.map((r, k) => (
            <div key={r} className="flex min-w-0 flex-col gap-0.5">
              <span aria-hidden className="px-1 text-11 font-semibold text-muted">
                R{r}
              </span>
              <NumberInput
                aria-label={`${label} at R${r}`}
                size="sm"
                className="min-w-0"
                inputClassName="font-extrabold"
                value={effect.values[k] ?? 0}
                format={signed}
                trailing={pct ? '%' : undefined}
                invalid={!!issueAt(v, `${path}.values.${k}`)}
                onValueChange={(n) => onChange(withRefinementValue(effect, k, n ?? 0))}
              />
            </div>
          ))}
        </div>
      </fieldset>
      <Button
        variant="ghost"
        size="xs"
        className="self-start"
        disabled={isFilledFromR1(effect)}
        onClick={() => onChange(fillFromR1(effect))}
      >
        Fill R2–R5 from R1 (+25% per refinement)
      </Button>
      {error && <span className="text-12 text-danger">{error}</span>}
    </div>
  )
}

function windowNote(e: Pick<WeaponPassiveStat, 'window'>, timing: Pick<BuffTiming, 'kind'>): string {
  if (e.window)
    return e.window.fromS === 0
      ? `first ${fmt(e.window.toS, 1)} s only`
      : `from ${fmt(e.window.fromS, 1)} s to ${fmt(e.window.toS, 1)} s`
  return timing.kind === 'permanent' ? 'always' : 'while active'
}

function withoutWindow(e: WeaponPassiveStat): WeaponPassiveStat {
  const { window: _w, ...rest } = e
  return rest
}

/** The effect's optional time window (seconds after the group starts), like the buff screen's effect rows. */
function WindowButton({
  effect,
  timing,
  onChange,
}: {
  effect: WeaponPassiveStat
  timing: Pick<BuffTiming, 'kind'>
  onChange: (e: WeaponPassiveStat) => void
}) {
  const note = windowNote(effect, timing)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="min-w-0 flex-[0_1_140px] text-left text-12 text-muted hover:text-text"
          aria-label={`Time window: ${note} (edit)`}
        >
          {note}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label="Time window" className="w-[280px]">
        <div className="flex flex-col gap-3">
          <span className="text-12 leading-[1.45] text-muted">
            Limit the effect to part of the group's duration (seconds after it starts). Without a window it lasts as
            long as the group.
          </span>
          <div className="flex gap-2">
            <Field label="From (s)">
              <NumberInput
                size="sm"
                value={effect.window?.fromS ?? 0}
                min={0}
                max={600}
                step={0.5}
                onValueChange={(n) => onChange({ ...effect, window: { fromS: n ?? 0, toS: effect.window?.toS ?? 4 } })}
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
            <Button size="sm" variant="ghost" className="self-start" onClick={() => onChange(withoutWindow(effect))}>
              Whole duration
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ---------------------------------------------------------------------------
// aside: engine support, config for one wielder, used by
// ---------------------------------------------------------------------------

/** The engine's extension version and whether it runs beta weapons (undefined while loading). */
function useBetaWeaponEngine() {
  const engineOsim = useEngineOsim()
  const engineOk = engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, BETA_WEAPONS_MIN_OSIM)
  return { engineOsim, engineOk }
}

function EngineCard({ ed }: { ed: Ed }) {
  const d = ed.draft
  const { engineOsim, engineOk } = useBetaWeaponEngine()
  const support = engineSupport(d, {
    engineHasOsim: engineOsim === undefined ? undefined : engineOsim !== null,
    engineHasBetaWeapons: engineOk,
    engineHasTeamConditions:
      engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, TEAM_CONDITIONS_MIN_OSIM),
    engineHasEffectExtras:
      engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, EFFECT_EXTRAS_MIN_OSIM),
  })
  return (
    <WsCard title="Engine equivalent" gap={10}>
      <SupportRow title="Optimize by target" line={support.formula} />
      <SupportRow title="Simulation" line={support.simulation} />
      {engineOk === false && (
        <span role="status" className="text-12 leading-[1.45] text-warn">
          This engine build ({engineOsim ? `optimized-sim ${engineOsim}` : 'plain gcsim'}) is older than{' '}
          {BETA_WEAPONS_MIN_OSIM}: members who wield a beta weapon are reported instead of simulated. Rebuild the engine
          (npm run build:wasm).
        </span>
      )}
    </WsCard>
  )
}

function WielderConfigCard({ ed }: { ed: Ed }) {
  const d: CustomWeapon = ed.draft
  const owned = useCharacters()
  const inventory = useInventory()
  const keys = useMemo(
    () =>
      wielderKeys(
        owned.map((c) => c.key),
        d.weaponType,
      ),
    [owned, d.weaponType],
  )
  const [picked, setPicked] = useState<CharacterKey | undefined>(undefined)
  const sample = SAMPLE_WIELDER[d.weaponType]
  const wielder: CharacterKey =
    picked && keys.includes(picked) ? picked : keys.includes(sample) ? sample : (keys[0] ?? sample)
  const [refine, setRefine] = useState<Refinement>(1)
  const label = characterName(wielder)
  const gcsimKey = memberGcsimKeys([wielder], inventory)[wielder] ?? wielder.toLowerCase()
  const preview = useMemo(
    () => wielderPreview(d, refine, { member: wielder, gcsimKey, label }),
    [d, refine, wielder, gcsimKey, label],
  )
  return (
    <WsCard title="Config for one wielder" gap={10}>
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label="Wielder"
          size="sm"
          className="min-w-[120px] flex-1"
          value={wielder}
          onValueChange={(k) => setPicked(k as CharacterKey)}
          options={keys.map((k) => ({ value: k, label: characterName(k) }))}
        />
        <Segmented
          aria-label="Refinement"
          size="sm"
          value={String(refine)}
          onValueChange={(r) => setRefine(clampRefinement(Number(r)))}
          options={REFINEMENTS.map((r) => ({ value: String(r), label: `R${r}` }))}
          className="shrink-0"
        />
      </div>
      <ConfigLines lines={preview.lines} label="Lines sent to the simulation" tone="jade" />
      <span className="text-12 leading-[1.45] text-muted">
        Lines for {label} wielding it at R{refine}: the weapon line replaces {label}'s equipped weapon in the setup
        region, the passive goes in the experiment region. The engine uses the Lv 90 values whatever the level.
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

function UsedByCard({ ed }: { ed: Ed }) {
  const d = ed.draft
  const uses = ed.teams
    .map((team) => ({ team, members: membersUsingWeapon(team, d.id) }))
    .filter((u) => u.members.length > 0)
  const memberText = (m: MemberKey, refinement: number | undefined) => {
    const type = memberWeaponType(m, ed.allItems)
    const clash = type && type !== d.weaponType ? ` (${typeName(type)} user: cannot wield it)` : ''
    return `${memberName(m, ed)} R${refinement ?? 1}${clash}`
  }
  return (
    <WsCard
      title="Used by"
      meta={uses.length ? `${uses.length} ${uses.length === 1 ? 'team' : 'teams'}` : undefined}
      gap={8}
    >
      {uses.length === 0 ? (
        <span className="text-13 leading-[1.45] text-muted">
          Not used yet. On a team page, pick it as a member's weapon.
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
              <span className="text-12 text-muted">
                {members.map((m) => memberText(m, team.weaponOverrides?.[m]?.refinement)).join(', ')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {d.goWeaponKey && (
        <span className="text-12 leading-[1.45] text-muted">
          Members who have {safeWeaponName(d.goWeaponKey)} equipped also get it while it is active, in every team; they
          are not listed here.
        </span>
      )}
    </WsCard>
  )
}
