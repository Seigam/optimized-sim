// /characters — character list (EN-Characters): filter bar, character cards with weapon,
// set summary, key stats and the best team DPS from each team's latest run.
import {
  type CharacterKey,
  formatStat,
  type WeaponTypeKey,
  weaponName,
  weaponRarity,
  weaponTypeName,
} from '@osim/inventory'
import {
  Badge,
  Button,
  Chip,
  CharacterAvatar,
  cn,
  Dot,
  ElementBadge,
  elementColor,
  elementTint,
  EmptyState,
  IconCharacters,
  IconDownload,
  IconPlus,
  Page,
  PageHeader,
  RarityBar,
  rarityColor,
  SearchInput,
  Segmented,
  Select,
  StatTile,
  Switch,
  Toolbar,
  ToolbarGroup,
  ToolbarNote,
} from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useCharacters, useEquipment, useWorkshopItems } from '../../data'
import { AddCharacterDialog } from './AddCharacterDialog'
import { useCardStats } from './cardStats'
import {
  type BestTeam,
  bestTeams,
  CHARACTER_SORTS,
  type CharacterEntry,
  type CharacterListFilter,
  type CharacterSort,
  customEntry,
  defaultCharacterFilter,
  ELEMENT_ORDER,
  filterCharacters,
  keyStats,
  ownedEntry,
  setSummary,
  sortCharacters,
  WEAPON_ORDER,
} from './characterModel'
import { fmtInt, plural, useDatabaseLabel } from './common'
import { useTeamsWithRuns } from './teamData'

const PAGE = 24
const ALL_DOT = `conic-gradient(${ELEMENT_ORDER.map((e, i) => `${elementColor(e)} 0 ${Math.round(((i + 1) * 360) / ELEMENT_ORDER.length)}deg`).join(', ')})`

const saved: { filter: CharacterListFilter; sort: CharacterSort } = { filter: defaultCharacterFilter, sort: 'dps' }

