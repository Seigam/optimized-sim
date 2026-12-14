// /artifacts — artifact inventory (EN-Artifacts): filter panel, virtualized tiles or rows,
// bulk selection bar. The edit dialog routes (/artifacts/new, /artifacts/$artifactId)
// render into the <Outlet/> on top of this list.
import {
  artifactSetName,
  artifactSlotName,
  formatStat,
  getInventory,
  type ICachedArtifact,
  statName,
  statShortName,
  type SubstatKey,
} from '@osim/inventory'
import {
  ArtifactIcon,
  Button,
  Checkbox,
  CharacterAvatar,
  cn,
  Dot,
  EmptyState,
  IconArtifacts,
  IconButton,
  IconClose,
  IconGrid,
  IconList,
  IconLock,
  IconPlus,
  IconScan,
  IconTrash,
  IconUnlock,
  Page,
  PageHeader,
  RollPips,
  SearchInput,
  Select,
  Tooltip,
} from '@osim/ui'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { Link, Outlet, useNavigate } from '@tanstack/react-router'
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useArtifacts } from '../../data'
import { fmtInt, fmtPct, plural, useDatabaseLabel } from '../characters/common'
import { ConfirmDeleteDialog } from './ArtifactEditDialog'
import { ArtifactFilters, resetFilter } from './ArtifactFilters'
import { ArtifactTile, wearerOf } from './ArtifactTile'
import {
  ARTIFACT_SORTS,
  type ArtifactListFilter,
  type ArtifactSort,
  artifactEfficiency,
  efficiencyPreset,
  filterArtifactList,
  selectionSummary,
  setColor,
  sortArtifactList,
} from './artifactModel'

const TILE_MIN = 230
const GAP = 12

// Filter/sort/view survive leaving the screen (session only).
const saved: { filter: ArtifactListFilter; sort: ArtifactSort; view: 'grid' | 'list' } = {
  filter: resetFilter(),
  sort: 'efficiency',
  view: 'grid',
}

