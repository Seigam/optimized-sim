// EN-Optimize: optimize one team member's artifacts by formula (GO's Pando solver)
// or by simulation (prefiltered by formula, verified with successive halving).
// Settings on the left, progress / results / the selected build on the right.
// A member whose artifacts the script writes as one `<key> add stats …;` statement (a pasted gcsim config, a
// Workshop character such as Pingmo) — or a Workshop character whose Workshop item has Typical / Custom stats and no
// statement in the script — can have its substat rolls optimized instead ("Substat rolls · <name>",
// RollOptimizer.tsx), in place of the artifact columns.
import { type CharacterKey, isCharacterKey } from '@genshin-optimizer/gi/consts'
import { buildTeamConfig, memberGcsimKeys, memberLabel, scriptSetupOf, teamFingerprint } from '@osim/config-gen'
import type {
  CustomBuff,
  CustomCharacter,
  MemberKey,
  OptimizeCandidate,
  OptimizeJob,
  OptimizeJobEnergy,
  TargetFormula,
} from '@osim/core'
import { characterElement, characterName } from '@osim/inventory'
import {
  buildKey,
  buildPool,
  candidateBuildInput,
  countCombinations,
  DEFAULT_ENERGY_PERCENTILE,
  type EnergyPercentile,
  effectiveEquipment,
  energyPercentilePhrase,
  equipCandidate,
  halvingSchedule,
  isEnergyPercentile,
  loadoutsWithBuild,
  memberEnergy,
  type OptimizeContext,
  realMembers,
  roundUpTenth,
  scheduleIterations,
  scriptBuildBlock,
  setOverrideBlock,
  teamFormulaOptions,
  weaponOverrideBlock,
} from '@osim/optimizer'
import { engineHasOsim, engineOsimVersion, getEngine } from '@osim/sim-runtime'
import { Button, EmptyState, Notice, RadioCard, RadioGroup, Select, type SelectOption, Spinner } from '@osim/ui'
import { setOverrideLabel, weaponOverrideLabel } from '@osim/workshop'
import { useNavigate, useParams } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import {
  saveBuild,
  updateOptimizeJob,
  updateTeam,
  useAllWorkshopItems,
  useBuilds,
  useEnergyNeeds,
  useFormulaTargets,
  useInventory,
  useInventoryVersion,
  useOptimizeJobs,
  useSettings,
  useTeam,
  useTeamScript,
  useTeams,
} from '../../data'
import { useEngineInfo } from '../../sim'
import { useTeamScripts } from '../workshop/statsData'
import { teamsWithMember } from '../workshop/statsModel'
import { customItemOf, memberStatSource } from './memberStats'
import { BuildBreakdown } from './optimize/BuildBreakdown'
import { simulateSideBySide } from './optimize/compare'
import { nf0, shortCharName, slotLabel } from './optimize/display'
import { EnergyCard, type EnergyMemberInfo } from './optimize/EnergyCard'
import { energyEngineProblem, energyStaleness, useEnergyRun } from './optimize/energyRun'
import { defaultForm, formFromJob, inventorySets, jobInput, type OptimizeForm } from './optimize/form'
import { cancelOptimizeJob, isJobRunningHere, startOptimizeJob, useLiveJob } from './optimize/jobRunner'
import { ResultsPanel } from './optimize/ResultsPanel'
import { RollOptimizer } from './optimize/RollOptimizer'
import {
  isRollSource,
  memberRollSource,
  type RollForm,
  type RollLine,
  type WorkshopStatsTeams,
  workshopStatsTeams,
} from './optimize/rollModel'
import { SettingsPanel } from './optimize/SettingsPanel'
import { TeamHeaderActions, useTeamTitle } from './TeamLayout'

function joinAnd(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
}

const GROUP_LABEL: Record<string, string> = {
  auto: 'Normal Attack',
  skill: 'Skill',
  burst: 'Burst',
  passive: 'Passive',
  constellation: 'Constellation',
  weapon: 'Weapon',
  artifact: 'Artifact',
  stat: 'Stat',
  other: 'Other',
}