export function CharactersScreen() {
  const chars = useCharacters()
  const custom = useWorkshopItems('character')
  const teams = useTeamsWithRuns()
  const dbLabel = useDatabaseLabel()
  const [filter, setFilter] = useState<CharacterListFilter>(saved.filter)
  const [sort, setSort] = useState<CharacterSort>(saved.sort)
  const [limit, setLimit] = useState(PAGE)
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    saved.filter = filter
    saved.sort = sort
  }, [filter, sort])

  const best = useMemo(() => bestTeams(teams ?? []), [teams])
  const entries = useMemo(() => [...chars.map(ownedEntry), ...(custom ?? []).map(customEntry)], [chars, custom])
  const deferred = useDeferredValue(filter)
  const shown = useMemo(() => sortCharacters(filterCharacters(entries, deferred, best), sort, best), [entries, deferred, sort, best])
  const visible = shown.slice(0, limit)
  const patch = (p: Partial<CharacterListFilter>) => {
    setFilter((f) => ({ ...f, ...p }))
    setLimit(PAGE)
  }
  const toggleRarity = (r: number) => {
    const has = filter.rarities.includes(r)
    const next = has ? filter.rarities.filter((x) => x !== r) : [...filter.rarities, r]
    patch({ rarities: next.length ? next : [5, 4] })
  }
  const anySimulated = (teams ?? []).some((t) => t.latest)

  return (
    <Page gap={16}>
      <PageHeader
        title="Characters"
        subtitle={`${plural(chars.length, 'character')}${custom?.length ? ` + ${plural(custom.length, 'Workshop character')}` : ''} · ${dbLabel}`}
        actions={
          <>
            <SearchInput
              aria-label="Search characters"
              placeholder="Search by name"
              value={filter.search}
              onChange={(e) => patch({ search: e.target.value })}
              className="w-[280px] min-w-[180px] flex-[0_1_280px]"
            />
            <Select
              variant="ghost"
              size="lg"
              prefix="Sort:"
              aria-label="Sort characters"
              value={sort}
              onValueChange={(v) => setSort(v as CharacterSort)}
              options={CHARACTER_SORTS.map((s) => ({ value: s.value, label: s.label }))}
            />
            <Button asChild size="lg" icon={<IconDownload />}>
              <Link to="/import">Import</Link>
            </Button>
            <Button variant="primary" size="lg" icon={<IconPlus />} className="px-[18px]" onClick={() => setAdding(true)}>
              Add character
            </Button>
          </>
        }
      />
      <Toolbar surface="card" aria-label="Filters" role="region">
        <ToolbarGroup label="Element">
          <Chip selected={filter.element === 'all'} dot={ALL_DOT} onClick={() => patch({ element: 'all' })}>
            All
          </Chip>
          {ELEMENT_ORDER.map((e) => (
            <Chip key={e} selected={filter.element === e} dot={elementColor(e)} onClick={() => patch({ element: filter.element === e ? 'all' : e })}>
              {e[0]?.toUpperCase()}
              {e.slice(1)}
            </Chip>
          ))}
        </ToolbarGroup>
        <ToolbarGroup label="Weapon">
          <Segmented
            aria-label="Weapon type"
            value={filter.weapon}
            onValueChange={(v) => patch({ weapon: v as WeaponTypeKey | 'all' })}
            options={[{ value: 'all', label: 'All' }, ...WEAPON_ORDER.map((w) => ({ value: w, label: weaponTypeName(w) }))]}
          />
        </ToolbarGroup>
        <ToolbarGroup label="Rarity">
          {[5, 4].map((r) => (
            <Chip
              key={r}
              selected={filter.rarities.includes(r)}
              dot={rarityColor(r)}
              dotShape="square"
              onClick={() => toggleRarity(r)}
              aria-label={`${r} stars`}
            >
              {r}★
            </Chip>
          ))}
        </ToolbarGroup>
        <Switch checked={filter.onlyInTeam} onCheckedChange={(v) => patch({ onlyInTeam: v })} label="Only characters in a team" />
        <ToolbarNote>{anySimulated ? "Team DPS from each team's last simulation" : 'No team simulated yet · team DPS appears after a run'}</ToolbarNote>
      </Toolbar>

      {entries.length === 0 ? (
        <EmptyState
          icon={<IconCharacters size={20} />}
          title="No characters yet"
          description="Import your account (GOOD file from a scanner or Genshin Optimizer) or add characters one by one."
          action={
            <>
              <Button asChild variant="primary">
                <Link to="/import">Import your account</Link>
              </Button>
              <Button onClick={() => setAdding(true)}>Add character</Button>
            </>
          }
          className="py-16"
        />
      ) : shown.length === 0 ? (
        <EmptyState
          title="No characters match these filters"
          action={<Button onClick={() => setFilter(defaultCharacterFilter)}>Reset filters</Button>}
          className="py-16"
        />
      ) : (
        <section aria-label="Character list" className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3.5">
          {visible.map((e) => (
            <CharacterCard key={e.member} entry={e} best={best.get(e.member)} />
          ))}
        </section>
      )}
      {shown.length > visible.length && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <span className="text-13 text-muted">
            Showing {fmtInt(visible.length)} of {fmtInt(shown.length)}
          </span>
          <Button onClick={() => setLimit(shown.length)}>Show {fmtInt(shown.length - visible.length)} more</Button>
        </div>
      )}
      <AddCharacterDialog open={adding} onOpenChange={setAdding} />
    </Page>
  )
}

