// The optimize job pipeline: pool → (formula scoring with GO's Pando solver) →
// (simulation with successive halving) → results, with progress, interim
// ranking and cancel. Persistence is the caller's: every state change goes
// through `onUpdate` as an OptimizeJob patch.
import { type ArtifactSlotKey, allArtifactSlotKeys, type CharacterKey } from '@genshin-optimizer/gi/consts'
import { type BuildTeamConfigArgs, type GeneratedConfig, scriptSetupOf } from '@osim/config-gen'
import type {
  Build,
  MemberKey,
  OptimizeCandidate,
  OptimizeJob,
  ScriptVersion,
  SimEngine,
  TargetFormula,
  Team,
  WorkshopItem,
} from '@osim/core'
import { characterName, type FormulaOptions, type Inventory } from '@osim/inventory'
import {
  engineBoundMembers,
  evaluateTargetFormula,
  setOverrideLabel,
  validateWorkshopItem,
  weaponOverrideLabel,
} from '@osim/workshop'
import { energyConstraintNote } from './energy'
import { halvingSchedule, pooledSd, scheduleIterations } from './halving'
import { buildPool } from './pool'
import { type BuildPieces, buildTargetProblem, type ObjectiveTerm, type TargetProblem } from './problem'
import { newSeedBase, readSimMetrics, runSimulationStage, type SimConfig, type SimEntry } from './sim'
import { isAbortError, type SolvedBuild, solveTargetProblem } from './solve'
import {
  type ArtifactIds,
  candidateOverrides,
  effectiveEquipment,
  realMembers,
  setOverrideBlock,
  teamFormulaOptions,
  teamSetFormula,
  teamWeaponFormula,
  teamWorkshop,
  weaponOverrideBlock,
  workshopTarget,
} from './team'

/** Builds kept in target mode when the job does not say (OptimizeOptions.resultCount). */
export const DEFAULT_RESULT_COUNT = 20
/** Simulating every build without a prefilter is allowed up to this many builds. */
export const MAX_UNFILTERED_SIM_CANDIDATES = 300

export interface OptimizeSimContext {
  engine: SimEngine
  version: ScriptVersion
  engineHasOsim: boolean
  /** `@osim/config-gen` buildTeamConfig */
  buildTeamConfig: (args: BuildTeamConfigArgs) => GeneratedConfig
  /** runs in flight (default 4) */
  concurrency?: number
}

export interface OptimizeContext {
  inventory: Inventory
  team: Team
  /** saved builds (team loadouts may point at them) */
  builds: readonly Build[]
  /** Workshop items (the team's are picked by id) */
  workshop: readonly WorkshopItem[]
  /** needed for simulation mode */
  sim?: OptimizeSimContext
  /** formula solver workers (default: cores − 1, at most 8) */
  numWorkers?: number
  /** run the formula solver in-thread (tests) */
  inlineSolver?: boolean
}

export interface OptimizeRunOptions {
  signal?: AbortSignal
  /** every state change; the caller persists (throttle as needed) */
  onUpdate?: (patch: Partial<OptimizeJob>) => void
}

/**
 * Resolves a target id: a formula target (`RaidenShogun.burst.dmg`) or
 * `workshop:<id>` (a Workshop TargetFormula, scored like @osim/workshop
 * evaluateTargetFormula). `includeWorkshop` adds the team's Workshop buffs.
 */
export function resolveTarget(
  targetId: string,
  base: FormulaOptions,
  ctx: Pick<OptimizeContext, 'workshop' | 'team'>,
  charKey: CharacterKey,
  includeWorkshop = false,
): { objective: ObjectiveTerm[]; options: FormulaOptions; warnings: string[] } {
  if (targetId.startsWith('workshop:')) {
    const id = targetId.slice('workshop:'.length)
    const item = ctx.workshop.find((w) => w.id === id)
    if (!item || item.kind !== 'target') throw new Error('The Workshop target formula no longer exists')
    const members = realMembers(ctx.team)
    const r = workshopTarget(item as TargetFormula, charKey, base, {
      workshop: ctx.workshop,
      members,
      engineMembers: engineBoundMembers(ctx.team.members, ctx.workshop),
      ...(includeWorkshop ? { teamBuffs: teamWorkshop(ctx.team, ctx.workshop).buffs } : {}),
      setBuffs: [
        ...teamSetFormula(ctx.team, charKey, ctx.workshop).buffs,
        ...teamWeaponFormula(ctx.team, charKey, ctx.workshop).buffs,
      ],
    })
    if (!r.objective.length) throw new Error(`"${item.name}" has no enabled terms`)
    const missing = r.objective.find((t) => t.source && t.source !== charKey && !members.includes(t.source))
    if (missing) throw new Error(`"${item.name}" uses ${characterName(missing.source!)}, who is not in this team`)
    return r
  }
  return { objective: [{ source: charKey, targetId }], options: base, warnings: [] }
}

