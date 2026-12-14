// Pack dialogs, shared by Settings › Import & export and the Workshop sidebar: the export dialog (choose Workshop items
// and teams; Workshop mode: items only) and the pack import review (what a pack adds to this database before anything
// is written; scope 'all' in Settings, 'workshop' in the Workshop), which also lists why a file cannot be read.
// View logic lives in packModel.ts.
import type { OsimPack } from '@osim/core'
import { DEFAULT_PACK_NAME } from '@osim/storage'
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  IconDownload,
  Input,
  Notice,
  Textarea,
} from '@osim/ui'
import type { PackImportPlan, PackImportScope } from '@osim/workshop'
import { type ReactNode, useMemo, useState } from 'react'
import { createPackFile, importPack, useAllWorkshopItems, useTeams } from '../../data'
import { downloadText } from '../import/download'
import {
  canImport,
  exportDialogText,
  exportSelection,
  importButtonText,
  importDialogText,
  importedText,
  type PackExportMode,
  packDownloadedText,
  planSummaryText,
  plural,
  type ReviewGroup,
  reviewGroups,
  skippedTeamsText,
  toggled,
  usedByText,
  WORKSHOP_PACK_NAME,
} from './packModel'

const DAY = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' })

export type PackStatus = { tone: 'info' | 'error'; text: string }

