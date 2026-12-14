// Edit a character's level, ascension, constellation and talents (GO validates the values).
import { getCharLevelString, talentLimits, validateCharLevelAsc } from '@genshin-optimizer/gi/consts'
import { type CharacterKey, characterName, getInventory } from '@osim/inventory'
import { Button, Checkbox, Dialog, DialogClose, DialogContent, Field, IconTrash, NumberInput, Segmented } from '@osim/ui'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useCharacter } from '../../data'
import { ConfirmDeleteDialog } from '../artifacts/ArtifactEditDialog'
import { isAmbiguousLevel } from '../weapons/weaponModel'

type Asc = 0 | 1 | 2 | 3 | 4 | 5 | 6

/** Level + "ascended" checkbox → GO's level/ascension pair (levels over 90 snap to 90/95/100). */
export function characterLevelAsc(level: number, ascended: boolean): { level: number; ascension: Asc } {
  const base = validateCharLevelAsc(Math.max(1, Math.min(100, Math.round(level))), 0)
  const ascension = (isAmbiguousLevel(base.level) && ascended ? Math.min(6, base.ascension + 1) : base.ascension) as Asc
  return { level: base.level, ascension }
}

export function CharacterEditDialog({ charKey, open, onOpenChange }: { charKey: CharacterKey; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <EditBody charKey={charKey} onDone={() => onOpenChange(false)} />}
    </Dialog>
  )
}

function EditBody({ charKey, onDone }: { charKey: CharacterKey; onDone: () => void }) {
  const char = useCharacter(charKey)
  const navigate = useNavigate()
  const [level, setLevel] = useState(char?.level ?? 1)
  const [ascended, setAscended] = useState(() => (char ? char.ascension > characterLevelAsc(char.level, false).ascension : false))
  const [cons, setCons] = useState(char?.constellation ?? 0)
  const [talent, setTalent] = useState(char?.talent ?? { auto: 1, skill: 1, burst: 1 })
  const [confirm, setConfirm] = useState(false)
  if (!char) return null
  const la = characterLevelAsc(level, ascended)
  const maxTalent = talentLimits[la.ascension]
  const name = characterName(charKey)

  const save = () => {
    const clampT = (v: number) => Math.max(1, Math.min(maxTalent, v))
    getInventory().updateCharacter(charKey, {
      level: la.level,
      ascension: la.ascension,
      constellation: cons,
      talent: { auto: clampT(talent.auto), skill: clampT(talent.skill), burst: clampT(talent.burst) },
    })
    onDone()
  }

  return (
    <>
      <DialogContent
        title={`Edit ${name}`}
        description="Level, constellation and talent levels as in the game"
        width={560}
        footer={
          <>
            <Button variant="danger-outline" size="lg" icon={<IconTrash />} onClick={() => setConfirm(true)}>
              Remove…
            </Button>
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
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
            <Field label="Level" aside={`Lv ${getCharLevelString(la.level, la.ascension)}`}>
              <NumberInput value={level} onValueChange={(v) => setLevel(v ?? 1)} min={1} max={100} steppers decrementLabel="Lower level" incrementLabel="Raise level" />
            </Field>
          </div>
          {isAmbiguousLevel(la.level) && <Checkbox checked={ascended} onCheckedChange={setAscended} label={`Ascended (level ${la.level} of the next phase)`} />}
          <Field label="Constellation">
            <Segmented
              aria-label="Constellation"
              size="lg"
              fullWidth
              value={String(cons)}
              onValueChange={(v) => setCons(Number(v))}
              options={[0, 1, 2, 3, 4, 5, 6].map((c) => ({ value: String(c), label: `C${c}` }))}
            />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            {(
              [
                ['auto', 'Normal attack'],
                ['skill', 'Elemental skill'],
                ['burst', 'Elemental burst'],
              ] as const
            ).map(([k, label]) => (
              <Field key={k} label={label} aside={`max ${maxTalent}`}>
                <NumberInput value={talent[k]} onValueChange={(v) => setTalent((t) => ({ ...t, [k]: v ?? 1 }))} min={1} max={maxTalent} align="left" />
              </Field>
            ))}
          </div>
          <p className="m-0 text-12 leading-[1.45] text-muted">
            Talent levels without constellation bonuses (GO adds C3 / C5 +3 itself). The highest talent level depends on the ascension.
          </p>
        </div>
      </DialogContent>
      <ConfirmDeleteDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remove ${name}?`}
        body={`${name} is removed from this database. The weapon and artifacts stay in the inventory, unequipped. Teams with ${name} keep the slot but cannot be simulated until you add the character again.`}
        confirmLabel="Remove"
        onConfirm={() => {
          getInventory().removeCharacter(charKey)
          onDone()
          void navigate({ to: '/characters' })
        }}
      />
    </>
  )
}
