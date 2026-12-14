// Edit a weapon (level, refinement, lock, who holds it) and the "Add weapon" picker.
import { allWeaponKeys, charKeyToLocCharKey } from '@genshin-optimizer/gi/consts'
import {
  type CharacterKey,
  characterElement,
  characterName,
  characterWeaponType,
  formatStat,
  getInventory,
  isGameWeaponKey,
  type LocationCharacterKey,
  statName,
  type WeaponKey,
  type WeaponTypeKey,
  weaponName,
  weaponRarity,
  weaponType,
  weaponTypeName,
} from '@osim/inventory'
import {
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  elementColor,
  EmptyState,
  Field,
  IconTrash,
  KeyValue,
  NumberInput,
  rarityColor,
  SearchInput,
  Segmented,
  Select,
  type SelectOption,
  Switch,
  WeaponIcon,
} from '@osim/ui'
import { useMemo, useState } from 'react'
import { useCharacters, useWeapon } from '../../data'
import { ConfirmDeleteDialog } from '../artifacts/ArtifactEditDialog'
import { fmtInt, matchesSearch } from '../characters/common'
import { ascensionFor, isAmbiguousLevel, levelText, safeWeaponStats } from './weaponModel'

export function WeaponEditDialog({ weaponId, open, onClose }: { weaponId: string | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && weaponId && <WeaponEditBody key={weaponId} weaponId={weaponId} onClose={onClose} />}
    </Dialog>
  )
}

