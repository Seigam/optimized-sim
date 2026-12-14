// /import — GOOD import in three steps (EN-Import): choose a file → review the changes GO's
// import would make (counts, change table, options, impact on teams) → import and summary.
// Also: export GOOD, and a link to the full backup in Settings.
import type { Team } from '@osim/core'
import { type ApplyGoodResult, getInventory, type GoodDiff, type GoodDiffOptions, type GoodItemKind } from '@osim/inventory'
import {
  Badge,
  Breadcrumbs,
  Button,
  cn,
  Dialog,
  DialogClose,
  DialogContent,
  Dot,
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconFile,
  IconUpload,
  Notice,
  Page,
  SectionTitle,
  Segmented,
  Spinner,
  STATUS_COLOR,
  Switch,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { setSlotMeta, useTeams, useWorkshopItems } from '../../data'
import { fmtInt, plural, useDatabaseLabel } from '../characters/common'
import { exportGoodFile } from './download'
import {
  affectedCharacters,
  buildChangeRows,
  type ChangeKind,
  type ChangeRow,
  describeMissing,
  describeNewItems,
  describeSource,
  impactedTeams,
  importButtonText,
  MAX_FILE_BYTES,
  type MissingItems,
  type NewItems,
  type ParsedFile,
  parseImportText,
} from './importModel'

type Step = 'source' | 'review' | 'done'

interface Preview {
  diff: GoodDiff
  newItems: NewItems
  missing: MissingItems
  ms: number
}

const DATE = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

export function ImportScreen() {
  const dbLabel = useDatabaseLabel()
  const [file, setFile] = useState<Extract<ParsedFile, { kind: 'good' }> | null>(null)
  const [fileError, setFileError] = useState<ReactNode>(null)
  const [opts, setOpts] = useState<Required<GoodDiffOptions>>({ keepLocks: true, keepLocations: true, deleteMissing: false })
  const [preview, setPreview] = useState<Preview | { error: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ApplyGoodResult | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const step: Step = result ? 'done' : file ? 'review' : 'source'

  // Preview: GO's import on a sandbox copy (a few hundred ms for a full account).
  useEffect(() => {
    if (!file) {
      setPreview(null)
      return
    }
    setBusy(true)
    const t = setTimeout(() => {
      const inv = getInventory()
      const t0 = performance.now()
      const diff = inv.diffGood(file.raw, opts)
      if (!diff.ok) {
        setPreview({ error: diff.errors })
      } else {
        setPreview({ diff, newItems: describeNewItems(inv, file.raw, diff, opts), missing: describeMissing(inv, diff), ms: performance.now() - t0 })
      }
      setBusy(false)
    }, 30)
    return () => clearTimeout(t)
  }, [file, opts])

  const readFile = async (f: File) => {
    setFileError(null)
    if (f.size > MAX_FILE_BYTES) {
      setFileError(`${f.name} is too large (${fmtInt(Math.round(f.size / 1024 / 1024))} MB).`)
      return
    }
    const parsed = parseImportText(await f.text(), f.name)
    if (parsed.kind === 'good') setFile(parsed)
    else if (parsed.kind === 'backup')
      setFileError(
        <>
          {f.name} is an optimized-sim backup. Restore it in{' '}
          <Link to="/settings" hash="s-import" className="underline">
            Settings › Import &amp; export
          </Link>
          .
        </>,
      )
    else if (parsed.kind === 'pack')
      setFileError(
        <>
          {f.name} is an optimized-sim pack. Import it in{' '}
          <Link to="/settings" hash="s-import" className="underline">
            Settings › Import &amp; export
          </Link>
          .
        </>,
      )
    else setFileError(`${f.name}: ${parsed.message}`)
  }

  const runImport = async () => {
    if (!file || !preview || 'error' in preview) return
    setBusy(true)
    try {
      const res = await getInventory().applyGood(file.raw, opts)
      if (res.ok) {
        await setSlotMeta('lastImport', {
          at: Date.now(),
          source: preview.diff.source,
          characters: res.counts.character.inFile,
          weapons: res.counts.weapon.inFile,
          artifacts: res.counts.artifact.inFile,
        })
      }
      setResult(res)
    } finally {
      setBusy(false)
    }
  }

  const reset = () => {
    setFile(null)
    setResult(null)
    setPreview(null)
    setFileError(null)
  }

  return (
    <Page narrow={1000} gap={14} className="pt-6">
      <Breadcrumbs>
        <Link to="/settings">Settings</Link>
        <span>Import &amp; export</span>
      </Breadcrumbs>
      <section aria-labelledby="h-import" className="flex flex-col gap-5 rounded-card bg-card p-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-[1_1_300px]">
            <h1 id="h-import" className="m-0 text-28 font-extrabold tracking-[-0.01em]">
              Import inventory
            </h1>
            <div className="mt-1 text-13 text-muted">Into {dbLabel} · nothing is saved until you import</div>
          </div>
          <Steps step={step} />
        </header>

        {step === 'source' && <SourceStep onFile={readFile} error={fileError} />}

        {step === 'review' && file && (
          <ReviewStep
            file={file}
            preview={preview}
            busy={busy}
            opts={opts}
            setOpts={setOpts}
            dbLabel={dbLabel}
            onBack={reset}
            onChangeFile={reset}
            onImport={() => (opts.deleteMissing ? setConfirmDelete(true) : void runImport())}
          />
        )}

        {step === 'done' && result && <DoneStep result={result} dbLabel={dbLabel} onAgain={reset} />}
      </section>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent
          title="Import and delete items not in the file?"
          width={480}
          footer={
            <>
              <DialogClose asChild>
                <Button size="lg">Cancel</Button>
              </DialogClose>
              <Button
                variant="danger"
                size="lg"
                onClick={() => {
                  setConfirmDelete(false)
                  void runImport()
                }}
              >
                Import and delete
              </Button>
            </>
          }
        >
          <p className="m-0 text-14 leading-[1.5] text-text-2">
            {preview && !('error' in preview) ? missingText(preview.diff, dbLabel) : ''} This cannot be undone. Export a backup in Settings first if
            you may need them.
          </p>
        </DialogContent>
      </Dialog>
    </Page>
  )
}

function missingText(diff: GoodDiff, dbLabel: string): string {
  const parts = (['artifact', 'weapon', 'character'] as const)
    .filter((k) => diff.counts[k].missing > 0)
    .map((k) => plural(diff.counts[k].missing, k))
  return parts.length ? `Removes ${parts.join(', ')} from ${dbLabel}.` : 'Nothing is missing from the file.'
}

function Steps({ step }: { step: Step }) {
  const steps: { id: Step; label: string }[] = [
    { id: 'source', label: 'Source' },
    { id: 'review', label: 'Review' },
    { id: 'done', label: 'Done' },
  ]
  const idx = steps.findIndex((s) => s.id === step)
  return (
    <ol aria-label="Import steps" className="m-0 flex list-none items-center gap-2.5 p-0 text-13 font-semibold">
      {steps.map((s, i) => {
        const done = i < idx || (step === 'done' && i === idx)
        const current = i === idx && step !== 'done'
        return (
          <li key={s.id} aria-current={current ? 'step' : undefined} className={cn('flex items-center gap-2', current ? 'font-extrabold text-text' : done ? 'text-text-2' : 'text-muted')}>
            {i > 0 && <span aria-hidden="true" className={cn('h-0.5 w-8 rounded-[1px]', i <= idx ? 'bg-jade' : 'bg-line-strong')} />}
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full',
                done ? 'bg-jade font-extrabold text-on-jade' : current ? 'border-2 border-jade bg-jade-tint text-jade' : 'border-2 border-line-strong',
              )}
            >
              {i + 1}
            </span>
            {s.label}
            {done && <span className="sr-only">(completed)</span>}
          </li>
        )
      })}
    </ol>
  )
}

