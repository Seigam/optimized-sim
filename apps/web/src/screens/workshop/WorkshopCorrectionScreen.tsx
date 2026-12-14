// Workshop › Character fix: corrections to a character the engine already has (estimated data, beta changes).
// The kit (live or the engine's opt-in beta kit, when talents.json lists one: BetaKitCard), base stats, talent
// multipliers (the engine's own tables, /engine/talents.json), constellations (built-in effect on/off + extra Workshop
// buffs from that constellation) and burst energy, each next to the built-in value with "edited" markers and resets. Global: an active fix applies to every team with the character (simulation via
// engine/OSIM.md §5.5, formula via @osim/inventory where it can). No design mockup: follows the other Workshop screens.
import { allCharacterKeys } from '@genshin-optimizer/gi/consts'
import {
  BETA_KIT_MIN_OSIM,
  type CharacterCorrection,
  CORRECTIONS_MIN_OSIM,
  type EngineTalentTable,
  osimVersionAtLeast,
} from '@osim/core'
import {
  type CharacterKey,
  characterElement,
  characterName,
  computeTalentLevels,
  type FormulaTableReport,
  getDisplayGender,
  isGameCharacterKey,
} from '@osim/inventory'
import {
  Badge,
  Button,
  Card,
  CharacterAvatar,
  cn,
  Dot,
  ElementBadge,
  Field,
  IconButton,
  IconClose,
  IconRefresh,
  Input,
  Notice,
  NumberInput,
  Page,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  Select,
  Spinner,
  Switch,
  Table,
  TBody,
  Td,
  THead,
  Th,
  Tr,
} from '@osim/ui'
import {
  ASCENSION_STAT_KEYS,
  BASE_STAT_LABEL,
  BASE_STATS,
  type BaseStatKey,
  CONSTELLATIONS,
  type ConsKey,
  correctionDefaults,
  correctionOf,
  correctionTableIssues,
  engineSupport,
  hasEngineEffect,
  isEmptyCorrection,
  manifestBetaKit,
  manifestTables,
  newCorrection,
  newPermanentBuff,
  normalizeCorrection,
  round2,
  setTableRow,
  statLabel,
  tableRows,
  tablesEqual,
} from '@osim/workshop'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import {
  saveWorkshopItem,
  useAllWorkshopItems,
  useCharacter,
  useCharacters,
  useEngineOsim,
  useFormulaCorrections,
  useInventoryVersion,
  useTalentsManifest,
} from '../../data'
import { BetaKitCard } from './BetaKitCard'
import {
  fmt,
  IssuesNotice,
  NoteCard,
  relativeTime,
  SupportRow,
  useWorkshopEditor,
  WorkshopColumns,
  type WorkshopEditor,
  WorkshopEditorFallback,
  WorkshopHeader,
  WsCard,
} from './shared'

type Fix = CharacterCorrection
type Ed = WorkshopEditor<'correction'>

export function WorkshopCorrectionScreen() {
  const { itemId } = useParams({ strict: false }) as { itemId?: string }
  if (itemId === 'new') return <CorrectionPicker />
  return <CorrectionRoute />
}

function CorrectionRoute() {
  const ed = useWorkshopEditor('correction')
  if (ed.state !== 'ready') return <WorkshopEditorFallback kind="correction" state={ed.state} />
  return <CorrectionEditor ed={ed} />
}

const safe = <T,>(fn: () => T): T | undefined => {
  try {
    return fn()
  } catch {
    return undefined
  }
}
const nameOf = (k: string) => safe(() => characterName(k as CharacterKey)) ?? k
const PCT = [1, 2, 3].map((d) => new Intl.NumberFormat('en', { maximumFractionDigits: d, useGrouping: false }))
/** Percent for table cells: 1 decimal from 100%, 2 from 1%, 3 below (fits the 15-level grid). */
const fmtCell = (p: number) =>
  `${(PCT[Math.abs(p) >= 100 ? 0 : Math.abs(p) >= 1 ? 1 : 2] as Intl.NumberFormat).format(p)}%`
const pct = (frac: number) => fmtCell(frac * 100)
const ascText = (a: { key: string; value: number }) =>
  `${statLabel(a.key)} ${fmt(a.value, 2)}${a.key.endsWith('_') ? '%' : ''}`

// ---------------------------------------------------------------------------
// picker ("+ New" → which character)
// ---------------------------------------------------------------------------

const FIXABLE: readonly CharacterKey[] = allCharacterKeys
  .filter((k) => isGameCharacterKey(k) && correctionDefaults(k) !== undefined)
  .sort((a, b) => nameOf(a).localeCompare(nameOf(b)))

