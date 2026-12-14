// /settings — settings and data (EN-Settings): database slots, import & export (GOOD, full
// .osim.json backup and restore, .osim-pack.json packs of Workshop items and teams), simulation engine,
// optimizer defaults, Workshop and UI options, run history, about and licenses. Every change saves right away.
import type { Settings } from '@osim/core'
import { getInventory, parseBackupText } from '@osim/inventory'
import { allSlots, type OsimBackup, type SlotNumber } from '@osim/storage'
import {
  Badge,
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogClose,
  DialogContent,
  Dot,
  Field,
  IconDownload,
  IconFile,
  IconTrash,
  Input,
  KeyValue,
  Notice,
  NumberInput,
  Radio,
  RadioGroup,
  Segmented,
  Select,
  Slider,
  STATUS_COLOR,
  StatusDot,
  Switch,
} from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import {
  createBackupFile,
  readPackFile,
  restoreBackupFile,
  setSlotMeta,
  switchDatabaseSlot,
  updateSettings,
  useCharacters,
  useArtifacts,
  useSettings,
  useSlotMeta,
  useTeams,
  useWeapons,
} from '../../data'
import { ConfirmDeleteDialog } from '../artifacts/ArtifactEditDialog'
import { fmtInt, plural, slotLabel } from '../characters/common'
import { downloadText, exportGoodFile } from '../import/download'
import { ExportPackDialog, ImportPackDialog, type PackReview } from './PackDialogs'
import { importDialogText } from './packModel'
import { clearCurrentSlot, clearOtherSlot, isEmptySummary, readSlotSummary, type SlotSummary } from './slots'

const APP_VERSION = '0.1.0'
const DAY = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' })

const SECTIONS = [
  { id: 's-database', label: 'Database' },
  { id: 's-import', label: 'Import & export' },
  { id: 's-engine', label: 'Simulation engine' },
  { id: 's-optimizer', label: 'Optimizer' },
  { id: 's-workshop', label: 'Workshop' },
  { id: 's-interface', label: 'Interface' },
  { id: 's-about', label: 'About' },
] as const

interface EngineVersion {
  hash?: string
  go?: string
  osim?: string | null
  builtAt?: string
}