function piecesOf(inv: Inventory, ids: Partial<Record<ArtifactSlotKey, string>>): BuildPieces {
  const out: BuildPieces = {}
  for (const s of allArtifactSlotKeys) out[s] = ids[s] ? inv.artifact(ids[s]) : undefined
  return out
}

function idsRecord(ids: readonly string[]): ArtifactIds {
  const o = {} as ArtifactIds
  allArtifactSlotKeys.forEach((s, i) => {
    o[s] = ids[i] ?? ''
  })
  return o
}

function candidateOf(
  problem: TargetProblem,
  inv: Inventory,
  weaponId: string,
  b: SolvedBuild,
  rank: number,
): OptimizeCandidate {
  const artifactIds = idsRecord(b.ids)
  const score = problem.score(piecesOf(inv, artifactIds))
  return { artifactIds, weaponId, targetValue: b.value, targetRank: rank, stats: score.stats }
}

/** 1-based rank of `value` among `values` (desc); undefined if it falls outside the list. */
function rankAmong(value: number, values: readonly number[], listFull: boolean): number | undefined {
  const better = values.filter((v) => v > value + 1e-9).length
  if (listFull && better >= values.length) return undefined
  return better + 1
}

export const buildKey = (ids: Partial<Record<ArtifactSlotKey, string>>) =>
  allArtifactSlotKeys.map((s) => ids[s] ?? '').join('|')

/**
 * Why `charKey` cannot be optimized by simulation with this script: the script writes the character's build
 * (`<name> char …;`), so the candidates' artifacts would never reach the engine. Undefined when it can.
 */
export function scriptBuildBlock(
  team: Pick<Team, 'members'>,
  rotation: string,
  charKey: CharacterKey,
): string | undefined {
  if (!scriptSetupOf(team, rotation).members.includes(charKey)) return undefined
  const name = characterName(charKey)
  return `${name}'s build comes from the script (its "char" line), so the simulated builds would be ignored. To optimize ${name} by simulation, use the inventory builds on the Script tab ("Use inventory builds instead").`
}

/**
 * Runs `job` (mode, prefilter, constraints, set filters, main stats, options
 * as stored) and returns the final patch (status done/cancelled/error). Never
 * throws for job errors; they end up in the patch.
 */
