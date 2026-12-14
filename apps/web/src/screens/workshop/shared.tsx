// Shared pieces of the Workshop item screens: the editor hook (load → draft → validate → save),
// the header (editable name, source / verified / status badges, Duplicate · Delete · Save),
// engine-support rows and the code block for generated config lines.
import type { WorkshopItem, WorkshopKind } from '@osim/core'
import type { WorkshopItemOf } from '@osim/storage'
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  Dot,
  EmptyState,
  Field,
  IconButton,
  IconPlus,
  IconTrash,
  IconWorkshop,
  Input,
  Notice,
  Page,
  Popover,
  PopoverContent,
  PopoverTrigger,
  STATUS_COLOR,
  SectionTitle,
  Segmented,
  Spinner,
  Textarea,
  cn,
} from '@osim/ui'
import {
  type SupportLine,
  type ValidationIssue,
  type ValidationResult,
  type WorkshopItemDraft,
  newWorkshopItem,
  restoreDraft,
  usedBy,
  validateWorkshopItem,
} from '@osim/workshop'
import { useNavigate, useParams } from '@tanstack/react-router'
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { deleteWorkshopItem, saveWorkshopItem, useAllWorkshopItems, useTeams, useWorkshopItem } from '../../data'
import { WorkshopHistoryDialog } from './HistoryDialog'

export const KIND_ITEM_LABEL: Record<WorkshopKind, string> = {
  character: 'Custom character',
  buff: 'Buff',
  enemy: 'Enemy',
  target: 'Target formula',
  correction: 'Character fix',
  artifactSet: 'Artifact set',
  weapon: 'Weapon',
}

const NF = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
export const fmt = (n: number, digits = 0) => new Intl.NumberFormat('en', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n)
export const fmtPct = (n: number) => `${NF.format(n)}%`

/** Strips the storage-managed fields so the object can go to saveWorkshopItem. */
export function toSaveDraft(item: WorkshopItem | WorkshopItemDraft): WorkshopItemDraft {
  const { version: _v, createdAt: _c, updatedAt: _u, ...rest } = item as WorkshopItem
  return rest as WorkshopItemDraft
}

/** "2 min ago", "just now", "3 h ago", or a date. */
export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' }).format(ts)
}

export interface WorkshopEditor<K extends WorkshopKind> {
  /** the stored item (null when not found) */
  stored: WorkshopItemOf<K> | null
  draft: WorkshopItemOf<K>
  /** replace / patch the draft */
  update: (fn: (d: WorkshopItemOf<K>) => WorkshopItemOf<K>) => void
  dirty: boolean
  validation: ValidationResult
  save: () => Promise<void>
  saving: boolean
  /** shown after a save (e.g. "Saved as draft: …") */
  message: string | null
  duplicate: () => Promise<void>
  remove: () => Promise<void>
  /**
   * Saves `next` as the new version right away and loads it (restore from history, reset to default).
   * `newItems`: items saved just before that the live list may not have yet (for the reference check).
   */
  commit: (next: WorkshopItemDraft, message?: string, newItems?: readonly WorkshopItem[]) => Promise<void>
  allItems: WorkshopItem[]
  teams: NonNullable<ReturnType<typeof useTeams>>
  usedByTeams: string[]
}

type EditorState<K extends WorkshopKind> =
  | { state: 'loading' }
  | { state: 'empty' }
  | { state: 'missing' }
  | ({ state: 'ready' } & WorkshopEditor<K>)

/**
 * Loads the item of the current route (`/workshop/$kind/$itemId`), keeps an editable draft and
 * saves it with saveWorkshopItem (version + 1). `itemId` "new" creates the kind's template and
 * opens it; without an item id the most recently changed item of the kind is opened.
 */
