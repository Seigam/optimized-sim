import { Card, EmptyState, IconInfo, Page, PageHeader } from '@osim/ui'

export interface ScreenPlaceholderProps {
  title: string
  /** Design name, e.g. "EN-Teams" → docs/design/screens/EN-Teams.png */
  design: string
  /** Inside a layout that already renders the page and header (team tabs): render only the body. */
  embedded?: boolean
}

/** Stand-in for a screen that is not built yet. Screens replace this when they are ported. */
export function ScreenPlaceholder({ title, design, embedded }: ScreenPlaceholderProps) {
  const body = (
    <Card padding="lg">
      <EmptyState
        icon={<IconInfo size={20} />}
        title={`${title} is not built yet`}
        description={
          <>
            Target design: <code className="font-mono text-12 text-text-2">docs/design/screens/{design}.png</code>
          </>
        }
      />
    </Card>
  )
  if (embedded) return body
  return (
    <Page>
      <PageHeader eyebrow="Placeholder" title={title} />
      {body}
    </Page>
  )
}
