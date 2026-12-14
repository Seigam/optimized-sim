// Workshop frame (EN-Workshop-*): a side panel with the title, "+ New", "Import…" / "Export…" (packs, WorkshopPacks.tsx),
// search and the item list grouped by kind (buffs split into "Buffs" and "Team buffs"); the selected kind / item
// screen renders on the right via <Outlet/>. The item screens render their own <Page> and header.
import type { Team, WorkshopItem, WorkshopKind } from '@osim/core'
import { type CharacterKey, characterName, listFormulaTargets } from '@osim/inventory'
import {
  Button,
  cn,
  Field,
  IconPlus,
  Input,
  MenuRow,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SidePanel,
} from '@osim/ui'
import {
  availableEngineCharacters,
  buffKindLabel,
  correctionSummary,
  newArtifactSet,
  newBuff,
  newCustomCharacter,
  newEnemy,
  newEnemyDebuff,
  newEngineCharacter,
  newPermanentBuff,
  newSingleTarget,
  newTargetFormula,
  newWeapon,
  usedBy,
  validateWorkshopItem,
  type WorkshopItemDraft,
  weaponTypeLabel,
} from '@osim/workshop'
import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router'
import { useId, useMemo, useState } from 'react'
import { saveWorkshopItem, useAllWorkshopItems, useCharacters, useTeams } from '../../data'
import { WorkshopPackButtons } from './WorkshopPacks'

export const WORKSHOP_KINDS: readonly WorkshopKind[] = [
  'character',
  'correction',
  'artifactSet',
  'weapon',
  'buff',
  'enemy',
  'target',
]

export function isWorkshopKind(value: string): value is WorkshopKind {
  return (WORKSHOP_KINDS as readonly string[]).includes(value)
}

/** Group headings in the list, and the "+ New" menu entries. */
const KIND_LABEL: Record<WorkshopKind, { group: string; item: string; empty: string }> = {
  character: { group: 'Characters', item: 'Custom character', empty: 'No custom characters yet' },
  buff: { group: 'Buffs', item: 'Buff', empty: 'No buffs yet' },
  enemy: { group: 'Enemies', item: 'Enemy', empty: 'No enemies yet' },
  target: { group: 'Target formulas', item: 'Target formula', empty: 'No target formulas yet' },
  correction: { group: 'Character fixes', item: 'Character fix', empty: 'No character fixes yet' },
  artifactSet: { group: 'Artifact sets', item: 'Artifact set', empty: 'No beta artifact sets yet' },
  weapon: { group: 'Weapons', item: 'Weapon', empty: 'No beta weapons yet' },
}

export interface WorkshopListEntry {
  id: string
  title: string
  /** Second line, e.g. "draft · beta", "2 targets · in 1 team". */
  subtitle?: string | undefined
  /** Amber subtitle (unverified / beta content). */
  warn?: boolean | undefined
}

export interface WorkshopListItemProps extends WorkshopListEntry {
  kind: WorkshopKind
  selected: boolean
}

/** One row of the Workshop list: title + subtitle, jade tint when selected. */
export function WorkshopListItem({ kind, id, title, subtitle, warn, selected }: WorkshopListItemProps) {
  return (
    <li>
      <Link
        to="/workshop/$kind/$itemId"
        params={{ kind, itemId: id }}
        aria-current={selected ? 'page' : undefined}
        className={cn(
          'flex flex-col gap-0.5 rounded-tile-sm px-2.5 py-2 text-text transition-colors',
          selected ? 'bg-jade-tint' : 'hover:bg-subtle',
        )}
      >
        <span className="text-13 font-semibold">{title}</span>
        {subtitle && (
          <span className={cn('text-12', warn ? 'text-warn' : selected ? 'text-jade-soft' : 'text-muted')}>
            {subtitle}
          </span>
        )}
      </Link>
    </li>
  )
}

interface Group {
  key: string
  kind: WorkshopKind
  title: string
  empty: string
  items: WorkshopListEntry[]
}

function KindGroup({ group, active, selectedId }: { group: Group; active: boolean; selectedId: string | undefined }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <Link
        id={headingId}
        to="/workshop/$kind"
        params={{ kind: group.kind }}
        activeOptions={{ exact: true }}
        className={cn(
          'flex items-center justify-between rounded-chip-sm px-1 py-0.5 text-12 font-semibold transition-colors',
          active ? 'text-text' : 'text-muted hover:text-text',
        )}
      >
        <span>{group.title}</span>
        <span className="font-medium text-muted">{group.items.length}</span>
      </Link>
      {group.items.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {group.items.map((it) => (
            <WorkshopListItem key={it.id} kind={group.kind} selected={it.id === selectedId} {...it} />
          ))}
        </ul>
      ) : (
        <p className="m-0 px-2.5 py-1.5 text-12 text-muted">{group.empty}</p>
      )}
    </section>
  )
}

