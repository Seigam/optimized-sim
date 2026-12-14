// Test fakes of @osim/optimizer rolls.ts for the Optimize screen's roll tests (the real module is another package's
// work; these keep the screen's tests independent of its exact rounding): simple, predictable versions of the
// functions the screen calls. Use in a test:
//   vi.mock('@osim/optimizer', async (orig) => ({ ...(await orig()), ...(await import('./rollTesting')).fakeRolls }))
import type {
  MainSlot,
  MainStats,
  RollDistribution,
  RollSpace,
  RollSpaceArgs,
  RollStat,
  ScriptStatsLine,
} from '@osim/optimizer'

const ROLL_STATS: readonly RollStat[] = ['er', 'cr', 'cd', 'atk%', 'hp%', 'def%', 'em', 'atk', 'hp', 'def']
const ROLL_VALUE: Record<RollStat, number> = {
  er: 0.05505,
  cr: 0.033,
  cd: 0.066,
  'atk%': 0.0496,
  'hp%': 0.0496,
  'def%': 0.062,
  em: 19.82,
  atk: 16.54,
  hp: 253.94,
  def: 19.68,
}
const MAIN_STAT_VALUE: Record<string, number> = {
  hp: 4780,
  atk: 311,
  er: 0.518,
  'atk%': 0.466,
  'hp%': 0.466,
  'def%': 0.583,
  em: 186.5,
  cr: 0.311,
  cd: 0.622,
  'hydro%': 0.466,
  'electro%': 0.466,
  'pyro%': 0.466,
}
const MAIN_STAT_CHOICES: Record<MainSlot, readonly string[]> = {
  sands: ['hp%', 'atk%', 'def%', 'em', 'er'],
  goblet: ['pyro%', 'hydro%', 'electro%', 'phys%', 'hp%', 'atk%', 'def%', 'em'],
  circlet: ['hp%', 'atk%', 'def%', 'em', 'cr', 'cd', 'heal'],
}

/** main stat parts of a stat: flower HP / plume ATK + the sands / goblet / circlet main stats */
function mainPart(stat: string, main: MainStats): number {
  let v = stat === 'hp' ? 4780 : stat === 'atk' ? 311 : 0
  for (const slot of ['sands', 'goblet', 'circlet'] as const) if (main[slot] === stat) v += MAIN_STAT_VALUE[stat] ?? 0
  return v
}

/** `<key> add stats a=1 b=2;` statements (top level, one line each). */
function findScriptStatsLine(rotation: string, gcsimKey: string): { line: ScriptStatsLine } | { problem: string } {
  const re = new RegExp(`(^|\\n)(${gcsimKey} add stats ([^;]*);)`, 'g')
  const found: ScriptStatsLine[] = []
  for (const m of rotation.matchAll(re)) {
    const from = (m.index ?? 0) + (m[1]?.length ?? 0)
    const text = m[2] ?? ''
    const stats: Record<string, number> = {}
    for (const pair of (m[3] ?? '').trim().split(/\s+/)) {
      const [k, v] = pair.split('=')
      if (k && v !== undefined) stats[k] = Number(v)
    }
    found.push({ gcsimKey, from, to: from + text.length, text, stats })
  }
  if (found.length === 1 && found[0]) return { line: found[0] }
  return {
    problem: found.length
      ? `The script has ${found.length} "${gcsimKey} add stats" statements; write them as one.`
      : `The script has no "${gcsimKey} add stats" statement.`,
  }
}

function rollSpace({ stats, main, movable, erFloor }: RollSpaceArgs): RollSpace {
  const current: Partial<Record<RollStat, number>> = {}
  const caps: Partial<Record<RollStat, number>> = {}
  let total = 0
  for (const s of movable) {
    current[s] = ((stats[s] ?? 0) - mainPart(s, main)) / ROLL_VALUE[s]
    total += Math.floor(current[s] ?? 0)
    caps[s] = 30
  }
  const problems = movable.length < 2 ? ['Nothing to move: choose at least two stats.'] : []
  return {
    main,
    movable: [...movable],
    current,
    total,
    caps,
    floors: erFloor !== undefined && movable.includes('er') ? { er: erFloor } : {},
    problems,
  }
}

function currentDistribution(space: RollSpace): RollDistribution {
  const out: RollDistribution = {}
  for (const s of space.movable) out[s] = Math.floor(space.current[s] ?? 0)
  return out
}

const rollKey = (d: RollDistribution) =>
  ROLL_STATS.filter((s) => d[s] !== undefined)
    .map((s) => `${s}:${d[s]}`)
    .join(',')

function statsWithRolls(
  stats: Readonly<Record<string, number>>,
  space: RollSpace,
  rolls: RollDistribution,
): Record<string, number> {
  const out = { ...stats }
  for (const s of space.movable) {
    const cur = space.current[s] ?? 0
    out[s] = mainPart(s, space.main) + (cur - Math.floor(cur) + (rolls[s] ?? 0)) * ROLL_VALUE[s]
  }
  return out
}

const erFloorRolls = ({
  currentErRolls,
  required,
  erInRun,
}: {
  currentErRolls: number
  required: number
  erInRun: number
}) => Math.max(0, Math.ceil(currentErRolls + (required - erInRun) / 5.505 - 1e-9))

const replaceStatsLine = (rotation: string, line: ScriptStatsLine, text: string) =>
  rotation.slice(0, line.from) + text + rotation.slice(line.to)

const guessMainStats = (_stats: Readonly<Record<string, number>>, element: string): MainStats => ({
  sands: 'er',
  goblet: `${element}%`,
  circlet: 'cr',
})

export const fakeRolls = {
  ROLL_STATS,
  ROLL_VALUE,
  MAIN_STAT_VALUE,
  MAIN_STAT_CHOICES,
  DEFAULT_MOVABLE: ['er', 'cr', 'cd', 'atk%'] as readonly RollStat[],
  findScriptStatsLine,
  rollSpace,
  currentDistribution,
  rollKey,
  statsWithRolls,
  erFloorRolls,
  replaceStatsLine,
  guessMainStats,
}

/** The user's kind of statement: Pingmo's artifacts as totals (ER 110.08%: an ER sands + 10.6 rolls). */
export const PINGMO_STATS_LINE =
  'pingmo add stats hp=5079 atk=329 atk%=0.565 hydro%=0.466 er=1.1008 cr=0.416 cd=0.8093 hp%=0.105 def%=0.073 def=44;'
