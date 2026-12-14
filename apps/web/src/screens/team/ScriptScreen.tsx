// Team › Script (EN-Script): the gcsl editor with the generated setup locked around the rotation, live
// validation, issues (syntax + last run), side panel (add action, snippets, experiment content, last run),
// version history and the iterations / swap delay / starting energy options. Simulate saves the script, then runs
// the team.
import type { ScriptOptions, ScriptVersion, WorkshopItem } from '@osim/core'
import {
  composeDoc,
  type EditorCharacter,
  type EditorIssue,
  GcslEditor,
  type GcslEditorHandle,
  type LockedConfig,
} from '@osim/gcsl-editor'
import { characterElement, characterWeaponType } from '@osim/inventory'
import { diagnoseRotation, relocateDiagnostics } from '@osim/results'
import { engineHasOsim } from '@osim/sim-runtime'
import { Button, Card, EmptyState, IconPlay, Notice, Spinner, StatusDot } from '@osim/ui'
import { Link, useParams } from '@tanstack/react-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import {
  saveScriptVersion,
  updateTeam,
  useAllWorkshopItems,
  useLatestRun,
  useRunResult,
  useRuns,
  useTeam,
  useTeamScript,
} from '../../data'
import { useSimulateTeam } from '../../sim'
import { characterAliases, isCustomMember, memberGcsimKeys, memberName, resultContextFor } from './results/members'
import { explicitOptions, useScriptDraft } from './script/draft'
import { experimentPatch, experimentRows } from './script/experiment'
import { HistoryDialog } from './script/HistoryDialog'
import { IssuesPanel, type PanelIssue } from './script/IssuesPanel'
import { OptionsMenu } from './script/OptionsMenu'
import {
  AddActionCard,
  ExperimentCard,
  LastRunCard,
  type PanelCharacter,
  SimulatedNotice,
  SnippetsCard,
} from './script/SidePanel'
import { decorativeIssues, scriptOverrideNote, startEnergyScriptMembers } from './script/scriptSetup'
import { type Snippet, teamSnippets } from './script/snippets'
import { useSetupRotation, useTeamConfig } from './script/useTeamConfig'
import { useValidation } from './script/useValidation'
import { SimRunningPill, TeamHeaderActions } from './TeamLayout'

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'script'
  )
}