/** List subtitle: what it is · where it is used · state ("2 targets · in 1 team", "draft · beta"). */
function subtitleOf(
  item: WorkshopItem,
  teams: readonly Team[],
  all: readonly WorkshopItem[],
): { text: string; warn: boolean } {
  const parts: string[] = []
  const valid = validateWorkshopItem(item, { items: all }).ok
  const n = usedBy(item, teams, { items: all }).teams.length
  if (item.kind === 'enemy')
    parts.push(
      item.targets.length === 1 && item.hp === 'infinite'
        ? 'infinite HP'
        : `${item.targets.length} ${item.targets.length === 1 ? 'target' : 'targets'}`,
    )
  if (item.kind === 'buff' && item.scope !== 'team') parts.push(buffKindLabel(item))
  if (item.kind === 'target') parts.push('optimize target')
  if (item.kind === 'artifactSet') {
    const pcs = [item.bonuses[2].length ? '2pc' : '', item.bonuses[4].length ? '4pc' : ''].filter(Boolean)
    if (pcs.length) parts.push(pcs.join(' + '))
  }
  if (item.kind === 'weapon') parts.push(`${item.rarity}★ ${weaponTypeLabel(item.weaponType).toLowerCase()}`)
  if (item.kind === 'character' && item.engineCharacter) parts.push('engine character')
  if (item.kind === 'correction') {
    // global: "base ATK, C2 off · 3 teams"
    const s = correctionSummary(item)
    parts.push(s.length ? s.slice(0, 2).join(', ') + (s.length > 2 ? ' …' : '') : 'no changes yet')
    if (!valid) parts.push('invalid')
    else if (item.status !== 'active') parts.push(item.status === 'off' ? 'off' : 'draft · not applied')
    else if (n > 0) parts.push(`${n} ${n === 1 ? 'team' : 'teams'}`)
    return { text: parts.join(' · '), warn: !valid || item.status === 'draft' }
  }
  if (!valid) parts.push('invalid')
  else if (item.status === 'off') parts.push('off')
  else if (n > 0)
    parts.push(
      item.status === 'active' && parts.length === 0
        ? `active in ${n} ${n === 1 ? 'team' : 'teams'}`
        : `in ${n} ${n === 1 ? 'team' : 'teams'}`,
    )
  else if (item.status === 'draft') parts.push('draft')
  const beta = !item.verified
  if (beta) parts.push('beta')
  return { text: parts.join(' · '), warn: !valid || (beta && item.status !== 'off') }
}

interface NewEntry {
  kind: WorkshopKind
  label: string
  hint?: string
  /** list key when several entries share kind and label (engine characters) */
  id?: string
  /** the new item; without it the kind's "new" screen opens (character fixes: pick the character first) */
  make?: () => WorkshopItemDraft
}

