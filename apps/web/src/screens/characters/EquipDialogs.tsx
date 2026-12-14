// Pickers used by the Character page: choose an artifact for a slot or a weapon to equip.
// Equipping follows GO: the slot's current item goes to the picked item's previous owner.
import {
  type ArtifactSlotKey,
  artifactSetName,
  artifactSlotName,
  type CharacterKey,
  characterName,
  formatStat,
  getInventory,
  statName,
  statShortName,
  type WeaponTypeKey,
  weaponName,
  weaponRarity,
  weaponType,
  weaponTypeName,
} from '@osim/inventory'
import { ArtifactIcon, Badge, cn, Dialog, DialogContent, Dot, EmptyState, RollPips, SearchInput, Segmented, WeaponIcon } from '@osim/ui'
import { useMemo, useState } from 'react'
import { useArtifacts, useWeapons } from '../../data'
import { artifactEfficiency, artifactSearchText, setColor } from '../artifacts/artifactModel'
import { levelText, safeWeaponStats } from '../weapons/weaponModel'
import { fmtInt, fmtPct, matchesSearch } from './common'

type Owner = 'all' | 'free'

export function EquipArtifactDialog({
  charKey,
  slot,
  open,
  onOpenChange,
}: {
  charKey: CharacterKey
  slot: ArtifactSlotKey | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && slot && <ArtifactPicker charKey={charKey} slot={slot} onDone={() => onOpenChange(false)} />}
    </Dialog>
  )
}

