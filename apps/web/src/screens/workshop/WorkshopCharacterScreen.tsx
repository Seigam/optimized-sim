// Workshop › Custom character (EN-Workshop-Character): basics from a template, base stats,
// talent multipliers per group, passives linked to buffs, engine support, simulation values
// (frames, particles, energy, cooldowns), the team defaults, the artifact stats ("Stats") and what each team gets
// ("Stats in teams").
import { allCharacterKeys, type CharacterKey } from '@genshin-optimizer/gi/consts'
import type { CustomCharacter, CustomCharacterSetup, CustomHit, CustomPassive, Element, TalentGroup } from '@osim/core'
import { characterName, isGameCharacterKey, isTravelerKey } from '@osim/inventory'
import { type EngineCharacterFacts, engineCharacterFacts } from '@osim/keymap'
import {
  Badge,
  Button,
  cn,
  ElementDot,
  elementColor,
  Field,
  IconButton,
  IconChevronDown,
  IconClose,
  IconMore,
  Input,
  inputBoxClass,
  Notice,
  NumberInput,
  Page,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  Select,
  type SelectOption,
  Table,
  TBody,
  Td,
  THead,
  Th,
  Tr,
} from '@osim/ui'
import {
  ASCENSION_STAT_KEYS,
  customCharacterLevel,
  customCharacterSetup,
  defaultWeaponFor,
  ELEMENTS,
  ELEMENTS_WITH_PHYSICAL,
  elementLabel,
  engineSupport,
  ICD_TAGS,
  newCustomCharacter,
  newPermanentBuff,
  PLUNGES,
  regionLabel,
  setupStats,
  statLabel,
  talentTable,
  templateFacts,
  WEAPON_TYPES,
} from '@osim/workshop'
import { useNavigate } from '@tanstack/react-router'
import { type ReactNode, useMemo, useState } from 'react'
import { saveWorkshopItem, useInventory } from '../../data'
import { memberStatSource } from '../team/memberStats'
import { StatsCard } from './StatsCard'
import { StatsInTeamsCard, type TeamStatsEntry } from './StatsInTeamsCard'
import { useTeamScripts } from './statsData'
import { addUpTeams, memberKeyOf, sameStats, statsCopySources, teamsWithMember } from './statsModel'
import {
  ConfigLines,
  fmt,
  IssuesNotice,
  issueAt,
  NoteCard,
  relativeTime,
  SupportRow,
  toSaveDraft,
  useWorkshopEditor,
  WorkshopColumns,
  type WorkshopEditor,
  WorkshopEditorFallback,
  WorkshopHeader,
  WsCard,
} from './shared'

export function WorkshopCharacterScreen() {
  const ed = useWorkshopEditor('character')
  if (ed.state !== 'ready') return <WorkshopEditorFallback kind="character" state={ed.state} />
  return <CharacterEditor ed={ed} />
}