function SourceStep({ onFile, error }: { onFile: (f: File) => void; error: ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [exported, setExported] = useState<string | null>(null)
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target only; the file input and button are the keyboard path */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const f = e.dataTransfer.files[0]
          if (f) onFile(f)
        }}
        className={cn(
          'flex flex-col items-center justify-center gap-3 rounded-tile border-[1.5px] border-dashed px-6 py-12 text-center transition-colors',
          over ? 'border-jade bg-jade-tint' : 'border-line-strong bg-raised/40',
        )}
      >
        <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-tile bg-bg text-jade">
          <IconUpload size={22} />
        </span>
        <span className="text-16 font-extrabold">Drop a GOOD file here</span>
        <span className="max-w-[460px] text-13 leading-[1.5] text-muted">
          A GOOD export from a scanner app (Inventory Kamera, Irminsul …) or from Genshin Optimizer — its GOOD export or the full database export.
          Teams and builds inside a GO database are not imported.
        </span>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-label="Choose a GOOD file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onFile(f)
            e.target.value = ''
          }}
        />
        <Button variant="primary" size="lg" icon={<IconFile />} onClick={() => input.current?.click()}>
          Choose file
        </Button>
      </div>
      {error && (
        <Notice tone="error" urgent>
          {error}
        </Notice>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-3.5">
        <div className="flex flex-col gap-2 rounded-tile bg-raised p-4">
          <SectionTitle as="h2" size="sm">
            Export GOOD
          </SectionTitle>
          <span className="text-13 leading-[1.45] text-muted">Characters, weapons and artifacts of this database in the standard GOOD format (v3).</span>
          <Button
            icon={<IconDownload />}
            className="mt-auto self-start"
            onClick={() => {
              const c = exportGoodFile()
              setExported(`Exported ${plural(c.characters, 'character')}, ${plural(c.weapons, 'weapon')} and ${plural(c.artifacts, 'artifact')}.`)
            }}
          >
            Export GOOD
          </Button>
          {exported && (
            <span role="status" className="text-12 text-jade">
              {exported}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-2 rounded-tile bg-raised p-4">
          <SectionTitle as="h2" size="sm">
            Full backup
          </SectionTitle>
          <span className="text-13 leading-[1.45] text-muted">Teams, scripts, Workshop, runs and settings too: the .osim.json backup lives in Settings.</span>
          <Button asChild className="mt-auto self-start">
            <Link to="/settings" hash="s-import">
              Backup &amp; restore
            </Link>
          </Button>
        </div>
      </div>
    </>
  )
}

type ShowFilter = 'all' | ChangeKind

function ReviewStep({
  file,
  preview,
  busy,
  opts,
  setOpts,
  dbLabel,
  onBack,
  onChangeFile,
  onImport,
}: {
  file: Extract<ParsedFile, { kind: 'good' }>
  preview: Preview | { error: string[] } | null
  busy: boolean
  opts: Required<GoodDiffOptions>
  setOpts: (o: Required<GoodDiffOptions>) => void
  dbLabel: string
  onBack: () => void
  onChangeFile: () => void
  onImport: () => void
}) {
  const teams = useTeams()
  const custom = useWorkshopItems('character')
  const [show, setShow] = useState<ShowFilter>('all')
  const ok = preview && !('error' in preview) ? preview : null
  const rows = useMemo(
    () => (ok ? buildChangeRows({ diff: ok.diff, newItems: ok.newItems, missing: ok.missing, deleteMissing: opts.deleteMissing, inventory: getInventory() }) : []),
    [ok, opts.deleteMissing],
  )
  const impacted = useMemo(() => {
    if (!ok) return []
    const inv = getInventory()
    const affected = affectedCharacters({
      changes: ok.diff.changes,
      newLocations: [...ok.newItems.weapons.map((w) => w.location), ...ok.newItems.artifacts.map((a) => a.location)],
      missingLocations: [...ok.missing.weapons.map((w) => w.location), ...ok.missing.artifacts.map((a) => a.location)],
      deleteMissing: opts.deleteMissing,
      currentLocation: (kind, id) => (kind === 'weapon' ? (inv.weapon(id)?.location ?? '') : kind === 'artifact' ? (inv.artifact(id)?.location ?? '') : ''),
      resolve: (loc) => inv.locationToCharacterKey(loc),
    })
    return impactedTeams(teams ?? [], affected)
  }, [ok, teams, opts.deleteMissing])

  const shownRows = rows.filter((r) => show === 'all' || r.change === show)
  const btn = ok ? importButtonText(ok.diff.counts) : null
  const nothing = ok ? isNothing(ok.diff, opts.deleteMissing) : true
  const missingTotal = ok ? ok.diff.counts.character.missing + ok.diff.counts.weapon.missing + ok.diff.counts.artifact.missing : 0
  const invalid = ok ? ok.diff.counts.character.invalid + ok.diff.counts.weapon.invalid + ok.diff.counts.artifact.invalid : 0

  return (
    <>
      <div className="flex flex-wrap items-center gap-3.5 rounded-tile bg-raised px-4 py-3.5">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-tile-sm bg-bg text-jade">
          <IconFile size={18} />
        </span>
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-[3px]">
          <span className="truncate font-mono text-14 font-medium">{file.fileName}</span>
          <span className="text-13 text-muted">
            {ok ? describeSource(ok.diff) : 'Reading…'} · read {DATE.format(file.readAt)}
          </span>
        </div>
        {ok &&
          (ok.diff.schemaIssues.length === 0 && invalid === 0 ? (
            <Badge tone="jade" dot={STATUS_COLOR.ok} className="h-[26px] px-[9px]">
              File is valid
            </Badge>
          ) : (
            <Badge tone="warn" dot={STATUS_COLOR.warn} className="h-[26px] px-[9px]" title={ok.diff.schemaIssues.slice(0, 5).map((i) => `${i.path}: ${i.message}`).join('\n')}>
              {invalid ? `${plural(invalid, 'item')} skipped` : `${plural(ok.diff.schemaIssues.length, 'schema note')}`}
            </Badge>
          ))}
        <Button variant="link" onClick={onChangeFile}>
          Change file
        </Button>
      </div>

      {preview && 'error' in preview ? (
        <Notice tone="error" urgent>
          The file could not be read: {preview.error.join(' · ')}
        </Notice>
      ) : !ok ? (
        <div className="flex items-center justify-center gap-3 py-16 text-13 text-muted" role="status">
          <Spinner /> Comparing the file with {dbLabel}…
        </div>
      ) : (
        <>
          <div className={cn('grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3 transition-opacity', busy && 'opacity-60')}>
            <CountCard title="Characters in file" kind="character" diff={ok.diff} />
            <CountCard title="Artifacts in file" kind="artifact" diff={ok.diff} />
            <CountCard title="Weapons in file" kind="weapon" diff={ok.diff} />
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <SectionTitle id="h-changes">Changes</SectionTitle>
              <Segmented
                aria-label="Show changes"
                value={show}
                onValueChange={setShow}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'new', label: 'New' },
                  { value: 'changed', label: 'Changed' },
                  { value: 'missing', label: 'Missing' },
                ]}
              />
            </div>
            <ChangeTable rows={shownRows} empty={rows.length === 0 ? 'Nothing changes: every item in the file matches this database.' : 'No rows of this kind.'} />
            <span className="text-12 text-muted">Grouped rows open to show each item · compared in {fmtInt(ok.ms)} ms with GO's own import</span>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] gap-3.5">
            <div className="flex flex-col gap-1.5 rounded-tile bg-raised p-4">
              <SectionTitle as="h2" size="sm" className="mb-1">
                Options
              </SectionTitle>
              <OptionRow
                checked={opts.keepLocks}
                onChange={(v) => setOpts({ ...opts, keepLocks: v })}
                title="Keep my locks"
                description="Weapons and artifacts keep the lock they have here, whatever the file says"
              />
              <OptionRow
                checked={opts.keepLocations}
                onChange={(v) => setOpts({ ...opts, keepLocations: v })}
                title="Keep team assignments"
                description="Weapons and artifacts stay on the character that has them here; levels and substats still update. Teams, scripts and Workshop content are never touched."
              />
              <OptionRow
                checked={opts.deleteMissing}
                onChange={(v) => setOpts({ ...opts, deleteMissing: v })}
                title="Delete items missing from the file"
                description={missingTotal ? `${missingText(ok.diff, dbLabel)} This cannot be undone.` : 'Nothing in this database is missing from the file.'}
                danger={missingTotal > 0}
              />
            </div>
            <div className="flex flex-col gap-3 rounded-tile bg-raised p-4">
              <SectionTitle as="h2" size="sm">
                Impact
              </SectionTitle>
              {teams === undefined ? null : teams.length === 0 ? (
                <ImpactLine color={STATUS_COLOR.idle}>You have no teams yet, so no result goes out of date.</ImpactLine>
              ) : impacted.length ? (
                <ImpactLine color={STATUS_COLOR.warn} sub="Their last results stay visible with an out-of-date label until you simulate again.">
                  <strong className="text-text">
                    {plural(impacted.length, 'team')} will be marked out of date:
                  </strong>{' '}
                  {impacted.map((t: Team) => t.name).join(', ')}
                </ImpactLine>
              ) : (
                <ImpactLine color={STATUS_COLOR.ok}>No team uses a character whose build changes.</ImpactLine>
              )}
              {invalid > 0 && <ImpactLine color={STATUS_COLOR.warn}>{plural(invalid, 'item')} failed GO's checks and will be skipped.</ImpactLine>}
              {ok.diff.isGoDatabase && (
                <ImpactLine color={STATUS_COLOR.idle}>This is a full GO database: only characters, weapons and artifacts are imported (GO teams, builds and settings are not).</ImpactLine>
              )}
              {(custom?.length ?? 0) > 0 && (
                <ImpactLine color={STATUS_COLOR.idle}>
                  {custom?.length === 1 ? `${custom[0]?.name} lives` : `${plural(custom?.length ?? 0, 'Workshop character')} live`} only in Workshop and{' '}
                  {custom?.length === 1 ? 'is' : 'are'} not touched
                </ImpactLine>
              )}
            </div>
          </div>
        </>
      )}

      <footer className="flex flex-wrap items-center gap-3 border-t border-line pt-[18px]">
        <Button size="lg" onClick={onBack}>
          Back
        </Button>
        {btn?.also && !nothing && <span className="ml-auto text-13 text-muted">{btn.also}</span>}
        <Button variant="primary" size="lg" className={cn('px-[18px]', !(btn?.also && !nothing) && 'ml-auto')} disabled={!ok || busy || nothing} onClick={onImport}>
          {busy && ok ? <Spinner size={16} /> : null}
          {nothing ? 'Nothing to import' : opts.deleteMissing && btn ? `${btn.label} and delete ${fmtInt(missingTotal)}` : (btn?.label ?? 'Import')}
        </Button>
      </footer>
    </>
  )
}

