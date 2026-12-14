// "History · 12 versions" (EN-Script): every saved script version, with the DPS of its last run and a restore.
import { effectiveScriptOptions } from '@osim/config-gen'
import type { Script, ScriptVersion } from '@osim/core'
import type { StoredRun } from '@osim/storage'
import { Badge, Button, Dialog, DialogContent, DialogTrigger } from '@osim/ui'
import { useState } from 'react'
import { fmtDate, fmtInt } from '../results/format'

function lineCount(text: string): number {
  return text === '' ? 0 : text.replace(/\n$/, '').split('\n').length
}

function optionsText(v: ScriptVersion): string {
  // what the version runs with: the script's own `options` line wins over the saved options
  const o = effectiveScriptOptions(v)
  const fromScript = o.fromScript.iterations || o.fromScript.swapDelay ? ' (options from the script)' : ''
  const energy = o.startEnergy === 'empty' ? ' · starting energy 0' : ''
  return `${fmtInt(o.iterations)} iterations · swap delay ${o.swapDelay}${fromScript}${energy}`
}

export function HistoryDialog({
  script,
  runs,
  draftBase,
  onRestore,
}: {
  script: Script
  runs: StoredRun[] | undefined
  /** version the editor's draft started from */
  draftBase: number | undefined
  onRestore: (v: ScriptVersion) => void
}) {
  const [open, setOpen] = useState(false)
  const versions = [...script.versions].reverse()
  const current = script.versions.at(-1)?.n
  const runOf = (n: number) => runs?.find((r) => r.scriptVersion === n)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="h-[34px] text-text-2">
          History · {script.versions.length} {script.versions.length === 1 ? 'version' : 'versions'}
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Script history"
        description="A version is saved every time you save or simulate. Restoring puts a version in the editor; save it to make it current."
        width={720}
      >
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {versions.map((v) => {
            const run = runOf(v.n)
            return (
              <li
                key={v.n}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-tile-sm bg-raised px-3.5 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <strong className="font-extrabold">v{v.n}</strong>
                    <span className="text-13 text-text-2">{fmtDate(v.createdAt)}</span>
                    {v.n === current && <Badge tone="jade">current</Badge>}
                    {v.n === draftBase && v.n !== current && <Badge tone="neutral">in editor</Badge>}
                  </span>
                  <span className="mt-0.5 block text-12 text-muted">
                    {lineCount(v.rotation)} rotation lines · {optionsText(v)}
                    {v.note ? ` · ${v.note}` : ''}
                  </span>
                </span>
                {run && (
                  <span className="text-13 font-semibold tabular-nums">{fmtInt(run.summary.teamDps.mean)} DPS</span>
                )}
                <Button
                  size="sm"
                  onClick={() => {
                    onRestore(v)
                    setOpen(false)
                  }}
                >
                  Restore
                </Button>
              </li>
            )
          })}
        </ol>
      </DialogContent>
    </Dialog>
  )
}