const GROUPS: { value: TalentGroup; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'charged', label: 'Charged' },
  { value: 'plunge', label: 'Plunge' },
  { value: 'skill', label: 'Skill' },
  { value: 'burst', label: 'Burst' },
]
const LEVELS = [9, 10, 13]
const SCALING_LABEL = { atk: 'ATK', hp: 'HP', def: 'DEF', em: 'EM' } as const
const WEAPON_LABEL: Record<string, string> = {
  sword: 'Sword',
  claymore: 'Claymore',
  polearm: 'Polearm',
  bow: 'Bow',
  catalyst: 'Catalyst',
}
const ASC_SHORT: Record<string, string> = {
  hp_: 'HP%',
  atk_: 'ATK%',
  def_: 'DEF%',
  critRate_: 'CRIT Rate',
  critDMG_: 'CRIT DMG',
  enerRech_: 'ER',
  heal_: 'Healing',
  eleMas: 'EM',
}
const ascLabel = (k: string) => ASC_SHORT[k] ?? statLabel(k).replace(' Bonus', '')
const PASSIVE_KEYS: CustomPassive['key'][] = ['A1', 'A4', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']

const TEMPLATE_OPTIONS: SelectOption[] = [
  { value: 'none', label: 'No template' },
  ...allCharacterKeys
    .filter((k) => !isTravelerKey(k) && isGameCharacterKey(k) && templateFacts(k))
    .map((k) => ({ value: k, label: characterName(k), dot: elementColor(templateFacts(k)?.element) }))
    .sort((a, b) => a.label.localeCompare(b.label)),
]

function CharacterEditor({ ed }: { ed: WorkshopEditor<'character'> }) {
  const d = ed.draft
  const v = ed.validation
  const set = (patch: Partial<CustomCharacter>) => ed.update((x) => ({ ...x, ...patch }))
  const setStats = (patch: Partial<CustomCharacter['stats']>) => set({ stats: { ...d.stats, ...patch } })
  const setSim = (patch: Partial<CustomCharacter['simulation']>) => set({ simulation: { ...d.simulation, ...patch } })
  const support = engineSupport(d)
  const template = d.base.template
  const changed = useMemo(() => changedFields(d), [d])
  const saved = ed.stored ? `version ${ed.stored.version} · saved ${relativeTime(ed.stored.updatedAt)}` : ''

  const fillFromTemplate = () => {
    if (!template) return
    const t = newCustomCharacter(template)
    set({
      base: t.base,
      stats: t.stats,
      talents: { ...d.talents, normal: t.talents.normal, charged: t.talents.charged, plunge: t.talents.plunge },
      simulation: {
        ...d.simulation,
        burstCost: t.simulation.burstCost,
        skillCooldownS: t.simulation.skillCooldownS,
        burstCooldownS: t.simulation.burstCooldownS,
        particles: { ...d.simulation.particles, element: t.base.element },
      },
    })
  }

  if (d.engineCharacter !== undefined) return <EngineCharacterEditor ed={ed} saved={saved} />

  return (
    <Page gap={16}>
      <WorkshopHeader
        ed={ed}
        context={`Custom character · ${saved}${ed.usedByTeams.length ? ` · in ${ed.usedByTeams.join(', ')}` : ''}`}
      />
      <IssuesNotice issues={v.issues} />
      <WorkshopColumns
        asideBasis={280}
        main={
          <>
            <WsCard title="Basics">
              <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
                <Field label="Element" error={issueAt(v, 'base.element')}>
                  <Select
                    value={d.base.element}
                    onValueChange={(element) =>
                      set({ base: { ...d.base, element: element as CustomCharacter['base']['element'] } })
                    }
                    options={ELEMENTS.map((e) => ({ value: e, label: elementLabel(e), dot: elementColor(e) }))}
                  />
                </Field>
                <Field label="Weapon" error={issueAt(v, 'base.weapon')}>
                  <Select
                    value={d.base.weapon}
                    onValueChange={(weapon) =>
                      set({ base: { ...d.base, weapon: weapon as CustomCharacter['base']['weapon'] } })
                    }
                    options={WEAPON_TYPES.map((w) => ({ value: w, label: WEAPON_LABEL[w] ?? w }))}
                  />
                </Field>
                <Field label="Rarity">
                  <Select
                    value={String(d.base.rarity)}
                    onValueChange={(r) => set({ base: { ...d.base, rarity: r === '4' ? 4 : 5 } })}
                    options={[
                      { value: '5', label: '5★' },
                      { value: '4', label: '4★' },
                    ]}
                  />
                </Field>
                <Field label="Template" error={issueAt(v, 'base.template')}>
                  <Select
                    value={template ?? 'none'}
                    onValueChange={(k) =>
                      ed.update((x) => {
                        const { template: _t, ...rest } = x.base
                        return { ...x, base: k === 'none' ? rest : { ...rest, template: k as CharacterKey } }
                      })
                    }
                    options={TEMPLATE_OPTIONS}
                  />
                </Field>
                <Field label="HP (Lv 90)" error={issueAt(v, 'stats.hp')}>
                  <NumberInput
                    value={d.stats.hp}
                    min={1}
                    align="left"
                    format={(n) => fmt(n)}
                    onValueChange={(n) => setStats({ hp: n ?? d.stats.hp })}
                  />
                </Field>
                <Field label="ATK (Lv 90)" error={issueAt(v, 'stats.atk')}>
                  <NumberInput
                    value={d.stats.atk}
                    min={1}
                    align="left"
                    format={(n) => fmt(n)}
                    onValueChange={(n) => setStats({ atk: n ?? d.stats.atk })}
                  />
                </Field>
                <Field label="DEF (Lv 90)" error={issueAt(v, 'stats.def')}>
                  <NumberInput
                    value={d.stats.def}
                    min={1}
                    align="left"
                    format={(n) => fmt(n)}
                    onValueChange={(n) => setStats({ def: n ?? d.stats.def })}
                  />
                </Field>
                <Field label="Ascension stat" error={issueAt(v, 'stats.ascensionStat')}>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          inputBoxClass('md', !!issueAt(v, 'stats.ascensionStat')),
                          'w-full justify-between text-left font-semibold',
                        )}
                      >
                        <span className="truncate">
                          {ascLabel(d.stats.ascensionStat.key)} {fmt(d.stats.ascensionStat.value, 2)}
                          {d.stats.ascensionStat.key.endsWith('_') ? '%' : ''}
                        </span>
                        <IconChevronDown size={12} className="shrink-0 text-muted" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent aria-label="Ascension stat" className="w-[260px]">
                      <div className="flex flex-col gap-2.5">
                        <Field label="Stat">
                          <Select
                            size="sm"
                            value={d.stats.ascensionStat.key}
                            onValueChange={(key) => setStats({ ascensionStat: { ...d.stats.ascensionStat, key } })}
                            options={ASCENSION_STAT_KEYS.map((k) => ({ value: k, label: statLabel(k) }))}
                          />
                        </Field>
                        <Field label="Value at level 90">
                          <NumberInput
                            size="sm"
                            value={d.stats.ascensionStat.value}
                            min={0}
                            trailing={d.stats.ascensionStat.key.endsWith('_') ? '%' : undefined}
                            onValueChange={(n) =>
                              setStats({ ascensionStat: { ...d.stats.ascensionStat, value: n ?? 0 } })
                            }
                          />
                        </Field>
                      </div>
                    </PopoverContent>
                  </Popover>
                </Field>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-12 text-muted">
                <span>
                  {template
                    ? `Started from the ${characterName(template)} template${changed.length ? `; changed fields: ${changed.join(', ')}` : '; nothing changed yet'}.`
                    : 'No template: frames use typical values for the weapon type.'}
                </span>
                {template && (
                  <Button size="xs" variant="ghost" onClick={fillFromTemplate}>
                    Fill from {characterName(template)}
                  </Button>
                )}
              </div>
            </WsCard>
            <TalentCard ed={ed} />
            <PassivesCard ed={ed} />
            <CharacterStats ed={ed} />
          </>
        }
        aside={
          <>
            <WsCard title="Engine support">
              <SupportRow stacked title="Optimize by target" line={support.formula} />
              <SupportRow stacked title="Simulation" line={support.simulation} />
            </WsCard>
            <WsCard title="For simulation" gap={10}>
              <FrameRow
                label="Normal attack (each step)"
                value={d.simulation.frames.attack}
                onChange={(f) => setSim({ frames: withFrame(d.simulation.frames, 'attack', f) })}
              />
              <FrameRow
                label="Charged attack"
                value={d.simulation.frames.charge}
                onChange={(f) => setSim({ frames: withFrame(d.simulation.frames, 'charge', f) })}
              />
              <FrameRow
                label="Skill"
                value={d.simulation.frames.skill}
                onChange={(f) => setSim({ frames: withFrame(d.simulation.frames, 'skill', f) })}
              />
              <FrameRow
                label="Burst"
                value={d.simulation.frames.burst}
                onChange={(f) => setSim({ frames: withFrame(d.simulation.frames, 'burst', f) })}
              />
              <Field layout="inline" label="Skill particles" error={issueAt(v, 'simulation.particles')}>
                <NumberInput
                  className="w-[96px]"
                  size="sm"
                  value={d.simulation.particles.skill}
                  min={0}
                  max={20}
                  step={0.5}
                  onValueChange={(n) => setSim({ particles: { ...d.simulation.particles, skill: n ?? 0 } })}
                />
              </Field>
              <Field layout="inline" label="Burst energy" error={issueAt(v, 'simulation.burstCost')}>
                <NumberInput
                  className="w-[96px]"
                  size="sm"
                  value={d.simulation.burstCost}
                  min={1}
                  max={200}
                  onValueChange={(n) => setSim({ burstCost: n ?? 60 })}
                />
              </Field>
              <Field layout="inline" label="Skill cooldown" error={issueAt(v, 'simulation.skillCooldownS')}>
                <NumberInput
                  className="w-[96px]"
                  size="sm"
                  value={d.simulation.skillCooldownS}
                  min={0}
                  max={600}
                  step={0.5}
                  format={(n) => `${fmt(n, 2)} s`}
                  onValueChange={(n) => setSim({ skillCooldownS: n ?? 0 })}
                />
              </Field>
              <Field layout="inline" label="Burst cooldown" error={issueAt(v, 'simulation.burstCooldownS')}>
                <NumberInput
                  className="w-[96px]"
                  size="sm"
                  value={d.simulation.burstCooldownS}
                  min={0}
                  max={600}
                  step={0.5}
                  format={(n) => `${fmt(n, 2)} s`}
                  onValueChange={(n) => setSim({ burstCooldownS: n ?? 0 })}
                />
              </Field>
              <span className="text-12 leading-[1.45] text-muted">
                Blank durations are taken from{' '}
                {template ? `the ${characterName(template)} template` : 'typical values for the weapon'}. Custom
                characters are not as accurate as real characters: no hold skills, stances, infusions, shields or heals,
                and particles come only from the skill.
              </span>
            </WsCard>
            <SetupCard ed={ed} />
            <NoteCard value={d.notes} onChange={(notes) => set({ notes })} />
          </>
        }
      />
    </Page>
  )
}