function ListHeading({ children }: { children: ReactNode }) {
  return <h3 className="m-0 text-12 font-semibold text-muted">{children}</h3>
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function ExportPackDialog({
  open,
  onOpenChange,
  onDone,
  mode = 'all',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: (status: PackStatus) => void
  /** 'workshop': the Workshop sidebar's export (no teams list, default name "Workshop items") */
  mode?: PackExportMode
}) {
  const items = useAllWorkshopItems()
  const teams = useTeams()
  const workshopOnly = mode === 'workshop'
  const defaultName = workshopOnly ? WORKSHOP_PACK_NAME : DEFAULT_PACK_NAME
  const [name, setName] = useState(defaultName)
  const [note, setNote] = useState('')
  const [chosenItems, setChosenItems] = useState<ReadonlySet<string>>(() => new Set())
  const [chosenTeams, setChosenTeams] = useState<ReadonlySet<string>>(() => new Set())
  const [history, setHistory] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const text = exportDialogText(mode)

  const sel = useMemo(
    () =>
      exportSelection(items ?? [], workshopOnly ? [] : (teams ?? []), {
        items: chosenItems,
        teams: workshopOnly ? new Set() : chosenTeams,
      }),
    [items, teams, chosenItems, chosenTeams, workshopOnly],
  )
  const empty = sel.workshopIds.length === 0 && sel.teamIds.length === 0

  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      const f = await createPackFile({
        name,
        note,
        workshopIds: sel.workshopIds,
        teamIds: sel.teamIds,
        includeHistory: history,
      })
      downloadText(f.fileName, f.text)
      onDone({ tone: 'info', text: packDownloadedText(f.fileName, f) })
      onOpenChange(false)
    } catch (e) {
      setError(`The pack could not be made: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const itemsSection = (
    <section aria-label="Workshop items" className="flex flex-col gap-3">
      <span className="text-14 font-extrabold">Workshop items</span>
      {items === undefined ? (
        <span className="text-13 text-muted">Reading…</span>
      ) : sel.groups.length === 0 ? (
        <span className="text-13 text-muted">No Workshop items in this database.</span>
      ) : (
        sel.groups.map((g) => (
          <div key={g.key} className="flex flex-col gap-1.5">
            <ListHeading>{g.title}</ListHeading>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {g.rows.map((r) => (
                <li key={r.id}>
                  <Checkbox
                    size="sm"
                    checked={r.checked}
                    disabled={r.locked}
                    onCheckedChange={(v) => setChosenItems(toggled(chosenItems, r.id, v))}
                    label={
                      <span className="flex flex-col">
                        <span>{r.name}</span>
                        {r.locked && <span className="text-12 font-normal text-muted">{usedByText(r.usedBy)}</span>}
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {workshopOnly && (
        <span className="text-12 text-muted">An item brings the Workshop items it uses (buffs, characters …).</span>
      )}
    </section>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={text.title}
        description={text.description}
        width={workshopOnly ? 560 : 800}
        footerNotice={
          error ? (
            <Notice tone="error" urgent>
              {error}
            </Notice>
          ) : undefined
        }
        footer={
          <>
            <span className="mr-auto text-13 text-muted">
              {plural(sel.workshopIds.length, 'Workshop item')}
              {workshopOnly ? '' : ` · ${plural(sel.teamIds.length, 'team')}`}
            </span>
            <DialogClose asChild>
              <Button size="lg">Cancel</Button>
            </DialogClose>
            <Button variant="primary" size="lg" icon={<IconDownload />} disabled={empty || busy} onClick={download}>
              Download pack
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3">
            <Field label="Pack name">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={defaultName} maxLength={200} />
            </Field>
            <Field label="Note" hint="Optional">
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                maxLength={10_000}
                className="min-h-11"
              />
            </Field>
          </div>
          {workshopOnly ? (
            itemsSection
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4">
              {itemsSection}
              <section aria-label="Teams" className="flex flex-col gap-3">
                <span className="text-14 font-extrabold">Teams</span>
                {teams === undefined ? (
                  <span className="text-13 text-muted">Reading…</span>
                ) : sel.teams.length === 0 ? (
                  <span className="text-13 text-muted">No teams in this database.</span>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {sel.teams.map((t) => (
                      <li key={t.id}>
                        <Checkbox
                          size="sm"
                          checked={t.checked}
                          onCheckedChange={(v) => setChosenTeams(toggled(chosenTeams, t.id, v))}
                          label={
                            <span className="flex flex-col">
                              <span>{t.name}</span>
                              <span className="text-12 font-normal text-muted">
                                {t.members || 'No members'}
                                {t.items ? ` · uses ${plural(t.items, 'Workshop item')}` : ''}
                              </span>
                            </span>
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <span className="text-12 text-muted">
                  A team brings its script (every version), its saved builds and the Workshop items it uses.
                </span>
              </section>
            </div>
          )}
          <div className="border-t border-line pt-3">
            <Checkbox checked={history} onCheckedChange={setHistory} label="Include version history" />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Import review
// ---------------------------------------------------------------------------

export interface PackReview {
  fileName: string
  pack: OsimPack
  plan: PackImportPlan
}

/** A file that is not a pack this app can read, with the reasons (parsePack errors). */
export interface PackFileError {
  fileName: string
  errors: string[]
}

/** The review's rows: grouped, each with its change badge, notes and warnings. */
function ReviewList({ groups }: { groups: readonly ReviewGroup[] }) {
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} className="flex flex-col gap-1">
          <ListHeading>
            {g.title} · {g.rows.length}
          </ListHeading>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.rows.map((r) => (
              <li key={r.key} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={r.badge.tone} size="sm" strong className="min-w-[72px] justify-center">
                    {r.badge.label}
                  </Badge>
                  <span className="min-w-0 text-14 font-semibold">{r.name}</span>
                  {r.switchedOff && (
                    <Badge tone="warn" size="sm">
                      arrives off
                    </Badge>
                  )}
                  <span className="ml-auto text-12 text-muted">{r.detail}</span>
                </div>
                {r.notes.map((n) => (
                  <span key={n} className="pl-[80px] text-12 text-text-2">
                    {n}
                  </span>
                ))}
                {r.warnings.map((w) => (
                  <span key={w} className="pl-[80px] text-12 font-semibold text-warn">
                    {w}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

export function ImportPackDialog({
  review,
  error = null,
  label,
  scope = 'all',
  onClose,
  onDone,
}: {
  review: PackReview | null
  /** a file that could not be read: its errors are listed instead of a review */
  error?: PackFileError | null
  /** the open slot's name */
  label: string
  /** 'workshop': only the pack's Workshop items (the Workshop sidebar) */
  scope?: PackImportScope
  onClose: () => void
  onDone: (status: PackStatus) => void
}) {
  const [busy, setBusy] = useState(false)
  const groups = useMemo(() => (review ? reviewGroups(review.plan) : []), [review])
  const text = importDialogText(scope, label)

  const runImport = async (pack: OsimPack) => {
    setBusy(true)
    try {
      const summary = await importPack(pack, scope)
      onDone({ tone: 'info', text: importedText(summary, label, scope) })
    } catch (e) {
      onDone({ tone: 'error', text: `Pack import failed: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setBusy(false)
      onClose()
    }
  }

  return (
    <Dialog open={review !== null || error !== null} onOpenChange={(o) => !o && onClose()}>
      {review ? (
        <DialogContent
          title={text.title}
          description={`${review.fileName} · "${review.pack.name}" · made ${DAY.format(review.pack.createdAt)}`}
          width={720}
          footerNotice={<Notice tone="info">{text.text}</Notice>}
          footer={
            <>
              <span className="mr-auto text-13 font-semibold text-text-2">{planSummaryText(review.plan.summary)}</span>
              <DialogClose asChild>
                <Button size="lg">Cancel</Button>
              </DialogClose>
              <Button
                variant="primary"
                size="lg"
                disabled={busy || !canImport(review.plan)}
                onClick={() => void runImport(review.pack)}
              >
                {importButtonText(review.plan)}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            {review.pack.note && (
              <p className="m-0 rounded-tile-sm bg-raised px-3 py-2.5 text-13 whitespace-pre-wrap text-text-2">
                {review.pack.note}
              </p>
            )}
            {review.plan.skippedTeams > 0 && (
              <Notice tone="neutral">{skippedTeamsText(review.plan.skippedTeams)}</Notice>
            )}
            {groups.length === 0 && (
              <span className="text-13 text-muted">
                {scope === 'workshop' ? 'The pack has no Workshop items.' : 'The pack is empty.'}
              </span>
            )}
            <ReviewList groups={groups} />
          </div>
        </DialogContent>
      ) : error ? (
        <DialogContent
          title="This file cannot be imported"
          description={error.fileName}
          width={560}
          footer={
            <DialogClose asChild>
              <Button size="lg">Close</Button>
            </DialogClose>
          }
        >
          <div className="flex flex-col gap-2">
            <span className="text-13 text-text-2">It is not an optimized-sim pack this app can read:</span>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {[...new Set(error.errors)].map((e) => (
                <li key={e} className="text-13 font-semibold text-danger">
                  {e}
                </li>
              ))}
            </ul>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
