// The set line of a member card as a control (EN-Team): pick the member's set bonus — as equipped, none, a 4-piece
// or 2+2 of Workshop beta sets and game sets. Saved in Team.setOverrides; main stats and substats stay.
import type { ArtifactSetKey } from '@genshin-optimizer/gi/consts'
import { engineArtifactSets } from '@osim/config-gen'
import type { SetOverride, WorkshopItem } from '@osim/core'
import { artifactSetName } from '@osim/inventory'
import {
  ArtifactIcon,
  Badge,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  Select,
  type SelectOption,
  cn,
} from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { formOf, overrideOf, pickableBetaSets, type SetMode, type SetOverrideForm, setLine } from './setOverride'

const MODES: { value: SetMode; label: string }[] = [
  { value: 'equipped', label: 'As equipped' },
  { value: 'none', label: 'None' },
  { value: '4pc', label: '4-piece' },
  { value: '2+2', label: '2 + 2' },
]

const safeName = (k: ArtifactSetKey): string => {
  try {
    return artifactSetName(k)
  } catch {
    return k
  }
}

let gameSetsCache: { key: ArtifactSetKey; name: string }[] | undefined
/** Game sets the engine implements, by name. */
function gameSets(): { key: ArtifactSetKey; name: string }[] {
  gameSetsCache ??= engineArtifactSets()
    .map((key) => ({ key, name: safeName(key) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return gameSetsCache
}

function useSetOptions(items: readonly WorkshopItem[]): SelectOption[] {
  return useMemo(() => {
    const beta = pickableBetaSets(items).map((s) => ({
      value: `beta:${s.id}`,
      label: s.name,
      textValue: s.name,
      hint: s.status === 'draft' ? 'beta · draft' : 'beta',
      dot: 'var(--color-warn)',
    }))
    const game = gameSets().map((g) => ({
      value: `game:${g.key}`,
      textValue: g.name,
      label: (
        <span className="inline-flex min-w-0 items-center gap-2">
          <ArtifactIcon setKey={g.key} slotKey="flower" size={20} className="shrink-0" />
          <span className="truncate">{g.name}</span>
        </span>
      ),
    }))
    return [...beta, ...game]
  }, [items])
}

export interface SetBonusControlProps {
  /** member name for labels */
  name: string
  /** the line of the pieces' own sets ("Thundersoother ×4"); undefined = no set bonus */
  equipped: string | undefined
  override: SetOverride | undefined
  items: readonly WorkshopItem[]
  /** short set names on the card */
  nameOf: (k: ArtifactSetKey) => string
  /** saves (undefined = as equipped) */
  onChange: (ov: SetOverride | undefined) => Promise<void>
  /** words after the set line ("· talents 9/9/9") */
  after?: string
}

/** "Thundersoother ×4 ▾ · talents 9/9/9", with a "Beta set" / "Set override" badge when overridden. */
export function SetBonusControl({ name, equipped, override, items, nameOf, onChange, after }: SetBonusControlProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const options = useSetOptions(items)
  const line = setLine(override, equipped, items, nameOf)
  const defaults = { a: options[0]?.value, b: options[1]?.value }
  const [form, setForm] = useState<SetOverrideForm>(() => formOf(override, defaults))
  const next = overrideOf(form)
  const betaCount = pickableBetaSets(items).length

  const apply = async () => {
    if (next === null) return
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
      <div className="flex min-w-0 items-baseline gap-1 text-13 text-muted">
        <Popover
          open={open}
          onOpenChange={(o) => {
            setOpen(o)
            if (o) setForm(formOf(override, defaults))
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Set bonus of ${name}: ${line.text} (change)`}
              className={cn(
                'min-w-0 truncate rounded-chip-sm text-left underline decoration-dotted decoration-1 underline-offset-[3px] hover:text-text',
                override ? 'font-semibold text-text-2' : '',
              )}
            >
              {line.text}
            </button>
          </PopoverTrigger>
          <PopoverContent aria-label={`Set bonus of ${name}`} heading={`Set bonus · ${name}`} className="w-[340px]">
            <form
              className="flex flex-col gap-2.5"
              onSubmit={(e) => {
                e.preventDefault()
                void apply()
              }}
            >
              <Segmented
                aria-label="Set bonus"
                fullWidth
                size="sm"
                value={form.mode}
                onValueChange={(mode) => setForm((f) => ({ ...f, mode }))}
                options={MODES}
              />
              {(form.mode === '4pc' || form.mode === '2+2') && (
                <Select
                  aria-label={form.mode === '2+2' ? 'First set (2 pieces)' : 'Set (4 pieces)'}
                  size="sm"
                  value={form.a}
                  onValueChange={(a) => setForm((f) => ({ ...f, a }))}
                  options={options}
                  placeholder="Choose a set"
                />
              )}
              {form.mode === '2+2' && (
                <Select
                  aria-label="Second set (2 pieces)"
                  size="sm"
                  value={form.b}
                  onValueChange={(b) => setForm((f) => ({ ...f, b }))}
                  options={options.filter((o) => o.value !== form.a)}
                  placeholder="Choose a set"
                />
              )}
              <span className="text-12 leading-[1.45] text-muted">
                {form.mode === 'equipped'
                  ? `The set bonus of ${name}'s pieces${equipped ? ` (${equipped})` : ''}.`
                  : form.mode === 'none'
                    ? 'No set bonus at all; main stats and substats stay.'
                    : 'Only the set bonus changes: main stats and substats stay. The simulation, the optimizer and the formula use it.'}
              </span>
              {betaCount === 0 && (form.mode === '4pc' || form.mode === '2+2') && (
                <Link to="/workshop/$kind" params={{ kind: 'artifactSet' }} className="w-fit text-12 font-semibold text-jade hover:underline">
                  + Define a beta set in the Workshop
                </Link>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" type="submit" disabled={next === null || busy}>
                  {busy ? 'Saving…' : 'Apply'}
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
        {after && <span className="shrink-0">{after}</span>}
      </div>
    </div>
  )
}