const CharacterCard = memo(function CharacterCard({ entry, best }: { entry: CharacterEntry; best: BestTeam | undefined }) {
  const owned = entry.kind === 'owned'
  const cardCls =
    'group flex min-w-0 flex-col overflow-hidden rounded-card border border-line bg-card text-text transition-colors hover:border-line-strong'
  const body = (
    <>
      <RarityBar rarity={entry.rarity} />
      <div className="relative flex h-[140px] items-end justify-center overflow-hidden" style={{ background: elementTint(entry.element) }}>
        <CharacterAvatar
          charKey={owned ? entry.key : `custom:${entry.id}`}
          name={entry.name}
          element={entry.element}
          size={140}
          variant="icon"
          className="rounded-none!"
        />
        <ElementBadge element={entry.element} className="absolute top-2.5 left-2.5" />
        {!owned && (
          <Badge tone="jade" strong shape="pill" size="lg" className="absolute top-2.5 right-2.5 text-jade">
            Workshop
          </Badge>
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-baseline justify-between gap-2 bg-[rgba(17,19,23,0.72)] px-3 py-[9px]">
          <span className="min-w-0 truncate text-15 font-extrabold">{entry.name}</span>
          <span className="shrink-0 text-12 text-text-2">
            {owned ? `Lv ${entry.char.level} · C${entry.char.constellation}` : `${entry.rarity}★ · custom`}
          </span>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 px-3.5 pt-3 pb-3.5">
        {owned ? <OwnedBody charKey={entry.key} weaponType={entry.weaponType} /> : <CustomBody entry={entry} />}
        <CardFooter entry={entry} best={best} />
      </div>
    </>
  )
  return owned ? (
    <Link to="/characters/$charKey" params={{ charKey: entry.key }} className={cardCls}>
      {body}
    </Link>
  ) : (
    <Link to="/workshop/$kind/$itemId" params={{ kind: 'character', itemId: entry.id }} className={cardCls}>
      {body}
    </Link>
  )
})

function OwnedBody({ charKey, weaponType }: { charKey: CharacterKey; weaponType: WeaponTypeKey }) {
  const eq = useEquipment(charKey)
  const stats = useCardStats(charKey)
  const weapon = eq?.weapon
  const picks = stats ? keyStats(stats) : [{ key: 'critRate_', label: 'CR' }, { key: 'critDMG_', label: 'CD' }, { key: 'enerRech_', label: 'ER' }]
  return (
    <>
      <div className="flex items-center gap-2 text-13 font-semibold">
        <Dot color={weapon ? rarityColor(weaponRarity(weapon.key)) : 'var(--color-line-strong)'} size={10} shape="square" />
        <span className="min-w-0 truncate">{weapon ? `${weaponName(weapon.key)} R${weapon.refinement}` : 'No weapon'}</span>
      </div>
      <div className="text-13 text-muted">
        {weaponTypeName(weaponType)} · {eq ? setSummary(Object.values(eq.artifacts)) : '…'}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {picks.map((p) => (
          <StatTile key={p.key} size="sm" label={p.label} value={stats ? compactStat(p.key, stats[p.key] ?? 0) : '—'} />
        ))}
      </div>
    </>
  )
}

function CustomBody({ entry }: { entry: Extract<CharacterEntry, { kind: 'custom' }> }) {
  const s = entry.item.stats
  return (
    <>
      <div className="flex items-center gap-2 text-13 font-semibold">
        <Dot color="var(--color-jade)" size={10} shape="square" />
        <span className="min-w-0 truncate">Workshop character</span>
      </div>
      <div className="text-13 text-muted">
        {weaponTypeName(entry.weaponType)} · {entry.item.status === 'active' ? 'active' : entry.item.status}
        {entry.item.verified ? '' : ' · unverified'}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <StatTile size="sm" label="HP" value={compactStat('hp', s.hp)} />
        <StatTile size="sm" label="ATK" value={fmtInt(s.atk)} />
        <StatTile size="sm" label="DEF" value={fmtInt(s.def)} />
      </div>
    </>
  )
}

function CardFooter({ entry, best }: { entry: CharacterEntry; best: BestTeam | undefined }) {
  let label: string
  let text: string
  let dps: string | null = null
  let warn = false
  if (best) {
    label = best.dps === null ? 'Best team · not simulated yet' : 'Best team'
    text = best.teamName
    dps = best.dps === null ? '—' : fmtInt(best.dps)
  } else if (entry.kind === 'custom') {
    label = 'Workshop character'
    text = 'Simulated with the optimized-sim generic module'
    warn = true
  } else {
    label = 'Teams'
    text = 'Not in a team'
  }
  return (
    <div className="mt-auto flex items-end justify-between gap-2 border-t border-line pt-2">
      <span className="flex min-w-0 flex-col gap-px">
        <span className="text-12 text-muted">{label}</span>
        <span className={cn('text-13 leading-[1.35] font-semibold', warn && 'text-warn')}>
          {warn && <Dot color="var(--color-warn)" className="mr-1.5 align-[1px]" />}
          {text}
        </span>
      </span>
      {dps !== null && <span className={cn('shrink-0 text-18 font-extrabold', dps === '—' && 'text-muted')}>{dps}</span>}
    </div>
  )
}

/** Card stat value: HP over 10k as "24.1k", percents with one decimal. */
function compactStat(key: string, v: number): string {
  if ((key === 'hp' || key === 'def' || key === 'atk') && v >= 10000) return `${(v / 1000).toFixed(1)}k`
  if (key === 'enerRech_') return formatStat(key, v, { percentDecimals: 0 })
  return formatStat(key, v)
}
