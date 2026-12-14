// "Substat rolls · <name>" on the Optimize screen: wires RollPanel to the member's stats (rollModel: the script's
// statement, or a Workshop character's own Workshop stats), the ER floor from the team's energy calculation, the
// module-scope run (rollRun.ts) and where the result goes — "Apply to the script" saves a new script version through
// the Script screen's save path (saveScriptVersion), "Apply to the Workshop item" a new item version through the
// Workshop's (saveWorkshopItem); nothing else changes the script or the item.
import type { EnergyNeeds, MemberKey, Script } from '@osim/core'
import { type EnergyPercentile, guessMainStats } from '@osim/optimizer'
import { useEffect, useMemo, useState } from 'react'
import {
  RollPanel,
  type RollPanelEnergy,
  RollPanelMissing,
  type RollPanelProps,
  type RollPanelResult,
} from './RollPanel'
import {
  applyNote,
  applyPlan,
  defaultRollForm,
  isRollSource,
  namesText,
  type RollForm,
  type RollLine,
  rollResultView,
  rollRows,
  rollSetup,
  sourceStats,
  type WorkshopStatsTeams,
  workshopApplyPlan,
  workshopStatsLabel,
  workshopTeamsText,
} from './rollModel'
import { applyRollResult, applyWorkshopRollResult, formFromRequest, useRollRun } from './rollRun'

export interface RollOptimizerProps {
  teamId: string
  script: Script | null | undefined
  member: MemberKey
  /** "Pingmo", "Keqing" */
  name: string
  /** element key ('hydro' …), for the main stat guess */
  element: string | undefined
  rollLine: RollLine
  record: EnergyNeeds | null | undefined
  /** the Energy card's percentile */
  percentile: EnergyPercentile
  energy: RollPanelEnergy
  /** the member's form; undefined = the last run's settings, or the defaults */
  form: RollForm | undefined
  onFormChange: (form: RollForm) => void
  /**
   * (added) The Workshop source: the teams with the member by where its stats come from (rollModel
   * workshopStatsTeams); undefined while loading
   */
  workshopTeams?: WorkshopStatsTeams | undefined
}

type Message = NonNullable<RollPanelProps['messages']>[number]

