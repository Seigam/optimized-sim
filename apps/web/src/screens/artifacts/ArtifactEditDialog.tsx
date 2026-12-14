// Add / edit artifact dialog (EN-Artifact-Edit). Used by the /artifacts/new and
// /artifacts/$artifactId routes and by the Character page's equipment tiles.
import { allArtifactSetKeys, charKeyToLocCharKey } from '@genshin-optimizer/gi/consts'
import {
  type ArtifactSetKey,
  type ArtifactSlotKey,
  artifactSetName,
  artifactSlotName,
  type CharacterKey,
  characterElement,
  characterName,
  formatStat,
  getInventory,
  type ICachedArtifact,
  isPercentStat,
  type LocationCharacterKey,
  type MainStatKey,
  type SubstatKey,
  statName,
} from '@osim/inventory'
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  elementColor,
  IconMinus,
  IconPlus,
  IconScan,
  IconTrash,
  Notice,
  NumberInput,
  ProgressBar,
  RollPips,
  Segmented,
  Select,
  type SelectOption,
  Slider,
  Switch,
  Tooltip,
} from '@osim/ui'
import { type ReactNode, useMemo, useState } from 'react'
import { useArtifact, useArtifacts, useCharacters } from '../../data'
import { fmtPct } from '../characters/common'
import { ArtifactTile, wearerOf } from './ArtifactTile'
import {
  type ArtifactDraft,
  checkDraft,
  draftFromArtifact,
  draftToArtifact,
  findDuplicate,
  mainStatOptions,
  mainStatValue,
  maxArtifactLevel,
  newDraft,
  normalizeDraft,
  rarityOptions,
  setOptionsByName,
  slotOptions,
  substatOptions,
} from './artifactDraft'
import { artifactEfficiency, setColor } from './artifactModel'

const EDITABLE_SETS = setOptionsByName(allArtifactSetKeys.filter((k) => rarityOptions(k).length > 0))

export interface ArtifactEditDialogProps {
  /** artifact id to edit, or 'new' */
  artifactId: string
  open: boolean
  onClose: () => void
  /** new artifacts: start with this slot / wearer */
  initial?: { slotKey?: ArtifactSlotKey; location?: LocationCharacterKey } | undefined
  /** called after a successful save with the artifact id */
  onSaved?: ((id: string) => void) | undefined
  /** "Show it" on the duplicate warning */
  onShowArtifact?: ((id: string) => void) | undefined
}

export function ArtifactEditDialog(props: ArtifactEditDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      {props.open && <EditDialogBody key={props.artifactId} {...props} />}
    </Dialog>
  )
}

function defaultSet(arts: readonly ICachedArtifact[]): ArtifactSetKey {
  const counts = new Map<ArtifactSetKey, number>()
  for (const a of arts) counts.set(a.setKey, (counts.get(a.setKey) ?? 0) + 1)
  let best: ArtifactSetKey = 'GladiatorsFinale'
  let n = -1
  for (const [k, c] of counts) if (c > n) [best, n] = [k, c]
  return best
}