export function useWorkshopEditor<K extends WorkshopKind>(kind: K): EditorState<K> {
  const params = useParams({ strict: false }) as { itemId?: string }
  const itemId = params.itemId
  const navigate = useNavigate()
  const all = useAllWorkshopItems()
  const teams = useTeams()
  const stored = useWorkshopItem(itemId && itemId !== 'new' ? itemId : undefined)
  const [draft, setDraft] = useState<WorkshopItemOf<K> | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const creating = useRef(false)

  // "new": create from the template, then open it
  useEffect(() => {
    if (itemId !== 'new' || creating.current) return
    creating.current = true
    void saveWorkshopItem(newWorkshopItem(kind)).then((item) => {
      void navigate({ to: '/workshop/$kind/$itemId', params: { kind, itemId: item.id }, replace: true })
      creating.current = false
    })
  }, [itemId, kind, navigate])

  // no item selected: open the most recent one of this kind
  const firstOfKind = all?.find((i) => i.kind === kind)
  useEffect(() => {
    if (itemId || !firstOfKind) return
    void navigate({ to: '/workshop/$kind/$itemId', params: { kind, itemId: firstOfKind.id }, replace: true })
  }, [itemId, firstOfKind, kind, navigate])

  // load / reload the draft when another item opens or the stored one changes underneath
  const storedOk = stored && stored.kind === kind ? (stored as WorkshopItemOf<K>) : null
  const lastLoaded = useRef<string>('')
  useEffect(() => {
    if (!storedOk) return
    const json = JSON.stringify(storedOk)
    setDraft((d) => {
      if (!d || d.id !== storedOk.id || JSON.stringify(d) === lastLoaded.current) {
        lastLoaded.current = json
        return storedOk
      }
      return d
    })
    lastLoaded.current = json
  }, [storedOk])
  useEffect(() => setMessage(null), [itemId])

  const items = all ?? []
  const validation = useMemo(() => (draft ? validateWorkshopItem(draft, { items }) : { ok: true, issues: [] }), [draft, items])
  const usedByTeams = useMemo(() => (draft ? usedBy(draft, teams ?? [], { items }).teams.map((t) => t.name) : []), [draft, teams, items])

  if (itemId === 'new' || all === undefined || teams === undefined) return { state: 'loading' }
  if (!itemId) return firstOfKind ? { state: 'loading' } : { state: 'empty' }
  if (stored === undefined) return { state: 'loading' }
  if (!storedOk) return { state: 'missing' }
  const current = draft && draft.id === storedOk.id ? draft : storedOk
  const dirty = JSON.stringify(current) !== JSON.stringify(storedOk)

  const save = async () => {
    setSaving(true)
    try {
      let toSave = current
      let note: string | null = 'Saved'
      if (current.status === 'active' && !validation.ok) {
        toSave = { ...current, status: 'draft' }
        note = 'Saved as draft: fix the problems below to make it active'
      }
      const saved = (await saveWorkshopItem(toSaveDraft(toSave))) as WorkshopItemOf<K>
      setDraft(saved)
      setMessage(note)
    } finally {
      setSaving(false)
    }
  }
  const duplicate = async () => {
    const { id: _id, ...rest } = toSaveDraft(current)
    const copy = await saveWorkshopItem({ ...rest, name: `${current.name} (copy)`, status: 'draft' } as WorkshopItemDraft)
    void navigate({ to: '/workshop/$kind/$itemId', params: { kind, itemId: copy.id } })
  }
  const remove = async () => {
    await deleteWorkshopItem(current.id)
    void navigate({ to: '/workshop/$kind', params: { kind }, replace: true })
  }
  const commit = async (next: WorkshopItemDraft, note = 'Saved', newItems: readonly WorkshopItem[] = []) => {
    setSaving(true)
    try {
      let toSave = { ...toSaveDraft(next), id: storedOk.id } as WorkshopItemDraft
      if (toSave.status === 'active' && !validateWorkshopItem(toSave, { items: [...items, ...newItems] }).ok) {
        toSave = { ...toSave, status: 'draft' } as WorkshopItemDraft
        note = 'Saved as draft: fix the problems below to make it active'
      }
      const saved = (await saveWorkshopItem(toSave)) as WorkshopItemOf<K>
      lastLoaded.current = JSON.stringify(saved)
      setDraft(saved)
      setMessage(note)
    } finally {
      setSaving(false)
    }
  }
  return {
    state: 'ready',
    stored: storedOk,
    draft: current,
    update: (fn) => setDraft(fn(current)),
    dirty,
    validation,
    save,
    saving,
    message,
    duplicate,
    remove,
    commit,
    allItems: items,
    teams: teams ?? [],
    usedByTeams,
  }
}

