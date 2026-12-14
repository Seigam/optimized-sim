// "Recent simulations" (EN-Teams): the newest runs across all teams with the change against
// each team's previous run and the script version they used.
import type { WorkshopItem } from '@osim/core'
import { Badge, Card, CardHeader, CellNote, Table, TBody, Td, THead, Th, Tr } from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { useId, useMemo } from 'react'
import { currentVersion, type TeamRow } from './members'
import { changeVsPrevious, fmtChange, fmtInt, formatWhen, recentRuns } from './teamsModel'

const LIMIT = 6

const KIND_NOTE: Partial<Record<WorkshopItem['kind'], string>> = {
  buff: 'Workshop buff',
  enemy: 'Workshop enemy',
  character: 'Workshop character',
}

/** "Workshop buff" when the run used exactly one kind of Workshop item, else "Workshop content". */
function workshopNote(ids: readonly string[], items: readonly WorkshopItem[] | undefined): string | undefined {
  if (ids.length === 0) return undefined
  const kinds = new Set(ids.map((id) => items?.find((i) => i.id === id)?.kind))
  const [only] = [...kinds]
  return kinds.size === 1 && only ? (KIND_NOTE[only] ?? 'Workshop content') : 'Workshop content'
}

export function RecentRuns({
  rows,
  items,
  now,
}: {
  rows: readonly TeamRow[]
  items: readonly WorkshopItem[] | undefined
  now: number
}) {
  const titleId = useId()
  const { recent, changes, teamOf } = useMemo(() => {
    const all = rows.flatMap((r) => r.runs)
    return {
      recent: recentRuns(all, LIMIT),
      changes: changeVsPrevious(all),
      teamOf: new Map(rows.map((r) => [r.team.id, r])),
    }
  }, [rows])

  return (
    <Card aria-labelledby={titleId} gap={8}>
      <CardHeader
        title="Recent simulations"
        titleId={titleId}
        meta={
          recent.length > 1
            ? `Last ${recent.length} runs across all teams`
            : recent.length === 1
              ? 'The only run so far'
              : undefined
        }
        className="items-baseline"
      />
      {recent.length === 0 ? (
        <p className="m-0 py-3 text-13 text-muted">No simulations yet. Simulate a team and its runs show up here.</p>
      ) : (
        <Table aria-labelledby={titleId} minWidth={760}>
          <THead>
            <Tr>
              <Th style={{ width: '22%' }}>Team</Th>
              <Th style={{ width: '15%' }}>When</Th>
              <Th align="right" style={{ width: '11%' }}>
                Iterations
              </Th>
              <Th align="right" style={{ width: '14%' }}>
                Team DPS
              </Th>
              <Th align="right" style={{ width: '18%' }}>
                Change vs previous run
              </Th>
              <Th className="pl-6" style={{ width: '20%' }}>
                Script version
              </Th>
            </Tr>
          </THead>
          <TBody>
            {recent.map((run) => {
              const row = teamOf.get(run.teamId)
              const change = changes.get(run.id) ?? null
              const isCurrent = run.scriptVersion === currentVersion(row?.script)
              const note = [
                isCurrent ? 'current' : undefined,
                workshopNote(Object.keys(run.fingerprint.workshop), items),
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <Tr key={run.id}>
                  <Th scope="row">
                    <Link
                      to="/teams/$teamId/results/$runId"
                      params={{ teamId: run.teamId, runId: run.id }}
                      className="text-text hover:underline"
                    >
                      {row?.team.name ?? 'Deleted team'}
                    </Link>
                  </Th>
                  <Td nowrap>{formatWhen(run.createdAt, now)}</Td>
                  <Td align="right">{fmtInt(run.iterations || run.summary.iterations)}</Td>
                  <Td align="right" strong>
                    {fmtInt(run.summary.teamDps.mean)}
                  </Td>
                  {change === null ? (
                    <Td align="right" muted>
                      First run
                    </Td>
                  ) : (
                    <Td
                      align="right"
                      className={
                        change > 0.0005
                          ? 'font-semibold text-jade'
                          : change < -0.0005
                            ? 'font-semibold text-danger'
                            : 'text-muted'
                      }
                    >
                      {fmtChange(change)}
                    </Td>
                  )}
                  <Td className="pl-6">
                    <Badge mono size="sm">
                      v{run.scriptVersion}
                    </Badge>
                    {note && <CellNote>{note}</CellNote>}
                  </Td>
                </Tr>
              )
            })}
          </TBody>
        </Table>
      )}
    </Card>
  )
}
