// Team header actions on Overview: Duplicate (opens the copy) and Delete (confirmed; the team, its
// script history, runs and optimizer jobs go — characters, artifacts, builds and Workshop items stay).
import type { Team } from '@osim/core'
import { Button, Dialog, DialogClose, DialogContent, IconButton, IconCopy, IconTrash } from '@osim/ui'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { deleteTeam, duplicateTeam } from '../../../data'
import { useSimulateTeam } from '../../../sim'

export function TeamManageActions({ team }: { team: Team }) {
  const navigate = useNavigate()
  const sim = useSimulateTeam(team.id)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState<'duplicate' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const duplicate = async () => {
    setBusy('duplicate')
    setError(null)
    try {
      const { team: copy } = await duplicateTeam(team.id)
      await navigate({ to: '/teams/$teamId', params: { teamId: copy.id } })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    setBusy('delete')
    setError(null)
    try {
      if (sim.running) sim.cancel()
      // leave the team's pages first so nothing renders a team that is gone
      await navigate({ to: '/teams' })
      await deleteTeam(team.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(null)
    }
  }

  return (
    <>
      {error && (
        <span role="alert" className="text-12 text-danger">
          {error}
        </span>
      )}
      <Dialog open={confirm} onOpenChange={(open) => busy !== 'delete' && setConfirm(open)}>
        <IconButton
          label="Delete team"
          icon={<IconTrash size={18} />}
          variant="ghost"
          size="xl"
          onClick={() => setConfirm(true)}
        />
        <DialogContent
          width={480}
          title={`Delete "${team.name}"?`}
          description={`The team, its script history, simulation results and optimizer jobs are deleted${
            sim.running ? ' (the running simulation is cancelled)' : ''
          }. Characters, artifacts, saved builds and Workshop items stay. This cannot be undone.`}
          footer={
            <>
              <DialogClose asChild>
                <Button disabled={busy === 'delete'}>Cancel</Button>
              </DialogClose>
              <Button variant="danger" disabled={busy === 'delete'} onClick={() => void remove()}>
                {busy === 'delete' ? 'Deleting…' : 'Delete team'}
              </Button>
            </>
          }
        />
      </Dialog>
      <Button size="lg" icon={<IconCopy size={14} />} disabled={busy !== null} onClick={() => void duplicate()}>
        {busy === 'duplicate' ? 'Duplicating…' : 'Duplicate'}
      </Button>
    </>
  )
}
