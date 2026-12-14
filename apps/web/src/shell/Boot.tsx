import { Button, LogoMark, Spinner } from '@osim/ui'

/** Full-screen state while the database opens (before the router renders). */
export function BootLoading() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg text-text">
      <LogoMark size={40} />
      <div className="flex items-center gap-2.5 text-13 text-muted">
        <Spinner size={16} />
        <span role="status">Opening your database…</span>
      </div>
    </div>
  )
}

/** Full-screen state when opening the database failed. */
export function BootError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-6 text-text">
      <section
        role="alert"
        aria-labelledby="boot-error-title"
        className="flex w-full max-w-[520px] flex-col gap-3.5 rounded-card border border-line bg-card p-6"
      >
        <LogoMark size={30} />
        <h1 id="boot-error-title" className="m-0 text-20 font-extrabold">
          The app could not start
        </h1>
        <p className="m-0 text-13 leading-[1.5] text-muted">
          Opening the local database failed. Your data has not been changed. Reload to try again; if it keeps
          failing, the message below helps find the cause.
        </p>
        <pre className="m-0 max-h-40 overflow-auto rounded-tile-sm bg-rail p-3 font-mono text-12 whitespace-pre-wrap text-code">
          {message}
        </pre>
        <div>
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      </section>
    </div>
  )
}
