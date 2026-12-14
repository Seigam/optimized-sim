// The by-target problem in GO's Pando form (as gi/pando-solver builds it): the
// objective and the constraints are read from the character's formula calculator
// and `detach`ed so that the character's own artifact stats and set counts become
// candidate reads (`q` = stat key / set key). The weapon stays fixed (v1).
import { toDecimal } from '@genshin-optimizer/common/util'
import { allArtifactSetKeys, allArtifactSlotKeys, type ArtifactSlotKey, type CharacterKey, type SubstatKey } from '@genshin-optimizer/gi/consts'
import type { ICachedArtifact } from '@genshin-optimizer/gi/db'
import { formulaCatalog, listingJoinId, own, type Tag, tagToStat } from '@genshin-optimizer/gi/formula'
import { type Candidate, compile, detach, type NumNode, type NumTagFree, prod, sum } from '@genshin-optimizer/pando/engine'
import type { SetCombo, StatConstraint } from '@osim/core'
import { type CharacterCalc, CRIT_PRESETS, type ListingRead, parseTargetId } from '@osim/inventory'
import { type ArtifactPool, emptyPool, poolGroups } from './pool'
import { DISPLAY_STATS, finalStatRead, toFormulaUnits, toGoUnits } from './stats'

const EPSILON = 1e-7
const artSetKeys = new Set<string>(allArtifactSetKeys)

/** One term of the objective: `multiplier × <source>'s formula target` in a crit mode. */
export interface ObjectiveTerm {
  /** whose formula (default: the optimized character); teammates must be in the calculator's team */
  source?: CharacterKey
  /** formula target id `<sheet>.<name>.<dim>` (see @osim/inventory listFormulaTargets) */
  targetId: string
  multiplier?: number
  mode?: 'avg' | 'crit' | 'noncrit'
}

export type SolverCandidate = Candidate<string>

/** A build to score: one artifact (or nothing) per slot. */
export type BuildPieces = Partial<Record<ArtifactSlotKey, ICachedArtifact | undefined>>

export interface BuildScore {
  /** objective value (GO units for a single stat target) */
  target: number
  /** final stats in GO units (DISPLAY_STATS) */
  stats: Record<string, number>
  /** every constraint met */
  ok: boolean
  /** constraints that are not met */
  failed: StatConstraint[]
}

export interface TargetProblem {
  charKey: CharacterKey
  /** [objective, ...constraints], detached */
  nodes: NumTagFree[]
  /** [-Infinity, ...constraint thresholds] (formula units) */
  minimum: number[]
  /** per slot (flower, plume, sands, goblet, circlet) */
  candidates: SolverCandidate[][]
  /** set groups as id sets (GO Solver `filter`); disjoint */
  filter: Set<string>[]
  /** builds in the pool matching the set filter */
  combinations: number
  /** scores any build with the same formula (current build, results) */
  score(build: BuildPieces): BuildScore
  /** time spent building/detaching (ms) */
  buildMs: number
}

const MODE_PRESET = { avg: CRIT_PRESETS.avg, crit: CRIT_PRESETS.crit, noncrit: CRIT_PRESETS.nonCrit } as const

/** GO's artifactCandidate (gi/pando-solver): stat keys and the set key as candidate values. */
export function artifactCandidate(art: ICachedArtifact): SolverCandidate {
  const c: Record<string, number | string> = { id: art.id }
  const add = (k: string, v: number) => {
    c[k] = ((c[k] as number | undefined) ?? 0) + v
  }
  add(art.mainStatKey, toDecimal(art.mainStatVal, art.mainStatKey))
  for (const s of art.substats) {
    if (!s.key) continue
    add(s.key, toDecimal(s.accurateValue || s.value, s.key as SubstatKey))
  }
  add(art.setKey, 1)
  return c as SolverCandidate
}

const EMPTY: SolverCandidate = { id: '' } as SolverCandidate

/** The listing read of `<source>`'s target in this calculator, or undefined. */
export function objectiveTermRead(cc: CharacterCalc, term: ObjectiveTerm): ListingRead | undefined {
  const source = term.source ?? cc.charKey
  const src = cc.srcOf(source)
  if (!src) return undefined
  if (src === '0') return cc.targetRead(term.targetId)
  const p = parseTargetId(term.targetId, source)
  if (!p) return undefined
  const entry = (formulaCatalog as Record<string, Record<string, { dims: Record<string, Tag> }> | undefined>)[p.sheet]?.[p.name]
  if (!entry) return undefined
  const tag = p.dim ? entry.dims[p.dim] : Object.values(entry.dims)[0]
  if (!tag) return undefined
  const id = listingJoinId(tag)
  return cc.calc
    .withTag({ src })
    .listFormulas(own.listing.formulas)
    .find((r) => listingJoinId(r.tag) === id)
}

