// Issues list under the editor (EN-Script): syntax errors, setup problems, last-run warnings, and notes such as
// "From the script: …" with one-click actions.
import type { EditorIssue } from '@osim/gcsl-editor'
import { cn } from '@osim/ui'

export interface PanelIssue extends EditorIssue {
  /** shown after the message, e.g. "last simulation" */
  origin?: string
  /** buttons after the message (quick fixes) */
  actions?: { label: string; run: () => void }[]
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

const MARK = { error: '×', warning: '!', info: 'i' } as const
const TONE = { error: 'text-danger', warning: 'text-warn', info: 'text-muted' } as const

export function IssuesPanel({ issues, onReveal }: { issues: PanelIssue[]; onReveal: (line: number) => void }) {
  const errors = issues.filter((i) => i.severity === 'error').length
  const warnings = issues.filter((i) => i.severity === 'warning').length
  const notes = issues.length - errors - warnings
  return (
    <section className="flex flex-col gap-1.5 border-t border-line px-3.5 py-2.5 text-13" aria-label="Issues">
      <div className="flex flex-wrap gap-3.5 font-semibold">
        <span>Issues</span>
        <span className={warnings > 0 ? 'text-warn' : 'text-muted'}>{plural(warnings, 'warning')}</span>
        <span className={errors > 0 ? 'text-danger' : 'text-muted'}>{plural(errors, 'error')}</span>
        {notes > 0 && <span className="text-muted">{plural(notes, 'note')}</span>}
      </div>
      {issues.length > 0 && (
        <ul className="m-0 flex max-h-[180px] list-none flex-col gap-1 overflow-y-auto p-0">
          {issues.map((i, k) => (
            <li key={k} className="flex items-baseline gap-2.5">
              <span aria-hidden="true" className={cn('w-2.5 shrink-0 text-center font-extrabold', TONE[i.severity])}>
                {MARK[i.severity]}
              </span>
              <span className="sr-only">{i.severity}</span>
              {i.line > 0 ? (
                <button
                  type="button"
                  onClick={() => onReveal(i.line)}
                  className="shrink-0 font-mono text-muted underline-offset-2 hover:text-text hover:underline"
                >
                  line {i.line}
                </button>
              ) : (
                <span className="shrink-0 font-mono text-muted">config</span>
              )}
              <span className={cn('min-w-0', i.severity === 'info' && 'text-text-2')}>
                {i.message}
                {i.origin ? <span className="text-muted"> ({i.origin})</span> : null}
                {i.actions?.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={a.run}
                    className="ml-2.5 font-semibold text-jade underline-offset-2 hover:underline"
                  >
                    {a.label}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