function isNothing(diff: GoodDiff, deleteMissing: boolean): boolean {
  const k = diff.counts
  const news = k.character.new + k.weapon.new + k.artifact.new
  const changes = k.character.changed + k.weapon.changed + k.artifact.changed
  const missing = deleteMissing ? k.character.missing + k.weapon.missing + k.artifact.missing : 0
  return news + changes + missing === 0
}

function CountCard({ title, kind, diff }: { title: string; kind: GoodItemKind; diff: GoodDiff }) {
  const c = diff.counts[kind]
  const chips: { t: string; tone: 'jade' | 'neutral' | 'warn' | 'danger' }[] = []
  if (c.new) chips.push({ t: `${fmtInt(c.new)} new`, tone: 'jade' })
  if (c.changed) chips.push({ t: `${fmtInt(c.changed)} changed`, tone: 'neutral' })
  if (c.missing) chips.push({ t: `${fmtInt(c.missing)} missing from file`, tone: 'warn' })
  if (c.invalid) chips.push({ t: `${fmtInt(c.invalid)} invalid`, tone: 'danger' })
  if (!chips.length) chips.push({ t: c.inFile ? 'all unchanged' : 'none in file', tone: 'neutral' })
  return (
    <div className="flex flex-col gap-1.5 rounded-tile bg-raised px-4 py-3.5">
      <span className="text-12 font-semibold text-muted">{title}</span>
      <span className="text-28 leading-[1.2] font-extrabold tracking-[-0.01em]">{fmtInt(c.inFile)}</span>
      <span className="flex flex-wrap gap-1.5">
        {chips.map((p) => (
          <Badge key={p.t} tone={p.tone} strong className={cn('font-bold', p.tone === 'neutral' && 'bg-bg text-text-2')}>
            {p.t}
          </Badge>
        ))}
      </span>
    </div>
  )
}

