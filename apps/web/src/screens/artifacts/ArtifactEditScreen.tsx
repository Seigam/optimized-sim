// /artifacts/new and /artifacts/$artifactId — the edit dialog over the artifact list
// (the list is the parent route's component, see router.tsx).
import { useNavigate, useParams } from '@tanstack/react-router'
import { ArtifactEditDialog } from './ArtifactEditDialog'

export function ArtifactEditScreen() {
  const params = useParams({ strict: false }) as { artifactId?: string }
  const navigate = useNavigate()
  const id = params.artifactId ?? 'new'
  return (
    <ArtifactEditDialog
      artifactId={id}
      open
      onClose={() => void navigate({ to: '/artifacts' })}
      onShowArtifact={(other) => void navigate({ to: '/artifacts/$artifactId', params: { artifactId: other } })}
    />
  )
}
