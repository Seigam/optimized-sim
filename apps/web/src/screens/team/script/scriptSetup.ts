// Script screen helpers for a rotation that carries its own setup (a pasted gcsim config): the info line that
// says what the script overrides, and the issues that explain decorative lines (`---- x ----`).
import {
  commentOutDecorativeLines,
  decorativeHintMessage,
  decorativeLineHints,
  decorativeLines,
  type ScriptSetupInfo,
  scanScriptSetup,
  scriptSetupKey,
  scriptSetupOf,
  scriptStartEnergy,
  withoutScriptSetup,
} from '@osim/config-gen'
import type { MemberKey, Team, WorkshopItem } from '@osim/core'

export interface IssueAction {
  label: string
  /** the new rotation text */
  rotation: () => string
}

export interface ScriptOverrideNote {
  message: string
  actions: IssueAction[]
}

function joinAnd(xs: readonly string[]): string {
  if (xs.length <= 1) return xs[0] ?? ''
  return `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
}

/** Key of the setup a rotation declares (the generated setup only needs regenerating when it changes). */
export function setupKeyOf(rotation: string): string {
  return scriptSetupKey(scanScriptSetup(rotation))
}

/**
 * "From the script: builds for Keqing and Nicole, enemy, energy and options …" with the actions that hand those
 * parts back to the app. Null when the script declares no setup.
 */
export function scriptOverrideNote(
  info: ScriptSetupInfo | undefined,
  team: Pick<Team, 'members'>,
  rotation: string,
  name: (m: MemberKey) => string,
  /** Workshop items, so members bound to an engine character (`pingmo char …`) are recognised */
  workshop?: readonly WorkshopItem[] | undefined,
): ScriptOverrideNote | null {
  if (!info) return null
  const env: string[] = []
  if (info.target) env.push('enemy')
  if (info.energy) env.push('energy')
  if (info.options) env.push('options')
  const builds = info.members.map(name)
  if (builds.length === 0 && env.length === 0) return null
  const parts = [...(builds.length ? [`builds for ${joinAnd(builds)}`] : []), ...env]
  const actions: IssueAction[] = []
  if (builds.length)
    actions.push({
      label: 'Use inventory builds instead',
      rotation: () => withoutScriptSetup(team, rotation, { builds: true }, workshop),
    })
  if (env.length)
    actions.push({
      label: `Use the app's ${joinAnd(env)} instead`,
      rotation: () => withoutScriptSetup(team, rotation, { environment: true }, workshop),
    })
  return {
    message: `From the script: ${parts.join(' · ')}. The generated lines for ${parts.length === 1 ? 'it are' : 'these are'} left out.`,
    actions,
  }
}

/**
 * Members the version's "Starting energy: Empty" does not reach, in team order: their `char` line is the script's own
 * (it runs as written) and does not set `start_energy` itself. Read from the editor's live rotation, so adding
 * `+params=[start_energy=0]` to a line takes its member off the list right away.
 */
export function startEnergyScriptMembers(
  team: Pick<Team, 'members'>,
  rotation: string,
  workshop?: readonly WorkshopItem[] | undefined,
): MemberKey[] {
  const scan = scanScriptSetup(rotation)
  const own = scriptStartEnergy(team, rotation, scan, workshop)
  return scriptSetupOf(team, rotation, scan, workshop).members.filter((m) => own[m] === undefined)
}

export interface DecorativeIssue {
  /** doc line of the decorative line */
  line: number
  message: string
  action?: IssueAction
}

/**
 * Hints for engine errors caused by lines that start with `-`, `=` or `*` (gcsim reads them as operators, so the
 * error lands on the next statement). `errorLines` are doc lines; `firstRotationLine` is the doc line of the
 * rotation's first line.
 */
export function decorativeIssues(
  rotation: string,
  errorLines: readonly number[],
  firstRotationLine: number,
): DecorativeIssue[] {
  const hints = decorativeLineHints(
    rotation,
    errorLines.filter((l) => l >= firstRotationLine).map((l) => l - firstRotationLine + 1),
  )
  if (hints.length === 0) return []
  const n = decorativeLines(rotation).length
  const fix: IssueAction = {
    label: n === 1 ? 'Comment it out' : `Comment out ${n} decorative lines`,
    rotation: () => commentOutDecorativeLines(rotation),
  }
  return hints.map((h) => {
    const line = h.line + firstRotationLine - 1
    return { line, message: decorativeHintMessage(line, h.char), ...(h.fixable ? { action: fix } : {}) }
  })
}