// ---------------------------------------------------------------------------
// bound to a built-in engine character (Pingmo …)
// ---------------------------------------------------------------------------

/**
 * A Workshop character simulated by a built-in engine character Genshin Optimizer lacks (`engineCharacter`): the
 * engine's facts read-only, the team setup editable; the generic talents / passives / frames are collapsed (not used).
 */
function EngineCharacterEditor({ ed, saved }: { ed: WorkshopEditor<'character'>; saved: string }) {
  const d = ed.draft
  const key = d.engineCharacter ?? ''
  const facts = engineCharacterFacts(key)
  const name = facts?.name ?? key
  const support = engineSupport(d)
  return (
    <Page gap={16}>
      <WorkshopHeader
        ed={ed}
        context={`Beta character from the engine · ${saved}${ed.usedByTeams.length ? ` · in ${ed.usedByTeams.join(', ')}` : ''}`}
        badges={<Badge tone="jade">engine: {key}</Badge>}
      />
      <Notice tone="info">
        Simulated by the engine's built-in {name} (beta kit). Talents, frames and passives below are not used.
      </Notice>
      <IssuesNotice issues={ed.validation.issues} />
      <WorkshopColumns
        asideBasis={280}
        main={
          <>
            <WsCard title={`${name} in the engine`} meta="read-only · level 90/90">
              {facts ? (
                <EngineFacts facts={facts} />
              ) : (
                <span className="text-13 text-danger">The simulation engine has no character “{key}”.</span>
              )}
              <span className="text-12 leading-[1.45] text-muted">
                {name}'s kit (talents, constellations, passives, energy, frames) is the engine's own, from the beta
                data; see the engine notes for estimates. Level, constellation, talent levels, weapon and set come from
                “Team defaults” (a team can override the weapon and set on its Overview); artifact stats from “Stats”
                and the team's script (see “Stats in teams”). The formula engine (optimize by target) does not have{' '}
                {name}; {name} still counts as a {facts?.regions.map(regionLabel).join(' / ') || 'regionless'} member
                for teammates' team conditions.
              </span>
            </WsCard>
            <CharacterStats ed={ed} />
            <details className="group rounded-card border-[1.5px] border-dashed border-line-strong">
              <summary className="cursor-pointer list-none px-4 py-3 text-13 font-semibold text-muted hover:text-text">
                <span className="inline-flex items-center gap-1.5">
                  <IconChevronDown size={12} className="-rotate-90 transition-transform group-open:rotate-0" />
                  Generic custom-character data (talents, passives) — not used while {name} is simulated by the engine
                </span>
              </summary>
              <div className="flex flex-col gap-4 px-2 pb-2">
                <TalentCard ed={ed} />
                <PassivesCard ed={ed} />
              </div>
            </details>
          </>
        }
        aside={
          <>
            <WsCard title="Engine support">
              <SupportRow stacked title="Optimize by target" line={support.formula} />
              <SupportRow stacked title="Simulation" line={support.simulation} />
            </WsCard>
            <SetupCard ed={ed} />
            <NoteCard value={d.notes} onChange={(notes) => ed.update((x) => ({ ...x, notes }))} />
          </>
        }
      />
    </Page>
  )
}