/** Loading / empty / missing states of a Workshop screen. */
export function WorkshopEditorFallback({ kind, state }: { kind: WorkshopKind; state: 'loading' | 'empty' | 'missing' }) {
  const navigate = useNavigate()
  if (state === 'loading')
    return (
      <Page>
        <div className="flex min-h-[200px] items-center justify-center">
          <Spinner label="Loading" />
        </div>
      </Page>
    )
  return (
    <Page>
      <Card padding="lg">
        <EmptyState
          icon={<IconWorkshop size={20} />}
          title={state === 'missing' ? 'This Workshop item no longer exists' : `No ${KIND_ITEM_LABEL[kind].toLowerCase()} yet`}
          description={
            kind === 'enemy'
              ? 'Custom enemies set level, resistances and positions for the simulation and the formula.'
              : kind === 'buff'
                ? 'Buffs try beta leaks and ideas in both the formula and the simulation.'
                : kind === 'character'
                  ? 'A custom character runs on the generic character module, starting from a real character as template.'
                  : kind === 'correction'
                    ? 'A character fix corrects a character the engine already has: base stats, talent multipliers, constellations and energy, for every team with that character.'
                    : kind === 'artifactSet'
                      ? 'Beta artifact sets let you simulate and optimize with sets the game does not have yet: define the 2-piece and 4-piece bonuses, then pick the set for a team member on the team page.'
                      : kind === 'weapon'
                        ? 'A beta weapon is a weapon the game or engine does not have yet: base ATK, secondary stat and a passive by refinement. Give it to a team member on the team page.'
                        : 'A target formula sums hits × multipliers; the optimizer can rank builds by it.'
          }
          action={
            <Button
              variant="primary"
              icon={<IconPlus size={14} />}
              onClick={() => void navigate({ to: '/workshop/$kind/$itemId', params: { kind, itemId: 'new' } })}
            >
              New {KIND_ITEM_LABEL[kind].toLowerCase()}
            </Button>
          }
        />
      </Card>
    </Page>
  )
}

// ---------------------------------------------------------------------------
// header
// ---------------------------------------------------------------------------

const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'active', label: 'Active' },
  { value: 'off', label: 'Off' },
] as const

export interface WorkshopHeaderProps<K extends WorkshopKind> {
  ed: WorkshopEditor<K>
  /** text after "Workshop / " */
  context: ReactNode
  /** extra badges after source / unverified (e.g. "Supported directly by the simulation engine") */
  badges?: ReactNode
  /** hide the source / verified badge (enemies, target formulas) */
  hideSource?: boolean
  /** hide "Duplicate" (character fixes: one per character) */
  hideDuplicate?: boolean
  /** extra buttons before History (e.g. "Reset everything to default") */
  actions?: ReactNode
}