function objectiveNode(cc: CharacterCalc, terms: readonly ObjectiveTerm[]): NumNode {
  const parts: NumNode[] = []
  for (const t of terms) {
    const read = objectiveTermRead(cc, t)
    if (!read) throw new Error(`Formula target "${t.targetId}" is not available for ${t.source ?? cc.charKey}`)
    const src = cc.srcOf(t.source ?? cc.charKey)!
    parts.push(prod(t.multiplier ?? 1, read.withTag({ src, preset: MODE_PRESET[t.mode ?? 'avg'] })))
  }
  if (!parts.length) throw new Error('The target has no terms')
  return parts.length === 1 ? parts[0]! : sum(...parts)
}

/**
 * GO's dynamic tags (gi/pando-solver), minus the weapon: artifact stats and set counts of member 0. With
 * `fixedSets` (a set override) the set counts stay as the calculator has them: candidates bring stats only.
 */
function dynTagFor(fixedSets: boolean) {
  return (tag: Tag): Tag | undefined => {
    if (tag['src'] !== '0' || tag['et'] !== 'own') return undefined
    if (tag['sheet'] === 'dyn' && tag['qt'] === 'premod') return { q: tagToStat(tag) } as Tag
    if (!fixedSets && tag['q'] === 'count' && artSetKeys.has(tag['sheet'] as string)) return { q: tag['sheet']! } as Tag
    return undefined
  }
}

export interface TargetProblemArgs {
  /** calculator of the optimized character in its team (inventory.formula.build) */
  calc: CharacterCalc
  objective: readonly ObjectiveTerm[]
  constraints: readonly StatConstraint[]
  pool: ArtifactPool
  setFilters: readonly SetCombo[]
  /**
   * The optimized character has a set override (Team.setOverrides): the calculator must be built with it
   * (FormulaOptions.setCounts + the beta sets' buffs); candidates' own sets then do not count, and set filters
   * are ignored (every combination is a candidate).
   */
  fixedSets?: boolean
}

export function buildTargetProblem({ calc: cc, objective, constraints, pool, setFilters: filters, fixedSets = false }: TargetProblemArgs): TargetProblem {
  const setFilters = fixedSets ? [] : filters
  const t0 = performance.now()
  const constraintReads = constraints.map((c) => {
    const r = finalStatRead(c.stat)
    if (!r) throw new Error(`Unknown constraint stat "${c.stat}"`)
    return r
  })
  const displayReads = DISPLAY_STATS.map((s) => finalStatRead(s)!)
  const all = detach([objectiveNode(cc, objective), ...constraintReads, ...displayReads], cc.calc, dynTagFor(fixedSets))
  const nodes = all.slice(0, 1 + constraints.length)
  const minimum = [Number.NEGATIVE_INFINITY, ...constraints.map((c) => toFormulaUnits(c.stat, c.min) - EPSILON)]

  // Set groups → per-slot candidates (only pieces some group uses) + id filter.
  const groups = poolGroups(pool, setFilters)
  const used = emptyPool()
  const seen = new Set<string>()
  const filter = groups.map((g) => {
    const ids = new Set<string>()
    for (const slot of allArtifactSlotKeys)
      for (const a of g.bySlot[slot]) {
        ids.add(a.id)
        if (!seen.has(a.id)) {
          seen.add(a.id)
          used[slot].push(a)
        }
      }
    return ids
  })
  const candidates = allArtifactSlotKeys.map((s) => used[s].map(artifactCandidate))

  // Scoring any build with the same detached formulas.
  const evalNodes = [all[0]!, ...all.slice(1)]
  const evaluate = compile(evalNodes, 'q', allArtifactSlotKeys.length)
  const singleStat = objective.length === 1 && (parseTargetId(objective[0]!.targetId, cc.charKey)?.sheet === 'stat')
  const statName = singleStat ? parseTargetId(objective[0]!.targetId, cc.charKey)!.name : undefined
  const score = (build: BuildPieces): BuildScore => {
    const vals = evaluate(allArtifactSlotKeys.map((s) => (build[s] ? artifactCandidate(build[s]) : EMPTY)))
    const raw = vals[0] ?? 0
    const target = statName ? toGoUnits(statName === 'cappedCritRate_' ? 'critRate_' : statName, raw) : raw
    const stats: Record<string, number> = {}
    DISPLAY_STATS.forEach((s, i) => {
      stats[s] = toGoUnits(s, vals[1 + constraints.length + i] ?? 0)
    })
    const failed = constraints.filter((c, i) => (vals[1 + i] ?? 0) < minimum[1 + i]!)
    return { target, stats, ok: !failed.length, failed }
  }

  return {
    charKey: cc.charKey,
    nodes,
    minimum,
    candidates,
    filter,
    combinations: groups.reduce((n, g) => n + g.count, 0),
    score,
    buildMs: performance.now() - t0,
  }
}