export async function runOptimizeJob(
  job: OptimizeJob,
  ctx: OptimizeContext,
  run: OptimizeRunOptions = {},
): Promise<Partial<OptimizeJob>> {
  const t0 = performance.now()
  const { inventory: inv, team } = ctx
  const charKey = job.targetCharacter
  const emit = (patch: Partial<OptimizeJob>) => run.onUpdate?.(patch)
  const signal = run.signal
  let latest: Partial<OptimizeJob> = {}
  const update = (patch: Partial<OptimizeJob>) => {
    latest = { ...latest, ...patch }
    emit(patch)
  }
  try {
    update({ status: 'running', progress: { phase: 'Building the pool', done: 0, total: 0 }, results: [] })
    if (!inv.character(charKey)) throw new Error(`${characterName(charKey)} is not in the inventory`)
    const simMode = job.mode === 'simulation'
    if (simMode && !ctx.sim) throw new Error('The simulation engine is not available')
    const notes: string[] = []
    // the ER the rotation needs: already one of job.constraints ({ stat: 'enerRech_', min }), checked like any
    // constraint by the formula problem (target, prefilter and "Checking constraints"); the note says where it came from
    if (job.energy) {
      notes.push(energyConstraintNote(job.energy))
      update({ notes: [...notes] })
    }
    // a set override of the optimized character: every candidate gets that set bonus (main stats / substats vary)
    const ownOverride = team.setOverrides?.[charKey]
    const overrideBlocked = setOverrideBlock(team, charKey, ctx.workshop)
    if (overrideBlocked) throw new Error(overrideBlocked)
    const setFormula = teamSetFormula(team, charKey, ctx.workshop)
    if (ownOverride) {
      notes.push(
        `${characterName(charKey)} keeps the set bonus override "${setOverrideLabel(ownOverride, ctx.workshop)}": the candidates' own sets do not count, and the sets to try are ignored`,
      )
      update({ notes: [...notes] })
    }
    // a weapon override of the optimized character: every candidate wields that beta weapon (the weapon is not optimized)
    const ownWeapon = team.weaponOverrides?.[charKey]
    const weaponBlocked = weaponOverrideBlock(team, charKey, ctx.workshop)
    if (weaponBlocked) throw new Error(weaponBlocked)
    const weaponFormula = teamWeaponFormula(team, charKey, ctx.workshop)
    if (ownWeapon) {
      notes.push(
        `${characterName(charKey)} wields the beta weapon "${weaponOverrideLabel(ownWeapon, ctx.workshop)}" (weapon override) in every candidate`,
      )
      update({ notes: [...notes] })
    }
    if (simMode && ctx.sim) {
      const blocked = scriptBuildBlock(team, ctx.sim.version.rotation, charKey)
      if (blocked) throw new Error(blocked)
      // teammates whose build the script writes stay fixed (their inventory is not used)
      const fixed = scriptSetupOf(team, ctx.sim.version.rotation).members.filter((m) => m !== charKey)
      if (fixed.length) {
        const names = fixed.map((m) =>
          m.startsWith('custom:') ? 'a Workshop character' : characterName(m as CharacterKey),
        )
        notes.push(
          `${names.join(', ')} ${fixed.length === 1 ? 'is' : 'are'} simulated with the build written in the script`,
        )
        update({ notes: [...notes] })
      }
    }

    // 1. pool
    const pool = buildPool(inv.artifacts(), {
      charKey,
      mainStats: job.mainStats,
      excludeLocked: job.options.excludeLocked,
      useOthersArtifacts: job.options.useOthersArtifacts,
      ...(job.options.minLevel !== undefined ? { minLevel: job.options.minLevel } : {}),
    })
    const missing = allArtifactSlotKeys.filter((s) => !pool[s].length)
    if (missing.length) throw new Error(`No ${missing.join(', ')} artifacts pass the filters`)

    // 2. formula problem (objective: the target, the prefilter target, or a placeholder for plain enumeration)
    const base = teamFormulaOptions({
      inventory: inv,
      team,
      charKey,
      builds: ctx.builds,
      workshop: ctx.workshop,
      includeWorkshop: job.options.includeWorkshop,
    })
    const prefilter = simMode && job.prefilter?.enabled ? job.prefilter : null
    const targetId = simMode
      ? (prefilter?.targetId ?? job.prefilter?.targetId ?? job.targetId ?? 'stat.atk.final')
      : job.targetId
    if (!targetId) throw new Error('Choose a target')
    const { objective, options, warnings } = resolveTarget(targetId, base, ctx, charKey, job.options.includeWorkshop)
    if (targetId.startsWith('workshop:')) {
      // the Workshop's own evaluation must accept the formula (every enabled term resolves)
      const formula = ctx.workshop.find(
        (w): w is TargetFormula => w.kind === 'target' && `workshop:${w.id}` === targetId,
      )!
      const evaluation = evaluateTargetFormula(formula, {
        items: ctx.workshop,
        team: realMembers(team),
        engineMembers: engineBoundMembers(team.members, ctx.workshop),
        ...(base.equipment ? { equipment: base.equipment } : {}),
        ...(base.teamEquipment ? { teamEquipment: base.teamEquipment } : {}),
        computeTarget: (k, id, o) => inv.formula.computeTarget(k, id, o),
      })
      if (!evaluation.ok) {
        const bad = evaluation.terms.find((t) => t.enabled && t.error)
        const issue = validateWorkshopItem(formula, { items: ctx.workshop }).issues[0]
        const why = bad ? `term ${bad.index + 1}: ${bad.error}` : issue ? `${issue.path}: ${issue.message}` : ''
        throw new Error(`"${formula.name}" cannot be evaluated${why ? ` (${why})` : ''}`)
      }
      for (const w of evaluation.warnings) if (!warnings.includes(w)) warnings.push(w)
    }
    if (!simMode || prefilter) {
      // what the formula cannot use of the set overrides (simulation uses everything)
      for (const p of setFormula.problems) warnings.push(`set override: ${p}`)
      for (const i of setFormula.ignored) warnings.push(`set override ${i}`)
      for (const p of weaponFormula.problems) warnings.push(`weapon override: ${p}`)
      for (const i of weaponFormula.ignored) warnings.push(`beta weapon ${i}`)
    }
    if (warnings.length) update({ notes: [...notes, ...warnings.map((w) => `Target: ${w}`)] })
    const calc = inv.formula.build(charKey, options)
    const problem = buildTargetProblem({
      calc,
      objective,
      constraints: job.constraints,
      pool,
      setFilters: job.setFilters,
      fixedSets: ownOverride !== undefined,
    })
    const { weaponId, artifactIds: currentIds } = effectiveEquipment(inv, team, charKey, ctx.builds)
    const currentScore = problem.score(piecesOf(inv, currentIds))
    const current: OptimizeCandidate = { artifactIds: currentIds, weaponId, stats: currentScore.stats }
    if (!simMode || prefilter) current.targetValue = currentScore.target
    update({ counts: { combinations: problem.combinations }, current })
    if (!problem.combinations) throw new Error('No build matches the sets to try')

    // 3. formula scoring
    const topN = !simMode
      ? Math.max(1, job.options.resultCount ?? DEFAULT_RESULT_COUNT)
      : prefilter
        ? Math.max(1, prefilter.size)
        : problem.combinations
    if (simMode && !prefilter && problem.combinations > MAX_UNFILTERED_SIM_CANDIDATES)
      throw new Error(
        `${problem.combinations.toLocaleString('en')} builds are too many to simulate one by one. Turn on "Prefilter by target" or narrow the sets and main stats.`,
      )
    update({
      progress: {
        phase: simMode && !prefilter ? 'Checking constraints' : 'Scoring by formula',
        done: 0,
        total: problem.combinations,
      },
    })
    const solved = await solveTargetProblem(problem, {
      topN,
      ...(ctx.numWorkers !== undefined ? { numWorkers: ctx.numWorkers } : {}),
      ...(ctx.inlineSolver ? { inline: true } : {}),
      ...(signal ? { signal } : {}),
      onProgress: (p) =>
        update({
          progress: {
            phase: simMode && !prefilter ? 'Checking constraints' : 'Scoring by formula',
            done: p.computed + p.skipped,
            total: p.total,
          },
        }),
    })
    if (!solved.length) throw new Error('No build meets the constraints')
    const scored = solved.map((b, i) => candidateOf(problem, inv, weaponId, b, i + 1))
    if (!simMode || prefilter) {
      const r = rankAmong(
        currentScore.target,
        solved.map((b) => b.value),
        solved.length >= topN,
      )
      if (r !== undefined) current.targetRank = r
      else delete current.targetRank
    }
    if (simMode && !prefilter)
      // the placeholder objective only enumerated the builds that meet the constraints
      for (const c of scored) {
        delete c.targetRank
        delete c.targetValue
      }

    if (!simMode) {
      const done: Partial<OptimizeJob> = {
        status: 'done',
        results: scored,
        current,
        progress: { phase: 'Done', done: problem.combinations, total: problem.combinations },
        counts: { combinations: problem.combinations, ms: Math.round(performance.now() - t0) },
      }
      update(done)
      return latest
    }

    // 4. simulation with successive halving (common random numbers)
    const sim = ctx.sim!
    const seedBase = newSeedBase()
    const rounds = halvingSchedule(scored.length, job.options.itersPerCandidate, {
      halving: job.options.successiveHalving !== false,
    })
    const gcsimKeyOf = new Map<MemberKey, string>()
    const memberOfGcsim = new Map<string, MemberKey>()
    let unsupported: GeneratedConfig['unsupported'] = []
    const configFor = (overrides: ReturnType<typeof candidateOverrides> | undefined): SimConfig => {
      const workshop = job.options.includeWorkshop ? ctx.workshop : ctx.workshop.filter((w) => w.kind !== 'buff')
      const cfg = sim.buildTeamConfig({
        team: job.options.includeWorkshop ? team : { ...team, workshop: { ...team.workshop, buffIds: [] } },
        version: sim.version,
        inventory: inv,
        workshop: [...workshop],
        builds: [...ctx.builds],
        ...(overrides ? { overrides } : {}),
        engineHasOsim: sim.engineHasOsim,
      })
      for (const [m, k] of Object.entries(cfg.gcsimKeys)) {
        if (!k) continue
        gcsimKeyOf.set(m as MemberKey, k)
        memberOfGcsim.set(k, m as MemberKey)
      }
      unsupported = cfg.unsupported
      return { text: cfg.text, customContent: cfg.customContent }
    }
    // members that cannot be simulated (e.g. a set override with a deleted beta set) stop the job up front
    configFor(undefined)
    if (unsupported.length)
      throw new Error(`Some members cannot be simulated: ${unsupported.map((u) => u.reason).join(' ')}`)
    const byKey = new Map<string, OptimizeCandidate>()
    for (const c of scored) byKey.set(buildKey(c.artifactIds), c)
    const currentKey = `current:${buildKey(currentIds)}`
    const total = scheduleIterations(scored.length, rounds) + rounds.reduce((n, r) => n + r.iterations, 0)
    update({
      seed: String(seedBase),
      scriptVersion: sim.version.n,
      counts: { combinations: problem.combinations, candidates: scored.length },
      progress: { phase: 'Verifying by simulation', done: 0, total },
      results: scored,
    })

    const toSim = (e: SimEntry) => {
      const s: NonNullable<OptimizeCandidate['sim']> = {
        mean: e.pooled.mean,
        sd: pooledSd(e.pooled),
        iterations: e.pooled.n,
        round: e.round,
      }
      if (e.team.n) s.team = { mean: e.team.mean, sd: pooledSd(e.team) }
      if (e.character.n) s.character = { mean: e.character.mean, sd: pooledSd(e.character) }
      if (e.members) s.members = { ...e.members }
      if (e.energyWaitS !== undefined) s.energyWaitS = e.energyWaitS
      return s
    }
    const assemble = (
      ranking: SimEntry[],
      ref: SimEntry | undefined,
    ): { results: OptimizeCandidate[]; current: OptimizeCandidate } => {
      const seen = new Set<string>()
      const results: OptimizeCandidate[] = []
      ranking.forEach((e, i) => {
        const c = byKey.get(e.key)
        if (!c) return
        seen.add(e.key)
        results.push({ ...c, sim: toSim(e), simRank: i + 1 })
      })
      // not simulated yet (or failed): keep formula order after the simulated ones
      for (const c of scored) if (!seen.has(buildKey(c.artifactIds))) results.push(c)
      const cur: OptimizeCandidate = { ...current }
      if (ref && ref.round >= 0) cur.sim = toSim(ref)
      return { results, current: cur }
    }

    // interim ranking: at most every 400 ms, and at the end of every round
    let lastEmit = 0
    let last: { ranking: SimEntry[]; ref: SimEntry | undefined } | undefined
    const out = await runSimulationStage({
      engine: sim.engine,
      candidates: scored.map((c) => ({
        key: buildKey(c.artifactIds),
        config: () => configFor(candidateOverrides(inv, team, ctx.builds, charKey, c)),
      })),
      reference: { key: currentKey, config: () => configFor(undefined) },
      rounds,
      seedBase,
      // members are keyed by team member (config key when known, else slot order)
      metrics: (result) =>
        readSimMetrics(result, job.simGoal, {
          gcsimKey: gcsimKeyOf.get(charKey),
          index: team.members.indexOf(charKey),
          keyOf: (name, i) => memberOfGcsim.get(name) ?? team.members[i] ?? name,
        }),
      concurrency: sim.concurrency ?? 4,
      ...(signal ? { signal } : {}),
      onProgress: (p) => {
        const progress = {
          phase:
            rounds.length > 1
              ? `Verifying by simulation · round ${p.round + 1} of ${p.rounds}`
              : 'Verifying by simulation',
          done: p.iterations,
          total,
        }
        const now = performance.now()
        if (last && (p.done === p.total || now - lastEmit >= 400)) {
          lastEmit = now
          update({ progress, ...assemble(last.ranking, last.ref) })
        } else update({ progress })
      },
      onUpdate: (ranking, ref) => {
        last = { ranking, ref }
      },
    }).catch((e: unknown) => {
      if (isAbortError(e) || signal?.aborted) throw e
      const msg = e instanceof Error ? e.message : String(e)
      throw new Error(
        `The simulation failed: ${msg}. Check the team on the Script tab (a run there should work first).`,
      )
    })
    const final = assemble(out.ranking, out.reference)
    const done: Partial<OptimizeJob> = {
      status: 'done',
      ...final,
      progress: { phase: 'Done', done: total, total },
      counts: { combinations: problem.combinations, candidates: scored.length, ms: Math.round(performance.now() - t0) },
    }
    update(done)
    return latest
  } catch (e) {
    if (isAbortError(e) || signal?.aborted) {
      update({ status: 'cancelled', progress: { ...(latest.progress ?? { done: 0, total: 0 }), phase: 'Cancelled' } })
      return latest
    }
    update({
      status: 'error',
      error: e instanceof Error ? e.message : String(e),
      progress: { ...(latest.progress ?? { done: 0, total: 0 }), phase: 'Failed' },
    })
    return latest
  }
}