const CHANGE_BADGE: Record<ChangeKind, { label: string; tone: 'jade' | 'neutral' | 'warn' }> = {
  new: { label: 'New', tone: 'jade' },
  changed: { label: 'Changed', tone: 'neutral' },
  missing: { label: 'Missing', tone: 'warn' },
}

function ChangeTable({ rows, empty }: { rows: ChangeRow[]; empty: string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  return (
    <Table framed aria-labelledby="h-changes" minWidth={640} className="table-fixed">
      <THead>
        <Tr>
          <Th style={{ width: '14%' }} className="px-3">
            Change
          </Th>
          <Th style={{ width: '28%' }} className="px-3">
            Item
          </Th>
          <Th style={{ width: '58%' }} className="px-3">
            Detail
          </Th>
        </Tr>
      </THead>
      <TBody>
        {rows.length === 0 && (
          <Tr>
            <Td colSpan={3} className="px-3 py-6 text-center text-muted">
              {empty}
            </Td>
          </Tr>
        )}
        {rows.map((r) => {
          const b = CHANGE_BADGE[r.change]
          const isOpen = open.has(r.id)
          return (
            <Fragment key={r.id}>
              <Tr>
                <Td className="px-3">
                  <Badge tone={b.tone} strong size="sm" className={cn('font-bold', b.tone === 'neutral' && 'text-text-2')}>
                    {b.label}
                  </Badge>
                </Td>
                <Th scope="row" className="px-3 text-left">
                  {r.children ? (
                    <button type="button" aria-expanded={isOpen} onClick={() => toggle(r.id)} className="inline-flex items-center gap-1.5 text-left font-semibold hover:text-jade-soft">
                      {r.item}
                      {isOpen ? <IconChevronDown size={11} className="text-muted" /> : <IconChevronRight size={11} className="text-muted" />}
                    </button>
                  ) : (
                    r.item
                  )}
                </Th>
                <Td className="px-3 break-words text-text-2">{r.detail}</Td>
              </Tr>
              {isOpen &&
                r.children?.map((c, i) => (
                  <Tr key={`${r.id}-${i}`} className="[&>*]:bg-panel">
                    <Td className="px-3" />
                    <Th scope="row" className="px-3 pl-6 text-left text-13 font-medium text-text-2">
                      {c.item}
                    </Th>
                    <Td className="px-3 text-12 text-muted">{c.detail}</Td>
                  </Tr>
                ))}
            </Fragment>
          )
        })}
      </TBody>
    </Table>
  )
}

function OptionRow({
  checked,
  onChange,
  title,
  description,
  danger,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  title: string
  description: string
  danger?: boolean
}) {
  return (
    <div className="flex min-h-12 items-start gap-3 border-t border-line py-2">
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        label={title}
        description={<span className={cn(danger && 'font-semibold text-danger')}>{description}</span>}
      />
    </div>
  )
}

function ImpactLine({ color, children, sub }: { color: string; children: ReactNode; sub?: string }) {
  return (
    <div className="flex gap-2.5">
      <Dot color={color} size={10} className="mt-[5px]" />
      <span className="flex flex-col gap-1 text-13 leading-[1.45] text-text-2">
        <span>{children}</span>
        {sub && <span className="text-12 text-muted">{sub}</span>}
      </span>
    </div>
  )
}

function DoneStep({ result, dbLabel, onAgain }: { result: ApplyGoodResult; dbLabel: string; onAgain: () => void }) {
  if (!result.ok) {
    return (
      <>
        <Notice tone="error" urgent>
          The import failed: {result.errors.join(' · ')}
        </Notice>
        <div className="flex gap-2.5">
          <Button size="lg" onClick={onAgain}>
            Try another file
          </Button>
        </div>
      </>
    )
  }
  const kinds: { kind: GoodItemKind; label: string }[] = [
    { kind: 'character', label: 'Characters' },
    { kind: 'weapon', label: 'Weapons' },
    { kind: 'artifact', label: 'Artifacts' },
  ]
  return (
    <>
      <Notice tone="info">Imported into {dbLabel}. Results of affected teams are now marked out of date.</Notice>
      <Table framed aria-label="Import summary" minWidth={520}>
        <THead>
          <Tr>
            <Th className="px-3">Kind</Th>
            <Th align="right">In file</Th>
            <Th align="right">New</Th>
            <Th align="right">Changed</Th>
            <Th align="right">Unchanged</Th>
            <Th align="right" className="px-3">
              Removed
            </Th>
          </Tr>
        </THead>
        <TBody>
          {kinds.map(({ kind, label }) => {
            const c = result.counts[kind]
            return (
              <Tr key={kind}>
                <Th scope="row" className="px-3 text-left">
                  {label}
                </Th>
                <Td align="right">{fmtInt(c.inFile)}</Td>
                <Td align="right" strong className={c.new ? 'text-jade' : undefined}>
                  {fmtInt(c.new)}
                </Td>
                <Td align="right">{fmtInt(c.changed)}</Td>
                <Td align="right" muted>
                  {fmtInt(c.unchanged)}
                </Td>
                <Td align="right" className={cn('px-3', c.missing ? 'text-warn' : undefined)}>
                  {fmtInt(c.missing)}
                </Td>
              </Tr>
            )
          })}
        </TBody>
      </Table>
      <footer className="flex flex-wrap items-center gap-3 border-t border-line pt-[18px]">
        <Button size="lg" onClick={onAgain}>
          Import another file
        </Button>
        <span className="flex-1" />
        <Button asChild size="lg">
          <Link to="/artifacts">Artifacts</Link>
        </Button>
        <Button asChild variant="primary" size="lg">
          <Link to="/characters">Go to characters</Link>
        </Button>
      </footer>
    </>
  )
}