export function RollOptimizer({
  teamId,
  script,
  member,
  name,
  element,
  rollLine,
  record,
  percentile,
  energy,
  form: picked,
  onFormChange,
  workshopTeams,
}: RollOptimizerProps) {
  const run = useRollRun(teamId, member)
  const source = isRollSource(rollLine) ? rollLine : undefined
  const workshop = source?.kind === 'workshop' ? source : undefined
  const stats = useMemo(() => (source ? sourceStats(source) : undefined), [source])
  const guess = useMemo(() => (stats ? guessMainStats(stats, element ?? '') : undefined), [stats, element])
  const fallback = useMemo(
    () => (run.request ? formFromRequest(run.request) : stats ? defaultRollForm(stats, element) : undefined),
    [run.request, stats, element],
  )
  const form = picked ?? fallback
  const stale = energy.stale
  const setup = useMemo(
    () =>
      stats && form && source
        ? rollSetup({
            line: { stats },
            key: source.key,
            form,
            member,
            name,
            record,
            percentile,
            script,
            ...(source.kind === 'workshop' ? { workshop: { stale } } : {}),
          })
        : undefined,
    [stats, source, form, member, name, record, percentile, script, stale],
  )
  const rows = useMemo(() => (stats && setup ? rollRows({ stats }, setup.space) : []), [stats, setup])

  const { result: runResult, meta, request, ms } = run
  const result = useMemo((): RollPanelResult | undefined => {
    if (!runResult || !meta || !source) return undefined
    const common = {
      goalLabel: request?.goal === 'character_dps' ? `${name} DPS` : 'Team DPS',
      bestLine: runResult.bestLine,
      evaluated: runResult.history.length,
      rounds: runResult.rounds,
      iterations: request?.iterations ?? 0,
      ms,
      seed: runResult.seed,
    }
    if (meta.workshop) {
      // a run of the Workshop stats is read against the item while they are still the source
      if (source.kind !== 'workshop' || source.item.id !== meta.workshop.itemId) return undefined
      const view = rollResultView({ stats: meta.workshop.stats }, meta.space, runResult)
      const plan = workshopApplyPlan(source.item, {
        itemId: meta.workshop.itemId,
        stats: meta.workshop.stats,
        best: runResult.bestStats ?? meta.workshop.stats,
      })
      return { ...common, view, plan }
    }
    if (source.kind !== 'script') return undefined
    const view = rollResultView(meta.line, meta.space, runResult)
    const plan = applyPlan(script?.versions.at(-1), {
      scriptVersion: meta.scriptVersion,
      rotation: meta.rotation,
      gcsimKey: meta.gcsimKey,
      line: meta.line,
      bestLine: runResult.bestLine,
      bestRotation: runResult.bestRotation,
    })
    return { ...common, view, plan }
  }, [runResult, meta, request, ms, script, name, source])

  const [applying, setApplying] = useState(false)
  const [messages, setMessages] = useState<Message[] | undefined>(undefined)
  // a new run (or none) clears the messages of the last Apply
  useEffect(() => setMessages(undefined), [runResult])

  if (!source || !stats || !form || !setup || !guess)
    return (
      <RollPanelMissing
        name={name}
        problem={'problem' in rollLine ? rollLine.problem : 'The statement cannot be read.'}
        gcsimKey={rollLine.key}
        fix={'fix' in rollLine ? rollLine.fix : undefined}
      />
    )

  const version = script?.versions.at(-1)
  let blocked: string | undefined
  if (!version?.rotation.trim()) blocked = 'The team has no script yet.'
  else if (setup.space.problems.length) blocked = 'The search cannot start as set: see the problems on the right.'
  else if (setup.space.movable.length < 2) blocked = 'Choose at least two stats to move rolls between.'

  const onRun = () => {
    setMessages(undefined)
    run.start({
      main: form.main,
      movable: form.movable,
      erFloor: setup.floor.rolls,
      erFree: form.erFree,
      goal: form.goal,
      iterations: form.iterations,
      ...(workshop ? { source: 'workshop' as const } : {}),
    })
  }

  const onApplyScript = async () => {
    if (!script || !result || result.plan.kind !== 'save' || !('rotation' in result.plan)) return
    setApplying(true)
    try {
      const { n, created } = await applyRollResult(script.id, result.plan.rotation, applyNote(name, result.view))
      const out: Message[] = [
        { tone: 'ok', text: created ? `Saved as script v${n}.` : `Script v${n} already has this statement.` },
      ]
      if (created && record)
        out.push({
          tone: 'warn',
          text: `The ER calculation is for script v${record.scriptVersion}, so it is now out of date: recalculate it on the Energy card above.`,
        })
      setMessages(out)
    } catch (e) {
      setMessages([{ tone: 'error', text: `Saving the script failed: ${e instanceof Error ? e.message : String(e)}` }])
    } finally {
      setApplying(false)
    }
  }

  const onApplyWorkshop = async () => {
    if (!workshop || !result || result.plan.kind !== 'save' || !meta?.workshop || !runResult?.bestStats) return
    setApplying(true)
    try {
      const out = await applyWorkshopRollResult({
        itemId: meta.workshop.itemId,
        stats: meta.workshop.stats,
        best: runResult.bestStats,
      })
      switch (out.kind) {
        case 'saved': {
          const msgs: Message[] = [
            {
              tone: 'ok',
              text: `Saved as ${name}’s Workshop stats (version ${out.version})${out.typical ? ': its Typical stats are now Custom stats' : ''}. ${workshopTeamsText(name, workshopTeams)}`,
            },
          ]
          if (record)
            msgs.push({
              tone: 'warn',
              text: `The ER calculation used ${name}’s earlier Workshop stats, so it is now out of date: recalculate it on the Energy card above.`,
            })
          const all = workshopTeams?.all ?? []
          msgs.push({
            tone: 'warn',
            text: all.length
              ? `The runs of ${namesText(all)} are now out of date (the Workshop item’s version is part of their inputs): run them again.`
              : `The runs of every team with ${name} are now out of date (the Workshop item’s version is part of their inputs): run them again.`,
          })
          setMessages(msgs)
          break
        }
        case 'applied':
          setMessages([
            { tone: 'ok', text: `${name}’s Workshop item (version ${out.version}) already has these stats.` },
          ])
          break
        case 'same':
          setMessages([{ tone: 'ok', text: 'The Workshop stats already are the best distribution: nothing saved.' }])
          break
        case 'changed':
          setMessages([
            {
              tone: 'warn',
              text: `Not saved: ${name}’s Workshop stats changed since this run. Run again to apply a result.`,
            },
          ])
          break
      }
    } catch (e) {
      setMessages([
        { tone: 'error', text: `Saving the Workshop item failed: ${e instanceof Error ? e.message : String(e)}` },
      ])
    } finally {
      setApplying(false)
    }
  }

  return (
    <RollPanel
      name={name}
      form={form}
      onFormChange={(patch) => onFormChange({ ...form, ...patch })}
      guess={guess}
      line={source.kind === 'script' ? source.line : { text: source.text }}
      workshop={
        workshop
          ? { label: workshopStatsLabel(name, workshop.mode), mode: workshop.mode, teams: workshopTeams }
          : undefined
      }
      workshopAddsUp={source.kind === 'script' ? source.workshopAddsUp : undefined}
      space={setup.space}
      rows={rows}
      floor={setup.floor}
      percentile={percentile}
      energy={energy}
      phase={run.phase}
      progress={run.progress}
      error={run.error}
      onRun={onRun}
      onCancel={run.cancel}
      blocked={blocked}
      result={result}
      applying={applying}
      onApply={() => void (workshop ? onApplyWorkshop() : onApplyScript())}
      messages={messages}
    />
  )
}