function CorrectionPicker() {
  const navigate = useNavigate()
  const all = useAllWorkshopItems()
  const owned = useCharacters()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const ownedKeys = useMemo(() => new Set<string>(owned.map((c) => c.key)), [owned])
  const q = query.trim().toLowerCase()
  const match = (k: CharacterKey) => !q || nameOf(k).toLowerCase().includes(q) || k.toLowerCase().includes(q)
  const mine = FIXABLE.filter((k) => ownedKeys.has(k) && match(k))
  const others = FIXABLE.filter((k) => !ownedKeys.has(k) && match(k))
  const pick = async (k: CharacterKey) => {
    if (busy || !all) return
    const existing = correctionOf(k, all)
    if (existing) {
      void navigate({
        to: '/workshop/$kind/$itemId',
        params: { kind: 'correction', itemId: existing.id },
        replace: true,
      })
      return
    }
    setBusy(true)
    try {
      const item = await saveWorkshopItem(newCorrection(k))
      void navigate({ to: '/workshop/$kind/$itemId', params: { kind: 'correction', itemId: item.id }, replace: true })
    } finally {
      setBusy(false)
    }
  }
  const grid = (keys: readonly CharacterKey[]) => (
    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2 p-0">
      {keys.map((k) => {
        const has = all ? correctionOf(k, all) : undefined
        return (
          <li key={k}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void pick(k)}
              className="flex w-full items-center gap-2.5 rounded-tile-sm bg-raised px-2.5 py-2 text-left text-13 font-semibold text-text hover:bg-line disabled:opacity-50"
            >
              <CharacterAvatar
                charKey={k}
                name={nameOf(k)}
                element={safe(() => characterElement(k))}
                size={32}
                gender={getDisplayGender()}
              />
              <span className="min-w-0 flex-1 truncate">{nameOf(k)}</span>
              {has && <Badge tone="jade">has a fix</Badge>}
            </button>
          </li>
        )
      })}
    </ul>
  )
  return (
    <Page gap={16}>
      <header>
        <div className="text-13 text-muted">Workshop / Character fix</div>
        <h1 className="m-0 mt-0.5 text-28 font-extrabold">Which character do you want to fix?</h1>
        <p className="m-0 mt-1 max-w-[760px] text-13 leading-[1.5] text-muted">
          A fix corrects a character the engine already has — base stats, talent multipliers, constellations, energy, or
          the engine's beta kit where it has one — for every team with that character. One fix per character: picking
          one that already has a fix opens it.
        </p>
      </header>
      <Field label="Search" className="max-w-[360px]">
        <Input
          type="search"
          size="sm"
          weight="normal"
          placeholder="Name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
      </Field>
      {mine.length > 0 && (
        <WsCard title="Your characters" meta={mine.length}>
          {grid(mine)}
        </WsCard>
      )}
      <WsCard title={mine.length ? 'Other characters' : 'Characters'} meta={others.length}>
        {others.length ? grid(others) : <p className="m-0 text-13 text-muted">No character matches “{query}”.</p>}
      </WsCard>
    </Page>
  )
}

// ---------------------------------------------------------------------------
// editor
// ---------------------------------------------------------------------------

/** Field setters that keep the stored correction minimal (normalizeCorrection: no empty parts). */
function useFix(ed: Ed) {
  const d = ed.draft
  const up = (fn: (x: Fix) => Fix) => ed.update((x) => normalizeCorrection(fn(x)))
  return {
    d,
    setBase: (k: BaseStatKey, v: number | undefined) =>
      up((x) => {
        const base = { ...(x.base ?? {}) }
        if (v === undefined) delete base[k]
        else base[k] = v
        return { ...x, base }
      }),
    setAscension: (a: Fix['ascensionStat']) =>
      up((x) => {
        const { ascensionStat: _a, ...rest } = x
        return a ? { ...rest, ascensionStat: a } : rest
      }),
    setTable: (name: string, values: unknown | undefined) =>
      up((x) => {
        const talents = { ...(x.talents ?? {}) }
        if (values === undefined) delete talents[name]
        else talents[name] = values
        return { ...x, talents }
      }),
    setCons: (n: ConsKey, entry: { builtIn: boolean; buffIds: string[] }) =>
      up((x) => ({ ...x, cons: { ...(x.cons ?? {}), [n]: entry } })),
    setEnergy: (v: number | undefined) =>
      up((x) => {
        const { energyCost: _e, ...rest } = x
        return v === undefined ? rest : { ...rest, energyCost: v }
      }),
    setBetaKit: (on: boolean) =>
      up((x) => {
        const { betaKit: _k, ...rest } = x
        return on ? { ...rest, betaKit: true } : rest
      }),
  }
}

/** The same correction with every correction field removed (the built-in character, live kit), name / note / status kept. */
function emptied(d: Fix): Fix {
  const { base: _b, ascensionStat: _a, talents: _t, cons: _c, energyCost: _e, betaKit: _k, ...rest } = d
  return rest
}

/** The Kit card when the engine has a beta kit for the character (or the fix has it on); nothing otherwise. */
function KitCard({ ed, name, teams }: { ed: Ed; name: string; teams: number }) {
  const d = ed.draft
  const manifest = useTalentsManifest()
  const engineOsim = useEngineOsim()
  const { setBetaKit } = useFix(ed)
  const kit = manifest.state === 'ready' ? manifestBetaKit(manifest.manifest, d.character) : undefined
  const on = d.betaKit === true
  if (!kit && !on) return null
  return (
    <BetaKitCard
      name={name}
      kit={kit}
      loading={manifest.state === 'loading'}
      on={on}
      teams={teams}
      active={d.status === 'active'}
      engineOsim={engineOsim}
      onChange={setBetaKit}
    />
  )
}

