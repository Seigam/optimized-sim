// Character picker for a team: 1–4 members from the inventory (and Workshop custom characters),
// selection order = slot order. Used by "New team" (with a team name) and "Edit members".
import type { MemberKey } from '@osim/core'
import {
  Badge,
  Button,
  CharacterAvatar,
  Chip,
  cn,
  Dialog,
  DialogContent,
  ElementDot,
  elementColor,
  Field,
  IconClose,
  IconPlus,
  Input,
  Notice,
  RarityStars,
  SearchInput,
} from '@osim/ui'
import { useMemo, useState } from 'react'
import { useCharacters, useWorkshopItems } from '../../data'
import { type MemberInfo, memberInfo } from './members'
import { defaultTeamName, fmtInt } from './teamsModel'

const MAX_MEMBERS = 4
const ELEMENTS = ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro'] as const
type ElementFilter = (typeof ELEMENTS)[number] | 'all'

export interface MemberPickerResult {
  name: string
  members: MemberKey[]
}

export interface MemberPickerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** create: with a team name field · edit: members only */
  mode: 'create' | 'edit'
  initialMembers?: readonly MemberKey[] | undefined
  /** Database label for the description ("Database 1"). */
  databaseLabel?: string | undefined
  /** Saves; throw to show the error in the dialog. */
  onConfirm: (result: MemberPickerResult) => Promise<void>
}

export function MemberPickerDialog({ open, onOpenChange, ...rest }: MemberPickerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <PickerContent {...rest} onClose={() => onOpenChange(false)} />}
    </Dialog>
  )
}

interface Entry {
  info: MemberInfo
  level: number | undefined
  cons: number | undefined
  haystack: string
}