export function ScriptScreen() {
  const { teamId } = useParams({ from: '/teams/$teamId' })
  const team = useTeam(teamId)
  const script = useTeamScript(teamId)
  const workshop = useAllWorkshopItems()
  const latest = useLatestRun(teamId)
  const runs = useRuns(teamId, { origin: ['manual', 'compare'], limit: 50 })
  const latestResult = useRunResult(latest && !latest.resultDeleted ? latest.resultRef : undefined)
  const sim = useSimulateTeam(teamId)
  const { draft, current, dirty, update, reset } = useScriptDraft(teamId, script)
  const editorRef = useRef<GcslEditorHandle>(null)
  const [cursorChar, setCursorChar] = useState<EditorCharacter | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyItem, setBusyItem] = useState<string | null>(null)
  const [lastSimulated, setLastSimulated] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const hasOsim = engineHasOsim()

  // Generated config around the rotation (regenerated when equipment, Workshop, options or the script's own setup
  // statements change, not per keystroke). A pasted gcsim config's `char` / `target` / `energy` / `options` win.
  const rotation = draft?.rotation ?? ''
  const setupRotation = useSetupRotation(rotation)
  const teamConfig = useTeamConfig(
    team,
    current ? { n: current.n, rotation: setupRotation } : undefined,
    draft?.options,
  )
  const generated = teamConfig.config
  const locked: LockedConfig | null = useMemo(
    () => (generated ? { text: generated.text, regions: generated.regions, lineSources: generated.lineSources } : null),
    [generated],
  )
  const composed = useMemo(() => (locked ? composeDoc(locked, rotation) : null), [locked, rotation])
  const fullConfig = composed?.doc ?? null
  const validation = useValidation(fullConfig, generated?.customContent ?? null)

  // Team characters for highlighting, completion and "Add action".
  const gcsimKeys = useMemo(
    () => (team ? { ...memberGcsimKeys(team, workshop), ...(generated?.gcsimKeys ?? {}) } : {}),
    [team, generated, workshop],
  )
  const characters: EditorCharacter[] = useMemo(() => {
    if (!team) return []
    return team.members.flatMap((m) => {
      const key = gcsimKeys[m]
      if (!key) return []
      const custom = isCustomMember(m) ? workshop?.find((w) => w.id === m.slice('custom:'.length)) : undefined
      const element =
        custom?.kind === 'character' ? custom.base.element : isCustomMember(m) ? undefined : characterElement(m)
      const aliases = characterAliases(key)
      return [
        {
          key,
          name: memberName(m, workshop),
          ...(element ? { element } : {}),
          ...(aliases.length > 0 ? { aliases } : {}),
        },
      ]
    })
  }, [team, gcsimKeys, workshop])

  const panelCharacter: PanelCharacter | null = useMemo(() => {
    if (!cursorChar || !team) return null
    const member = team.members.find((m) => gcsimKeys[m] === cursorChar.key)
    const bow = member && !isCustomMember(member) ? characterWeaponType(member) === 'bow' : false
    return { key: cursorChar.key, name: cursorChar.name, bow }
  }, [cursorChar, team, gcsimKeys])

  // Last run → warnings on the rotation lines that scripted the waiting actions.
  const ctx = useMemo(() => resultContextFor(team, workshop), [team, workshop])
  const runDiagnostics = useMemo(() => {
    if (!latest || !latestResult) return []
    const diags = diagnoseRotation(latestResult, latest.config, { ctx })
    return relocateDiagnostics(diags, fullConfig ?? rotation)
  }, [latest, latestResult, ctx, fullConfig, rotation])

  const issues: PanelIssue[] = useMemo(() => {
    const out: PanelIssue[] = []
    const setRotation = (next: string) => update({ rotation: next })
    if (teamConfig.error)
      out.push({ line: 0, message: `The setup could not be generated: ${teamConfig.error}`, severity: 'error' })
    for (const u of generated?.unsupported ?? []) out.push({ line: 0, message: u.reason, severity: 'error' })
    // what the script's own setup statements replace (a pasted gcsim config)
    const note = team
      ? scriptOverrideNote(generated?.scriptSetup, team, rotation, (m) => memberName(m, workshop), workshop)
      : null
    if (note)
      out.push({
        line: 0,
        message: note.message,
        severity: 'info',
        actions: note.actions.map((a) => ({ label: a.label, run: () => setRotation(a.rotation()) })),
      })
    if (validation.status === 'invalid') {
      for (const i of validation.issues)
        out.push({
          line: i.line,
          ...(i.column ? { column: i.column } : {}),
          message: i.message,
          severity: 'error',
          source: 'gcsim',
        })
      // `---- x ----` lines are minus signs to gcsim: say which line it is and offer to comment them out
      const first = composed?.firstRotationLine ?? 1
      for (const d of decorativeIssues(
        rotation,
        validation.issues.map((i) => i.line),
        first,
      ))
        out.push({
          line: d.line,
          message: d.message,
          severity: 'warning',
          source: 'gcsim',
          ...(d.action
            ? { actions: [{ label: d.action.label, run: () => setRotation(d.action?.rotation() ?? rotation) }] }
            : {}),
        })
    }
    for (const d of runDiagnostics) {
      out.push({
        line: d.line,
        column: d.column,
        message: d.message,
        severity: d.severity,
        source: 'last run',
        origin: 'last simulation',
      })
    }
    const rank = { error: 0, warning: 1, info: 2 } as const
    return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.line - b.line)
  }, [teamConfig.error, generated, validation, runDiagnostics, team, rotation, workshop, composed, update])

  const editorIssues: EditorIssue[] = useMemo(
    // notes (info) stay in the panel; the editor marks warnings and errors
    () => issues.filter((i) => i.line > 0 && i.severity !== 'info').map(({ origin: _o, actions: _a, ...i }) => i),
    [issues],
  )

  const energyWaits = useMemo(
    () => new Set(runDiagnostics.filter((d) => d.note.reason === 'insufficient_energy').map((d) => d.charIndex)),
    [runDiagnostics],
  )
  const actionDetail = useCallback(
    (c: EditorCharacter, action: string) => {
      const i = characters.findIndex((x) => x.key === c.key)
      if (action === 'burst' && energyWaits.has(i))
        return { detail: 'waited for energy in the last run', tone: 'warn' as const }
      return undefined
    },
    [characters, energyWaits],
  )

  const snippets = useMemo(
    () => teamSnippets(characters, cursorChar ? (characters.find((c) => c.key === cursorChar.key) ?? null) : null),
    [characters, cursorChar],
  )
  const rows = useMemo(() => (team && workshop ? experimentRows(team, workshop) : []), [team, workshop])

  // "Starting energy: Empty" reaches generated `char` lines only: name the members whose line is the script's own
  const startEmpty = draft?.options.startEnergy === 'empty'
  const startEnergyNotApplied = useMemo(
    () =>
      team && startEmpty
        ? startEnergyScriptMembers(team, rotation, workshop).map((m) => memberName(m, workshop))
        : [],
    [team, startEmpty, rotation, workshop],
  )

  const save = useCallback(async (): Promise<boolean> => {
    if (!script || !draft) return false
    setSaving(true)
    setActionError(null)
    try {
      await saveScriptVersion(script.id, { rotation: draft.rotation, options: explicitOptions(draft.options) })
      reset()
      return true
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setSaving(false)
    }
  }, [script, draft, reset])

  const simulate = async () => {
    setLastSimulated(null)
    if (dirty && !(await save())) return
    const id = await sim.simulate()
    if (id) setLastSimulated(id)
  }

  const restore = (v: ScriptVersion) => update({ rotation: v.rotation, options: explicitOptions(v.options) })
  const applySnippet = (s: Snippet) => {
    if (s.mode === 'replace') update({ rotation: s.text })
    else editorRef.current?.insertAtCursor(s.text)
  }
  const toggleExperiment = async (item: WorkshopItem, on: boolean) => {
    if (!team) return
    setBusyItem(item.id)
    setActionError(null)
    try {
      await updateTeam(team.id, (t) => experimentPatch(t, item, on))
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyItem(null)
    }
  }

  const options: ScriptOptions | undefined = draft?.options
  const header = (
    <TeamHeaderActions>
      {options && (
        <OptionsMenu
          options={options}
          effective={generated?.effectiveOptions}
          scriptChars={startEnergyNotApplied}
          onChange={(patch) => update({ options: { ...options, ...patch } })}
        />
      )}
      {sim.running ? (
        <SimRunningPill sim={sim} />
      ) : (
        <Button
          size="lg"
          variant="primary"
          className="px-5"
          disabled={!team || !script || saving}
          onClick={() => void simulate()}
        >
          Simulate
        </Button>
      )}
    </TeamHeaderActions>
  )

  if (team === undefined || script === undefined) {
    return (
      <>
        {header}
        <div className="flex min-h-[240px] items-center justify-center">
          <Spinner size={24} label="Loading the script" />
        </div>
      </>
    )
  }
  if (team === null || script === null || !draft) {
    return (
      <>
        {header}
        <Card padding="lg">
          <EmptyState
            icon={<IconPlay size={20} />}
            title="This team has no script"
            description="The team may have been deleted."
            action={
              <Button asChild>
                <Link to="/teams">Back to teams</Link>
              </Button>
            }
          />
        </Card>
      </>
    )
  }

  const status = (() => {
    if (teamConfig.loading) return <StatusDot status="idle" label="Preparing the setup…" />
    if (teamConfig.error || (generated?.unsupported.length ?? 0) > 0)
      return <StatusDot status="error" label="Setup has problems" />
    switch (validation.status) {
      case 'valid':
        return <StatusDot status="ok" label="Syntax valid" />
      case 'invalid':
        return (
          <StatusDot
            status="error"
            label={`${validation.issues.length} ${validation.issues.length === 1 ? 'error' : 'errors'}`}
          />
        )
      case 'unavailable':
        return (
          <span title={validation.message}>
            <StatusDot status="idle" label="Not checked · engine unavailable" />
          </span>
        )
      default:
        return <StatusDot status="idle" label="Checking…" />
    }
  })()

  const latestPrev = runs?.find((r) => r.id !== latest?.id)
  const lastRunForNotice = lastSimulated ? runs?.find((r) => r.id === lastSimulated) : undefined

  return (
    <>
      {header}
      <div className="flex flex-wrap items-start gap-3.5">
        <section
          aria-label="Script editor"
          className="flex min-w-0 flex-[999_1_640px] flex-col overflow-hidden rounded-card bg-card"
        >
          <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-3.5 py-2.5">
            <span className="font-mono text-13">{slug(team.name)}.gcsl</span>
            {status}
            {dirty && <span className="text-12 font-semibold text-warn">Unsaved changes</span>}
            <span className="ml-auto flex flex-wrap gap-1.5">
              {dirty && (
                <>
                  <Button size="sm" variant="ghost" className="h-[34px]" onClick={reset} disabled={saving}>
                    Discard
                  </Button>
                  <Button size="sm" variant="soft" className="h-[34px]" onClick={() => void save()} disabled={saving}>
                    {saving ? 'Saving…' : `Save as v${(current?.n ?? 0) + 1}`}
                  </Button>
                </>
              )}
              <Button size="sm" className="h-[34px] text-text-2" onClick={() => editorRef.current?.format()}>
                Format
              </Button>
              <HistoryDialog script={script} runs={runs} draftBase={draft.baseN} onRestore={restore} />
            </span>
          </div>
          {actionError ? (
            <Notice tone="error" urgent className="rounded-none">
              {actionError}
            </Notice>
          ) : lastSimulated ? (
            <div className="flex items-center gap-2 border-b border-line bg-jade-tint/60 px-3.5 py-1.5 text-13">
              <StatusDot status="ok" label={null} />
              <SimulatedNotice teamId={team.id} runId={lastSimulated} dps={lastRunForNotice?.summary.teamDps.mean} />
            </div>
          ) : null}
          <GcslEditor
            ref={editorRef}
            locked={locked}
            rotation={rotation}
            onRotationChange={(r) => update({ rotation: r })}
            issues={editorIssues}
            characters={characters}
            actionDetail={actionDetail}
            onCursorContext={(c) => setCursorChar(c.inRotation ? c.character : null)}
            aria-label={`${team.name} script`}
            minHeight={620}
          />
          <IssuesPanel issues={issues} onReveal={(line) => editorRef.current?.revealLine(line)} />
        </section>
        <aside aria-label="Script tools" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5">
          <AddActionCard
            character={panelCharacter}
            onAdd={(a) => panelCharacter && editorRef.current?.insertAction(panelCharacter.key, a)}
          />
          <SnippetsCard snippets={snippets} onUse={applySnippet} />
          <ExperimentCard
            rows={rows}
            engineHasOsim={hasOsim}
            onToggle={(item, on) => void toggleExperiment(item, on)}
            busyId={busyItem}
          />
          <LastRunCard teamId={team.id} latest={latest} previous={latestPrev} />
        </aside>
      </div>
    </>
  )
}