/** Breadcrumb line, editable 28 px name, badges; Duplicate · Delete · Save on the right. */
export function WorkshopHeader<K extends WorkshopKind>({ ed, context, badges, hideSource, hideDuplicate, actions }: WorkshopHeaderProps<K>) {
  const d = ed.draft
  const [confirm, setConfirm] = useState(false)
  const nameId = useId()
  const nameIssue = ed.validation.issues.find((i) => i.path === 'name')
  return (
    <header className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-[1_1_300px]">
        <div className="text-13 text-muted">
          Workshop / {context}
        </div>
        <label htmlFor={nameId} className="sr-only">
          Name
        </label>
        <h1 className="m-0 mt-0.5 mb-1.5 text-28 font-extrabold">
          <input
            id={nameId}
            value={d.name}
            onChange={(e) => ed.update((x) => ({ ...x, name: e.target.value }))}
            aria-invalid={nameIssue ? true : undefined}
            className={cn(
              '-mx-1 w-full max-w-[720px] rounded-chip border border-transparent bg-transparent px-1 font-extrabold text-text outline-none',
              'hover:border-line focus:border-jade',
              nameIssue && 'border-danger',
            )}
          />
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          {!hideSource && <SourceBadge ed={ed} />}
          {!hideSource && !d.verified && <Badge tone="warn">unverified</Badge>}
          {badges}
          <StatusControl ed={ed} />
          {!ed.validation.ok && (
            <Badge tone="danger" title={ed.validation.issues.map((i) => i.message).join('\n')}>
              invalid · {ed.validation.issues.length} {ed.validation.issues.length === 1 ? 'problem' : 'problems'}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        {ed.message && !ed.dirty && (
          <span role="status" className="text-12 text-muted">
            {ed.message}
          </span>
        )}
        <Dialog open={confirm} onOpenChange={setConfirm}>
          <IconButton label="Delete" icon={<IconTrash size={18} />} variant="ghost" size="xl" onClick={() => setConfirm(true)} />
          <DialogContent
            width={460}
            title={`Delete "${d.name}"?`}
            description={
              ed.usedByTeams.length
                ? d.kind === 'artifactSet'
                  ? `Used by ${ed.usedByTeams.join(', ')}. Those members go back to their equipped set bonus. This cannot be undone.`
                  : d.kind === 'weapon'
                    ? `Used by ${ed.usedByTeams.join(', ')}. Those members go back to their equipped weapon. This cannot be undone.`
                    : `Used by ${ed.usedByTeams.join(', ')}. Those teams lose it. This cannot be undone.`
                : 'This cannot be undone.'
            }
            footer={
              <>
                <DialogClose asChild>
                  <Button>Cancel</Button>
                </DialogClose>
                <Button variant="danger" onClick={() => void ed.remove()}>
                  Delete
                </Button>
              </>
            }
          />
        </Dialog>
        {actions}
        <WorkshopHistoryDialog
          item={ed.stored}
          dirty={ed.dirty}
          onRestore={(rev) => (ed.stored ? ed.commit(restoreDraft(ed.stored, rev), `Restored version ${rev.version} as a new version`) : Promise.resolve())}
        />
        {!hideDuplicate && (
          <Button size="lg" onClick={() => void ed.duplicate()}>
            Duplicate
          </Button>
        )}
        <Button size="lg" variant="primary" disabled={!ed.dirty || ed.saving} onClick={() => void ed.save()}>
          {ed.saving ? 'Saving…' : ed.dirty ? 'Save' : 'Saved'}
        </Button>
      </div>
    </header>
  )
}

function SourceBadge<K extends WorkshopKind>({ ed }: { ed: WorkshopEditor<K> }) {
  const d = ed.draft
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-6 items-center rounded-chip-sm bg-raised px-[9px] text-12 text-text hover:bg-line"
          aria-label={`Source: ${d.source || 'none'} (edit)`}
        >
          Source: {d.source || '—'}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label="Source" className="w-[300px]">
        <div className="flex flex-col gap-3">
          <Field label="Source" hint="Where the numbers come from, e.g. “6.x beta notes”.">
            <Input size="sm" value={d.source} onChange={(e) => ed.update((x) => ({ ...x, source: e.target.value }))} />
          </Field>
          <Checkbox
            checked={d.verified}
            onCheckedChange={(v) => ed.update((x) => ({ ...x, verified: v }))}
            label="Verified (official numbers)"
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}

function StatusControl<K extends WorkshopKind>({ ed }: { ed: WorkshopEditor<K> }) {
  const d = ed.draft
  return (
    <Segmented
      aria-label="Status"
      size="sm"
      value={d.status}
      onValueChange={(v) => ed.update((x) => ({ ...x, status: v }))}
      options={STATUS_OPTIONS.map((o) =>
        o.value === 'active' && !ed.validation.ok ? { ...o, disabled: true, 'aria-label': 'Active (fix the problems first)' } : o,
      )}
      className="h-[30px] [&_button]:h-6 [&_button]:px-2 [&_button]:text-12"
    />
  )
}

/** All validation problems, as a band under the header (only when invalid). */
export function IssuesNotice({ issues }: { issues: ValidationIssue[] }) {
  if (issues.length === 0) return null
  return (
    <Notice tone="error" className="flex-[1_1_100%]">
      <span className="flex flex-col gap-0.5">
        <span>This item is invalid and is left out of teams until it is fixed:</span>
        {issues.slice(0, 6).map((i) => (
          <span key={`${i.path}:${i.message}`} className="font-normal">
            · {i.message}
          </span>
        ))}
        {issues.length > 6 && <span className="font-normal">· and {issues.length - 6} more</span>}
      </span>
    </Notice>
  )
}

/** Message of the first issue at `path` (for Field `error`). */
export function issueAt(v: ValidationResult, path: string): string | undefined {
  return v.issues.find((i) => i.path === path || i.path.startsWith(`${path}.`))?.message
}

// ---------------------------------------------------------------------------
// layout pieces
// ---------------------------------------------------------------------------

/** Two-column body of an item screen (EN-Workshop-*): main column + 280–340 px aside. */
export function WorkshopColumns({ main, aside, asideBasis = 300 }: { main: ReactNode; aside: ReactNode; asideBasis?: number }) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-3.5">{main}</div>
      <aside className="flex min-w-0 flex-col gap-3.5" style={{ flex: `1 1 ${asideBasis}px` }}>
        {aside}
      </aside>
    </div>
  )
}