function EditDialogBody({ artifactId, onClose, initial, onSaved, onShowArtifact }: ArtifactEditDialogProps) {
  const isNew = artifactId === 'new'
  const existing = useArtifact(isNew ? undefined : artifactId)
  const all = useArtifacts()
  const characters = useCharacters()
  const [draft, setDraft] = useState<ArtifactDraft>(() => {
    if (existing) return draftFromArtifact(existing)
    const d = newDraft(defaultSet(all), initial?.slotKey ?? 'flower')
    return initial?.location ? { ...d, location: initial.location } : d
  })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const update = (patch: Partial<ArtifactDraft>) => setDraft((d) => normalizeDraft({ ...d, ...patch }))
  const setLine = (i: number, patch: Partial<ArtifactDraft['lines'][number]>) =>
    setDraft((d) => normalizeDraft({ ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))

  const check = useMemo(() => checkDraft(draft, isNew ? 'new' : artifactId), [draft, isNew, artifactId])
  const preview = check.preview
  const eff = preview ? artifactEfficiency(preview) : 0

  // Rank among the user's artifacts of the same set and slot.
  const rank = useMemo(() => {
    if (!preview) return null
    const peers = all.filter((a) => a.setKey === preview.setKey && a.slotKey === preview.slotKey && a.id !== artifactId)
    if (peers.length < 2) return null
    const below = peers.filter((a) => artifactEfficiency(a) < eff).length
    return { pct: below / peers.length, n: peers.length }
  }, [all, preview, eff, artifactId])

  const duplicate = useMemo(() => {
    if (!preview) return undefined
    const raw = draftToArtifact(draft)
    const inv = getInventory()
    return findDuplicate(raw, all, inv.findDuplicates(raw, isNew ? undefined : artifactId), isNew ? undefined : artifactId)
  }, [draft, preview, all, isNew, artifactId])

  if (!isNew && !existing) {
    return (
      <DialogContent title="Artifact not found" description="It may have been deleted." footer={<Button size="lg" onClick={onClose}>Close</Button>}>
        <p className="m-0 text-13 text-muted">There is no artifact with id {artifactId} in this database.</p>
      </DialogContent>
    )
  }

  const maxLevel = maxArtifactLevel(draft.rarity)
  const locOptions = equipOptions(characters)
  const target = draft.location ? wearerOf(draft.location) : undefined
  const equipHint = equipNote(draft, existing)
  const canSave = !!preview && check.errors.length === 0

  const save = () => {
    if (!preview) return
    const inv = getInventory()
    const raw = draftToArtifact(draft)
    let id = artifactId
    if (isNew) {
      const res = inv.addArtifact({ ...raw, location: '' })
      if (!res.ok) {
        setSaveError(res.errors.join(' · '))
        return
      }
      id = res.id
    } else {
      const { location: _l, ...rest } = raw
      if (!inv.updateArtifact(id, rest)) {
        setSaveError('The inventory did not accept the change')
        return
      }
    }
    const before = inv.artifact(id)?.location ?? ''
    if (draft.location !== before) {
      if (!draft.location) inv.unequipArtifact(id)
      else inv.equipArtifact(inv.locationToCharacterKey(draft.location), id)
    }
    onSaved?.(id)
    onClose()
  }

  const remove = () => {
    getInventory().deleteArtifact(artifactId)
    onClose()
  }

  const setOptions: SelectOption[] = EDITABLE_SETS.map((k) => ({ value: k, label: artifactSetName(k), dot: setColor(k) }))
  const mainOptions: SelectOption[] = mainStatOptions(draft.slotKey).map((k) => ({
    value: k,
    textValue: statName(k),
    label: (
      <>
        {statName(k)} <span className="text-muted">·</span> <strong className="font-extrabold">{formatStat(k, mainStatValue(k, draft.rarity, draft.level))}</strong>
      </>
    ),
  }))
  const rollsText = preview
    ? `${check.rolls.total} rolls${check.rolls.startLines ? `, started with ${check.rolls.startLines} lines` : ''}`
    : 'enter the values to see the rolls'

  return (
    <>
      <DialogContent
        title={isNew ? 'Add artifact' : 'Edit artifact'}
        description={
          isNew
            ? 'Enter it as shown in the game · substat rolls are worked out from the values'
            : `${artifactSetName(draft.setKey)} · ${artifactSlotName(draft.slotKey)}`
        }
        footerNotice={
          duplicate ? (
            <Notice
              action={
                onShowArtifact ? (
                  <button type="button" className="underline" onClick={() => onShowArtifact(duplicate.artifact.id)}>
                    Show it
                  </button>
                ) : undefined
              }
            >
              {duplicateText(duplicate)}
            </Notice>
          ) : saveError ? (
            <Notice tone="error" urgent>
              {saveError}
            </Notice>
          ) : undefined
        }
        footer={
          <>
            {!isNew && (
              <Button variant="danger" size="lg" icon={<IconTrash />} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            <span className="flex-1" />
            <DialogClose asChild>
              <Button size="lg" className="px-[18px]">
                Cancel
              </Button>
            </DialogClose>
            <Button variant="primary" size="lg" className="px-6" disabled={!canSave} onClick={save}>
              {isNew ? 'Add' : 'Save'}
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap gap-5">
          <div className="flex min-w-0 flex-[1_1_400px] flex-col gap-3.5">
            <LabeledBlock label="Set">
              <Select aria-label="Set" value={draft.setKey} onValueChange={(v) => update({ setKey: v as ArtifactSetKey })} options={setOptions} />
            </LabeledBlock>
            <LabeledBlock label="Slot" id="art-slot">
              <Segmented
                aria-labelledby="art-slot"
                size="lg"
                fullWidth
                value={draft.slotKey}
                onValueChange={(v) => update({ slotKey: v })}
                options={(['flower', 'plume', 'sands', 'goblet', 'circlet'] as const).map((s) => ({
                  value: s,
                  label: artifactSlotName(s, true),
                  disabled: !slotOptions(draft.setKey).includes(s),
                }))}
              />
            </LabeledBlock>
            <div className="flex flex-wrap gap-x-[18px] gap-y-3.5">
              <LabeledBlock label="Rarity" id="art-rarity" className="flex-none">
                <Segmented
                  aria-labelledby="art-rarity"
                  size="lg"
                  value={String(draft.rarity)}
                  onValueChange={(v) => update({ rarity: Number(v) as ArtifactDraft['rarity'], level: Math.min(draft.level, maxArtifactLevel(Number(v))) })}
                  options={rarityOptions(draft.setKey).map((r) => ({
                    value: String(r),
                    label: (
                      <>
                        <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: `var(--color-r${r})` }} />
                        {r}★
                      </>
                    ),
                    'aria-label': `${r} stars`,
                  }))}
                />
              </LabeledBlock>
              <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5">
                <div className="flex justify-between text-12 font-semibold">
                  <span className="text-muted">Level</span>
                  <span>
                    +{draft.level}
                    {draft.level === maxLevel ? ' · max' : ''}
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <Button
                    size="md"
                    className="size-10 px-0"
                    aria-label="Lower level"
                    disabled={draft.level <= 0}
                    onClick={() => update({ level: draft.level - 1 })}
                  >
                    <IconMinus size={14} />
                  </Button>
                  <Slider
                    className="min-w-0 flex-1 pt-2"
                    value={[draft.level]}
                    onValueChange={([v]) => update({ level: v ?? 0 })}
                    min={0}
                    max={maxLevel}
                    step={1}
                    thumbLabels={['Level']}
                    formatValue={(v) => `+${v}`}
                    marks={Array.from({ length: Math.floor(maxLevel / 4) + 1 }, (_, i) => ({ value: i * 4, label: `+${i * 4}` }))}
                  />
                  <Button
                    size="md"
                    className="size-10 px-0"
                    aria-label="Raise level"
                    disabled={draft.level >= maxLevel}
                    onClick={() => update({ level: draft.level + 1 })}
                  >
                    <IconPlus size={14} />
                  </Button>
                </div>
              </div>
            </div>
            <LabeledBlock label="Main stat" hint="The value is worked out from slot, rarity and level.">
              <Select
                aria-label="Main stat"
                value={draft.mainStatKey}
                onValueChange={(v) => update({ mainStatKey: v as MainStatKey })}
                options={mainOptions}
              />
            </LabeledBlock>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2.5">
                <span id="art-subs" className="text-12 font-semibold text-muted">
                  Substats
                </span>
                <span className="text-12 text-muted">Rolls are worked out from the values · {rollsText}</span>
              </div>
              {draft.lines.map((line, i) => {
                const sub = preview && line.key ? findLine(preview, line.key) : undefined
                const opts: SelectOption[] = [
                  { value: 'none', label: <span className="text-muted">No substat</span>, textValue: 'No substat' },
                  ...substatOptions(draft, i).map((k) => ({ value: k, label: statName(k) })),
                ]
                const invalid = !!line.key && line.value != null && line.value > 0 && preview && (!sub || sub.rolls.length === 0)
                return (
                  <div key={i} className="flex items-center gap-2">
                    <Select
                      aria-label={`Substat ${i + 1}`}
                      value={line.key || 'none'}
                      onValueChange={(v) => setLine(i, { key: v === 'none' ? '' : (v as SubstatKey), ...(v === 'none' ? { value: null } : {}) })}
                      options={opts}
                      size="md"
                      className="min-w-0 flex-[1_1_140px] text-13"
                    />
                    <NumberInput
                      aria-label={`Substat ${i + 1} value`}
                      value={line.value}
                      nullable
                      onValueChange={(v) => setLine(i, { value: v })}
                      min={0}
                      step={line.key && isPercentStat(line.key) ? 0.1 : 1}
                      trailing={line.key && isPercentStat(line.key) ? '%' : undefined}
                      disabled={!line.key}
                      invalid={!!invalid}
                      className="w-[92px] shrink-0"
                      inputClassName="font-extrabold"
                    />
                    <RollPips rolls={sub?.rolls.length ?? 0} size={6} />
                    <span aria-hidden="true" className="w-[52px] shrink-0 text-12 font-semibold text-muted">
                      {line.key ? (invalid ? 'invalid' : `rolls: ${sub?.rolls.length ?? 0}`) : ''}
                    </span>
                  </div>
                )
              })}
              {draft.level < 4 && draft.lines.every((l) => l.key) && (
                <Switch
                  checked={draft.fourthInactive}
                  onCheckedChange={(v) => update({ fourthInactive: v })}
                  label="The 4th line is not active yet (it unlocks at +4)"
                />
              )}
            </div>
            <div className="flex flex-wrap items-start gap-x-[18px] gap-y-3.5">
              <LabeledBlock label="Equip to" hint={equipHint} className="flex-[1_1_240px]">
                <Select
                  aria-label="Equip to"
                  value={draft.location || 'none'}
                  onValueChange={(v) => update({ location: v === 'none' ? '' : (v as LocationCharacterKey) })}
                  options={locOptions}
                />
              </LabeledBlock>
              <LabeledBlock label="Protection" className="flex-none">
                <div className="flex h-10 items-center px-1">
                  <Switch checked={draft.lock} onCheckedChange={(v) => update({ lock: v })} label={draft.lock ? 'Locked' : 'Unlocked'} />
                </div>
              </LabeledBlock>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
              <Tooltip content="Screenshot reading comes in a later version">
                <Button icon={<IconScan />} aria-disabled="true">
                  Read from screenshot
                </Button>
              </Tooltip>
              <span className="flex-[1_1_180px] text-12 leading-[1.4] text-muted">Fills the form from an image; check the values before saving.</span>
            </div>
            {(check.errors.length > 0 || check.warnings.length > 0) && (
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-12">
                {check.errors.map((e) => (
                  <li key={e} className="text-danger">
                    {e}
                  </li>
                ))}
                {check.warnings.map((w) => (
                  <li key={w} className="text-warn">
                    {w}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <aside aria-label="Preview" className="flex max-w-[260px] min-w-0 flex-[1_1_230px] flex-col gap-3">
            <span className="text-12 font-semibold text-muted">Preview</span>
            {preview ? (
              <ArtifactTile art={preview} tone="raised" />
            ) : (
              <div className="rounded-tile border border-dashed border-line-strong p-4 text-13 text-muted">
                The preview appears when the artifact is valid.
              </div>
            )}
            <div className="flex flex-col gap-1.5 rounded-tile bg-raised px-3.5 py-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-12 font-semibold text-muted">Substat efficiency</span>
                <span className="text-12 text-muted">all substats</span>
              </div>
              <div className="text-[30px] leading-[1.1] font-extrabold">{preview ? fmtPct(eff) : '—'}</div>
              <ProgressBar value={eff} height={6} track="bg" />
              <span className="text-12 leading-[1.45] text-text-2">
                Roll value ÷ 9 max rolls.
                {rank
                  ? rank.pct >= 0.995
                    ? ` The best of your ${rank.n} ${artifactSetName(draft.setKey)} ${artifactSlotName(draft.slotKey, true).toLowerCase()}s.`
                    : ` Better than ${fmtPct(rank.pct)} of your ${artifactSetName(draft.setKey)} ${artifactSlotName(draft.slotKey, true).toLowerCase()}s.`
                  : ''}
                {target && draft.location !== existing?.location ? ` Goes to ${target.name} on save.` : ''}
              </span>
            </div>
          </aside>
        </div>
      </DialogContent>
      <ConfirmDeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this artifact?"
        body={`${artifactSetName(draft.setKey)} ${artifactSlotName(draft.slotKey, true)} (+${draft.level}) is removed from this database${existing?.location ? ' and unequipped' : ''}. This cannot be undone.`}
        onConfirm={remove}
      />
    </>
  )
}

function findLine(art: ICachedArtifact, key: SubstatKey) {
  return art.substats.find((s) => s.key === key) ?? art.unactivatedSubstats?.find((s) => s.key === key)
}

function duplicateText(m: NonNullable<ReturnType<typeof findDuplicate>>): string {
  const a = m.artifact
  const where = a.location ? ` on ${characterName(a.location)}` : ' (unequipped)'
  const what = `${artifactSetName(a.setKey)} ${artifactSlotName(a.slotKey, true).toLowerCase()} +${a.level}${where}`
  if (m.kind === 'upgrade') return `Looks like a leveled-up version of an artifact you already have — ${what}`
  return `Looks like an artifact you already have (${fmtPct(m.score)} match) — ${what}`
}

function equipOptions(characters: readonly { key: CharacterKey }[]): SelectOption[] {
  const seen = new Set<string>()
  const opts: SelectOption[] = [{ value: 'none', label: 'Not equipped' }]
  const sorted = [...characters].sort((a, b) => characterName(a.key).localeCompare(characterName(b.key), 'en'))
  for (const c of sorted) {
    const loc = charKeyToLocCharKey(c.key)
    if (seen.has(loc)) continue
    seen.add(loc)
    let dot: string | undefined
    try {
      dot = elementColor(characterElement(c.key))
    } catch {
      dot = undefined
    }
    opts.push({ value: loc, label: characterName(loc), dot })
  }
  return opts
}

/** What equipping does to the slot's current artifact (GO swaps). */
function equipNote(draft: ArtifactDraft, existing: ICachedArtifact | undefined): string | undefined {
  if (!draft.location || draft.location === existing?.location) return undefined
  const inv = getInventory()
  const charKey = inv.locationToCharacterKey(draft.location)
  const current = inv.character(charKey)?.equippedArtifacts[draft.slotKey]
  const slot = artifactSlotName(draft.slotKey, true).toLowerCase()
  const name = characterName(draft.location)
  if (!current || current === existing?.id) return undefined
  if (existing?.location) return `${name}'s current ${slot} moves to ${characterName(existing.location)}.`
  return `${name}'s current ${slot} goes back to the inventory.`
}

function LabeledBlock({
  label,
  hint,
  id,
  className,
  children,
}: {
  label: string
  hint?: string | undefined
  id?: string | undefined
  className?: string | undefined
  children: ReactNode
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className ?? ''}`}>
      <span id={id} className="text-12 font-semibold text-muted">
        {label}
      </span>
      {children}
      {hint && <span className="text-12 leading-[1.4] text-muted">{hint}</span>}
    </div>
  )
}

/** Small confirmation dialog for irreversible actions. */
export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel = 'Delete',
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  body: ReactNode
  confirmLabel?: string
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        width={460}
        footer={
          <>
            <DialogClose asChild>
              <Button size="lg">Cancel</Button>
            </DialogClose>
            <Button
              variant="danger"
              size="lg"
              icon={<IconTrash />}
              onClick={() => {
                onConfirm()
                onOpenChange(false)
              }}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <p className="m-0 text-14 leading-[1.5] text-text-2">{body}</p>
      </DialogContent>
    </Dialog>
  )
}