/** The engine catalog's level 90/90 facts as a read-only grid. */
function EngineFacts({ facts }: { facts: EngineCharacterFacts }) {
  const asc = facts.ascensionStat
  const rows: [string, ReactNode][] = [
    [
      'Element',
      <span key="e" className="inline-flex items-center gap-1.5">
        <ElementDot element={facts.element} size={8} />
        {elementLabel(facts.element)}
      </span>,
    ],
    ['Weapon', WEAPON_LABEL[facts.weapon] ?? facts.weapon],
    ['Rarity', `${facts.rarity}★`],
    ['Region', facts.regions.map(regionLabel).join(' / ') || 'none'],
    ['HP', fmt(facts.hp)],
    ['ATK', fmt(facts.atk)],
    ['DEF', fmt(facts.def)],
    ['Ascension stat', asc ? `${ascLabel(asc.key)} ${fmt(asc.value, 2)}${asc.key.endsWith('_') ? '%' : ''}` : 'none'],
    ['Burst energy', facts.burstEnergy !== undefined ? fmt(facts.burstEnergy) : '—'],
    [
      'gcsim key',
      <code key="k" className="font-mono text-12">
        {facts.key}
      </code>,
    ],
  ]
  return (
    <dl className="m-0 grid gap-x-4 gap-y-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-col gap-0.5">
          <dt className="text-12 text-muted">{label}</dt>
          <dd className="m-0 text-14 font-semibold text-text">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function withFrame(
  frames: CustomCharacter['simulation']['frames'],
  key: keyof CustomCharacter['simulation']['frames'],
  f: number | undefined,
) {
  const { [key]: _old, ...rest } = frames
  return f === undefined ? rest : { ...rest, [key]: f }
}

/** A duration in seconds stored as frames (blank = template). */
function FrameRow({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | undefined
  onChange: (frames: number | undefined) => void
}) {
  return (
    <Field layout="inline" label={label}>
      <NumberInput
        className="w-[96px]"
        size="sm"
        nullable
        placeholder="template"
        value={value === undefined ? null : Math.round((value / 60) * 100) / 100}
        min={0}
        max={20}
        step={0.05}
        format={(n) => `${n.toFixed(2)} s`}
        onValueChange={(n) => onChange(n == null ? undefined : Math.round(n * 60))}
      />
    </Field>
  )
}

/** Which parts differ from the template's own data. */
function changedFields(d: CustomCharacter): string[] {
  if (!d.base.template) return []
  const t = newCustomCharacter(d.base.template)
  const out: string[] = []
  if (d.base.element !== t.base.element) out.push('element')
  if (d.base.weapon !== t.base.weapon) out.push('weapon')
  if (d.base.rarity !== t.base.rarity) out.push('rarity')
  if (JSON.stringify(d.stats) !== JSON.stringify(t.stats)) out.push('stats')
  if (JSON.stringify(d.talents) !== JSON.stringify(t.talents)) out.push('multipliers')
  return out
}

// ---------------------------------------------------------------------------
// talents
// ---------------------------------------------------------------------------

const curveOf = (g: TalentGroup) => (g === 'skill' || g === 'burst' ? 'elemental' : 'normal')

function TalentCard({ ed }: { ed: WorkshopEditor<'character'> }) {
  const d = ed.draft
  const v = ed.validation
  const [group, setGroup] = useState<TalentGroup>('normal')
  const hits = d.talents[group]
  const setHits = (next: CustomHit[]) => ed.update((x) => ({ ...x, talents: { ...x.talents, [group]: next } }))
  const setHit = (i: number, h: CustomHit) => setHits(hits.map((x, j) => (j === i ? h : x)))
  const defaultEle: Element =
    group === 'skill' || group === 'burst' || d.base.weapon === 'catalyst' ? d.base.element : 'physical'
  const groupError = issueAt(v, `talents.${group}`)
  return (
    <WsCard
      title="Talent multipliers"
      gap={10}
      actions={
        <Segmented
          aria-label="Talent"
          size="sm"
          value={group}
          onValueChange={setGroup}
          options={GROUPS.map((g) => ({ ...g, label: `${g.label}${d.talents[g.value].length ? '' : ' ·'}` }))}
        />
      }
    >
      <Table density="sm" minWidth={640}>
        <THead>
          <Tr>
            <Th style={{ width: '28%' }}>Hit</Th>
            <Th style={{ width: '13%' }}>Scaling</Th>
            {LEVELS.map((l) => (
              <Th key={l} align="right" style={{ width: '14%' }}>
                Lv {l}
              </Th>
            ))}
            <Th style={{ width: '13%' }}>ICD</Th>
            <Th>
              <span className="sr-only">Actions</span>
            </Th>
          </Tr>
        </THead>
        <TBody>
          {hits.map((h, i) => (
            <HitRow
              key={i}
              hit={h}
              group={group}
              error={issueAt(v, `talents.${group}.${i}`)}
              onChange={(n) => setHit(i, n)}
              onRemove={() => setHits(hits.filter((_, j) => j !== i))}
            />
          ))}
          {hits.length === 0 && (
            <Tr>
              <Td colSpan={7} muted>
                No {group} hits.
              </Td>
            </Tr>
          )}
        </TBody>
      </Table>
      {groupError && <span className="text-12 text-danger">{groupError}</span>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="dashed"
          size="sm"
          onClick={() =>
            setHits([
              ...hits,
              {
                name: `${GROUPS.find((g) => g.value === group)?.label} hit ${hits.length + 1}`,
                scaling: [
                  {
                    stat: 'atk',
                    values: talentTable(group === 'skill' || group === 'burst' ? 1.5 : 0.5, 1, curveOf(group)),
                  },
                ],
                element: defaultEle,
                icd: group === 'plunge' ? 'none' : group,
              },
            ])
          }
        >
          + add row
        </Button>
        <span className="text-12 text-muted">Editing one level fills the others with the standard talent curve.</span>
      </div>
    </WsCard>
  )
}

function HitRow({
  hit,
  group,
  error,
  onChange,
  onRemove,
}: {
  hit: CustomHit
  group: TalentGroup
  error: string | undefined
  onChange: (h: CustomHit) => void
  onRemove: () => void
}) {
  const setScaling = (si: number, patch: Partial<CustomHit['scaling'][number]>) =>
    onChange({ ...hit, scaling: hit.scaling.map((s, j) => (j === si ? { ...s, ...patch } : s)) })
  return (
    <Tr>
      <Th scope="row">
        <input
          aria-label="Hit name"
          value={hit.name}
          onChange={(e) => onChange({ ...hit, name: e.target.value })}
          className="w-full rounded-chip-sm border border-transparent bg-transparent px-1 py-0.5 font-semibold text-text outline-none hover:border-line focus:border-jade"
        />
        {(hit.count ?? 1) > 1 && <span className="block px-1 text-11 font-normal text-muted">× {hit.count} hits</span>}
        {error && <span className="block px-1 text-11 font-normal text-danger">{error}</span>}
      </Th>
      <Td>
        <div className="flex flex-col gap-1">
          {hit.scaling.map((s, si) => (
            <select
              key={si}
              aria-label={`Scaling ${si + 1}`}
              value={s.stat}
              onChange={(e) => {
                if (e.target.value === 'remove') onChange({ ...hit, scaling: hit.scaling.filter((_, j) => j !== si) })
                else setScaling(si, { stat: e.target.value as 'atk' })
              }}
              className="h-7 rounded-chip-sm border border-line bg-bg px-1 text-12 font-semibold text-text"
            >
              {Object.entries(SCALING_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {si > 0 ? `+ ${l}` : l}
                </option>
              ))}
              {si > 0 && <option value="remove">remove</option>}
            </select>
          ))}
          {hit.scaling.length < 3 && (
            <button
              type="button"
              className="self-start text-11 text-muted hover:text-text"
              onClick={() =>
                onChange({
                  ...hit,
                  scaling: [...hit.scaling, { stat: 'em', values: talentTable(1, 1, curveOf(group)) }],
                })
              }
            >
              + stat
            </button>
          )}
        </div>
      </Td>
      {LEVELS.map((lv) => (
        <Td key={lv} align="right">
          <div className="flex flex-col items-end gap-1">
            {hit.scaling.map((s, si) => {
              const value = s.values[Math.min(lv, s.values.length) - 1] ?? 0
              return (
                <NumberInput
                  key={si}
                  aria-label={`${hit.name} ${SCALING_LABEL[s.stat]} at level ${lv}`}
                  size="sm"
                  className="h-7 w-[84px] px-1.5 text-13"
                  value={Math.round(value * 10000) / 100}
                  format={(n) => `${n.toFixed(1)}%`}
                  min={0}
                  max={5000}
                  onValueChange={(n) => setScaling(si, { values: talentTable((n ?? 0) / 100, lv, curveOf(group)) })}
                />
              )
            })}
          </div>
        </Td>
      ))}
      <Td>
        <select
          aria-label="ICD"
          value={hit.icd}
          onChange={(e) => onChange({ ...hit, icd: e.target.value })}
          className="h-7 rounded-chip-sm border border-line bg-bg px-1 text-12 font-semibold text-text"
        >
          {ICD_TAGS.map((t) => (
            <option key={t} value={t}>
              {t === 'none' ? 'no ICD' : t}
            </option>
          ))}
        </select>
      </Td>
      <Td>
        <div className="flex items-center justify-end gap-0.5">
          <HitDetails hit={hit} group={group} onChange={onChange} />
          <IconButton label={`Remove ${hit.name}`} size="sm" icon={<IconClose size={12} />} onClick={onRemove} />
        </div>
      </Td>
    </Tr>
  )
}

function HitDetails({
  hit,
  group,
  onChange,
}: {
  hit: CustomHit
  group: TalentGroup
  onChange: (h: CustomHit) => void
}) {
  const opt = <K extends keyof CustomHit>(key: K, value: CustomHit[K] | undefined) => {
    const { [key]: _old, ...rest } = hit
    onChange(value === undefined ? (rest as CustomHit) : { ...hit, [key]: value })
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton label={`More about ${hit.name}`} size="sm" icon={<IconMore size={14} />} />
      </PopoverTrigger>
      <PopoverContent aria-label={`${hit.name} details`} align="end" className="w-[300px]">
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Element" className="col-span-2">
            <Select
              size="sm"
              value={hit.element}
              onValueChange={(e) => onChange({ ...hit, element: e as Element })}
              options={ELEMENTS_WITH_PHYSICAL.map((e) => ({ value: e, label: elementLabel(e), dot: elementColor(e) }))}
            />
          </Field>
          <Field label="Hit frame" hint="after the action starts">
            <NumberInput
              size="sm"
              nullable
              placeholder="template"
              value={hit.hitFrame ?? null}
              min={0}
              max={3600}
              onValueChange={(n) => opt('hitFrame', n == null ? undefined : Math.round(n))}
            />
          </Field>
          <Field label="Gauge (×100)" hint="25 = 1U">
            <NumberInput
              size="sm"
              nullable
              placeholder="25"
              value={hit.durability ?? null}
              min={0}
              max={100}
              onValueChange={(n) => opt('durability', n ?? undefined)}
            />
          </Field>
          <Field label="Repeat count">
            <NumberInput
              size="sm"
              nullable
              placeholder="1"
              value={hit.count ?? null}
              min={1}
              max={600}
              onValueChange={(n) => opt('count', n == null || n <= 1 ? undefined : Math.round(n))}
            />
          </Field>
          <Field label="Interval (frames)">
            <NumberInput
              size="sm"
              nullable
              placeholder="—"
              value={hit.intervalFrames ?? null}
              min={1}
              max={3600}
              onValueChange={(n) => opt('intervalFrames', n == null ? undefined : Math.round(n))}
            />
          </Field>
          {group === 'normal' && (
            <Field label="Step" hint="same step = same attack">
              <NumberInput
                size="sm"
                nullable
                placeholder="own"
                value={hit.step ?? null}
                min={1}
                max={20}
                onValueChange={(n) => opt('step', n == null ? undefined : Math.round(n))}
              />
            </Field>
          )}
          {group === 'plunge' && (
            <Field label="Plunge">
              <Select
                size="sm"
                value={hit.plunge ?? 'auto'}
                onValueChange={(p) => opt('plunge', p === 'auto' ? undefined : (p as CustomHit['plunge']))}
                options={[{ value: 'auto', label: 'from the name' }, ...PLUNGES.map((p) => ({ value: p, label: p }))]}
              />
            </Field>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ---------------------------------------------------------------------------
// passives
// ---------------------------------------------------------------------------

function PassivesCard({ ed }: { ed: WorkshopEditor<'character'> }) {
  const d = ed.draft
  const navigate = useNavigate()
  const buffs = ed.allItems.filter((i) => i.kind === 'buff')
  const setPassives = (passives: CustomPassive[]) => ed.update((x) => ({ ...x, passives }))
  const setPassive = (i: number, p: CustomPassive) => setPassives(d.passives.map((x, j) => (j === i ? p : x)))
  const link = async (i: number, p: CustomPassive, value: string) => {
    const { buffId: _b, bakedIn: _k, ...rest } = p
    if (value === 'none') setPassive(i, rest)
    else if (value === 'baked') setPassive(i, { ...rest, bakedIn: true })
    else if (value === 'new') {
      const b = await saveWorkshopItem({
        ...newPermanentBuff(),
        name: `${d.name} · ${p.key}`,
        source: d.source,
        verified: d.verified,
        notes: p.text,
        appliesTo: { character: 'self' as CharacterKey },
        effects: [{ stat: 'atk_', value: 10 }],
      })
      // save the link (and the character's other edits) before opening the new buff
      const passives = d.passives.map((x, j) => (j === i ? { ...rest, buffId: b.id } : x))
      await saveWorkshopItem(toSaveDraft({ ...d, passives }))
      void navigate({ to: '/workshop/$kind/$itemId', params: { kind: 'buff', itemId: b.id } })
    } else setPassive(i, { ...rest, buffId: value })
  }
  const used = new Set(d.passives.map((p) => p.key))
  return (
    <WsCard title="Passives and constellations" gap={8}>
      {d.passives.map((p, i) => {
        const buff = p.buffId ? buffs.find((b) => b.id === p.buffId) : undefined
        const state = buff ? 'buff' : p.bakedIn ? 'baked' : 'none'
        return (
          <div key={i} className="flex flex-wrap items-center gap-3 rounded-tile-sm bg-raised px-2.5 py-2">
            <select
              aria-label="Passive"
              value={p.key}
              onChange={(e) => setPassive(i, { ...p, key: e.target.value as CustomPassive['key'] })}
              className="w-[52px] shrink-0 border-0 bg-transparent font-extrabold text-jade"
            >
              {PASSIVE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <Input
              aria-label={`${p.key} text`}
              size="sm"
              weight="normal"
              className="min-w-[200px] flex-1 border-transparent bg-transparent"
              placeholder="What it does (for you; the engine uses the linked buff)"
              value={p.text}
              onChange={(e) => setPassive(i, { ...p, text: e.target.value })}
            />
            <Badge tone={state === 'buff' ? 'jade' : state === 'baked' ? 'neutral' : 'warn'}>
              {state === 'buff' ? 'buff defined' : state === 'baked' ? 'baked into multiplier' : 'undefined'}
            </Badge>
            <Select
              aria-label={`${p.key} effect`}
              size="sm"
              variant="ghost"
              className="w-[170px]"
              value={state === 'buff' ? (p.buffId ?? 'none') : state}
              onValueChange={(val) => void link(i, p, val)}
              options={[
                { value: 'none', label: 'Not defined' },
                { value: 'baked', label: 'Baked into multiplier' },
                ...buffs.map((b) => ({ value: b.id, label: b.name, hint: 'buff' })),
                { value: 'new', label: '+ New buff for this passive' },
              ]}
            />
            <IconButton
              label={`Remove ${p.key}`}
              size="sm"
              icon={<IconClose size={12} />}
              onClick={() => setPassives(d.passives.filter((_, j) => j !== i))}
            />
          </div>
        )
      })}
      <Button
        variant="dashed"
        size="sm"
        className="self-start"
        disabled={used.size >= PASSIVE_KEYS.length}
        onClick={() => setPassives([...d.passives, { key: PASSIVE_KEYS.find((k) => !used.has(k)) ?? 'C1', text: '' }])}
      >
        + add passive
      </Button>
      <span className="text-12 leading-[1.45] text-muted">
        A linked buff is attached when the character starts: A1 / A4 always, C1–C6 from that constellation. Use “The
        character itself” as the buff's target.
      </span>
    </WsCard>
  )
}

// ---------------------------------------------------------------------------
// team setup
// ---------------------------------------------------------------------------

/** The draft's team setup with `patch` applied. */
const withSetup = (ed: WorkshopEditor<'character'>, patch: Partial<CustomCharacterSetup>) =>
  ed.update((x) => ({ ...x, simulation: { ...x.simulation, setup: { ...(x.simulation.setup ?? {}), ...patch } } }))

/** "Stats" and "Stats in teams" (both editors): the Workshop stats setting and what each team gets. */
function CharacterStats({ ed }: { ed: WorkshopEditor<'character'> }) {
  const d = ed.draft
  const saved = ed.stored ?? d
  const member = memberKeyOf(d.id)
  const teams = useMemo(() => teamsWithMember(ed.teams, member), [ed.teams, member])
  const teamIds = useMemo(() => teams.map((t) => t.id), [teams])
  const scripts = useTeamScripts(teamIds)
  const gender = useInventory().gender
  const items = ed.allItems
  const entries = useMemo(
    (): TeamStatsEntry[] =>
      teams.map((team) => {
        // undefined while loading (also for a team the last query did not cover yet)
        const script = scripts === undefined || !(team.id in scripts) ? undefined : (scripts[team.id] ?? null)
        let source: TeamStatsEntry['source']
        try {
          source =
            script === undefined
              ? undefined
              : memberStatSource({ team, member, rotation: script?.versions.at(-1)?.rotation ?? '', items, gender })
        } catch {
          source = undefined
        }
        return { team, script, source }
      }),
    [teams, scripts, member, items, gender],
  )
  const before = setupStats(saved)
  const after = setupStats(d)
  return (
    <>
      <StatsCard
        name={d.name}
        element={d.base.element}
        setup={d.simulation.setup ?? {}}
        onChange={(patch) => withSetup(ed, patch)}
        copySources={statsCopySources(entries)}
        addUpTeams={addUpTeams(entries)}
        error={issueAt(ed.validation, 'simulation.setup.customStats') ?? issueAt(ed.validation, 'simulation.setup.stats')}
      />
      <StatsInTeamsCard
        name={d.name}
        element={d.base.element}
        member={member}
        item={saved}
        items={items}
        entries={entries}
        workshopChange={sameStats(before, after) ? undefined : { before, after }}
      />
    </>
  )
}

function SetupCard({ ed }: { ed: WorkshopEditor<'character'> }) {
  const d = ed.draft
  const s: CustomCharacterSetup = d.simulation.setup ?? {}
  const setSetup = (patch: Partial<CustomCharacterSetup>) => withSetup(ed, patch)
  const talents = s.talents ?? [9, 9, 9]
  const lines = customCharacterSetup(d, 1).lines
  return (
    <WsCard title="Team defaults" gap={10}>
      <span className="text-12 leading-[1.45] text-muted">
        What every team with {d.name} gets unless it overrides it: a team can pick another weapon or set on its
        Overview, and add stats in its script. Artifact stats: see “Stats”.
      </span>
      <Field layout="inline" label="Level" aside={`max ${customCharacterLevel(s).max}`}>
        <NumberInput
          className="w-[96px]"
          size="sm"
          value={customCharacterLevel(s).level}
          min={1}
          max={100}
          onValueChange={(n) => setSetup({ level: Math.min(100, Math.max(1, Math.round(n ?? 90))) })}
        />
      </Field>
      <Field layout="inline" label="Constellation">
        <NumberInput
          className="w-[96px]"
          size="sm"
          value={s.cons ?? 0}
          min={0}
          max={6}
          onValueChange={(n) => setSetup({ cons: Math.round(n ?? 0) })}
        />
      </Field>
      <Field layout="inline" label="Talents (NA / E / Q)">
        <div className="flex gap-1">
          {talents.map((t, i) => (
            <NumberInput
              key={i}
              aria-label={['Normal attack level', 'Skill level', 'Burst level'][i]}
              size="sm"
              className="w-[44px] px-1.5"
              value={t}
              min={1}
              max={15}
              onValueChange={(n) => {
                const next = [...talents] as [number, number, number]
                next[i] = Math.round(n ?? 9)
                setSetup({ talents: next })
              }}
            />
          ))}
        </div>
      </Field>
      <Field layout="inline" label="Weapon (gcsim key)">
        <Input
          size="sm"
          className="w-[150px]"
          placeholder={defaultWeaponFor(d.base.weapon)}
          value={s.weapon ?? ''}
          onChange={(e) => setSetup({ weapon: e.target.value.trim().toLowerCase() })}
        />
      </Field>
      <Field layout="inline" label="Refinement">
        <NumberInput
          className="w-[96px]"
          size="sm"
          value={s.refine ?? 3}
          min={1}
          max={5}
          onValueChange={(n) => setSetup({ refine: Math.round(n ?? 3) })}
        />
      </Field>
      <Field layout="inline" label="4-piece set (gcsim key)">
        <Input
          size="sm"
          className="w-[150px]"
          placeholder="none"
          value={s.set ?? ''}
          onChange={(e) => setSetup({ set: e.target.value.trim().toLowerCase() })}
        />
      </Field>
      <ConfigLines lines={lines} label={d.engineCharacter ? 'Setup lines' : 'Setup lines (slot 1)'} />
    </WsCard>
  )
}