function CorrectionEditor({ ed }: { ed: Ed }) {
  const d = ed.draft
  const key = d.character
  const name = nameOf(key)
  const element = safe(() => characterElement(key))
  const defaults = useMemo(() => correctionDefaults(key), [key])
  const engineOsim = useEngineOsim()
  const engineOk = engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, CORRECTIONS_MIN_OSIM)
  const support = engineSupport(d, {
    engineHasOsim: engineOsim === undefined ? undefined : engineOsim !== null,
    engineHasCorrections: engineOk,
    engineHasBetaKits: engineOsim === undefined ? undefined : osimVersionAtLeast(engineOsim, BETA_KIT_MIN_OSIM),
  })
  const teams = ed.teams.filter((t) => t.members.includes(key))
  const saved = ed.stored ? `version ${ed.stored.version} · saved ${relativeTime(ed.stored.updatedAt)}` : ''
  const storedEmpty = ed.stored ? isEmptyCorrection(ed.stored) : true
  const { setEnergy } = useFix(ed)

  return (
    <Page gap={16}>
      <WorkshopHeader
        ed={ed}
        hideDuplicate
        context={`Character fix · ${name} · ${saved}`}
        actions={
          <Button
            size="lg"
            variant="ghost"
            icon={<IconRefresh size={16} />}
            disabled={ed.saving || (storedEmpty && !ed.dirty)}
            title="Saves the built-in character as a new version (undo it from History)"
            onClick={() => void ed.commit(emptied(d), 'Reset to the built-in values (saved as a new version)')}
          >
            Reset everything to default
          </Button>
        }
      />
      <IssuesNotice issues={ed.validation.issues} />
      <CharacterBanner ed={ed} name={name} element={element} teams={teams.length} />
      {engineOk === false && hasEngineEffect(d) && d.status === 'active' && (
        <Notice tone="warn">
          This engine build ({engineOsim ? `optimized-sim ${engineOsim}` : 'plain gcsim'}) cannot apply character fixes
          (needs {CORRECTIONS_MIN_OSIM}). While this fix is active, teams with {name} report it instead of running.
          Rebuild the engine (npm run build:wasm) or switch the fix off.
        </Notice>
      )}
      <KitCard ed={ed} name={name} teams={teams.length} />
      <WorkshopColumns
        asideBasis={300}
        main={
          <>
            <BaseStatsCard ed={ed} defaults={defaults} />
            <ConstellationsCard ed={ed} name={name} />
          </>
        }
        aside={
          <>
            <WsCard title="Engine support">
              <SupportRow stacked title="Optimize by target (formula)" line={support.formula} />
              <SupportRow stacked title="Simulation" line={support.simulation} />
            </WsCard>
            <WsCard title="Burst energy" gap={10}>
              <EditedRow
                edited={d.energyCost !== undefined}
                builtIn={defaults?.energyCost !== undefined ? fmt(defaults.energyCost) : '—'}
                onReset={() => setEnergy(undefined)}
                label="Energy cost"
              >
                <NumberInput
                  aria-label="Energy cost"
                  size="sm"
                  className="w-[96px]"
                  value={d.energyCost ?? defaults?.energyCost ?? null}
                  nullable
                  placeholder="built-in"
                  min={1}
                  max={200}
                  onValueChange={(n) =>
                    setEnergy(n == null || n === defaults?.energyCost ? undefined : Math.round(n * 100) / 100)
                  }
                />
              </EditedRow>
              <span className="text-12 leading-[1.45] text-muted">
                Simulation only (the formula has no energy). The built-in value is GO's; the engine uses its own copy.
              </span>
            </WsCard>
            <TeamsCard teams={teams} name={name} active={d.status === 'active'} />
            <NoteCard value={d.notes} onChange={(notes) => ed.update((x) => ({ ...x, notes }))} />
          </>
        }
      />
      <TalentsCard ed={ed} />
    </Page>
  )
}

function CharacterBanner({
  ed,
  name,
  element,
  teams,
}: {
  ed: Ed
  name: string
  element: string | undefined
  teams: number
}) {
  const d = ed.draft
  const owned = useCharacter(d.character)
  const text =
    d.status === 'active'
      ? `Applies to every team with ${name}${teams ? ` (${teams} ${teams === 1 ? 'team' : 'teams'})` : ''}: in the simulation, and in the formula where it can.`
      : d.status === 'draft'
        ? 'Draft: saved, but not applied anywhere. Set it Active to apply it to every team with the character.'
        : 'Off: not applied anywhere.'
  return (
    <Card padding="md" className="flex-row flex-wrap items-center gap-3.5">
      <CharacterAvatar charKey={d.character} name={name} element={element} size={56} gender={getDisplayGender()} />
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-18 font-extrabold">{name}</strong>
          {element && <ElementBadge element={element} />}
          {owned && <Badge tone="neutral">yours · C{owned.constellation}</Badge>}
          {isEmptyCorrection(d) && <Badge tone="outline">no changes</Badge>}
        </div>
        <span className={cn('text-13 leading-[1.45]', d.status === 'active' ? 'text-text-2' : 'text-warn')}>
          {text}
        </span>
      </div>
      {owned && (
        <Link
          to="/characters/$charKey"
          params={{ charKey: d.character }}
          className="text-13 font-semibold text-jade hover:underline"
        >
          Open {name}
        </Link>
      )}
    </Card>
  )
}

