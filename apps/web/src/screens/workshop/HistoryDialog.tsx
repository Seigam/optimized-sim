// "History · N versions" for every Workshop item (like the script's history): each saved version with its time and
// what it changed; "Restore this version" saves that state as a new version, so a restore can be undone too.
import type { WorkshopItem, WorkshopRevision } from '@osim/core'
import { Badge, Button, Dialog, DialogContent, DialogTrigger } from '@osim/ui'
import { HISTORY_LIMIT, historyEntries } from '@osim/workshop'
import { useMemo, useState } from 'react'
import { fmtDate } from '../team/results/format'

export function WorkshopHistoryDialog({
  item,
  dirty,
  onRestore,
}: {
  /** the stored item (null while there is none) */
  item: WorkshopItem | null
  /** the editor has unsaved changes (a restore discards them) */
  dirty: boolean
  onRestore: (revision: WorkshopRevision) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const entries = useMemo(() => (item ? historyEntries(item) : []), [item])
  const n = entries.length
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg" disabled={!item}>
          History · {n} {n === 1 ? 'version' : 'versions'}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`History · ${item?.name ?? ''}`}
        description={`Every save keeps the state it replaces (the last ${HISTORY_LIMIT}). Restoring saves that state as a new version, so you can go back again.${
          dirty ? ' Unsaved changes in the editor are discarded.' : ''
        }`}
        width={720}
      >
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {entries.map((e) => (
            <li key={`${e.version}:${e.savedAt}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-tile-sm bg-raised px-3.5 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <strong className="font-extrabold">v{e.version}</strong>
                  <span className="text-13 text-text-2">{fmtDate(e.savedAt)}</span>
                  {e.current && <Badge tone="jade">current</Badge>}
                  {typeof e.state['status'] === 'string' && e.state['status'] !== 'active' && <Badge tone="neutral">{e.state['status']}</Badge>}
                </span>
                <span className="mt-0.5 block text-12 leading-[1.45] text-muted">
                  {e.changes.slice(0, 4).join(' · ')}
                  {e.changes.length > 4 ? ` · and ${e.changes.length - 4} more` : ''}
                </span>
              </span>
              {!e.current && e.revision && (
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={async () => {
                    if (!e.revision) return
                    setBusy(e.version)
                    try {
                      await onRestore(e.revision)
                      setOpen(false)
                    } finally {
                      setBusy(null)
                    }
                  }}
                >
                  {busy === e.version ? 'Restoring…' : 'Restore this version'}
                </Button>
              )}
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  )
}