function ArtifactPicker({ charKey, slot, onDone }: { charKey: CharacterKey; slot: ArtifactSlotKey; onDone: () => void }) {
  const all = useArtifacts()
  const [q, setQ] = useState('')
  const [owner, setOwner] = useState<Owner>('all')
  const current = getInventory().character(charKey)?.equippedArtifacts[slot]
  const list = useMemo(
    () =>
      all
        .filter((a) => a.slotKey === slot && a.id !== current)
        .map((a) => ({ a, eff: artifactEfficiency(a) }))
        .sort((x, y) => y.eff - x.eff || y.a.level - x.a.level),
    [all, slot, current],
  )
  const shown = list.filter(({ a }) => (owner === 'all' || !a.location) && matchesSearch(artifactSearchText(a), q)).slice(0, 150)
  const pick = (id: string) => {
    getInventory().equipArtifact(charKey, id)
    onDone()
  }
  return (
    <DialogContent
      title={`Equip a ${artifactSlotName(slot, true).toLowerCase()}`}
      description={`For ${characterName(charKey)} · sorted by substat efficiency · the current one goes to the picked artifact's owner, or back to the inventory`}
      width={820}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput aria-label="Search artifacts" placeholder="Set, stat or character" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-0 flex-1" autoFocus />
          <Segmented
            aria-label="Show"
            value={owner}
            onValueChange={setOwner}
            options={[
              { value: 'all', label: 'All' },
              { value: 'free', label: 'Unequipped only' },
            ]}
          />
        </div>
        {shown.length === 0 ? (
          <EmptyState title="No artifact to equip" description="No other artifact fits this slot with these filters." />
        ) : (
          <ul className="m-0 flex max-h-[480px] list-none flex-col gap-1.5 overflow-y-auto p-0 pr-1">
            {shown.map(({ a, eff }) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => pick(a.id)}
                  className="flex w-full items-center gap-3 rounded-tile-sm border border-line px-3 py-2 text-left hover:border-jade hover:bg-jade-tint"
                >
                  <ArtifactIcon setKey={a.setKey} slotKey={a.slotKey} rarity={a.rarity} size={40} />
                  <span className="flex w-[210px] min-w-0 shrink-0 flex-col">
                    <span className="flex items-center gap-1.5 text-13 font-semibold">
                      <Dot color={setColor(a.setKey)} />
                      <span className="truncate">{artifactSetName(a.setKey)}</span>
                    </span>
                    <span className="text-12 text-muted">
                      +{a.level} · {statName(a.mainStatKey)} {formatStat(a.mainStatKey, a.mainStatVal)}
                    </span>
                  </span>
                  <span className="hidden min-w-0 flex-1 grid-cols-2 gap-x-3 text-12 md:grid">
                    {a.substats
                      .filter((s) => s.key)
                      .map((s) => (
                        <span key={s.key} className="flex items-center gap-1.5">
                          <span className="min-w-0 flex-1 truncate text-text-2">{statShortName(s.key)}</span>
                          <RollPips rolls={s.rolls.length} size={4} />
                          <strong className="w-10 text-right">{formatStat(s.key, s.value)}</strong>
                        </span>
                      ))}
                  </span>
                  <strong className="w-11 shrink-0 text-right text-13">{fmtPct(eff)}</strong>
                  <span className={cn('w-[120px] shrink-0 truncate text-12 font-semibold', a.location ? 'text-warn' : 'text-muted')}>
                    {a.location ? `on ${characterName(a.location)}` : 'unequipped'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.length > shown.length && shown.length === 150 && <span className="text-12 text-muted">Showing the best 150 · search to narrow down.</span>}
      </div>
    </DialogContent>
  )
}

export function EquipWeaponDialog({
  charKey,
  type,
  open,
  onOpenChange,
}: {
  charKey: CharacterKey
  type: WeaponTypeKey
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <WeaponPicker charKey={charKey} type={type} onDone={() => onOpenChange(false)} />}
    </Dialog>
  )
}

function WeaponPicker({ charKey, type, onDone }: { charKey: CharacterKey; type: WeaponTypeKey; onDone: () => void }) {
  const [q, setQ] = useState('')
  const current = getInventory().character(charKey)?.equippedWeapon
  const weapons = useWeapons((w) => weaponType(w.key) === type, [type])
  const shown = weapons
    .filter((w) => w.id !== current && matchesSearch(`${weaponName(w.key)} ${w.location ? characterName(w.location) : ''}`.toLowerCase(), q))
    .sort((a, b) => weaponRarity(b.key) - weaponRarity(a.key) || b.level - a.level || b.refinement - a.refinement)
  const pick = (id: string) => {
    getInventory().equipWeapon(charKey, id)
    onDone()
  }
  return (
    <DialogContent
      title={`Equip a ${weaponTypeName(type).toLowerCase()}`}
      description={`For ${characterName(charKey)} · the current weapon goes to the picked weapon's owner, or back to the inventory`}
      width={720}
    >
      <div className="flex flex-col gap-3">
        <SearchInput aria-label="Search weapons" placeholder="Weapon or character" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {shown.length === 0 ? (
          <EmptyState title="No other weapon of this type" />
        ) : (
          <ul className="m-0 flex max-h-[480px] list-none flex-col gap-1.5 overflow-y-auto p-0 pr-1">
            {shown.map((w) => {
              const st = safeWeaponStats(w)
              return (
                <li key={w.id}>
                  <button
                    type="button"
                    onClick={() => pick(w.id)}
                    className="flex w-full items-center gap-3 rounded-tile-sm border border-line px-3 py-2 text-left hover:border-jade hover:bg-jade-tint"
                  >
                    <WeaponIcon weaponKey={w.key} rarity={weaponRarity(w.key)} size={40} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-13 font-semibold">{weaponName(w.key)}</span>
                      <span className="text-12 text-muted">
                        Lv {levelText(w.level, w.ascension)} · {st ? `${fmtInt(st.main.value)} ATK` : ''}
                        {st?.sub ? ` · ${statShortName(st.sub.key)} ${formatStat(st.sub.key, st.sub.value)}` : ''}
                      </span>
                    </span>
                    <Badge strong size="sm">
                      R{w.refinement}
                    </Badge>
                    <span className={cn('w-[120px] shrink-0 truncate text-12 font-semibold', w.location ? 'text-warn' : 'text-muted')}>
                      {w.location ? `on ${characterName(w.location)}` : 'unequipped'}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </DialogContent>
  )
}