/** A card with a 15 px title row and optional right-hand meta / actions. */
export function WsCard({
  title,
  meta,
  actions,
  children,
  gap = 12,
  titleId,
  className,
}: {
  title: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  gap?: 8 | 10 | 12
  titleId?: string
  className?: string
}) {
  const auto = useId()
  const id = titleId ?? `wc${auto}`
  return (
    <Card gap={gap} aria-labelledby={id} className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle size="sm" id={id}>
          {title}
        </SectionTitle>
        {(meta != null || actions != null) && (
          <div className="flex flex-wrap items-center gap-2">
            {meta != null && <span className="text-12 text-muted">{meta}</span>}
            {actions}
          </div>
        )}
      </div>
      {children}
    </Card>
  )
}

const SUPPORT_COLOR: Record<SupportLine['status'], string> = {
  ready: STATUS_COLOR.ok,
  'not-needed': STATUS_COLOR.ok,
  partial: STATUS_COLOR.warn,
  'needs-extension': STATUS_COLOR.warn,
  unsupported: STATUS_COLOR.error,
}

/** "● Optimize by target: ready." style row. */
export function SupportRow({ title, line, stacked }: { title: string; line: SupportLine; stacked?: boolean }) {
  return (
    <div className="flex gap-2.5">
      <Dot color={SUPPORT_COLOR[line.status]} size={10} className="mt-[5px]" />
      {stacked ? (
        <span className="flex flex-col gap-0.5">
          <strong className="text-13">{title}</strong>
          <span className="text-12 leading-[1.45] text-muted">{line.reason}</span>
        </span>
      ) : (
        <span className="text-13 leading-[1.45] text-text-2">
          <strong className="text-text">{title}:</strong> {line.reason}
        </span>
      )}
    </div>
  )
}

const KEYWORDS = /^(target|osim_buff|energy|options|active|while)\b/

/** Generated config lines, with the leading keyword highlighted and comments muted. */
export function ConfigLines({ lines, label, tone = 'code' }: { lines: string[]; label: string; tone?: 'code' | 'jade' }) {
  return (
    <figure aria-label={label} className="m-0">
    <pre
      className={cn(
        'm-0 overflow-x-auto rounded-chip bg-rail p-2.5 font-mono text-12 leading-[1.6] whitespace-pre-wrap',
        tone === 'jade' ? 'text-jade' : 'text-code',
      )}
    >
      {lines.length === 0 ? (
        <span className="text-code-comment"># nothing is sent</span>
      ) : (
        lines.map((l, i) => {
          const key = `${i}:${l}`
          if (l.startsWith('#'))
            return (
              <span key={key} className="text-code-comment">
                {l}
                {'\n'}
              </span>
            )
          const m = KEYWORDS.exec(l)
          return (
            <span key={key}>
              {m ? <span className="text-code-keyword">{m[0]}</span> : null}
              {m ? l.slice(m[0].length) : l}
              {i < lines.length - 1 ? '\n' : ''}
            </span>
          )
        })
      )}
    </pre>
    </figure>
  )
}


/** The "Note" card (free text, stored in notes). */
export function NoteCard({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <Card gap={8}>
      <label htmlFor={id} className="text-15 font-extrabold">
        Note
      </label>
      <Textarea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} className="text-13" />
    </Card>
  )
}