function WeaponEditBody({ weaponId, onClose }: { weaponId: string; onClose: () => void }) {
  const weapon = useWeapon(weaponId)
  const characters = useCharacters()
  const [level, setLevel] = useState(weapon?.level ?? 1)
  const [ascended, setAscended] = useState(weapon ? weapon.ascension > ascensionFor(weapon.level, false).ascension : false)
  const [refinement, setRefinement] = useState<number>(weapon?.refinement ?? 1)
  const [lock, setLock] = useState(weapon?.lock ?? false)
  const [location, setLocation] = useState<LocationCharacterKey | ''>(weapon?.location ?? '')
  const [confirm, setConfirm] = useState(false)

  if (!weapon) {
    return (
      <DialogContent title="Weapon not found" footer={<Button size="lg" onClick={onClose}>Close</Button>}>
        <p className="m-0 text-13 text-muted">It may have been deleted.</p>
      </DialogContent>
    )
  }
  const type = weaponType(weapon.key)
  const rarity = weaponRarity(weapon.key)
  const ascension = ascensionFor(level, ascended).ascension as 0 | 1 | 2 | 3 | 4 | 5 | 6
  const stats = safeWeaponStats({ key: weapon.key, level, ascension, refinement: refinement as 1 | 2 | 3 | 4 | 5 })
  const holders = equipOptions(characters, type, !weapon.location)
  const swapNote = (() => {
    if (!location || location === weapon.location) return undefined
    const inv = getInventory()
    const target = inv.character(inv.locationToCharacterKey(location))
    const theirs = target?.equippedWeapon ? inv.weapon(target.equippedWeapon) : undefined
    if (!theirs) return undefined
    return weapon.location
      ? `${characterName(location)}'s ${weaponName(theirs.key)} goes to ${characterName(weapon.location)}.`
      : `${characterName(location)}'s ${weaponName(theirs.key)} goes back to the inventory.`
  })()

  const save = () => {
    const inv = getInventory()
    inv.updateWeapon(weapon.id, { level, ascension, refinement: refinement as 1 | 2 | 3 | 4 | 5, lock })
    if (location && location !== weapon.location) inv.equipWeapon(inv.locationToCharacterKey(location), weapon.id)
    onClose()
  }

  return (
    <>
      <DialogContent
        title={weaponName(weapon.key)}
        description={`${weaponTypeName(type)} · ${rarity}★`}
        width={620}
        footer={
          <>
            {!weapon.location && (
              <Button variant="danger" size="lg" icon={<IconTrash />} onClick={() => setConfirm(true)}>
                Delete
              </Button>
            )}
            <span className="flex-1" />
            <DialogClose asChild>
              <Button size="lg">Cancel</Button>
            </DialogClose>
            <Button variant="primary" size="lg" className="px-6" onClick={save}>
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap gap-5">
          <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5">
            <Field label="Level" aside={`Lv ${levelText(level, ascension)}`}>
              <NumberInput
                value={level}
                onValueChange={(v) => setLevel(v ?? 1)}
                min={1}
                max={90}
                steppers
                decrementLabel="Lower level"
                incrementLabel="Raise level"
              />
            </Field>
            {isAmbiguousLevel(level) && (
              <Checkbox checked={ascended} onCheckedChange={setAscended} label={`Ascended (level ${level} of the next phase)`} />
            )}
            <Field label="Refinement">
              <Segmented
                aria-label="Refinement"
                size="lg"
                fullWidth
                value={String(refinement)}
                onValueChange={(v) => setRefinement(Number(v))}
                options={[1, 2, 3, 4, 5].map((r) => ({ value: String(r), label: `R${r}` }))}
              />
            </Field>
            <Field
              label="Equipped by"
              hint={swapNote ?? (weapon.location ? 'A character always holds a weapon; pick another character to swap.' : undefined)}
            >
              <Select value={location || 'none'} onValueChange={(v) => setLocation(v === 'none' ? '' : (v as LocationCharacterKey))} options={holders} />
            </Field>
            <Switch checked={lock} onCheckedChange={setLock} label={lock ? 'Locked' : 'Unlocked'} />
          </div>
          <aside aria-label="Stats at this level" className="flex min-w-0 flex-[1_1_200px] flex-col items-start gap-3 rounded-tile bg-raised p-4">
            <WeaponIcon weaponKey={weapon.key} rarity={rarity} size={72} />
            <KeyValue
              labelWidth={110}
              items={[
                { key: 'atk', label: 'Base ATK', value: stats ? fmtInt(stats.main.value) : '—' },
                {
                  key: 'sub',
                  label: stats?.sub ? statName(stats.sub.key) : 'Secondary',
                  value: stats?.sub ? formatStat(stats.sub.key, stats.sub.value) : '—',
                },
                { key: 'lv', label: 'Level', value: levelText(level, ascension) },
              ]}
            />
          </aside>
        </div>
      </DialogContent>
      <ConfirmDeleteDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this weapon?"
        body={`${weaponName(weapon.key)} R${weapon.refinement} is removed from this database. This cannot be undone.`}
        onConfirm={() => {
          getInventory().deleteWeapon(weapon.id)
          onClose()
        }}
      />
    </>
  )
}

function equipOptions(characters: readonly { key: CharacterKey }[], type: WeaponTypeKey, allowNone: boolean): SelectOption[] {
  const opts: SelectOption[] = allowNone ? [{ value: 'none', label: 'Not equipped' }] : []
  const seen = new Set<string>()
  const sorted = characters
    .filter((c) => characterWeaponType(c.key) === type)
    .sort((a, b) => characterName(a.key).localeCompare(characterName(b.key), 'en'))
  for (const c of sorted) {
    const loc = charKeyToLocCharKey(c.key)
    if (seen.has(loc)) continue
    seen.add(loc)
    opts.push({ value: loc, label: characterName(loc), dot: elementColor(characterElement(c.key)) })
  }
  return opts
}

/** Picks a weapon to add (level 1, R1); calls `onAdded` with the new id. */
export function AddWeaponDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (open: boolean) => void; onAdded: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [type, setType] = useState<WeaponTypeKey | 'all'>('all')
  const options = useMemo(
    () =>
      allWeaponKeys
        .filter(isGameWeaponKey)
        .map((key) => {
          try {
            return { key, name: weaponName(key), type: weaponType(key), rarity: weaponRarity(key) }
          } catch {
            return null
          }
        })
        .filter((o): o is { key: WeaponKey; name: string; type: WeaponTypeKey; rarity: 1 | 2 | 3 | 4 | 5 } => !!o)
        .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name, 'en')),
    [],
  )
  const shown = options.filter((o) => (type === 'all' || o.type === type) && matchesSearch(o.name.toLowerCase(), q))
  const add = (key: WeaponKey) => {
    const id = getInventory().addWeapon({ key, level: 1, ascension: 0, refinement: 1 })
    onOpenChange(false)
    if (id) onAdded(id)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Add weapon" description="Added at level 1, R1 · set the level and refinement next." width={760}>
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-wrap gap-2.5">
              <SearchInput aria-label="Search weapons to add" placeholder="Weapon name" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-0 flex-1" autoFocus />
              <Segmented
                aria-label="Weapon type"
                value={type}
                onValueChange={(v) => setType(v as WeaponTypeKey | 'all')}
                options={[
                  { value: 'all', label: 'All' },
                  ...(['sword', 'claymore', 'polearm', 'catalyst', 'bow'] as const).map((t) => ({ value: t, label: weaponTypeName(t) })),
                ]}
                className="self-center"
              />
            </div>
            {shown.length === 0 ? (
              <EmptyState title="No weapon matches" />
            ) : (
              <ul className="m-0 grid max-h-[460px] list-none grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2 overflow-y-auto p-0">
                {shown.map((o) => (
                  <li key={o.key}>
                    <button
                      type="button"
                      onClick={() => add(o.key)}
                      className="flex w-full items-center gap-2.5 rounded-tile-sm border border-line p-2 text-left text-13 font-semibold hover:border-jade hover:bg-jade-tint"
                    >
                      <WeaponIcon weaponKey={o.key} rarity={o.rarity} size={40} />
                      <span className="flex min-w-0 flex-col">
                        <span className="leading-[1.3]">{o.name}</span>
                        <span className="text-12 font-medium" style={{ color: rarityColor(o.rarity) }}>
                          {o.rarity}★ <span className="text-muted">· {weaponTypeName(o.type)}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
