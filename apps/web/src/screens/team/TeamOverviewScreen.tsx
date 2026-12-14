// Team › Overview (EN-Team): member cards, simulation summary and the rotation timeline.
// The frame (TeamLayout) renders the header, the not-found state and simulation errors.
import { Button, IconEdit } from '@osim/ui'
import { useParams } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { updateTeam, useAllWorkshopItems, useLatestRun, useTeam } from '../../data'
import { useSimulateTeam, useTeamStaleness } from '../../sim'
import { useDatabaseLabel } from '../teams/hooks'
import { MemberPickerDialog } from '../teams/MemberPickerDialog'
import { memberInfo, runShareSegments } from '../teams/members'
import { AddMemberCard, MemberCard } from './overview/MemberCard'
import { memberResults, topMember } from './overview/memberDetails'
import { RotationCard } from './overview/RotationCard'
import { SimulationSummary } from './overview/SimulationSummary'
import { withMemberOverride } from './overview/setOverride'
import { withMemberWeaponOverride } from './overview/weaponOverride'
import { TeamManageActions } from './overview/TeamManageActions'
import { useWorkshopMemberStats } from './overview/useWorkshopStats'
import { TeamHeaderActions } from './TeamLayout'

const MAX_MEMBERS = 4

export function TeamOverviewScreen() {
  const { teamId } = useParams({ from: '/teams/$teamId' })
  const team = useTeam(teamId)
  const run = useLatestRun(teamId)
  const sim = useSimulateTeam(teamId)
  const staleness = useTeamStaleness(teamId)
  const items = useAllWorkshopItems()
  const databaseLabel = useDatabaseLabel()
  const [editOpen, setEditOpen] = useState(false)

  const members = useMemo(() => (team ? team.members.map((m) => memberInfo(m, items)) : []), [team, items])
  const results = useMemo(() => memberResults(team?.members ?? [], run?.summary.characters), [team, run])
  const top = topMember(results)
  const segments = useMemo(() => runShareSegments(run, members, items), [run, members, items])
  // Workshop characters: where their stats come from + their stats at the start of the latest run
  const workshopStats = useWorkshopMemberStats({ team, members, items, run, staleness })

  // TeamLayout shows the loading / not-found states.
  if (!team) return null

  return (
    <>
      <TeamHeaderActions>
        <TeamManageActions team={team} />
        <Button size="lg" icon={<IconEdit size={14} />} onClick={() => setEditOpen(true)}>
          Edit members
        </Button>
      </TeamHeaderActions>

      <section aria-label="Team members" className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3.5">
        {members.map((info) => (
          <MemberCard
            key={info.member}
            teamId={team.id}
            info={info}
            team={team.members}
            setOverrides={team.setOverrides}
            items={items ?? []}
            onSetOverride={async (ov) => {
              await updateTeam(team.id, (t) => ({ setOverrides: withMemberOverride(t, info.member, ov) }))
            }}
            weaponOverrides={team.weaponOverrides}
            onWeaponOverride={async (ov) => {
              await updateTeam(team.id, (t) => ({ weaponOverrides: withMemberWeaponOverride(t, info.member, ov) }))
            }}
            result={results.get(info.member)}
            statSource={workshopStats.get(info.member)?.source}
            runStats={workshopStats.get(info.member)?.run}
            top={results.size > 1 && info.member === top}
            databaseLabel={databaseLabel}
          />
        ))}
        {members.length < MAX_MEMBERS && (
          <AddMemberCard free={MAX_MEMBERS - members.length} onClick={() => setEditOpen(true)} />
        )}
      </section>

      <div className="flex flex-wrap items-stretch gap-3.5">
        <SimulationSummary
          teamId={teamId}
          run={run}
          sim={sim}
          staleness={staleness}
          segments={segments}
          canSimulate={team.members.length > 0}
        />
        <RotationCard teamId={teamId} run={run} members={members} items={items} />
      </div>

      <MemberPickerDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        mode="edit"
        initialMembers={team.members}
        databaseLabel={databaseLabel}
        onConfirm={async ({ members: next }) => {
          const same = next.length === team.members.length && next.every((m, i) => m === team.members[i])
          if (!same) await updateTeam(team.id, { members: next })
          setEditOpen(false)
        }}
      />
    </>
  )
}
