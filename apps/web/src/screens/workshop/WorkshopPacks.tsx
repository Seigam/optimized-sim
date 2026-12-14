// Workshop sidebar: "Import…" (someone else's pack: only its Workshop items, a review first, nothing you already have is
// changed) and "Export…" (the pack export dialog in Workshop mode), so beta content is shared from where it is made.
// The dialogs are the Settings ones (screens/settings/PackDialogs.tsx, view logic in packModel.ts).
import { Button, IconDownload, IconFile, Notice } from '@osim/ui'
import { useRef, useState } from 'react'
import { readPackFile, useSettings, useSlotMeta } from '../../data'
import { slotLabel } from '../characters/common'
import {
  ExportPackDialog,
  ImportPackDialog,
  type PackFileError,
  type PackReview,
  type PackStatus,
} from '../settings/PackDialogs'

export function WorkshopPackButtons() {
  const settings = useSettings()
  const meta = useSlotMeta()
  const label = slotLabel(settings.databaseSlot, meta?.name)
  const input = useRef<HTMLInputElement>(null)
  const [review, setReview] = useState<PackReview | null>(null)
  const [error, setError] = useState<PackFileError | null>(null)
  const [exporting, setExporting] = useState(false)
  const [status, setStatus] = useState<PackStatus | null>(null)

  const pick = async (f: File) => {
    setStatus(null)
    try {
      const read = await readPackFile(await f.text(), 'workshop')
      if (read.ok) setReview({ fileName: f.name, pack: read.pack, plan: read.plan })
      else setError({ fileName: f.name, errors: read.errors })
    } catch (e) {
      setError({ fileName: f.name, errors: [e instanceof Error ? e.message : String(e)] })
    }
  }

  return (
    <>
      <div className="flex gap-2">
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-label="Choose a pack file to import"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void pick(f)
            e.target.value = ''
          }}
        />
        <Button
          size="xs"
          className="flex-1"
          icon={<IconFile size={14} />}
          title="Add the Workshop items of a pack (.osim-pack.json)"
          onClick={() => input.current?.click()}
        >
          Import…
        </Button>
        <Button
          size="xs"
          className="flex-1"
          icon={<IconDownload size={14} />}
          title="Save Workshop items as a pack to share"
          onClick={() => {
            setStatus(null)
            setExporting(true)
          }}
        >
          Export…
        </Button>
      </div>
      {status && (
        <Notice
          tone={status.tone}
          urgent={status.tone === 'error'}
          action={
            <button type="button" className="underline" onClick={() => setStatus(null)}>
              Dismiss
            </button>
          }
        >
          {status.text}
        </Notice>
      )}
      {/* mounted only while open: every export starts with nothing chosen */}
      {exporting && <ExportPackDialog mode="workshop" open onOpenChange={setExporting} onDone={setStatus} />}
      <ImportPackDialog
        review={review}
        error={error}
        label={label}
        scope="workshop"
        onClose={() => {
          setReview(null)
          setError(null)
        }}
        onDone={setStatus}
      />
    </>
  )
}
