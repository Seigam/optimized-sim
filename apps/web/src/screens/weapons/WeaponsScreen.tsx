// /weapons — weapon inventory (EN-Weapons): filters, weapon cards, edit (level, refinement,
// lock, equip) and add.
import { weaponRarity, type WeaponTypeKey, weaponTypeName } from '@osim/inventory'
import {
  Button,
  Chip,
  EmptyState,
  IconPlus,
  IconWeapons,
  Page,
  PageHeader,
  rarityColor,
  SearchInput,
  Segmented,
  Select,
  Toolbar,
  ToolbarGroup,
  ToolbarNote,
} from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useWeapons } from '../../data'
import { fmtInt, plural, useDatabaseLabel } from '../characters/common'
import { WeaponCard } from './WeaponCard'
import { AddWeaponDialog, WeaponEditDialog } from './WeaponEditDialog'
import {
  defaultWeaponFilter,
  filterWeapons,
  sortWeapons,
  WEAPON_SORTS,
  type WeaponEquipFilter,
  type WeaponListFilter,
  type WeaponSort,
} from './weaponModel'

const PAGE = 24
const TYPES: readonly WeaponTypeKey[] = ['sword', 'claymore', 'polearm', 'catalyst', 'bow']
const saved: { filter: WeaponListFilter; sort: WeaponSort } = { filter: defaultWeaponFilter, sort: 'rarity' }

export function WeaponsScreen() {
  const weapons = useWeapons()
  const dbLabel = useDatabaseLabel()
  const [filter, setFilter] = useState<WeaponListFilter>(saved.filter)
  const [sort, setSort] = useState<WeaponSort>(saved.sort)
  const [limit, setLimit] = useState(PAGE)
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    saved.filter = filter
    saved.sort = sort
  }, [filter, sort])

  const deferred = useDeferredValue(filter)
  const shown = useMemo(() => sortWeapons(filterWeapons(weapons, deferred), sort), [weapons, deferred, sort])
  const visible = shown.slice(0, limit)
  const rarities = useMemo(() => [...new Set(weapons.map((w) => weaponRarity(w.key)))].sort((a, b) => b - a), [weapons])
  const patch = (p: Partial<WeaponListFilter>) => {
    setFilter((f) => ({ ...f, ...p }))
    setLimit(PAGE)
  }

  return (
    <Page gap={16}>
      <PageHeader
        title="Weapons"
        subtitle={`${plural(weapons.length, 'weapon')} · ${dbLabel}`}
        actions={
          <>
            <SearchInput
              aria-label="Search weapons"
              placeholder="Weapon or character name"
              value={filter.search}
              onChange={(e) => patch({ search: e.target.value })}
              className="w-[280px] min-w-[180px] flex-[0_1_280px]"
            />
            <Select
              variant="ghost"
              size="lg"
              prefix="Sort:"
              aria-label="Sort weapons"
              value={sort}
              onValueChange={(v) => setSort(v as WeaponSort)}
              options={WEAPON_SORTS.map((s) => ({ value: s.value, label: s.label }))}
            />
            <Button variant="primary" size="lg" icon={<IconPlus />} className="px-[18px]" onClick={() => setAdding(true)}>
              Add weapon
            </Button>
          </>
        }
      />
      <Toolbar surface="card" role="region" aria-label="Filters">
        <ToolbarGroup label="Type">
          <Segmented
            aria-label="Weapon type"
            value={filter.type}
            onValueChange={(v) => patch({ type: v as WeaponTypeKey | 'all' })}
            options={[{ value: 'all', label: 'All' }, ...TYPES.map((t) => ({ value: t, label: weaponTypeName(t) }))]}
          />
        </ToolbarGroup>
        <ToolbarGroup label="Rarity">
          {rarities.map((r) => (
            <Chip
              key={r}
              selected={filter.rarities.includes(r)}
              dot={rarityColor(r)}
              dotShape="square"
              aria-label={`${r} stars`}
              onClick={() => patch({ rarities: filter.rarities.includes(r) ? filter.rarities.filter((x) => x !== r) : [...filter.rarities, r] })}
            >
              {r}★
            </Chip>
          ))}
        </ToolbarGroup>
        <ToolbarGroup label="Equipped">
          <Segmented
            aria-label="Equipped"
            value={filter.equipped}
            onValueChange={(v) => patch({ equipped: v as WeaponEquipFilter })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'equipped', label: 'Equipped' },
              { value: 'unequipped', label: 'Unequipped' },
            ]}
          />
        </ToolbarGroup>
        <ToolbarNote>Stats at current level · R = refinement</ToolbarNote>
      </Toolbar>

      {weapons.length === 0 ? (
        <EmptyState
          icon={<IconWeapons size={20} />}
          title="No weapons yet"
          description="Import your account or add weapons one by one."
          action={
            <Button asChild variant="primary">
              <Link to="/import">Import</Link>
            </Button>
          }
          className="py-16"
        />
      ) : shown.length === 0 ? (
        <EmptyState title="No weapons match these filters" action={<Button onClick={() => setFilter(defaultWeaponFilter)}>Reset filters</Button>} className="py-16" />
      ) : (
        <section aria-label="Weapon list" className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
          {visible.map((w) => (
            <WeaponCard key={w.id} weapon={w} onOpen={() => setEditing(w.id)} />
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
      <WeaponEditDialog weaponId={editing} open={editing !== null} onClose={() => setEditing(null)} />
      <AddWeaponDialog open={adding} onOpenChange={setAdding} onAdded={(id) => setEditing(id)} />
    </Page>
  )
}