function useEngineVersion(): EngineVersion | null | undefined {
  const [v, setV] = useState<EngineVersion | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    fetch(`${import.meta.env.BASE_URL}engine/version.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: unknown) => {
        if (!alive) return
        if (j && typeof j === 'object') {
          const o = j as Record<string, unknown>
          setV({
            ...(typeof o['hash'] === 'string' ? { hash: o['hash'] } : {}),
            ...(typeof o['go'] === 'string' ? { go: o['go'] } : {}),
            osim: typeof o['osim'] === 'string' ? o['osim'] : null,
            ...(typeof o['builtAt'] === 'string' ? { builtAt: o['builtAt'] } : {}),
          })
        } else setV(null)
      })
      .catch(() => alive && setV(null))
    return () => {
      alive = false
    }
  }, [])
  return v
}

/** Saves a settings patch and tracks whether a save is in flight. */
function useSave() {
  const [pending, setPending] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const save = useCallback((patch: Parameters<typeof updateSettings>[0]) => {
    setPending((n) => n + 1)
    updateSettings(patch)
      .then(() => setError(null))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setPending((n) => n - 1))
  }, [])
  return { save, saving: pending > 0, error }
}

export function SettingsScreen() {
  const settings = useSettings()
  const meta = useSlotMeta()
  const { save, saving, error } = useSave()
  const [active, setActive] = useState<string>(SECTIONS[0].id)
  const label = slotLabel(settings.databaseSlot, meta?.name)

  // Highlight the section in view.
  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e)
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setActive(top.target.id)
      },
      { rootMargin: '-10% 0px -60% 0px' },
    )
    for (const el of els) io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div className="mx-auto flex w-full max-w-page min-w-0 flex-1 flex-col gap-4 px-6 pt-5 pb-8">
      <header className="flex flex-wrap items-end gap-3.5">
        <div className="min-w-0 flex-[1_1_300px]">
          <div className="text-13 text-muted">{label} · stored in this browser</div>
          <h1 className="mt-0.5 mb-0 text-28 font-extrabold tracking-[-0.01em]">Settings &amp; data</h1>
        </div>
        <span role="status" className="inline-flex h-11 items-center gap-2 text-13 font-semibold text-muted">
          <Dot color={error ? STATUS_COLOR.error : saving ? STATUS_COLOR.warn : STATUS_COLOR.ok} />
          {error ? `Saving failed: ${error}` : saving ? 'Saving…' : 'Changes save automatically'}
        </span>
      </header>
      <div className="flex flex-wrap items-start gap-4">
        <nav aria-label="Settings sections" className="sticky top-5 flex flex-[0_0_220px] flex-col gap-0.5 rounded-card bg-card p-2">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              aria-current={active === s.id ? 'true' : undefined}
              onClick={(e) => {
                e.preventDefault()
                document.getElementById(s.id)?.scrollIntoView({ behavior: settings.ui.reduceMotion ? 'auto' : 'smooth', block: 'start' })
                setActive(s.id)
              }}
              className={cn(
                'flex h-10 items-center rounded-tile-sm px-3 text-14 font-semibold transition-colors',
                active === s.id ? 'bg-jade-tint text-jade' : 'text-text-2 hover:bg-raised hover:text-text',
              )}
            >
              {s.label}
            </a>
          ))}
        </nav>
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3.5">
          <DatabaseSection settings={settings} label={label} />
          <ImportExportSection label={label} />
          <EngineSection settings={settings} save={save} />
          <OptimizerSection settings={settings} save={save} />
          <WorkshopSection settings={settings} save={save} />
          <InterfaceSection settings={settings} save={save} />
          <AboutSection />
        </div>
      </div>
    </div>
  )
}

type SaveFn = (patch: Parameters<typeof updateSettings>[0]) => void

function Section({ id, title, description, children, gap = 12 }: { id: string; title: string; description?: string; children: ReactNode; gap?: 8 | 12 }) {
  return (
    <section id={id} aria-labelledby={`h-${id}`} className={cn('flex scroll-mt-5 flex-col rounded-card bg-card p-4', gap === 8 ? 'gap-2' : 'gap-3')}>
      <div className="flex flex-col gap-1">
        <h2 id={`h-${id}`} className="m-0 text-16 font-extrabold">
          {title}
        </h2>
        {description && <span className="text-13 text-muted">{description}</span>}
      </div>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

function DatabaseSection({ settings, label }: { settings: Settings; label: string }) {
  const current = settings.databaseSlot
  const chars = useCharacters()
  const weapons = useWeapons()
  const arts = useArtifacts()
  const teams = useTeams()
  const meta = useSlotMeta()
  const [others, setOthers] = useState<Partial<Record<SlotNumber, SlotSummary>>>({})
  const [renaming, setRenaming] = useState(false)
  const [clearing, setClearing] = useState<SlotNumber | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const list = await Promise.all(allSlots.filter((s) => s !== current).map((s) => readSlotSummary(s)))
    setOthers(Object.fromEntries(list.map((s) => [s.slot, s])))
  }, [current])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const mine: SlotSummary = {
    slot: current,
    exists: true,
    characters: chars.length,
    weapons: weapons.length,
    artifacts: arts.length,
    teams: teams?.length ?? 0,
    meta: meta ?? {},
  }
  const clearTarget = clearing === current ? mine : clearing ? others[clearing] : undefined

  return (
    <Section id="s-database" title="Database" description="Four slots, each a separate inventory with its own teams and scripts. Everything is stored in this browser.">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
        {allSlots.map((slot) => {
          const s = slot === current ? mine : others[slot]
          return (
            <SlotCard
              key={slot}
              slot={slot}
              summary={s}
              current={slot === current}
              onSwitch={() => {
                setBusy(`switch-${slot}`)
                void switchDatabaseSlot(slot)
              }}
              onClear={slot !== current && s && s.exists && !isEmptySummary(s) ? () => setClearing(slot) : undefined}
              switching={busy === `switch-${slot}`}
            />
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <span className="mr-1 text-12 font-semibold text-muted">{label}</span>
        <Button onClick={() => setRenaming(true)}>Rename</Button>
        <Button
          disabled={busy === 'export'}
          onClick={async () => {
            setBusy('export')
            try {
              const f = await createBackupFile({ includeRuns: true, includeOptimizeJobs: true })
              downloadText(f.fileName, f.text)
              setNotice(`Backup of ${label} downloaded (${f.fileName}).`)
            } finally {
              setBusy(null)
            }
          }}
        >
          Export
        </Button>
        <Button variant="danger-outline" onClick={() => setClearing(current)}>
          Clear…
        </Button>
        <span className="text-12 text-muted">Clear asks for confirmation, then empties this slot.</span>
      </div>
      {notice && (
        <Notice tone="info" className="mt-1">
          {notice}
        </Notice>
      )}
      <RenameDialog open={renaming} onOpenChange={setRenaming} slot={current} name={meta?.name ?? ''} />
      <ConfirmDeleteDialog
        open={clearing !== null}
        onOpenChange={(o) => !o && setClearing(null)}
        title={`Clear ${clearing ? slotLabel(clearing, clearTarget?.meta.name) : ''}?`}
        body={
          clearTarget
            ? `Removes ${plural(clearTarget.characters, 'character')}, ${plural(clearTarget.weapons, 'weapon')}, ${plural(clearTarget.artifacts, 'artifact')} and ${plural(clearTarget.teams, 'team')} with their scripts, runs, builds and Workshop items. App settings stay. This cannot be undone.`
            : ''
        }
        confirmLabel="Clear slot"
        onConfirm={() => {
          const slot = clearing
          if (!slot) return
          setBusy(`clear-${slot}`)
          const job = slot === current ? clearCurrentSlot() : clearOtherSlot(slot)
          job
            .then(() => {
              setNotice(`${slotLabel(slot, clearTarget?.meta.name)} is empty now.`)
              return refresh()
            })
            .catch((e: unknown) => setNotice(`Clearing failed: ${e instanceof Error ? e.message : String(e)}`))
            .finally(() => setBusy(null))
        }}
      />
    </Section>
  )
}

function SlotCard({
  slot,
  summary,
  current,
  onSwitch,
  onClear,
  switching,
}: {
  slot: SlotNumber
  summary: SlotSummary | undefined
  current: boolean
  onSwitch: () => void
  onClear: (() => void) | undefined
  switching: boolean
}) {
  const empty = !summary?.exists || isEmptySummary(summary)
  const name = slotLabel(slot, summary?.meta.name)
  const last = summary?.meta.lastImport
  return (
    <div
      className={cn(
        'flex min-h-[180px] flex-col gap-1.5 rounded-tile p-3',
        current ? 'border-2 border-jade bg-jade-tint' : empty ? 'border-2 border-dashed border-line-strong' : 'border-2 border-line',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn('text-12 font-semibold', current ? 'text-jade-soft' : 'text-muted')}>Slot {slot}</span>
        <Badge tone={current ? 'solid' : 'neutral'} strong size="sm" className={cn(!current && 'text-muted')}>
          {current ? 'Active' : empty ? 'Empty' : 'Inactive'}
        </Badge>
      </div>
      <span className="text-16 font-extrabold">{name}</span>
      {summary === undefined ? (
        <span className="text-13 text-muted">Reading…</span>
      ) : empty ? (
        <>
          <span className="text-13 text-muted">No data yet</span>
          <span className="text-13 text-muted">Import a file or start fresh</span>
        </>
      ) : (
        <>
          <span className={cn('text-13', current ? 'text-text' : 'text-text-2')}>
            {plural(summary.characters, 'character')} · {plural(summary.artifacts, 'artifact')}
          </span>
          <span className={cn('text-13', current ? 'text-text' : 'text-text-2')}>
            {plural(summary.weapons, 'weapon')} · {plural(summary.teams, 'team')}
          </span>
        </>
      )}
      <span className={cn('text-12', current ? 'text-jade-soft' : 'text-muted')}>
        {last ? `Last import ${DAY.format(last.at)}` : empty ? 'Free slot' : 'No import recorded'}
      </span>
      <div className="mt-auto flex gap-1.5 pt-1">
        <Button block disabled={current || switching} onClick={onSwitch} className={cn(current && 'border-jade-line text-jade-soft opacity-100!')}>
          {current ? 'In use' : switching ? 'Switching…' : empty ? 'Use this slot' : 'Switch to this'}
        </Button>
        {onClear && <Button variant="danger-outline" aria-label={`Clear ${name}`} title={`Clear ${name}`} icon={<IconTrash />} className="px-3" onClick={onClear} />}
      </div>
    </div>
  )
}

function RenameDialog({ open, onOpenChange, slot, name }: { open: boolean; onOpenChange: (o: boolean) => void; slot: SlotNumber; name: string }) {
  const [value, setValue] = useState(name)
  useEffect(() => {
    if (open) setValue(name)
  }, [open, name])
  const save = () => {
    void setSlotMeta('name', value.trim() ? value.trim().slice(0, 60) : undefined)
    onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Rename database"
        description={`Slot ${slot} · shown in Settings and page headers`}
        width={460}
        footer={
          <>
            <DialogClose asChild>
              <Button size="lg">Cancel</Button>
            </DialogClose>
            <Button variant="primary" size="lg" onClick={save}>
              Save
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <Field label="Name" hint={`Empty = "Database ${slot}"`}>
            <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={`Database ${slot}`} maxLength={60} autoFocus />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Import & export
// ---------------------------------------------------------------------------

function ImportExportSection({ label }: { label: string }) {
  const [opts, setOpts] = useState({ includeRuns: true, includeSamples: false, includeOptimizeJobs: true })
  const [status, setStatus] = useState<{ tone: 'info' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [restore, setRestore] = useState<{ fileName: string; text: string; backup: OsimBackup } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [exportingPack, setExportingPack] = useState(false)
  const [packReview, setPackReview] = useState<PackReview | null>(null)
  const packInput = useRef<HTMLInputElement>(null)

  const pickPack = async (f: File) => {
    setStatus(null)
    try {
      const read = await readPackFile(await f.text())
      if (!read.ok) {
        setStatus({ tone: 'error', text: `${f.name}: ${read.errors.slice(0, 3).join(' · ')}` })
        return
      }
      setPackReview({ fileName: f.name, pack: read.pack, plan: read.plan })
    } catch (e) {
      setStatus({ tone: 'error', text: `${f.name}: ${e instanceof Error ? e.message : String(e)}` })
    }
  }

  const pickBackup = async (f: File) => {
    setStatus(null)
    const text = await f.text()
    const parsed = parseBackupText(text)
    if (!parsed.ok) {
      setStatus({ tone: 'error', text: `${f.name}: ${parsed.errors.slice(0, 3).join(' · ')}` })
      return
    }
    setRestore({ fileName: f.name, text, backup: parsed.backup })
  }

  const inv = restore ? backupInventoryCounts(restore.backup.inventory) : null

  return (
    <Section id="s-import" title="Import & export" description="Imports always show a review step before anything is saved.">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-2.5">
        <Tile title="Import GOOD file" text="From a scanner app or a Genshin Optimizer export (GOOD or full database).">
          <Button asChild variant="primary" className="w-full">
            <Link to="/import">Choose file</Link>
          </Button>
        </Tile>
        <Tile title="Import from Enka UID" text="Reads the characters in your in-game showcase. Needs a small proxy (Enka does not allow browser requests): coming later.">
          <div className="flex items-end gap-1.5">
            <Field label="UID" className="min-w-0 flex-1">
              <Input placeholder="9-digit UID" inputMode="numeric" disabled />
            </Field>
            <Button disabled>Fetch</Button>
          </div>
        </Tile>
        <Tile title="Export GOOD" text="Characters, weapons and artifacts in the standard GOOD format.">
          <Button
            className="w-full"
            icon={<IconDownload />}
            onClick={() => {
              const c = exportGoodFile()
              setStatus({ tone: 'info', text: `GOOD file downloaded: ${plural(c.characters, 'character')}, ${plural(c.weapons, 'weapon')}, ${plural(c.artifacts, 'artifact')}.` })
            }}
          >
            Export GOOD
          </Button>
        </Tile>
        <Tile title="Export everything" text="optimized-sim backup (.osim.json): inventory, teams, scripts, builds, Workshop and settings.">
          <div className="flex flex-col gap-1.5">
            <Checkbox size="sm" checked={opts.includeRuns} onCheckedChange={(v) => setOpts({ ...opts, includeRuns: v, includeSamples: v && opts.includeSamples })} label="Run history and results" />
            <Checkbox size="sm" checked={opts.includeSamples} disabled={!opts.includeRuns} onCheckedChange={(v) => setOpts({ ...opts, includeSamples: v })} label="Event log samples (large)" />
            <Checkbox size="sm" checked={opts.includeOptimizeJobs} onCheckedChange={(v) => setOpts({ ...opts, includeOptimizeJobs: v })} label="Optimizer jobs" />
          </div>
          <Button
            className="w-full"
            icon={<IconDownload />}
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const f = await createBackupFile(opts)
                downloadText(f.fileName, f.text)
                setStatus({ tone: 'info', text: `Backup downloaded: ${f.fileName} (${fmtInt(Math.round(f.text.length / 1024))} KB).` })
              } catch (e) {
                setStatus({ tone: 'error', text: `Backup failed: ${e instanceof Error ? e.message : String(e)}` })
              } finally {
                setBusy(false)
              }
            }}
          >
            Export everything
          </Button>
        </Tile>
        <Tile title="Export a pack" text="Workshop items and teams with their scripts, to add to any database later. No inventory.">
          <Button className="w-full" icon={<IconDownload />} onClick={() => setExportingPack(true)}>
            Export a pack…
          </Button>
        </Tile>
        <Tile title="Import a pack" text={importDialogText('all', label).text}>
          <input
            ref={packInput}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            aria-label="Choose a pack file"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void pickPack(f)
              e.target.value = ''
            }}
          />
          <Button className="w-full" icon={<IconFile />} onClick={() => packInput.current?.click()}>
            Choose pack…
          </Button>
        </Tile>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-tile border border-line px-3.5 py-3">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
          <span className="text-14 font-extrabold">Restore a backup</span>
          <span className="text-13 text-muted">Replaces everything in {label} with an .osim.json backup. You see what is in it before anything changes.</span>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-label="Choose a backup file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void pickBackup(f)
            e.target.value = ''
          }}
        />
        <Button icon={<IconFile />} onClick={() => fileInput.current?.click()}>
          Choose backup…
        </Button>
      </div>
      {status && (
        <Notice tone={status.tone} urgent={status.tone === 'error'}>
          {status.text}
        </Notice>
      )}
      <Dialog open={restore !== null} onOpenChange={(o) => !o && setRestore(null)}>
        {restore && (
          <DialogContent
            title="Restore this backup?"
            description={`${restore.fileName} · made ${DAY.format(restore.backup.createdAt)} from slot ${restore.backup.slot}`}
            width={560}
            footer={
              <>
                <DialogClose asChild>
                  <Button size="lg">Cancel</Button>
                </DialogClose>
                <Button
                  variant="danger"
                  size="lg"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      const res = await restoreBackupFile(restore.text)
                      const c = res.inventory.counts
                      setStatus({
                        tone: 'info',
                        text: `Restored: ${plural(c.character.inFile, 'character')}, ${plural(c.weapon.inFile, 'weapon')}, ${plural(c.artifact.inFile, 'artifact')}, ${plural(res.tables.teams, 'team')}, ${plural(res.tables.workshop, 'Workshop item')}${res.tables.runs ? `, ${plural(res.tables.runs, 'run')}` : ''}.`,
                      })
                      setRestore(null)
                    } catch (e) {
                      setStatus({ tone: 'error', text: `Restore failed: ${e instanceof Error ? e.message : String(e)}` })
                      setRestore(null)
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  Replace {label}
                </Button>
              </>
            }
          >
            <div className="flex flex-col gap-3">
              <KeyValue
                labelWidth={150}
                items={[
                  { key: 'inv', label: 'Inventory', value: inv ? `${plural(inv.characters, 'character')} · ${plural(inv.weapons, 'weapon')} · ${plural(inv.artifacts, 'artifact')}` : '—' },
                  { key: 'teams', label: 'Teams', value: `${plural(restore.backup.teams.length, 'team')} · ${plural(restore.backup.scripts.length, 'script')}` },
                  { key: 'ws', label: 'Workshop', value: plural(restore.backup.workshop.length, 'item') },
                  { key: 'builds', label: 'Builds', value: plural(restore.backup.builds.length, 'build') },
                  { key: 'runs', label: 'Runs', value: restore.backup.runs ? plural(restore.backup.runs.length, 'run') : 'not included' },
                ]}
              />
              <Notice>
                Everything in {label} is replaced (inventory, teams, scripts, builds, Workshop, runs, settings except the slot). Items not in the
                backup are deleted. This cannot be undone.
              </Notice>
            </div>
          </DialogContent>
        )}
      </Dialog>
      <ExportPackDialog open={exportingPack} onOpenChange={setExportingPack} onDone={setStatus} />
      <ImportPackDialog review={packReview} label={label} onClose={() => setPackReview(null)} onDone={setStatus} />
    </Section>
  )
}

function backupInventoryCounts(inventory: unknown): { characters: number; weapons: number; artifacts: number } | null {
  if (!inventory || typeof inventory !== 'object') return null
  const o = inventory as Record<string, unknown>
  const n = (k: string) => (Array.isArray(o[k]) ? (o[k] as unknown[]).length : 0)
  return { characters: n('characters'), weapons: n('weapons'), artifacts: n('artifacts') }
}

function Tile({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-tile bg-raised p-3.5">
      <h3 className="m-0 text-14 font-extrabold">{title}</h3>
      <span className="text-13 leading-[1.45] text-muted">{text}</span>
      <div className="mt-auto flex flex-col gap-2.5 pt-1">{children}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

const RETENTION = [5, 10, 20, 50, 100, 500]

function EngineSection({ settings, save }: { settings: Settings; save: SaveFn }) {
  const version = useEngineVersion()
  const [workers, setWorkers] = useState(settings.engine.workers)
  useEffect(() => setWorkers(settings.engine.workers), [settings.engine.workers])
  const threads = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 0
  const wasm = settings.engine.mode === 'wasm'
  const retention = RETENTION.includes(settings.runRetentionPerTeam) ? RETENTION : [...RETENTION, settings.runRetentionPerTeam].sort((a, b) => a - b)

  return (
    <Section id="s-engine" title="Simulation engine" description="Where team simulations and optimizer verification run.">
      <div className="flex flex-col gap-2.5">
        <span id="lbl-engine" className="text-12 font-semibold text-muted">
          Run simulations
        </span>
        <RadioGroup aria-labelledby="lbl-engine" value={settings.engine.mode} onValueChange={(v) => save({ engine: { mode: v === 'server' ? 'server' : 'wasm' } })} className="gap-2.5">
          <div className={cn('flex flex-col gap-2.5 rounded-tile border-2 p-3.5', wasm ? 'border-jade bg-jade-tint' : 'border-line')}>
            <div className="flex flex-wrap items-center gap-2.5">
              <Radio value="wasm" label={<span className="text-15 font-extrabold text-text">In the browser (WebAssembly)</span>} />
              <span className={cn('ml-auto text-12 font-semibold', wasm ? 'text-jade-soft' : 'text-muted')}>default · nothing to install</span>
            </div>
            <span className="pl-7 text-13 leading-[1.45] text-text-2">Runs in background workers on this computer. Nothing leaves the browser.</span>
            <div className="flex max-w-[560px] flex-col gap-1.5 pl-7">
              <div className="flex items-baseline justify-between">
                <span className={cn('text-12 font-semibold', wasm ? 'text-jade-soft' : 'text-muted')}>Workers</span>
                <output className="text-15 font-extrabold">{workers}</output>
              </div>
              <Slider
                value={[workers]}
                onValueChange={([v]) => setWorkers(v ?? 1)}
                onValueCommit={([v]) => save({ engine: { workers: v ?? 1 } })}
                min={1}
                max={30}
                thumbLabels={['Workers']}
              />
              <div className={cn('flex justify-between gap-2.5 text-12', wasm ? 'text-jade-soft' : 'text-muted')}>
                <span>1</span>
                <span>{threads ? `This computer reports ${threads} threads` : ''}</span>
                <span>30</span>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2.5 rounded-tile border-2 border-line p-3.5 opacity-80">
            <div className="flex flex-wrap items-center gap-2.5">
              <Radio value="server" disabled label={<span className="text-15 font-extrabold text-text">Local engine server</span>} />
              <Badge tone="warn" size="sm">
                coming later
              </Badge>
              <span className="ml-auto text-12 font-semibold text-muted">faster for long optimizations</span>
            </div>
            <span className="pl-7 text-13 leading-[1.45] text-muted">
              Runs the engine as a separate program on this computer. optimized-sim will connect to this address once server mode is available.
            </span>
            <div className="flex flex-wrap items-end gap-2.5 pl-7">
              <Field label="Address" className="max-w-[420px] flex-[1_1_280px]">
                <Input mono weight="normal" value={settings.engine.serverUrl} disabled readOnly />
              </Field>
              <StatusDot status="idle" label="Not available yet" />
            </div>
          </div>
        </RadioGroup>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3 border-t border-line pt-3.5">
        <Field label="Run history" hint="Older runs keep their summary; their full results are removed">
          <Select
            value={String(settings.runRetentionPerTeam)}
            onValueChange={(v) => save({ runRetentionPerTeam: Number(v) })}
            options={retention.map((n) => ({ value: String(n), label: `Keep last ${n} runs per team` }))}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-12 font-semibold text-muted">Engine build</span>
          <KeyValue
            labelWidth={130}
            rowGap={6}
            items={
              version === undefined
                ? [{ key: 'l', label: 'Version', value: 'Reading…' }]
                : version === null
                  ? [{ key: 'l', label: 'Version', value: <span className="text-danger">engine/version.json not found — run npm run build:wasm</span> }]
                  : [
                      { key: 'hash', label: 'Engine version', value: <span className="font-mono text-12">{version.hash ?? '—'}</span> },
                      { key: 'go', label: 'Built with', value: version.go ?? '—' },
                      { key: 'at', label: 'Built', value: version.builtAt ? DAY.format(new Date(version.builtAt)) : '—' },
                      {
                        key: 'ext',
                        label: 'Extension',
                        value: version.osim ? (
                          <StatusDot status="ok" label={`present (${version.osim})`} />
                        ) : (
                          <StatusDot status="warn" label="not present (plain gcsim)" />
                        ),
                      },
                    ]
            }
          />
        </div>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Optimizer, Workshop, Interface
// ---------------------------------------------------------------------------

function OptimizerSection({ settings, save }: { settings: Settings; save: SaveFn }) {
  const o = settings.optimizer
  const sims = o.prefilterSize * o.itersPerCandidate
  return (
    <Section id="s-optimizer" title="Optimizer" description="Defaults for new optimize runs. Each team can change them on its Optimize tab.">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
        <Field label="Prefilter size" hint="Top builds by formula that go on to simulation">
          <NumberInput value={o.prefilterSize} onValueChange={(v) => save({ optimizer: { prefilterSize: v ?? 200 } })} min={1} max={100000} align="left" />
        </Field>
        <Field label="Iterations per candidate" hint="Fewer is faster but noisier">
          <NumberInput value={o.itersPerCandidate} onValueChange={(v) => save({ optimizer: { itersPerCandidate: v ?? 300 } })} min={1} max={100000} align="left" />
        </Field>
        <Field label="Worker count" hint="The optimizer uses the engine's workers (Simulation engine)">
          <Input value={String(settings.engine.workers)} disabled readOnly />
        </Field>
      </div>
      <div className="flex min-h-[52px] items-center border-t border-line py-1.5">
        <Switch
          checked={o.successiveHalving}
          onCheckedChange={(v) => save({ optimizer: { successiveHalving: v } })}
          label="Successive halving"
          description="Simulate every candidate briefly, then spend the iterations on the best ones"
        />
      </div>
      <div className="text-12 leading-[1.5] text-muted">
        Example: {fmtInt(o.prefilterSize)} candidates × {fmtInt(o.itersPerCandidate)} iterations = {fmtInt(sims)} simulated rotations
        {o.successiveHalving ? ' at most; successive halving usually needs far fewer' : ''}.
      </div>
    </Section>
  )
}

function WorkshopSection({ settings, save }: { settings: Settings; save: SaveFn }) {
  return (
    <Section id="s-workshop" title="Workshop" description="How custom characters, buffs, enemies and target formulas show up elsewhere." gap={8}>
      <SwitchRow
        checked={settings.workshop.showUnverified}
        onChange={(v) => save({ workshop: { showUnverified: v } })}
        title="Show unverified Workshop content"
        description='Items not marked as verified still appear in pickers, with an "unverified" tag'
      />
      <SwitchRow
        checked={settings.workshop.hideBetaInShares}
        onChange={(v) => save({ workshop: { hideBetaInShares: v } })}
        title="Hide beta content in shared links"
        description='Beta characters, sets and buffs show as "hidden" when you share a result'
      />
    </Section>
  )
}

function InterfaceSection({ settings, save }: { settings: Settings; save: SaveFn }) {
  return (
    <Section id="s-interface" title="Interface">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
        <Field label="Language" hint="More languages later">
          <Select value="en" onValueChange={() => undefined} options={[{ value: 'en', label: 'English' }]} disabled />
        </Field>
        <Field label="Large numbers" hint="Used for damage and DPS">
          <Segmented
            aria-label="Large numbers"
            fullWidth
            size="lg"
            value={settings.ui.numberFormat}
            onValueChange={(v) => save({ ui: { numberFormat: v } })}
            options={[
              { value: 'full', label: '41,280' },
              { value: 'compact', label: '41.3k' },
            ]}
          />
        </Field>
      </div>
      <SwitchRow
        checked={settings.ui.reduceMotion}
        onChange={(v) => save({ ui: { reduceMotion: v } })}
        title="Reduce motion"
        description="Fewer animations (also follows your system setting)"
      />
    </Section>
  )
}

function SwitchRow({ checked, onChange, title, description }: { checked: boolean; onChange: (v: boolean) => void; title: string; description: string }) {
  return (
    <div className="flex min-h-[52px] items-center border-t border-line py-1.5">
      <Switch checked={checked} onCheckedChange={onChange} label={title} description={description} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// About
// ---------------------------------------------------------------------------

function AboutSection() {
  const version = useEngineVersion()
  const engine = version ? `optimized-sim build of gcsim · ${version.builtAt ? version.builtAt.slice(0, 10) : 'unknown date'} · WebAssembly` : 'gcsim · WebAssembly'
  return (
    <Section id="s-about" title="About">
      <KeyValue
        items={[
          { key: 'v', label: 'optimized-sim', value: APP_VERSION },
          { key: 'e', label: 'Simulation engine', value: engine },
          { key: 'h', label: 'Engine version', value: <span className="font-mono text-12">{version?.hash ?? '—'}</span> },
          { key: 'g', label: 'Game data', value: 'From Genshin Optimizer, bundled with this build' },
          { key: 'inv', label: 'Inventory', value: <InventoryLine /> },
        ]}
      />
      <div className="flex flex-col gap-1.5 rounded-tile-sm bg-raised px-3.5 py-3 text-13 leading-[1.5] text-text-2">
        <span>
          The simulation engine is gcsim, licensed AGPL-3.0. optimized-sim's modified engine source is the{' '}
          <span className="font-mono text-12 text-text">engine/</span> folder of this project; the changes are listed in{' '}
          <span className="font-mono text-12 text-text">engine/OSIM-CHANGES.md</span>.
        </span>
        <span>Character, weapon and artifact data and images from Genshin Optimizer (GO): MIT.</span>
      </div>
    </Section>
  )
}

function InventoryLine() {
  const inv = getInventory()
  return (
    <>
      GO database format v{inv.db.storage.getDBVersion()} · {inv.gender === 'M' ? 'Aether' : 'Lumine'} as Traveler
    </>
  )
}