export function ArtifactsScreen() {
  const all = useArtifacts()
  const dbLabel = useDatabaseLabel()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<ArtifactListFilter>(saved.filter)
  const [sort, setSort] = useState<ArtifactSort>(saved.sort)
  const [view, setView] = useState<'grid' | 'list'>(saved.view)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    saved.filter = filter
    saved.sort = sort
    saved.view = view
  }, [filter, sort, view])

  const deferredFilter = useDeferredValue(filter)
  const shown = useMemo(
    () => sortArtifactList(filterArtifactList(all, deferredFilter), sort, deferredFilter.counted),
    [all, deferredFilter, sort],
  )
  const counted = efficiencyPreset(deferredFilter.counted).keys

  // Drop selected ids that no longer exist.
  useEffect(() => {
    setSelected((sel) => {
      if (sel.size === 0) return sel
      const inv = getInventory()
      const next = new Set([...sel].filter((id) => inv.artifact(id)))
      return next.size === sel.size ? sel : next
    })
  }, [all])

  const onChange = useCallback((patch: Partial<ArtifactListFilter>) => setFilter((f) => ({ ...f, ...patch })), [])
  const toggleSelect = useCallback(
    (id: string, on: boolean) =>
      setSelected((sel) => {
        const next = new Set(sel)
        if (on) next.add(id)
        else next.delete(id)
        return next
      }),
    [],
  )
  const open = useCallback((id: string) => void navigate({ to: '/artifacts/$artifactId', params: { artifactId: id } }), [navigate])
  const toggleLock = useCallback((a: ICachedArtifact) => getInventory().setArtifactLock(a.id, !a.lock), [])

  const selectedArts = useMemo(() => {
    const inv = getInventory()
    return [...selected].map((id) => inv.artifact(id)).filter((a): a is ICachedArtifact => !!a)
  }, [selected, all])

  return (
    <>
      <ArtifactFilters all={all} filter={filter} onChange={onChange} onReset={() => setFilter(resetFilter())} />
      <Page gap={16}>
        <PageHeader
          title="Artifacts"
          subtitle={`${dbLabel} · efficiency counts ${efficiencyPreset(filter.counted).label.toLowerCase()} (roll value ÷ 9 max rolls)`}
          actions={
            <>
              <Tooltip content="Reading artifacts from screenshots comes in a later version">
                <Button size="lg" icon={<IconScan />} aria-disabled="true">
                  Scan screenshots
                </Button>
              </Tooltip>
              <Button asChild variant="primary" size="lg" icon={<IconPlus />} className="px-[18px]">
                <Link to="/artifacts/new">Add artifact</Link>
              </Button>
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput
            aria-label="Search artifacts"
            placeholder="Set, piece, stat or character"
            value={filter.search}
            onChange={(e) => onChange({ search: e.target.value })}
            className="min-w-0 flex-[1_1_240px]"
          />
          <Select
            variant="ghost"
            size="lg"
            prefix="Sort:"
            aria-label="Sort artifacts"
            value={sort}
            onValueChange={(v) => setSort(v as ArtifactSort)}
            options={ARTIFACT_SORTS.map((s) => ({ value: s.value, label: s.label }))}
          />
          <span className="px-1.5 text-13 text-muted" aria-live="polite">
            <strong className="font-semibold text-text">{plural(all.length, 'artifact')}</strong> · {fmtInt(shown.length)} shown
          </span>
          <fieldset aria-label="View" className="m-0 flex min-w-0 rounded-tile border-0 bg-card p-[3px]">
            <IconButton label="Grid view" pressed={view === 'grid'} onClick={() => setView('grid')} icon={<IconGrid size={18} />} className="h-[38px]" />
            <IconButton label="List view" pressed={view === 'list'} onClick={() => setView('list')} icon={<IconList size={18} />} className="h-[38px]" />
          </fieldset>
        </div>

        {all.length === 0 ? (
          <EmptyState
            icon={<IconArtifacts size={20} />}
            title="No artifacts yet"
            description="Import your account (GOOD file) or add artifacts one by one."
            action={
              <>
                <Button asChild variant="primary">
                  <Link to="/import">Import</Link>
                </Button>
                <Button asChild>
                  <Link to="/artifacts/new">Add artifact</Link>
                </Button>
              </>
            }
            className="py-16"
          />
        ) : shown.length === 0 ? (
          <EmptyState
            title="No artifacts match these filters"
            description="Change or reset the filters on the left."
            action={<Button onClick={() => setFilter(resetFilter())}>Reset all filters</Button>}
            className="py-16"
          />
        ) : (
          <VirtualArtifacts
            arts={shown}
            view={view}
            counted={counted}
            selected={selected}
            onSelect={toggleSelect}
            onOpen={open}
            onToggleLock={toggleLock}
          />
        )}

        {selected.size > 0 && (
          <SelectionBar
            arts={selectedArts}
            shownCount={shown.length}
            onSelectAll={() => setSelected(new Set(shown.map((a) => a.id)))}
            onClear={() => setSelected(new Set())}
            onDelete={() => setConfirmDelete(true)}
          />
        )}
      </Page>
      <ConfirmDeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${plural(selectedArts.length, 'artifact')}?`}
        body={deleteText(selectedArts)}
        confirmLabel={`Delete ${plural(selectedArts.length, 'artifact')}`}
        onConfirm={() => {
          const inv = getInventory()
          for (const a of selectedArts) inv.deleteArtifact(a.id)
          setSelected(new Set())
        }}
      />
      <Outlet />
    </>
  )
}

function deleteText(arts: readonly ICachedArtifact[]): string {
  const locked = arts.filter((a) => a.lock).length
  const equipped = arts.filter((a) => a.location).length
  const notes: string[] = []
  if (locked) notes.push(`${locked} of them ${locked === 1 ? 'is' : 'are'} locked`)
  if (equipped) notes.push(`${equipped} ${equipped === 1 ? 'is' : 'are'} equipped and will be taken off`)
  return `They are removed from this database${notes.length ? ` (${notes.join('; ')})` : ''}. This cannot be undone.`
}

function SelectionBar({
  arts,
  shownCount,
  onSelectAll,
  onClear,
  onDelete,
}: {
  arts: readonly ICachedArtifact[]
  shownCount: number
  onSelectAll: () => void
  onClear: () => void
  onDelete: () => void
}) {
  const allLocked = arts.length > 0 && arts.every((a) => a.lock)
  const anyEquipped = arts.some((a) => a.location)
  const inv = getInventory()
  return (
    <section
      aria-label="Selection"
      className="sticky bottom-4 z-20 flex flex-wrap items-center gap-2 rounded-tile border border-line-strong bg-raised py-2 pr-2 pl-4 shadow-pop"
    >
      <strong className="text-14 font-extrabold">{fmtInt(arts.length)} selected</strong>
      <span className="text-13 text-muted">{selectionSummary(arts)}</span>
      {arts.length < shownCount && (
        <Button variant="link" size="sm" onClick={onSelectAll}>
          Select all {fmtInt(shownCount)} shown
        </Button>
      )}
      <span className="flex-[1_1_20px]" />
      <Button
        icon={allLocked ? <IconUnlock /> : <IconLock />}
        className="border-line-strong"
        onClick={() => {
          for (const a of arts) inv.setArtifactLock(a.id, !allLocked)
        }}
      >
        {allLocked ? 'Unlock' : 'Lock'}
      </Button>
      <Button
        className="border-line-strong"
        disabled={!anyEquipped}
        onClick={() => {
          for (const a of arts) if (a.location) inv.unequipArtifact(a.id)
        }}
      >
        Unequip
      </Button>
      <Button variant="danger" icon={<IconTrash />} onClick={onDelete}>
        Delete
      </Button>
      <IconButton label="Clear selection" icon={<IconClose size={16} />} onClick={onClear} />
    </section>
  )
}

interface VirtualProps {
  arts: readonly ICachedArtifact[]
  view: 'grid' | 'list'
  counted: readonly SubstatKey[]
  selected: ReadonlySet<string>
  onSelect: (id: string, on: boolean) => void
  onOpen: (id: string) => void
  onToggleLock: (a: ICachedArtifact) => void
}

/** Window-scrolled virtual list: rows of `cols` tiles (grid) or one row per artifact (list). */
function VirtualArtifacts({ arts, view, counted, selected, onSelect, onOpen, onToggleLock }: VirtualProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [margin, setMargin] = useState(0)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      setWidth(el.clientWidth)
      setMargin(el.getBoundingClientRect().top + window.scrollY)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    ro.observe(document.body)
    return () => ro.disconnect()
  }, [])

  const cols = view === 'list' ? 1 : Math.max(1, Math.floor((width + GAP) / (TILE_MIN + GAP)))
  const rows = Math.ceil(arts.length / cols)
  const virtualizer = useWindowVirtualizer({
    count: rows,
    estimateSize: () => (view === 'list' ? 64 : 334) + (view === 'list' ? 6 : GAP),
    overscan: view === 'list' ? 8 : 3,
    scrollMargin: margin,
  })
  // Re-measure when the layout changes.
  useEffect(() => {
    virtualizer.measure()
  }, [cols, view, arts])

  return (
    <section ref={ref} aria-label="Artifact list" className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((row) => {
        const items = arts.slice(row.index * cols, row.index * cols + cols)
        return (
          <div
            key={row.key}
            data-index={row.index}
            ref={virtualizer.measureElement}
            className="absolute top-0 left-0 w-full"
            style={{ transform: `translateY(${row.start - virtualizer.options.scrollMargin}px)`, paddingBottom: view === 'list' ? 6 : GAP }}
          >
            {view === 'grid' ? (
              <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: GAP }}>
                {items.map((a) => (
                  <GridItem key={a.id} art={a} counted={counted} selected={selected.has(a.id)} onSelect={onSelect} onOpen={onOpen} onToggleLock={onToggleLock} />
                ))}
              </div>
            ) : (
              items.map((a) => (
                <ListRow key={a.id} art={a} counted={counted} selected={selected.has(a.id)} onSelect={onSelect} onOpen={onOpen} onToggleLock={onToggleLock} />
              ))
            )}
          </div>
        )
      })}
    </section>
  )
}

interface ItemProps {
  art: ICachedArtifact
  counted: readonly SubstatKey[]
  selected: boolean
  onSelect: (id: string, on: boolean) => void
  onOpen: (id: string) => void
  onToggleLock: (a: ICachedArtifact) => void
}

const GridItem = memo(function GridItem({ art, counted, selected, onSelect, onOpen, onToggleLock }: ItemProps) {
  return (
    <ArtifactTile
      art={art}
      counted={counted}
      selected={selected}
      onSelectChange={(on) => onSelect(art.id, on)}
      onOpen={() => onOpen(art.id)}
      onToggleLock={() => onToggleLock(art)}
      className="h-full"
    />
  )
})

const ListRow = memo(function ListRow({ art, counted, selected, onSelect, onOpen, onToggleLock }: ItemProps) {
  const eff = artifactEfficiency(art, counted)
  const wearer = wearerOf(art.location)
  const setName = artifactSetName(art.setKey)
  const slot = artifactSlotName(art.slotKey, true)
  return (
    <div
      className={cn(
        'relative flex min-h-16 items-center gap-3 rounded-tile border bg-card px-3 py-2',
        selected ? 'border-jade shadow-[0_0_0_1px_var(--color-jade)]' : 'border-line hover:border-line-strong',
      )}
    >
      <Checkbox size="lg" checked={selected} onCheckedChange={(on) => onSelect(art.id, on)} aria-label={`Select ${setName} ${slot}`} className="relative z-10" />
      <ArtifactIcon setKey={art.setKey} slotKey={art.slotKey} rarity={art.rarity} size={44} />
      <div className="flex w-[220px] min-w-0 shrink-0 flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-12 font-semibold text-muted">
          {slot} · +{art.level} · {art.rarity}★
        </span>
        <button
          type="button"
          onClick={() => onOpen(art.id)}
          className="flex min-w-0 items-center gap-1.5 text-left text-13 font-semibold after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-tile focus-visible:after:outline-2 focus-visible:after:outline-jade"
        >
          <Dot color={setColor(art.setKey)} />
          <span className="truncate">{setName}</span>
        </button>
      </div>
      <div className="flex w-[150px] shrink-0 flex-col">
        <span className="truncate text-12 text-text-2">{statName(art.mainStatKey)}</span>
        <span className="text-16 font-extrabold">{formatStat(art.mainStatKey, art.mainStatVal)}</span>
      </div>
      <div className="hidden min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-0.5 text-12 lg:grid">
        {art.substats
          .filter((s) => s.key)
          .map((s) => (
            <span key={s.key} className="flex min-w-0 items-center gap-1.5">
              <span className="w-10 shrink-0 text-text-2">{statShortName(s.key)}</span>
              <RollPips rolls={s.rolls.length} size={4} />
              <strong className="min-w-11 flex-1 text-right font-extrabold tabular-nums">{formatStat(s.key, s.value)}</strong>
            </span>
          ))}
      </div>
      <span className="w-12 shrink-0 text-right text-13 font-extrabold" title="Substat efficiency">
        {fmtPct(eff)}
      </span>
      <span className="flex w-[150px] min-w-0 shrink-0 items-center gap-1.5 text-12 font-semibold text-text-2">
        {wearer ? (
          <>
            <CharacterAvatar charKey={wearer.key} name={wearer.name} element={wearer.element} size={22} shape="circle" />
            <span className="truncate">{wearer.name}</span>
          </>
        ) : (
          <span className="text-muted">Unequipped</span>
        )}
      </span>
      <button
        type="button"
        aria-label="Locked"
        aria-pressed={art.lock}
        onClick={() => onToggleLock(art)}
        className={cn(
          'relative z-10 inline-flex size-[34px] shrink-0 items-center justify-center rounded-chip border',
          art.lock ? 'border-jade-line bg-jade-tint text-jade' : 'border-line text-muted hover:bg-raised hover:text-text',
        )}
      >
        {art.lock ? <IconLock size={15} /> : <IconUnlock size={15} />}
      </button>
    </div>
  )
})
