import { Button, Card, EmptyState, IconSearch, IconWarning, Page, PageHeader } from '@osim/ui'
import { Link, useRouter, type ErrorComponentProps } from '@tanstack/react-router'

/** 404 for unknown paths (and for invalid params, e.g. an unknown Workshop kind). */
export function NotFound() {
  return (
    <Page>
      <PageHeader eyebrow="404" title="Page not found" />
      <Card padding="lg">
        <EmptyState
          icon={<IconSearch size={20} />}
          title="Nothing lives at this address"
          description="The link may be old, or the item was deleted."
          action={
            <Button variant="primary" asChild>
              <Link to="/teams">Go to Teams</Link>
            </Button>
          }
        />
      </Card>
    </Page>
  )
}

/** Shown when a route throws while loading or rendering. */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const message = error instanceof Error ? error.message : String(error)
  return (
    <Page>
      <PageHeader eyebrow="Error" title="Something went wrong" />
      <Card padding="lg">
        <EmptyState
          icon={<IconWarning size={20} />}
          title="This screen could not be shown"
          description={<span className="font-mono text-12 break-words text-text-2">{message}</span>}
          action={
            <>
              <Button
                variant="primary"
                onClick={() => {
                  reset()
                  void router.invalidate()
                }}
              >
                Try again
              </Button>
              <Button asChild>
                <Link to="/teams">Go to Teams</Link>
              </Button>
            </>
          }
        />
      </Card>
    </Page>
  )
}