/** A value with its built-in counterpart, an "edited" marker and a reset button. */
function EditedRow({
  label,
  builtIn,
  edited,
  onReset,
  children,
}: {
  label: ReactNode
  builtIn: ReactNode
  edited: boolean
  onReset: () => void
  children: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="flex min-w-[110px] items-center gap-1.5 text-13 font-semibold text-text-2">
        {edited && <Dot color="var(--color-jade)" size={7} aria-hidden />}
        {label}
      </span>
      {children}
      <span className="text-12 text-muted">built-in {builtIn}</span>
      {edited && <Badge tone="jade">edited</Badge>}
      {edited && (
        <IconButton
          label={`Reset ${typeof label === 'string' ? label : 'value'} to default`}
          size="sm"
          icon={<IconRefresh size={13} />}
          onClick={onReset}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// base stats
// ---------------------------------------------------------------------------

function BaseStatsCard({ ed, defaults }: { ed: Ed; defaults: ReturnType<typeof correctionDefaults> }) {
  const { d, setBase, setAscension } = useFix(ed)
  if (!defaults)
    return (
      <WsCard title="Base stats">
        <Notice tone="warn">GO has no data for this character, so its built-in base stats are unknown.</Notice>
      </WsCard>
    )
  const asc = d.ascensionStat
  const ascBuiltIn = defaults.ascensionStat
  return (
    <WsCard title="Base stats" meta="level 90 (A6)">
      <Table density="sm" minWidth={520}>
        <THead>
          <Tr>
            <Th style={{ width: '22%' }}>Stat</Th>
            <Th align="right" style={{ width: '20%' }}>
              Built-in
            </Th>
            <Th style={{ width: '30%' }}>Value</Th>
            <Th align="right" style={{ width: '14%' }}>
              Change
            </Th>
            <Th>
              <span className="sr-only">Reset</span>
            </Th>
          </Tr>
        </THead>
        <TBody>
          {BASE_STATS.map((k) => {
            const builtIn = round2(defaults[k])
            const v = d.base?.[k]
            const edited = v !== undefined
            const change = edited ? (v / defaults[k] - 1) * 100 : 0
            return (
              <Tr key={k}>
                <Th scope="row" nowrap>
                  <span className="flex items-center gap-1.5">
                    {edited && <Dot color="var(--color-jade)" size={7} aria-hidden />}Base {BASE_STAT_LABEL[k]}
                  </span>
                </Th>
                <Td align="right" muted>
                  {fmt(builtIn, 2)}
                </Td>
                <Td>
                  <NumberInput
                    aria-label={`Base ${BASE_STAT_LABEL[k]}`}
                    size="sm"
                    className={cn('h-8 w-[120px]', edited && 'text-jade')}
                    value={v ?? builtIn}
                    min={1}
                    max={k === 'hp' ? 100_000 : 10_000}
                    format={(n) => fmt(n, 2)}
                    onValueChange={(n) => setBase(k, n == null || Math.abs(n - builtIn) < 0.005 ? undefined : n)}
                  />
                </Td>
                <Td align="right" nowrap className={edited ? (change >= 0 ? 'text-jade' : 'text-warn') : 'text-muted'}>
                  {edited ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Badge tone="jade">edited</Badge>
                      {`${change >= 0 ? '+' : ''}${fmt(change, 1)}%`}
                    </span>
                  ) : (
                    '—'
                  )}
                </Td>
                <Td>
                  {edited && (
                    <IconButton
                      label={`Reset base ${BASE_STAT_LABEL[k]} to default`}
                      size="sm"
                      icon={<IconRefresh size={13} />}
                      onClick={() => setBase(k, undefined)}
                    />
                  )}
                </Td>
              </Tr>
            )
          })}
          <Tr>
            <Th scope="row" nowrap>
              <span className="flex items-center gap-1.5">
                {asc && <Dot color="var(--color-jade)" size={7} aria-hidden />}Ascension stat
              </span>
            </Th>
            <Td align="right" muted>
              {ascText(ascBuiltIn)}
            </Td>
            <Td colSpan={2}>
              <div className="flex items-center gap-1.5">
                <Select
                  aria-label="Ascension stat"
                  size="sm"
                  className="w-[170px]"
                  value={(asc ?? ascBuiltIn).key}
                  onValueChange={(k) => {
                    const next = { key: k, value: asc?.value ?? ascBuiltIn.value }
                    setAscension(next.key === ascBuiltIn.key && next.value === ascBuiltIn.value ? undefined : next)
                  }}
                  options={ASCENSION_STAT_KEYS.map((k) => ({ value: k, label: statLabel(k) }))}
                />
                <NumberInput
                  aria-label="Ascension stat value at A6"
                  size="sm"
                  className={cn('h-8 w-[90px]', asc && 'text-jade')}
                  value={(asc ?? ascBuiltIn).value}
                  min={0}
                  max={1000}
                  format={(n) => `${fmt(n, 2)}${(asc ?? ascBuiltIn).key.endsWith('_') ? '%' : ''}`}
                  onValueChange={(n) => {
                    const next = { key: (asc ?? ascBuiltIn).key, value: n ?? 0 }
                    setAscension(
                      next.key === ascBuiltIn.key && Math.abs(next.value - ascBuiltIn.value) < 1e-6 ? undefined : next,
                    )
                  }}
                />
              </div>
            </Td>
            <Td>
              {asc && (
                <span className="inline-flex items-center gap-1">
                  <Badge tone="jade">edited</Badge>
                  <IconButton
                    label="Reset ascension stat to default"
                    size="sm"
                    icon={<IconRefresh size={13} />}
                    onClick={() => setAscension(undefined)}
                  />
                </span>
              )}
            </Td>
          </Tr>
        </TBody>
      </Table>
      <span className="text-12 leading-[1.45] text-muted">
        Level 90 values. The engine scales every level by the same factor (your value ÷ built-in); the formula does the
        same at your character's level. A new ascension stat replaces the built-in one; lower ascensions get the same
        share as the built-in (A2 ¼ … A6 all). Shown on the Character screen too.
      </span>
    </WsCard>
  )
}

// ---------------------------------------------------------------------------
// constellations
// ---------------------------------------------------------------------------

interface ConsText {
  name: string
  text: string
}
type CharLocale = Partial<
  Record<`constellation${ConsKey}`, { name?: string; description?: Record<string, string> | string }>
>
const localeLoaders = import.meta.glob<CharLocale>(
  '../../../../../genshin-optimizer-master/libs/gi/dm-localization/assets/locales/en/char_*_gen.json',
  {
    import: 'default',
  },
)
const plain = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** GO's English constellation names and texts of a character (undefined while loading, null when unknown). */
function useConstellationTexts(key: CharacterKey): Record<ConsKey, ConsText> | null | undefined {
  const file = /^Traveler[A-Z]/.test(key) ? `char_${key}${getDisplayGender()}_gen.json` : `char_${key}_gen.json`
  const [state, setState] = useState<{ file: string; value: Record<ConsKey, ConsText> | null } | null>(null)
  useEffect(() => {
    let alive = true
    const path = Object.keys(localeLoaders).find((p) => p.endsWith(`/${file}`))
    const load = path ? localeLoaders[path] : undefined
    if (!load) {
      setState({ file, value: null })
      return
    }
    load()
      .then((loc) => {
        if (!alive) return
        const out = {} as Record<ConsKey, ConsText>
        for (const n of CONSTELLATIONS) {
          const c = loc[`constellation${n}`]
          const desc = c?.description
          out[n] = {
            name: c?.name ?? `Constellation ${n}`,
            text: plain(typeof desc === 'string' ? desc : Object.values(desc ?? {}).join(' ')),
          }
        }
        setState({ file, value: out })
      })
      .catch(() => alive && setState({ file, value: null }))
    return () => {
      alive = false
    }
  }, [file])
  return state?.file === file ? state.value : undefined
}

function ConstellationsCard({ ed, name }: { ed: Ed; name: string }) {
  const { d, setCons } = useFix(ed)
  const navigate = useNavigate()
  const texts = useConstellationTexts(d.character)
  const owned = useCharacter(d.character)
  const buffs = ed.allItems.filter((i) => i.kind === 'buff')
  const [creating, setCreating] = useState<ConsKey | null>(null)
  const entry = (n: ConsKey) => d.cons?.[n] ?? { builtIn: true, buffIds: [] }

  const createBuff = async (n: ConsKey) => {
    setCreating(n)
    try {
      const t = texts?.[n]
      const b = await saveWorkshopItem({
        ...newPermanentBuff(),
        name: `${name} C${n} · ${t?.name ?? 'extra effect'}`,
        source: d.source,
        verified: d.verified,
        notes: t?.text ?? '',
        appliesTo: { character: d.character },
        effects: [{ stat: 'atk_', value: 10 }],
      })
      const e = entry(n)
      // save the link (and the fix's other edits) before opening the new buff
      await ed.commit(
        normalizeCorrection({ ...d, cons: { ...(d.cons ?? {}), [n]: { ...e, buffIds: [...e.buffIds, b.id] } } }),
        'Saved',
        [b],
      )
      void navigate({ to: '/workshop/$kind/$itemId', params: { kind: 'buff', itemId: b.id } })
    } finally {
      setCreating(null)
    }
  }

  return (
    <WsCard title="Constellations" meta={owned ? `yours: C${owned.constellation}` : undefined} gap={8}>
      <span className="text-12 leading-[1.45] text-muted">
        Switching a built-in effect off works in the <strong className="text-text-2">simulation only</strong> — the
        formula keeps GO's own constellation code — and only switches {name}'s own effect (C3/C5 +3 included); scripts (
        <code className="font-mono">.cons</code>) and other characters still see the constellation. Extra effects are
        Workshop buffs that apply in the simulation while {name} has at least that constellation (inventory, or{' '}
        <code className="font-mono">cons=</code> in a pasted script).
      </span>
      {CONSTELLATIONS.map((n) => {
        const e = entry(n)
        const t = texts?.[n]
        const linked = e.buffIds.map((id) => ({ id, buff: buffs.find((b) => b.id === id) }))
        const available = buffs.filter((b) => !e.buffIds.includes(b.id))
        const edited = !e.builtIn || e.buffIds.length > 0
        const yours = owned ? owned.constellation >= Number(n) : undefined
        return (
          <section
            key={n}
            aria-label={`Constellation ${n}`}
            className={cn('flex flex-col gap-2 rounded-tile-sm px-3 py-2.5', edited ? 'bg-jade-tint/40' : 'bg-raised')}
          >
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
              <span className={cn('w-7 shrink-0 text-15 font-extrabold', yours === false ? 'text-muted' : 'text-jade')}>
                C{n}
              </span>
              <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2 text-13 font-bold">
                  {t?.name ?? (texts === undefined ? '…' : `Constellation ${n}`)}
                  {edited && <Badge tone="jade">edited</Badge>}
                  {!e.builtIn && <Badge tone="warn">built-in off · simulation only</Badge>}
                </span>
                {t?.text && <span className="text-12 leading-[1.45] text-muted">{t.text}</span>}
              </div>
              <Switch
                checked={e.builtIn}
                onCheckedChange={(on) => setCons(n, { ...e, builtIn: on })}
                label={
                  <>
                    <span className="sr-only">C{n} </span>Built-in effect
                  </>
                }
                className="shrink-0"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pl-10">
              <span className="text-12 text-muted">Extra effects:</span>
              {linked.length === 0 && <span className="text-12 text-muted">none</span>}
              {linked.map(({ id, buff }) => (
                <span key={id} className="inline-flex items-center gap-1">
                  {buff ? (
                    <Link
                      to="/workshop/$kind/$itemId"
                      params={{ kind: 'buff', itemId: id }}
                      className="text-12 font-semibold text-text hover:underline"
                    >
                      <Badge tone={buff.status === 'off' ? 'neutral' : 'jade'}>{buff.name}</Badge>
                    </Link>
                  ) : (
                    <Badge tone="danger">missing buff</Badge>
                  )}
                  <IconButton
                    label={`Remove ${buff?.name ?? 'missing buff'} from C${n}`}
                    size="sm"
                    icon={<IconClose size={12} />}
                    onClick={() => setCons(n, { ...e, buffIds: e.buffIds.filter((x) => x !== id) })}
                  />
                </span>
              ))}
              <Select
                aria-label={`Add an extra effect to C${n}`}
                size="sm"
                variant="ghost"
                className="w-[210px]"
                value={undefined}
                placeholder="+ Add a Workshop buff"
                onValueChange={(v) => {
                  if (v === 'new') void createBuff(n)
                  else setCons(n, { ...e, buffIds: [...e.buffIds, v] })
                }}
                options={[
                  ...available.map((b) => ({
                    value: b.id,
                    label: b.name,
                    hint: b.kind === 'buff' ? b.scope : undefined,
                  })),
                  { value: 'new', label: creating === n ? 'Creating…' : `+ New buff for C${n} (${name})` },
                ]}
              />
            </div>
          </section>
        )
      })}
    </WsCard>
  )
}

// ---------------------------------------------------------------------------
// talents
// ---------------------------------------------------------------------------

const GROUPS: { value: EngineTalentTable['group']; label: string }[] = [
  { value: 'attack', label: 'Normal attack' },
  { value: 'skill', label: 'Skill' },
  { value: 'burst', label: 'Burst' },
  { value: 'other', label: 'Other' },
]
const LEVELS = Array.from({ length: 15 }, (_, i) => i + 1)

function TalentsCard({ ed }: { ed: Ed }) {
  const { d, setTable } = useFix(ed)
  const manifest = useTalentsManifest()
  const formula = useFormulaCorrections()
  const invVersion = useInventoryVersion()
  const owned = useCharacter(d.character)
  const [group, setGroup] = useState<EngineTalentTable['group']>('burst')
  // biome-ignore lint/correctness/useExhaustiveDependencies: invVersion stands for the inventory content
  const levels = useMemo(
    () => (owned ? safe(() => computeTalentLevels(d.character)) : undefined),
    [owned, d.character, invVersion],
  )
  const entry = manifest.state === 'ready' ? manifestTables(manifest.manifest, d.character) : undefined
  const tables = entry?.tables ?? []
  const issues = entry ? correctionTableIssues(d, tables) : []
  const edited = Object.keys(d.talents ?? {})
  const report = formula.reports.get(d.character)
  const used =
    group === 'attack'
      ? levels?.auto
      : group === 'skill'
        ? levels?.skill
        : group === 'burst'
          ? levels?.burst
          : undefined

  let body: ReactNode
  if (manifest.state === 'loading') body = <Spinner label="Loading the engine's talent tables" />
  else if (manifest.state !== 'ready' || !entry)
    body = (
      <>
        <Notice tone="warn">
          {manifest.state === 'error'
            ? `The engine's talent tables could not be loaded (${manifest.message}).`
            : manifest.state === 'missing'
              ? 'This engine build has no talent tables (talents.json comes with optimized-sim 0.2.0 or newer). Rebuild the engine to edit multipliers.'
              : `The engine has no talent tables for ${nameOf(d.character)}.`}
        </Notice>
        {edited.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-13">
            <span className="text-muted">Edited tables kept in this fix:</span>
            {edited.map((n) => (
              <span key={n} className="inline-flex items-center gap-1">
                <Badge tone="jade">{n}</Badge>
                <IconButton
                  label={`Reset ${n} to default`}
                  size="sm"
                  icon={<IconRefresh size={13} />}
                  onClick={() => setTable(n, undefined)}
                />
              </span>
            ))}
          </div>
        )}
      </>
    )
  else {
    const inGroup = tables.filter((t) => t.group === group)
    body = (
      <>
        {issues.length > 0 && (
          <Notice tone="error">
            <span className="flex flex-col gap-0.5">
              <span>The engine does not accept these tables (it changed since they were edited); reset them:</span>
              {issues.map((i) => (
                <span key={i.path} className="font-normal">
                  · {i.message}
                </span>
              ))}
            </span>
          </Notice>
        )}
        {formula.manifestMissing && (
          <Notice tone="warn">The formula cannot apply talent tables without the engine's talents.json.</Notice>
        )}
        {inGroup.length === 0 ? (
          <p className="m-0 text-13 text-muted">
            No {GROUPS.find((g) => g.value === group)?.label.toLowerCase()} tables.
          </p>
        ) : (
          <Table density="sm" minWidth={1300} wrapperClassName="relative">
            <THead>
              <Tr>
                <Th style={{ width: 190 }} className="sticky left-0 z-[1] bg-card">
                  Row
                </Th>
                {LEVELS.map((l) => (
                  <Th
                    key={l}
                    align="right"
                    className={cn('px-1.5!', l === used && 'bg-jade-tint text-jade')}
                    title={l === used ? 'The level your character uses' : undefined}
                  >
                    {l === used ? `Lv ${l} ★` : `Lv ${l}`}
                  </Th>
                ))}
                <Th style={{ width: 70 }}>
                  <span className="sr-only">Actions</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {inGroup.map((t) => (
                <TableRows
                  key={t.name}
                  table={t}
                  value={d.talents?.[t.name]}
                  used={used}
                  report={report?.tables.find((r) => r.name === t.name)}
                  status={d.status}
                  onChange={(v) => setTable(t.name, v === undefined || tablesEqual(v, t.values) ? undefined : v)}
                />
              ))}
            </TBody>
          </Table>
        )}
        <span className="text-12 leading-[1.45] text-muted">
          The engine's own tables (gcsim), in % of the scaling stat (flat amounts as numbers).{' '}
          {used !== undefined ? `★ = the level your ${nameOf(d.character)} uses (C3/C5 +3 included). ` : ''}
          Only edited tables are stored. In the formula a table applies where it matches GO's data.
        </span>
      </>
    )
  }

  return (
    <WsCard
      title="Talent multipliers"
      meta={edited.length ? `${edited.length} edited` : undefined}
      gap={10}
      actions={
        entry && (
          <Segmented
            aria-label="Talent group"
            size="sm"
            value={group}
            onValueChange={setGroup}
            options={GROUPS.map((g) => {
              const n = tables.filter((t) => t.group === g.value && edited.includes(t.name)).length
              return { value: g.value, label: `${g.label}${n ? ` · ${n}` : ''}` }
            })}
          />
        )
      }
    >
      {body}
    </WsCard>
  )
}

function TableRows({
  table,
  value,
  used,
  report,
  status,
  onChange,
}: {
  table: EngineTalentTable
  value: unknown
  used: number | undefined
  report: FormulaTableReport | undefined
  status: Fix['status']
  onChange: (values: unknown | undefined) => void
}) {
  const builtInRows = tableRows(table.values)
  // flat tables (heal / shield flat amounts) are shown as numbers, multipliers as percent
  const flat = builtInRows.some((r) => r.some((v) => v > 20))
  const current = value ?? table.values
  const rows = tableRows(current)
  const edited = value !== undefined
  const formulaNote = !edited
    ? undefined
    : status !== 'active'
      ? 'formula: applies once the fix is active and saved'
      : !report
        ? 'formula: save to apply'
        : report.applied === report.rows
          ? 'formula: applied'
          : `not applied in the formula${report.applied ? ` (${report.applied} of ${report.rows} rows)` : ''}: ${report.reason ?? 'no match in GO’s data'}`
  return (
    <>
      <Tr>
        <Td colSpan={17} className="bg-subtle">
          {/* sticky so the table name stays in view while the levels scroll */}
          <span className="sticky left-2.5 flex w-fit flex-wrap items-center gap-2">
            <code className="font-mono text-12 font-semibold text-text">{table.name}</code>
            {edited && <Badge tone="jade">edited</Badge>}
            {formulaNote && (
              <span className={cn('text-12', formulaNote.startsWith('not') ? 'text-warn' : 'text-muted')}>
                {formulaNote}
              </span>
            )}
            {edited && (
              <Button size="xs" variant="ghost" icon={<IconRefresh size={12} />} onClick={() => onChange(undefined)}>
                Reset table
              </Button>
            )}
          </span>
        </Td>
      </Tr>
      {rows.map((row, ri) => {
        const builtIn = builtInRows[ri] ?? []
        const rowEdited = edited && !tablesEqual(row, builtIn)
        const label = table.labels[ri] || `${table.name} · row ${ri + 1}`
        return (
          <RowEditor
            key={ri}
            label={label}
            row={row}
            builtIn={builtIn}
            edited={rowEdited}
            used={used}
            flat={flat}
            onRow={(r) => onChange(setTableRow(current, ri, r))}
          />
        )
      })}
    </>
  )
}

function RowEditor({
  label,
  row,
  builtIn,
  edited,
  used,
  flat,
  onRow,
}: {
  label: string
  row: number[]
  builtIn: number[]
  edited: boolean
  used: number | undefined
  /** flat amounts (shown as numbers) instead of multipliers (shown as %) */
  flat: boolean
  onRow: (row: number[]) => void
}) {
  const [factor, setFactor] = useState<number>(1.1)
  // display unit: percent for multipliers, the plain number for flat amounts (both edited with 6 decimals)
  const toShown = (v: number) => (flat ? Math.round(v * 1e6) / 1e6 : Math.round(v * 1e8) / 1e6)
  const fromShown = (n: number) => (flat ? Math.round(n * 1e6) / 1e6 : Math.round(n * 1e4) / 1e6)
  const show = (v: number) => (flat ? fmt(v, 2) : pct(v))
  return (
    <>
      <Tr>
        <Th scope="row" className="sticky left-0 z-[1] max-w-[190px] bg-card align-middle">
          <span className="flex items-center gap-1.5 text-12">
            {edited && <Dot color="var(--color-jade)" size={7} aria-hidden />}
            <span className="truncate" title={label}>
              {label}
            </span>
          </span>
        </Th>
        {row.map((v, i) => {
          const changed = Math.abs(v - (builtIn[i] ?? v)) > 1e-12
          return (
            <Td key={i} align="right" className={cn('px-0.5!', i + 1 === used && 'bg-jade-tint')}>
              <NumberInput
                aria-label={`${label} level ${i + 1}`}
                size="sm"
                className={cn('h-7! w-[66px] px-1.5! text-12!', changed && 'border-jade! text-jade')}
                value={toShown(v)}
                min={0}
                max={flat ? 10_000_000 : 100_000}
                format={flat ? (n) => fmt(n, 2) : fmtCell}
                title={`Built-in ${show(builtIn[i] ?? v)}`}
                onValueChange={(n) => onRow(row.map((x, j) => (j === i ? fromShown(n ?? 0) : x)))}
              />
            </Td>
          )
        })}
        <Td>
          <div className="flex items-center justify-end gap-0.5">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="xs" variant="ghost" aria-label={`Scale ${label}`}>
                  ×
                </Button>
              </PopoverTrigger>
              <PopoverContent aria-label={`Scale ${label}`} align="end" className="w-[230px]">
                <div className="flex flex-col gap-2.5">
                  <Field label="Scale this row by" hint="1.1 = +10% at every level">
                    <NumberInput
                      size="sm"
                      value={factor}
                      min={0}
                      max={100}
                      step={0.05}
                      onValueChange={(n) => setFactor(n ?? 1)}
                    />
                  </Field>
                  <PopoverClose asChild>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onRow(row.map((x) => Math.round(x * factor * 1e6) / 1e6))}
                    >
                      Scale row ×{fmt(factor, 3)}
                    </Button>
                  </PopoverClose>
                </div>
              </PopoverContent>
            </Popover>
            {edited && (
              <IconButton
                label={`Reset ${label} to default`}
                size="sm"
                icon={<IconRefresh size={13} />}
                onClick={() => onRow([...builtIn])}
              />
            )}
          </div>
        </Td>
      </Tr>
      {edited && (
        <Tr>
          <Td className="sticky left-0 z-[1] bg-card pt-0 text-11 text-muted">built-in</Td>
          {builtIn.map((v, i) => (
            <Td
              key={i}
              align="right"
              className={cn('px-1.5! pt-0 text-11 text-muted', i + 1 === used && 'bg-jade-tint')}
            >
              {show(v)}
            </Td>
          ))}
          <Td />
        </Tr>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// teams
// ---------------------------------------------------------------------------

function TeamsCard({ teams, name, active }: { teams: { id: string; name: string }[]; name: string; active: boolean }) {
  return (
    <WsCard title="Teams" meta={teams.length || undefined} gap={8}>
      {teams.length === 0 ? (
        <span className="text-13 text-muted">No team has {name} yet. The fix applies as soon as one does.</span>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {teams.map((t) => (
            <li key={t.id}>
              <Link
                to="/teams/$teamId"
                params={{ teamId: t.id }}
                className="text-13 font-semibold text-text hover:text-jade"
              >
                {t.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <span className="text-12 leading-[1.45] text-muted">
        {active
          ? 'Global: no team selection. Runs of these teams go out of date when the fix changes.'
          : 'Not applied while the fix is a draft or off.'}
      </span>
    </WsCard>
  )
}