export function OptimizeScreen() {
  const { teamId } = useParams({ from: '/teams/$teamId' })
  const team = useTeam(teamId)
  const script = useTeamScript(teamId)
  const builds = useBuilds()
  const workshop = useAllWorkshopItems()
  const settings = useSettings()
  const jobs = useOptimizeJobs(teamId)
  const inv = useInventory()
  const invVersion = useInventoryVersion()
  const navigate = useNavigate()

  const members = useMemo(
    () => (team ? realMembers(team).filter((m) => inv.character(m)) : []),
    [team, inv, invVersion],
  )
  const [picked, setPicked] = useState<CharacterKey | undefined>(undefined)
  const lastJobChar = jobs?.[0]?.targetCharacter
  const charKey: CharacterKey | undefined =
    picked && members.includes(picked)
      ? picked
      : lastJobChar && members.includes(lastJobChar)
        ? lastJobChar
        : members[0]
  const charName = charKey ? characterName(charKey, inv.gender) : ''
  const shortName = charKey ? shortCharName(charKey, inv.gender) : ''
  // "Substat rolls · <name>" in place of the artifact columns (a member whose stats statement the script writes);
  // picking an artifact character (header picker, "Optimize <name>") switches back. Each member keeps its roll form.
  const [rollMember, setRollMember] = useState<MemberKey | undefined>(undefined)
  const [rollForms, setRollForms] = useState<Partial<Record<MemberKey, RollForm>>>({})
  const openArtifacts = (k: CharacterKey) => {
    setPicked(k)
    setRollMember(undefined)
  }

  const ready = !!team && builds !== undefined && workshop !== undefined && jobs !== undefined
  const formulaOpts = useMemo(
    () =>
      ready && team && charKey
        ? teamFormulaOptions({ inventory: inv, team, charKey, builds, workshop, includeWorkshop: false })
        : undefined,
    [ready, team, charKey, builds, workshop, inv, invVersion],
  )
  const targets = useFormulaTargets(charKey, formulaOpts)

  // latest job of this character (live copy while it runs in this tab)
  const stored = useMemo(() => jobs?.find((j) => j.targetCharacter === charKey), [jobs, charKey])
  const live = useLiveJob(stored?.id)
  const job: OptimizeJob | undefined = live?.job ?? stored
  const running = !!live?.running

  // a job that says "running" but is not running in this tab was interrupted (reload / closed tab)
  useEffect(() => {
    if (stored?.status === 'running' && !isJobRunningHere(stored.id))
      void updateOptimizeJob(stored.id, { status: 'cancelled', progress: { ...stored.progress, phase: 'Interrupted' } })
  }, [stored])

  // form: per character; restored from the character's last job
  const [forms, setForms] = useState<Partial<Record<CharacterKey, OptimizeForm>>>({})
  const fallback = useMemo(
    () =>
      ready && team && charKey && targets ? defaultForm({ inv, team, charKey, builds, targets, settings }) : undefined,
    // biome-ignore lint/correctness/useExhaustiveDependencies: defaults are computed once per character/team
    [ready, team?.id, charKey, targets === undefined],
  )
  const form: OptimizeForm | undefined = charKey
    ? (forms[charKey] ?? (fallback && stored ? formFromJob(stored, fallback) : fallback))
    : undefined
  const update = (patch: Partial<OptimizeForm>) => {
    if (!charKey || !form) return
    setForms((f) => ({ ...f, [charKey]: { ...form, ...patch } }))
  }

  const [selectedKey, setSelectedKey] = useState<string | undefined>(undefined)
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | undefined>(undefined)
  const [startError, setStartError] = useState<string | undefined>(undefined)
  useEffect(() => {
    setSelectedKey(undefined)
    setMessage(undefined)
    setShowAll(false)
  }, [job?.id])

  // Workshop: the team's buffs (for "experiment content"), target formulas for this character
  const teamBuffs = useMemo(
    () =>
      team && workshop
        ? workshop.filter(
            (w): w is CustomBuff => w.kind === 'buff' && team.workshop.buffIds.includes(w.id) && w.status !== 'off',
          )
        : [],
    [team, workshop],
  )
  const wsTargets = useMemo(
    () =>
      workshop && charKey
        ? workshop.filter(
            (w): w is TargetFormula =>
              w.kind === 'target' &&
              w.status !== 'off' &&
              (w.character === charKey || w.terms.some((t) => t.source === charKey)),
          )
        : [],
    [workshop, charKey],
  )
  const targetOptions: SelectOption[] = useMemo(() => {
    const out: SelectOption[] = wsTargets.map((t) => ({
      value: `workshop:${t.id}`,
      label: `Workshop · ${t.name}`,
      textValue: t.name,
      hint: 'custom',
    }))
    for (const t of targets ?? []) {
      if (t.group === 'stat' && !['atk', 'hp', 'def', 'eleMas', 'enerRech_', 'heal_'].includes(t.name)) continue
      out.push({
        value: t.id,
        label: `${GROUP_LABEL[t.group] ?? t.group} · ${t.label}`,
        textValue: t.label,
        hint: t.kind === 'dmg' ? 'avg.' : t.kind,
      })
    }
    return out
  }, [targets, wsTargets])
  const targetLabel = useMemo(() => {
    const id = job ? (job.mode === 'target' ? job.targetId : job.prefilter?.targetId) : form?.targetId
    const o = targetOptions.find((x) => x.value === id)
    return o ? String(o.textValue ?? o.label) : 'Target'
  }, [job, form?.targetId, targetOptions])

  // a set override of this member (team page): candidates keep that set bonus, so the set filters do not apply
  const setOverride = team && charKey ? team.setOverrides?.[charKey] : undefined
  // size of the search (pool × sets), live
  const counts = useMemo(() => {
    if (!form || !charKey) return undefined
    const pool = buildPool(inv.artifacts(), {
      charKey,
      mainStats: form.mainStats,
      excludeLocked: form.excludeLocked,
      useOthersArtifacts: form.useOthersArtifacts,
    })
    return { combinations: countCombinations(pool, setOverride ? [] : form.setFilters) }
  }, [form, charKey, inv, invVersion, setOverride])
  const sets = useMemo(() => inventorySets(inv), [inv, invVersion])
  // builds the script writes itself (a pasted gcsim config): fixed in simulation, not seen by formulas
  const rotation = script?.versions.at(-1)?.rotation
  const scriptSetup = useMemo(
    () => (team && rotation !== undefined ? scriptSetupOf(team, rotation, undefined, workshop) : undefined),
    [team, rotation, workshop],
  )
  const scriptBuilt = useMemo(() => scriptSetup?.members ?? [], [scriptSetup])
  // the stats statement of each member whose build the script writes, and of each Workshop character — or, without
  // one, a Workshop character's own Workshop stats (rollModel memberRollSource)
  const rollLines = useMemo(() => {
    const out: Partial<Record<MemberKey, RollLine>> = {}
    if (!team || workshop === undefined) return out
    const keys = { ...memberGcsimKeys(team.members, inv, workshop), ...scriptSetup?.keys }
    for (const m of team.members)
      if (!isCharacterKey(m) || scriptBuilt.includes(m))
        out[m] = memberRollSource({
          rotation,
          key: keys[m],
          item: customItemOf(m, workshop),
          scriptBuilt: scriptBuilt.includes(m),
        })
    return out
  }, [team, workshop, inv, scriptSetup, scriptBuilt, rotation])

  // ---------- the ER the rotation needs (EnergyCard + the "ER from the rotation" constraint) ----------
  const energyRecord = useEnergyNeeds(teamId)
  const energyRun = useEnergyRun(teamId)
  const engineInfo = useEngineInfo()
  const [percentilePick, setPercentilePick] = useState<EnergyPercentile | undefined>(undefined)
  // the UI choice is not stored: until the user picks one, the latest job that used the rotation's ER says it
  const lastEnergyPercentile = jobs?.find((j) => j.energy)?.energy?.percentile
  const percentile: EnergyPercentile =
    percentilePick ?? (isEnergyPercentile(lastEnergyPercentile) ? lastEnergyPercentile : DEFAULT_ENERGY_PERCENTILE)
  // current formula ER of the owned inventory members (ER now), only while there is a calculation to compare with
  const hasEnergy = !!energyRecord
  const erNow = useMemo(() => {
    const out: Partial<Record<MemberKey, number>> = {}
    if (!hasEnergy || !team || builds === undefined || workshop === undefined) return out
    for (const m of members) {
      const opts = teamFormulaOptions({ inventory: inv, team, charKey: m, builds, workshop, includeWorkshop: false })
      const er = inv.formula.computeCharacterStats(m, opts)['enerRech_']
      if (er !== undefined && Number.isFinite(er)) out[m] = er
    }
    return out
  }, [hasEnergy, team, builds, workshop, members, inv, invVersion])
  const energyMembers = useMemo((): EnergyMemberInfo[] => {
    if (!team) return []
    const rolls = (m: MemberKey): EnergyMemberInfo['rolls'] => {
      const r = rollLines[m]
      if (!r) return undefined
      return isRollSource(r)
        ? { ready: true, gcsimKey: r.key, source: r.kind }
        : { ready: false, problem: r.problem, gcsimKey: r.key, fix: r.fix }
    }
    return team.members.map((m): EnergyMemberInfo => {
      if (isCharacterKey(m)) {
        const owned = members.includes(m)
        return {
          member: m,
          name: characterName(m, inv.gender),
          shortName: shortCharName(m, inv.gender),
          ...(owned ? { charKey: m } : {}),
          element: characterElement(m),
          kind: scriptBuilt.includes(m) ? 'script' : owned ? 'inventory' : 'missing',
          erNow: erNow[m],
          rolls: rolls(m),
        }
      }
      const item = workshop?.find((w): w is CustomCharacter => w.kind === 'character' && `custom:${w.id}` === m)
      return {
        member: m,
        name: memberLabel(m, workshop ?? []),
        element: item?.base.element,
        kind: 'workshop',
        rolls: rolls(m),
      }
    })
  }, [team, members, inv, scriptBuilt, erNow, workshop, rollLines])
  const energyStale = useMemo(() => {
    if (!energyRecord || !team || !script || workshop === undefined || builds === undefined) return undefined
    const v = script.versions.at(-1)
    if (!v) return undefined
    const current = teamFingerprint({
      team,
      version: v,
      inventory: inv,
      workshop,
      builds,
      // until version.json is loaded, assume the record's engine (no false "engine updated")
      engineVersion: engineInfo?.hash ?? energyRecord.fingerprint.engineVersion,
    })
    return energyStaleness(energyRecord, current, v.n, {
      member: (m: MemberKey) => memberLabel(m, workshop),
      workshop: (id) => {
        const it = workshop.find((w) => w.id === id)
        return it ? `Workshop item "${it.name}"` : undefined
      },
    })
  }, [energyRecord, team, script, workshop, builds, inv, invVersion, engineInfo])

  // the open roll panel: the picked member while it has a statement entry, or — with nobody to optimize by artifacts —
  // the first member whose statement can be optimized
  const rollReady = energyMembers.filter((i) => i.rolls?.ready)
  const rollTarget: MemberKey | undefined =
    rollMember && rollLines[rollMember] ? rollMember : ready && !members.length ? rollReady[0]?.member : undefined
  const rollInfo = rollTarget ? energyMembers.find((i) => i.member === rollTarget) : undefined
  // the open panel optimizes Workshop stats: every team with the member, by where its stats come from there
  const allTeams = useTeams()
  const rollSourceNow = rollTarget ? rollLines[rollTarget] : undefined
  const wsMember = isRollSource(rollSourceNow) && rollSourceNow.kind === 'workshop' ? rollTarget : undefined
  const wsTeams = useMemo(() => (wsMember && allTeams ? teamsWithMember(allTeams, wsMember) : []), [wsMember, allTeams])
  const wsTeamIds = useMemo(() => wsTeams.map((t) => t.id), [wsTeams])
  const wsScripts = useTeamScripts(wsTeamIds)
  const workshopTeams = useMemo((): WorkshopStatsTeams | undefined => {
    if (!wsMember || !allTeams || !wsScripts || workshop === undefined) return undefined
    return workshopStatsTeams(
      wsTeams.map((t) => {
        const s = wsScripts[t.id]
        let source: ReturnType<typeof memberStatSource> | undefined
        try {
          source =
            s === undefined
              ? undefined
              : memberStatSource({
                  team: t,
                  member: wsMember,
                  rotation: s?.versions.at(-1)?.rotation ?? '',
                  items: workshop,
                  gender: inv.gender,
                })
        } catch {
          source = undefined
        }
        return { team: t, source }
      }),
    )
  }, [wsMember, allTeams, wsScripts, wsTeams, workshop, inv])
  useTeamTitle(rollInfo ? `Optimize · ${rollInfo.name}` : charKey ? `Optimize · ${charName}` : 'Optimize')

  if (team === null) return <EmptyState title="Team not found" description="It may have been deleted." />

  const version = script?.versions.at(-1)
  // why the energy calculation cannot start (engine info not loaded yet: the run itself checks again)
  const energyBlocked = !version?.rotation.trim()
    ? 'The team has no script yet: write its rotation on the Script tab first.'
    : engineInfo
      ? energyEngineProblem(getEngine(), engineInfo.osim)
      : undefined

  // header picker: inventory characters (artifacts) and members whose substat rolls can be optimized
  const pickerOptions: SelectOption[] = members.map((m) => ({ value: m, label: characterName(m, inv.gender) }))
  for (const i of energyMembers)
    if (i.rolls?.ready || i.member === rollTarget)
      pickerOptions.push({ value: `rolls:${i.member}`, label: `${i.name} · substat rolls`, textValue: i.name })
  const header = (
    <TeamHeaderActions>
      {pickerOptions.length > 1 && (
        <Select
          aria-label="Character to optimize"
          variant="ghost"
          size="lg"
          prefix="Character"
          value={rollTarget ? `rolls:${rollTarget}` : charKey}
          onValueChange={(v) => {
            const roll = team?.members.find((m) => `rolls:${m}` === v)
            if (roll) setRollMember(roll)
            else if (isCharacterKey(v)) openArtifacts(v)
          }}
          options={pickerOptions}
        />
      )}
    </TeamHeaderActions>
  )
  const energyCard = (
    <EnergyCard
      members={energyMembers}
      record={energyRecord}
      percentile={percentile}
      onPercentileChange={setPercentilePick}
      running={energyRun.running}
      progress={energyRun.progress}
      error={energyRun.phase === 'error' ? energyRun.error : undefined}
      onCalculate={energyRun.start}
      onCancel={energyRun.cancel}
      blocked={energyBlocked}
      stale={energyStale}
      selected={rollTarget ? undefined : charKey}
      onOptimize={openArtifacts}
      gender={inv.gender}
      rotation={rotation}
      rollMember={rollTarget}
      onOptimizeRolls={setRollMember}
    />
  )
  const rollLine = rollTarget ? rollLines[rollTarget] : undefined
  const rollPanel =
    ready && team && rollTarget && rollInfo && rollLine ? (
      <RollOptimizer
        key={rollTarget}
        teamId={team.id}
        script={script}
        member={rollTarget}
        name={rollInfo.shortName ?? rollInfo.name}
        element={rollInfo.element}
        rollLine={rollLine}
        record={energyRecord}
        percentile={percentile}
        energy={{
          hasRecord: !!energyRecord,
          stale: energyStale,
          running: energyRun.running,
          blocked: energyBlocked,
          onCalculate: energyRun.start,
        }}
        form={rollForms[rollTarget]}
        onFormChange={(f) => setRollForms((x) => ({ ...x, [rollTarget]: f }))}
        workshopTeams={workshopTeams}
      />
    ) : undefined

  if (!ready || !team || !form || !charKey) {
    // nobody to optimize by artifacts, but a statement the script writes
    if (team && rollPanel)
      return (
        <>
          {header}
          {energyCard}
          {rollPanel}
        </>
      )
    if (team && !members.length)
      return (
        <EmptyState
          title="Nobody to optimize"
          description={
            Object.keys(rollLines).length
              ? 'Add a character from your inventory to this team first, or optimize a member’s substat rolls: give a Workshop character Custom or Typical stats in the Workshop, or write a member’s artifacts in the script as one “<name> add stats …;” statement.'
              : 'Add a character from your inventory to this team first. Workshop characters have no artifacts to optimize.'
          }
        />
      )
    return (
      <div className="flex justify-center py-16">
        <Spinner label="Loading" />
      </div>
    )
  }

  const sim = form.mode === 'simulation'
  const combos = counts?.combinations ?? 0
  const candidates = sim
    ? form.prefilter
      ? Math.min(form.prefilterSize, combos)
      : combos
    : Math.min(form.resultCount, combos)
  const iterTotal = sim
    ? scheduleIterations(
        candidates,
        halvingSchedule(candidates, form.itersPerCandidate, { halving: settings.optimizer.successiveHalving }),
      )
    : 0
  const summary = sim
    ? `${nf0.format(combos)} combinations → ${nf0.format(candidates)} candidates × ${nf0.format(form.itersPerCandidate)} iterations${
        settings.optimizer.successiveHalving && candidates > 10
          ? ` · successive halving ≈ ${nf0.format(iterTotal)} iterations in all`
          : ''
      }`
    : `${nf0.format(combos)} combinations → best ${nf0.format(Math.min(form.resultCount, combos))} by formula${
        combos > 200_000_000
          ? ` · a large search: narrow the ${setOverride ? 'main stats or the artifacts used' : 'sets or main stats'} for faster results`
          : ''
      }`
  const ownBuildFromScript = scriptBuilt.includes(charKey)
  const fixedMates = scriptBuilt
    .filter((m) => m !== charKey)
    .map((m) => (isCharacterKey(m) ? shortCharName(m, inv.gender) : 'a Workshop character'))
  const mates = fixedMates.length ? ` and uses the inventory builds of ${joinAnd(fixedMates)}` : ''
  const scriptNote = ownBuildFromScript
    ? sim
      ? undefined // the block message below the Optimize button says it
      : `${shortName}'s simulated build comes from the script; by target scores ${shortName}'s inventory build instead${mates}.`
    : fixedMates.length
      ? sim
        ? `${joinAnd(fixedMates)} ${fixedMates.length === 1 ? 'is' : 'are'} simulated with the build written in the script (fixed, not optimized).`
        : `By target uses the inventory builds of ${joinAnd(fixedMates)}; the simulation uses the builds written in the script.`
      : undefined
  const overrideLabel = setOverride ? setOverrideLabel(setOverride, workshop ?? []) : undefined
  const overrideProblem = setOverrideBlock(team, charKey, workshop ?? [])
  // a weapon override of this member (team page): every candidate wields that beta weapon (the weapon is not optimized)
  const weaponOverride = team.weaponOverrides?.[charKey]
  const weaponLabel = weaponOverride ? weaponOverrideLabel(weaponOverride, workshop ?? []) : undefined
  const weaponProblem = weaponOverrideBlock(team, charKey, workshop ?? [])
  let blocked: string | undefined
  if (overrideProblem) blocked = `${shortName}'s set override: ${overrideProblem}`
  else if (weaponProblem) blocked = `${shortName}'s weapon override: ${weaponProblem}`
  else if (!combos) blocked = 'No build matches these filters.'
  else if (sim && !version) blocked = 'The team has no script yet.'
  else if (sim && version && ownBuildFromScript) blocked = scriptBuildBlock(team, version.rotation, charKey)
  else if (sim && !form.prefilter && combos > 300)
    blocked = `${nf0.format(combos)} builds are too many to simulate one by one: turn on the prefilter or narrow the filters.`
  else if ((!sim || form.prefilter) && !form.targetId) blocked = 'Choose a target.'
  // the script writes this member's artifacts as one stats statement: its substat rolls can be optimized instead
  const ownRolls = rollLines[charKey]
  const blockedAction =
    sim && ownBuildFromScript && isRollSource(ownRolls) && ownRolls.kind === 'script' ? (
      <>
        Or{' '}
        <Button variant="link" size="xs" className="h-auto! px-0!" onClick={() => setRollMember(charKey)}>
          optimize {shortName}’s substat rolls
        </Button>{' '}
        in the script’s stats statement.
      </>
    ) : undefined

  // the optimized character's requirement (the constraint uses the formula base matching "Include experiment content")
  const ownEnergy = energyRecord
    ? memberEnergy({ record: energyRecord, member: charKey, percentile, includeWorkshop: form.includeWorkshop })
    : undefined
  const rotationEr: OptimizeJobEnergy | undefined =
    energyRecord && typeof ownEnergy?.required === 'number'
      ? {
          min: roundUpTenth(ownEnergy.required),
          percentile,
          computedAt: energyRecord.createdAt,
          scriptVersion: energyRecord.scriptVersion,
        }
      : undefined
  let rotationErNote: string | undefined
  if (ownEnergy && !rotationEr)
    rotationErNote = !ownEnergy.samples
      ? `ER from the rotation: ${shortName} is not in the last energy calculation; recalculate it above.`
      : ownEnergy.noBursts
        ? `ER from the rotation: no burst of ${shortName} in the energy run — does the rotation wait for energy?`
        : `ER from the rotation: ${shortName}'s burst is not reachable by ER at ${energyPercentilePhrase(percentile)}.`
  else if (rotationEr && energyStale)
    rotationErNote = `The rotation's ER is out of date (${energyStale}); recalculate it above.`

  const onRun = async () => {
    setStartError(undefined)
    const ctx: OptimizeContext = { inventory: inv, team, builds, workshop }
    if (sim) {
      try {
        const engine = getEngine()
        ctx.sim = {
          engine,
          version: version!,
          engineHasOsim: engineHasOsim(),
          buildTeamConfig: (a) => buildTeamConfig({ ...a, engineOsim: engineOsimVersion() }),
          concurrency: Math.max(1, settings.engine.workers),
        }
      } catch (e) {
        setStartError(`The simulation engine is not available: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
    }
    await startOptimizeJob(jobInput(form, team.id, charKey, settings, rotationEr), ctx)
  }

  const results = job?.results ?? []
  const selIndex = Math.max(
    0,
    results.findIndex((c) => buildKey(c.artifactIds) === selectedKey),
  )
  const selected: OptimizeCandidate | undefined = results[selIndex]

  const onEquip = () => {
    if (!selected) return
    const r = equipCandidate(inv, charKey, selected)
    if (!r.ok) {
      setMessage({ tone: 'error', text: 'Some pieces could not be equipped.' })
      return
    }
    if (team.loadouts[charKey]?.kind === 'saved')
      void updateTeam(team.id, { loadouts: { ...team.loadouts, [charKey]: { kind: 'equipped' } } })
    const lost = r.taken.map((t) => `${shortCharName(t.from, inv.gender)} (${slotLabel(t.slot).toLowerCase()})`)
    setMessage({
      tone: lost.length ? 'warn' : 'ok',
      text: `Equipped on ${shortName}.${lost.length ? ` Swapped with ${lost.join(', ')}.` : ''}`,
    })
  }
  const onSave = async () => {
    if (!selected) return
    setBusy(true)
    try {
      const build = await saveBuild(candidateBuildInput(charKey, selected, `${shortName} · optimizer #${selIndex + 1}`))
      await updateTeam(team.id, { loadouts: loadoutsWithBuild(team, charKey, build.id) })
      setMessage({
        tone: 'ok',
        text: `Saved as "${build.name}"; ${team.name} now uses it. The inventory did not change.`,
      })
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }
  const onSideBySide = async () => {
    if (!selected || !version) return
    if (ownBuildFromScript) {
      setMessage({
        tone: 'error',
        text: `${shortName}'s build comes from the script, so both runs would be the same. Use the inventory builds on the Script tab first.`,
      })
      return
    }
    setBusy(true)
    setMessage({ tone: 'ok', text: 'Simulating the current build and this one…' })
    try {
      const { candidateRunId } = await simulateSideBySide({
        inventory: inv,
        team,
        version,
        workshop,
        builds,
        charKey,
        candidate: selected,
      })
      setMessage(undefined)
      void navigate({ to: '/teams/$teamId/results/$runId', params: { teamId: team.id, runId: candidateRunId } })
    } catch (e) {
      setMessage({
        tone: 'error',
        text: `Side-by-side simulation failed: ${e instanceof Error ? e.message : String(e)}`,
      })
    } finally {
      setBusy(false)
    }
  }

  // substat rolls: the roll panel in place of the criterion cards, notices and artifact columns
  if (rollPanel)
    return (
      <>
        {header}
        {energyCard}
        {rollPanel}
      </>
    )

  return (
    <>
      {header}

      <RadioGroup
        aria-label="Optimization criterion"
        orientation="horizontal"
        value={form.mode}
        onValueChange={(v) => update({ mode: v === 'target' ? 'target' : 'simulation' })}
        className="grid! grid-cols-[repeat(auto-fit,minmax(320px,1fr))] items-stretch! gap-3.5"
      >
        <RadioCard value="simulation" title="By simulation" meta="realistic · slow">
          Each candidate build is simulated with the team: rotation, energy, reactions and buff durations all count
          toward the result.
        </RadioCard>
        <RadioCard value="target" title="By target" meta="instant · thousands of builds">
          A single formula is maximized, for example {shortName}'s burst damage or a custom target you write in the
          Workshop. It does not know the rotation or energy.
        </RadioCard>
      </RadioGroup>

      {energyCard}

      {scriptNote && <Notice tone="neutral">{scriptNote}</Notice>}
      {overrideLabel && (
        <Notice tone="neutral">
          {shortName} keeps the set bonus override "{overrideLabel}" (team page): every candidate is{' '}
          {sim ? 'simulated' : 'scored'} with that set bonus, and its own sets do not count
          {sim && form.prefilter ? ' (the prefilter too)' : ''}. Main stats and substats are optimized.
        </Notice>
      )}
      {weaponLabel && (
        <Notice tone="neutral">
          {shortName} wields the beta weapon "{weaponLabel}" (team page): every candidate is{' '}
          {sim ? 'simulated' : 'scored'} with it at Lv 90/90
          {sim && form.prefilter ? ', the prefilter too' : ''}. The override wins over the equipped weapon; artifacts
          are optimized.
        </Notice>
      )}

      <div className="flex flex-wrap items-start gap-3.5">
        <SettingsPanel
          form={form}
          update={update}
          charName={shortName}
          targetOptions={targetOptions}
          sets={sets}
          setsDisabled={overrideLabel ? `Not used: ${shortName} keeps the set override "${overrideLabel}".` : undefined}
          teamBuffNames={teamBuffs.map((b) => b.name)}
          summary={
            <>
              {summary}
              {startError && <span className="mt-1 block font-semibold text-danger">{startError}</span>}
            </>
          }
          running={running}
          onRun={() => void onRun()}
          onCancel={() => job && cancelOptimizeJob(job.id)}
          blocked={blocked}
          blockedAction={blockedAction}
          rotationEr={rotationEr}
          rotationErNote={rotationErNote}
        />
        <ResultsPanel
          inv={inv}
          job={job}
          running={running}
          targetLabel={targetLabel}
          simLabel={job?.simGoal === 'character_dps' ? `${shortName} DPS` : 'Team DPS'}
          selectedKey={selected ? buildKey(selected.artifactIds) : undefined}
          onSelect={setSelectedKey}
          showAll={showAll}
          onShowAll={() => setShowAll(true)}
          setColumnLabel={setOverride ? "Pieces' sets" : undefined}
        >
          {selected && job && (
            <BuildBreakdown
              inv={inv}
              team={team}
              charKey={job.targetCharacter}
              candidate={selected}
              rank={selIndex + 1}
              current={job.current}
              liveIds={effectiveEquipment(inv, team, job.targetCharacter, builds).artifactIds}
              busy={busy || running}
              onEquip={onEquip}
              onSave={() => void onSave()}
              onSideBySide={() => void onSideBySide()}
              message={message}
            />
          )}
        </ResultsPanel>
      </div>
    </>
  )
}
