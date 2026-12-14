// The weapon line of a member card as a control (EN-Team): as equipped, or a Workshop beta weapon of the member's
// weapon type at a refinement R1–R5. Saved in Team.weaponOverrides; the member wields it at Lv 90/90, artifacts stay.
import type { WeaponTypeKey } from '@genshin-optimizer/gi/consts'
import type { MemberKey, WeaponOverride, WorkshopItem } from '@osim/core'
import { weaponTypeName } from '@osim/inventory'
import {
  Badge,
  Button,
  Dot,
  Popover,
  PopoverContent,
  PopoverTrigger,
  rarityColor,
  Segmented,
  Select,
  type SelectOption,
} from '@osim/ui'
import { REFINEMENTS } from '@osim/workshop'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import {
  pickableBetaWeapons,
  type WeaponOverrideForm,
  weaponFormOf,
  weaponLine,
  weaponOverrideOf,
} from './weaponOverride'

const EQUIPPED = '__equipped'
const R_OPTIONS = REFINEMENTS.map((r) => ({ value: String(r), label: `R${r}` }))

export interface WeaponControlProps {
  /** member name for labels */
  name: string
  member: MemberKey
  /** the member's weapon type (beta weapons of this type can be picked) */
  weaponType: WeaponTypeKey | undefined
  /** the equipped weapon's line ("Beyond the Chrysalis R5", "No weapon") */
  equipped: string
  /** rarity of the equipped weapon (dot color) */
  equippedRarity: number | undefined
  override: WeaponOverride | undefined
  items: readonly WorkshopItem[]
  /** saves (undefined = as equipped) */
  onChange: (ov: WeaponOverride | undefined) => Promise<void>
}

/** "Beyond the Chrysalis R5 ▾", with a "Beta weapon" badge when a beta weapon is wielded instead. */
export function WeaponControl({
  name,
  member,
  weaponType,
  equipped,
  equippedRarity,
  override,
  items,
  onChange,
}: WeaponControlProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<WeaponOverrideForm>(() => weaponFormOf(override))
  const line = weaponLine(override, equipped, items, member)
  const weapons = useMemo(() => pickableBetaWeapons(items, weaponType), [items, weaponType])
  const options = useMemo<SelectOption[]>(() => {
    const out: SelectOption[] = [
      { value: EQUIPPED, label: `As equipped (${equipped})`, textValue: 'As equipped' },
      ...weapons.map((w) => ({
        value: w.id,
        label: w.name,
        textValue: w.name,
        hint: `${w.rarity}★ beta${w.status === 'draft' ? ' · draft' : ''}`,
        dot: rarityColor(w.rarity),
      })),
    ]
    // an override whose weapon is gone, off or of another type: listed (disabled) so the user sees and replaces it
    if (override && !out.some((o) => o.value === override.weaponId))
      out.push({
        value: override.weaponId,
        label: line.text.replace(/ R\d$/, ''),
        textValue: 'current override',
        hint: 'unavailable',
        disabled: true,
      })
    return out
  }, [weapons, equipped, override, line.text])
  const next = weaponOverrideOf(form)
  const unchanged =
    (next?.weaponId ?? '') === (override?.weaponId ?? '') && (!next || next.refinement === override?.refinement)
  const beta = override ? weapons.find((w) => w.id === override.weaponId) : undefined
  const dotColor = override ? rarityColor(beta?.rarity) : rarityColor(equippedRarity)

  const apply = async () => {
    setBusy(true)
    try {
      await onChange(next)
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {line.badge && (
        <div className="flex items-center gap-1.5">
          <Badge tone={line.badge.tone} size="sm" title={line.badge.title}>
            {line.badge.text}
          </Badge>
        </div>
      )}
      <div className="flex min-w-0 items-center gap-2 font-semibold">
        <Dot color={dotColor} size={10} shape="square" />
        <Popover
          open={open}
          onOpenChange={(o) => {
            setOpen(o)
            if (o) setForm(weaponFormOf(override))
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Weapon of ${name}: ${line.text} (change)`}
              className="min-w-0 truncate rounded-chip-sm text-left underline decoration-dotted decoration-1 underline-offset-[3px] hover:text-text"
            >
              {line.text}
            </button>
          </PopoverTrigger>
          <PopoverContent aria-label={`Weapon of ${name}`} heading={`Weapon · ${name}`} className="w-[340px]">
            <form
              className="flex flex-col gap-2.5"
              onSubmit={(e) => {
                e.preventDefault()
                void apply()
              }}
            >
              <Select
                aria-label="Weapon"
                size="sm"
                value={form.weaponId || EQUIPPED}
                onValueChange={(v) => setForm((f) => ({ ...f, weaponId: v === EQUIPPED ? '' : v }))}
                options={options}
              />
              {form.weaponId && (
                <Segmented
                  aria-label="Refinement"
                  fullWidth
                  size="sm"
                  value={String(form.refinement)}
                  onValueChange={(r) =>
                    setForm((f) => ({ ...f, refinement: Number(r) as WeaponOverride['refinement'] }))
                  }
                  options={R_OPTIONS}
                />
              )}
              <span className="text-12 leading-[1.45] text-muted">
                {form.weaponId
                  ? `${name} wields this beta weapon at Lv 90/90 instead of ${equipped}; artifacts stay. The simulation, the optimizer and the formula use it.`
                  : `${name}'s equipped weapon (${equipped}).`}
              </span>
              {weapons.length === 0 && (
                <span className="flex flex-col gap-1 text-12 text-muted">
                  No beta {weaponType ? weaponTypeName(weaponType).toLowerCase() : 'weapon'} in the Workshop yet.
                  <Link
                    to="/workshop/$kind"
                    params={{ kind: 'weapon' }}
                    className="w-fit font-semibold text-jade hover:underline"
                  >
                    + Define a beta weapon in the Workshop
                  </Link>
                </span>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" type="submit" disabled={busy || unchanged}>
                  {busy ? 'Saving…' : 'Apply'}
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}
