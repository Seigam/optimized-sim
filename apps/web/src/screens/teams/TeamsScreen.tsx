// Teams (EN-Teams): every team with its latest result, comparison selection, recent runs,
// and the "New team" flow (character picker → starter rotation → team page).
import {
  Button,
  EmptyState,
  IconCheck,
  IconPlus,
  IconUpload,
  Page,
  PageHeader,
  SearchInput,
  Select,
  Spinner,
  Tooltip,
} from '@osim/ui'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { createTeam, useAllWorkshopItems, useCharacters } from '../../data'
import { defaultRotationFor } from '../../sim'
import { useDatabaseLabel, useNow } from './hooks'
import { MemberPickerDialog, type MemberPickerResult } from './MemberPickerDialog'
import { memberInfo, useTeamRows } from './members'
import { RecentRuns } from './RecentRuns'
import { TeamCard } from './TeamCard'
import { isTeamSort, matchesTeam, plural, sortTeams, TEAM_SORTS, type TeamSort, toggleSelection } from './teamsModel'

export function TeamsScreen() {
  const rows = useTeamRows()
  const items = useAllWorkshopItems()
  const characters = useCharacters()
  const dbLabel = useDatabaseLabel()
  const now = useNow()
  const navigate = useNavigate()

  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<TeamSort>('simulated')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)

  const shown = useMemo(() => {
    if (!rows) return []
    const filtered = rows.filter((r) =>
      matchesTeam(
        search,
        r.team.name,
        r.team.members.flatMap((m) => {
          const info = memberInfo(m, items)
          return [info.name, info.short]
        }),
      ),
    )
    const sortable = filtered.map((r) => ({
      row: r,
      name: r.team.name,
      updatedAt: r.team.updatedAt,
      lastRunAt: r.runs[0]?.createdAt,
      dps: r.runs[0]?.summary.teamDps.mean,
    }))
    return sortTeams(sortable, sort).map((s) => s.row)
  }, [rows, items, search, sort])

  // Selection only counts teams that still exist.
  const selected = (rows ?? []).filter((r) => selectedIds.includes(r.team.id))
  const selectedOrdered = selectedIds.map((id) => selected.find((r) => r.team.id === id)).filter((r) => r !== undefined)

  const createFromPicker = async ({ name, members }: MemberPickerResult) => {
    const { team } = await createTeam({ name, members, rotation: defaultRotationFor(members, items) })
    setPickerOpen(false)
    void navigate({ to: '/teams/$teamId', params: { teamId: team.id } })
  }

  const count = rows?.length ?? 0
  const noInventory = characters.length === 0

  return (
    <Page>
      <PageHeader
        eyebrow={`${plural(count, 'team')} · ${dbLabel}`}
        title="Teams"
        actions={
          count > 0 ? (
            <>
              <SearchInput
                className="w-[300px] max-w-full min-w-[200px]"
                placeholder="Search teams or characters"
                aria-label="Search teams or characters"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Select
                variant="ghost"
                size="lg"
                prefix="Sort:"
                aria-label="Sort teams"
                value={sort}
                onValueChange={(v) => isTeamSort(v) && setSort(v)}
                options={TEAM_SORTS.map((s) => ({ value: s.value, label: s.label }))}
              />
              <Button variant="primary" size="lg" icon={<IconPlus size={14} />} onClick={() => setPickerOpen(true)}>
                New team
              </Button>
            </>
          ) : undefined
        }
      />

      {rows === undefined ? (
        <div className="flex justify-center py-16">
          <Spinner size={24} label="Loading teams" />
        </div>
      ) : count === 0 ? (
        noInventory ? (
          <EmptyState
            tone="dashed"
            className="min-h-[320px]"
            icon={<IconUpload size={20} />}
            title="Import your account"
            description="Teams are built from your characters. Import a GOOD file (Genshin Optimizer or a scanner export) to get started."
            action={
              <Button variant="primary" size="lg" asChild>
                <Link to="/import">Import your account</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            tone="dashed"
            className="min-h-[320px]"
            icon={<IconPlus size={20} />}
            title="No teams yet"
            description={`Pick up to four characters from ${dbLabel}. The team starts with a simple rotation you can simulate right away.`}
            action={
              <Button variant="primary" size="lg" icon={<IconPlus size={14} />} onClick={() => setPickerOpen(true)}>
                New team
              </Button>
            }
          />
        )
      ) : (
        <>
          <section aria-label="Teams" className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-3.5">
            {shown.map((row) => (
              <TeamCard
                key={row.team.id}
                row={row}
                items={items}
                now={now}
                selected={selectedIds.includes(row.team.id)}
                onToggleSelected={() => setSelectedIds((cur) => toggleSelection(cur, row.team.id))}
              />
            ))}
            {shown.length === 0 && (
              <div className="flex min-h-[220px] items-center justify-center rounded-card bg-card p-4 text-center text-13 text-muted">
                No team or character matches “{search.trim()}”.
              </div>
            )}
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 rounded-card border-[1.5px] border-dashed border-line-strong bg-transparent p-4 text-center text-13 text-muted transition-colors hover:border-faint hover:text-text-2"
            >
              <span
                aria-hidden="true"
                className="flex size-11 items-center justify-center rounded-tile bg-card text-jade"
              >
                <IconPlus size={18} />
              </span>
              <span className="text-15 font-extrabold text-text">New team</span>
              <span className="max-w-[190px] leading-[1.5]">
                {noInventory
                  ? 'Import your account first, then pick up to four characters'
                  : `Pick up to four characters from ${dbLabel}`}
              </span>
            </button>
          </section>

          {selectedOrdered.length > 0 && (
            <CompareBar names={selectedOrdered.map((r) => r.team.name)} onClear={() => setSelectedIds([])} />
          )}

          <RecentRuns rows={rows} items={items} now={now} />
        </>
      )}

      <MemberPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        mode="create"
        databaseLabel={dbLabel}
        onConfirm={createFromPicker}
      />
    </Page>
  )
}

function CompareBar({ names, onClear }: { names: string[]; onClear: () => void }) {
  const ready = names.length >= 2
  return (
    <section
      aria-label="Compare teams"
      className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-tile bg-jade-tint py-2.5 pr-2.5 pl-4"
    >
      <span className="inline-flex items-center gap-2 font-extrabold">
        <span
          aria-hidden="true"
          className="flex size-[18px] items-center justify-center rounded-[5px] bg-jade text-on-jade"
        >
          <IconCheck size={12} strokeWidth={4} />
        </span>
        {names.length} selected
      </span>
      <span className="text-13 text-jade-soft">
        {names.join(' · ')} — {ready ? 'both run with the same seed and enemy' : 'select one more team to compare'}
      </span>
      <span className="ml-auto flex flex-wrap gap-2">
        <Button variant="tint-outline" onClick={onClear}>
          Clear
        </Button>
        <Tooltip content={ready ? 'The side-by-side comparison is not built yet' : 'Select two teams to compare'}>
          <Button variant="primary" aria-disabled="true" onClick={(e) => e.preventDefault()}>
            Compare side by side
          </Button>
        </Tooltip>
      </span>
    </section>
  )
}