function PickerContent({
  mode,
  initialMembers,
  databaseLabel,
  onConfirm,
  onClose,
}: Omit<MemberPickerDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const characters = useCharacters()
  const customs = useWorkshopItems('character')
  const [members, setMembers] = useState<MemberKey[]>(() => [...(initialMembers ?? [])].slice(0, MAX_MEMBERS))
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [search, setSearch] = useState('')
  const [element, setElement] = useState<ElementFilter>('all')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const entries = useMemo<Entry[]>(() => {
    const own: Entry[] = [...characters]
      .map((c) => {
        const info = memberInfo(c.key, customs)
        return {
          info,
          level: c.level,
          cons: c.constellation,
          haystack: `${info.name} ${info.element ?? ''}`.toLowerCase(),
        }
      })
      .sort(
        (a, b) =>
          (b.level ?? 0) - (a.level ?? 0) ||
          (b.info.rarity ?? 0) - (a.info.rarity ?? 0) ||
          a.info.name.localeCompare(b.info.name),
      )
    const custom: Entry[] = (customs ?? [])
      .filter((c) => c.status !== 'off')
      .map((c) => {
        const info = memberInfo(`custom:${c.id}`, customs)
        return {
          info,
          level: 90,
          cons: c.simulation.setup?.cons,
          haystack: `${info.name} ${info.element ?? ''} workshop`.toLowerCase(),
        }
      })
    return [...own, ...custom]
  }, [characters, customs])

  const infoByMember = useMemo(() => new Map(entries.map((e) => [e.info.member, e.info])), [entries])
  const infoOf = (m: MemberKey) => infoByMember.get(m) ?? memberInfo(m, customs)

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const visible = entries.filter(
    (e) => (element === 'all' || e.info.element === element) && words.every((w) => e.haystack.includes(w)),
  )
  const ownVisible = visible.filter((e) => e.info.kind === 'character')
  const customVisible = visible.filter((e) => e.info.kind === 'custom')

  const autoName = defaultTeamName(members.map((m) => infoOf(m).name))
  const teamName = nameTouched ? name : autoName
  const full = members.length >= MAX_MEMBERS

  const toggle = (m: MemberKey) => {
    setError(null)
    setMembers((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : cur.length >= MAX_MEMBERS ? cur : [...cur, m]))
  }

  const confirm = async () => {
    if (members.length === 0 || saving) return
    setSaving(true)
    setError(null)
    try {
      await onConfirm({ name: teamName.trim() || autoName, members })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  const title = mode === 'create' ? 'New team' : 'Edit members'
  const description =
    mode === 'create'
      ? `Pick up to four characters from ${databaseLabel ?? 'your database'}. The order you pick them in is the slot order.`
      : 'Pick up to four characters. The order you pick them in is the slot order. The script is not changed.'

  return (
    <DialogContent
      title={title}
      description={description}
      width={820}
      footerNotice={
        error ? (
          <Notice tone="error" urgent>
            {error}
          </Notice>
        ) : undefined
      }
      footer={
        <>
          <span className="mr-auto text-12 text-muted">
            {members.length} of {MAX_MEMBERS} slots filled
          </span>
          <Button size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button size="lg" variant="primary" disabled={members.length === 0 || saving} onClick={() => void confirm()}>
            {mode === 'create' ? (saving ? 'Creating…' : 'Create team') : saving ? 'Saving…' : 'Save members'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {mode === 'create' && (
          <Field
            label="Team name"
            hint={nameTouched ? undefined : 'Named after the first member until you type a name.'}
          >
            <Input
              value={teamName}
              maxLength={80}
              onChange={(e) => {
                setNameTouched(true)
                setName(e.target.value)
              }}
            />
          </Field>
        )}

        <section aria-label="Selected members" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Array.from({ length: MAX_MEMBERS }, (_, i) => {
            const m = members[i]
            if (!m) {
              return (
                <div
                  key={i}
                  className="flex h-14 items-center gap-2 rounded-tile-sm border-[1.5px] border-dashed border-line-strong px-3 text-13 text-muted"
                >
                  <span className="font-semibold">Slot {i + 1}</span>
                  <span className="text-12">empty</span>
                </div>
              )
            }
            const info = infoOf(m)
            return (
              <div key={m} className="flex h-14 min-w-0 items-center gap-2 rounded-tile-sm bg-raised pr-1 pl-2">
                <CharacterAvatar charKey={info.charKey} name={info.name} element={info.element} size={40} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-11 font-semibold text-muted">Slot {i + 1}</span>
                  <span className="truncate text-13 font-extrabold">{info.short}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${info.name}`}
                  onClick={() => toggle(m)}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-chip text-muted hover:bg-line hover:text-text"
                >
                  <IconClose size={12} />
                </button>
              </div>
            )
          })}
        </section>

        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput
            size="md"
            className="min-w-[200px] flex-[1_1_240px]"
            placeholder="Search characters"
            aria-label="Search characters"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <fieldset className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
            <legend className="sr-only">Element</legend>
            <Chip size="sm" selected={element === 'all'} onClick={() => setElement('all')}>
              All
            </Chip>
            {ELEMENTS.map((el) => (
              <Chip
                key={el}
                size="sm"
                selected={element === el}
                dot={elementColor(el)}
                onClick={() => setElement((cur) => (cur === el ? 'all' : el))}
              >
                {el[0]?.toUpperCase()}
                {el.slice(1)}
              </Chip>
            ))}
          </fieldset>
        </div>

        <div className="flex max-h-[360px] flex-col gap-3 overflow-y-auto pr-1">
          {entries.length === 0 ? (
            <p className="m-0 py-6 text-center text-13 text-muted">
              There are no characters in this database yet. Import your account first.
            </p>
          ) : visible.length === 0 ? (
            <p className="m-0 py-6 text-center text-13 text-muted">No character matches the search.</p>
          ) : (
            <>
              {ownVisible.length > 0 && (
                <CharacterGrid
                  label="Characters"
                  entries={ownVisible}
                  members={members}
                  full={full}
                  onToggle={toggle}
                />
              )}
              {customVisible.length > 0 && (
                <CharacterGrid
                  label="Workshop characters"
                  entries={customVisible}
                  members={members}
                  full={full}
                  onToggle={toggle}
                  heading
                />
              )}
            </>
          )}
        </div>
      </div>
    </DialogContent>
  )
}

function CharacterGrid({
  label,
  entries,
  members,
  full,
  onToggle,
  heading,
}: {
  label: string
  entries: Entry[]
  members: readonly MemberKey[]
  full: boolean
  onToggle: (m: MemberKey) => void
  heading?: boolean
}) {
  return (
    <div className="flex flex-col gap-2">
      {heading && <h3 className="m-0 text-12 font-semibold text-muted">{label}</h3>}
      <ul aria-label={label} className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2 p-0">
        {entries.map((e) => {
          const slot = members.indexOf(e.info.member)
          const selected = slot >= 0
          const disabled = !selected && full
          return (
            <li key={e.info.member} className="flex">
              <button
                type="button"
                aria-pressed={selected}
                disabled={disabled}
                title={disabled ? 'A team has at most four members' : undefined}
                onClick={() => onToggle(e.info.member)}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-2.5 rounded-tile-sm border p-1.5 pr-2 text-left transition-colors',
                  selected ? 'border-jade bg-jade-tint' : 'border-line hover:bg-raised',
                  'disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent',
                )}
              >
                <span className="relative shrink-0">
                  <CharacterAvatar charKey={e.info.charKey} name={e.info.name} element={e.info.element} size={44} />
                  {selected && (
                    <span className="absolute -top-1 -left-1 flex size-5 items-center justify-center rounded-full bg-jade text-11 font-extrabold text-on-jade">
                      {slot + 1}
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-13 font-extrabold">{e.info.name}</span>
                  <span className="flex items-center gap-1.5 text-12 text-muted">
                    {e.info.element && <ElementDot element={e.info.element} size={7} />}
                    {e.info.kind === 'custom' ? (
                      <Badge tone="jade" size="sm">
                        Workshop
                      </Badge>
                    ) : (
                      <span>
                        Lv {e.level != null ? fmtInt(e.level) : '?'} · C{e.cons ?? 0}
                      </span>
                    )}
                    {e.info.rarity != null && <RarityStars rarity={e.info.rarity} className="ml-auto" />}
                  </span>
                </span>
                {selected ? (
                  <span className="sr-only">, slot {slot + 1}</span>
                ) : (
                  !disabled && <IconPlus size={12} className="shrink-0 text-muted" />
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