function NewItemMenu({ current }: { current: WorkshopKind }) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const owned = useCharacters()
  const all = useAllWorkshopItems()
  const firstOwned: CharacterKey = (owned.find((c) => c.key === 'RaidenShogun')?.key ??
    owned[0]?.key ??
    'RaidenShogun') as CharacterKey
  const entries: NewEntry[] = [
    { kind: 'character', label: 'Custom character', hint: 'Keqing template', make: () => newCustomCharacter('Keqing') },
    // characters the simulation engine has and Genshin Optimizer lacks (GI beta), not in the Workshop yet
    ...(all ? availableEngineCharacters(all) : []).map(
      (c): NewEntry => ({
        kind: 'character',
        id: `engine:${c.key}`,
        label: 'Beta character from the engine',
        hint: c.name,
        make: () => newEngineCharacter(c.key),
      }),
    ),
    { kind: 'correction', label: 'Character fix', hint: 'pick a character' },
    { kind: 'artifactSet', label: 'Artifact set (beta)', hint: '2pc + 4pc', make: () => newArtifactSet() },
    { kind: 'weapon', label: 'Weapon (beta)', hint: '5★ sword', make: () => newWeapon() },
    { kind: 'buff', label: 'Team buff', hint: 'triggered', make: newBuff },
    { kind: 'buff', label: 'Character buff', hint: 'permanent', make: newPermanentBuff },
    { kind: 'buff', label: 'Enemy debuff', make: newEnemyDebuff },
    { kind: 'enemy', label: 'Enemy', hint: '2 targets', make: newEnemy },
    { kind: 'enemy', label: 'Single target', hint: 'infinite HP', make: newSingleTarget },
    {
      kind: 'target',
      label: 'Target formula',
      hint: characterName(firstOwned),
      make: () => {
        let targets: ReturnType<typeof listFormulaTargets> = []
        try {
          targets = listFormulaTargets(firstOwned)
        } catch {
          // not in the inventory: the template falls back to the burst hit
        }
        return newTargetFormula(firstOwned, { name: `${characterName(firstOwned)} Q + 2 N1`, targets })
      },
    },
  ]
  const create = async (e: NewEntry) => {
    setOpen(false)
    if (!e.make) {
      void navigate({ to: '/workshop/$kind/$itemId', params: { kind: e.kind, itemId: 'new' } })
      return
    }
    const item = await saveWorkshopItem(e.make())
    void navigate({ to: '/workshop/$kind/$itemId', params: { kind: e.kind, itemId: item.id } })
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="primary" size="sm" icon={<IconPlus size={14} />} className="font-extrabold">
          New
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" flush heading="Create in the Workshop" aria-label="New Workshop item">
        <div className="py-1">
          {entries.map((e) => (
            <MenuRow
              key={e.id ?? `${e.kind}:${e.label}`}
              onSelect={() => void create(e)}
              hint={e.kind === current ? (e.hint ?? 'this list') : e.hint}
            >
              {e.label}
            </MenuRow>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function WorkshopLayout() {
  const { kind } = useParams({ from: '/workshop/$kind' })
  const { itemId } = useParams({ strict: false }) as { itemId?: string }
  const [query, setQuery] = useState('')
  const all = useAllWorkshopItems()
  const teams = useTeams()

  const groups = useMemo<Group[]>(() => {
    const items = all ?? []
    const q = query.trim().toLowerCase()
    const match = (i: WorkshopItem) =>
      !q || i.name.toLowerCase().includes(q) || i.source.toLowerCase().includes(q) || i.notes.toLowerCase().includes(q)
    const entry = (i: WorkshopItem): WorkshopListEntry => {
      const s = subtitleOf(i, teams ?? [], items)
      return { id: i.id, title: i.name, subtitle: s.text, warn: s.warn }
    }
    const of = (pred: (i: WorkshopItem) => boolean) => items.filter((i) => pred(i) && match(i)).map(entry)
    return [
      {
        key: 'character',
        kind: 'character',
        title: 'Characters',
        empty: KIND_LABEL.character.empty,
        items: of((i) => i.kind === 'character'),
      },
      {
        key: 'correction',
        kind: 'correction',
        title: 'Character fixes',
        empty: KIND_LABEL.correction.empty,
        items: of((i) => i.kind === 'correction'),
      },
      {
        key: 'artifactSet',
        kind: 'artifactSet',
        title: 'Artifact sets',
        empty: KIND_LABEL.artifactSet.empty,
        items: of((i) => i.kind === 'artifactSet'),
      },
      {
        key: 'weapon',
        kind: 'weapon',
        title: KIND_LABEL.weapon.group,
        empty: KIND_LABEL.weapon.empty,
        items: of((i) => i.kind === 'weapon'),
      },
      {
        key: 'buff',
        kind: 'buff',
        title: 'Buffs',
        empty: KIND_LABEL.buff.empty,
        items: of((i) => i.kind === 'buff' && i.scope !== 'team'),
      },
      {
        key: 'teambuff',
        kind: 'buff',
        title: 'Team buffs',
        empty: 'No team buffs yet',
        items: of((i) => i.kind === 'buff' && i.scope === 'team'),
      },
      {
        key: 'enemy',
        kind: 'enemy',
        title: 'Enemies',
        empty: KIND_LABEL.enemy.empty,
        items: of((i) => i.kind === 'enemy'),
      },
      {
        key: 'target',
        kind: 'target',
        title: 'Target formulas',
        empty: KIND_LABEL.target.empty,
        items: of((i) => i.kind === 'target'),
      },
    ]
  }, [all, teams, query])

  return (
    <>
      <SidePanel aria-label="Workshop contents">
        <div className="flex items-center justify-between">
          <span className="text-20 font-extrabold">Workshop</span>
          <NewItemMenu current={kind} />
        </div>
        <WorkshopPackButtons />
        <Field label="Search">
          <Input
            type="search"
            size="sm"
            weight="normal"
            placeholder="Name, tag"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Field>
        <nav aria-label="Workshop items" className="flex flex-col gap-3.5">
          {groups.map((g) => (
            <KindGroup
              key={g.key}
              group={g}
              active={g.kind === kind}
              selectedId={g.kind === kind ? itemId : undefined}
            />
          ))}
        </nav>
      </SidePanel>
      <Outlet />
    </>
  )
}

/** Shared header pieces for Workshop item screens (breadcrumb text like "Workshop / Enemy · …"). */
export function workshopKindLabel(kind: WorkshopKind): string {
  return KIND_LABEL[kind].item
}
