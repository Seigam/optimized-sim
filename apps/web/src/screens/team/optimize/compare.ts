// "Simulate side by side": the team as it is and with the candidate, run with the
// same seed (common random numbers) and stored as two `compare` runs.
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import { buildTeamConfig, type GeneratedConfig, teamFingerprint } from '@osim/config-gen'
import type { Build, OptimizeCandidate, ScriptVersion, Team, WorkshopItem } from '@osim/core'
import type { Inventory } from '@osim/inventory'
import { candidateOverrides, type MemberOverrides, newSeedBase, sideBySideConfigs } from '@osim/optimizer'
import { summarizeResult } from '@osim/results'
import { engineHasOsim, engineOsimVersion, getEngine } from '@osim/sim-runtime'
import { saveRun } from '../../../data'

export interface SideBySideArgs {
  inventory: Inventory
  team: Team
  version: ScriptVersion
  workshop: readonly WorkshopItem[]
  builds: readonly Build[]
  charKey: CharacterKey
  candidate: OptimizeCandidate
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/** Runs both configs and stores them; resolves to the two run ids. */
export async function simulateSideBySide(
  args: SideBySideArgs,
): Promise<{ currentRunId: string; candidateRunId: string }> {
  const engine = getEngine()
  await engine.ready()
  const configs = sideBySideConfigs({
    inventory: args.inventory,
    team: args.team,
    version: args.version,
    workshop: args.workshop,
    builds: args.builds,
    engineHasOsim: engineHasOsim(),
    charKey: args.charKey,
    candidate: args.candidate,
    // character fixes need the engine's extension version (config-gen engineOsim)
    buildTeamConfig: (a) => buildTeamConfig({ ...a, engineOsim: engineOsimVersion() }),
  })
  const overrides = candidateOverrides(args.inventory, args.team, args.builds, args.charKey, args.candidate)
  const seed = String(newSeedBase())
  // the script's own `options iteration=…` line wins over the version's options (as in gcsim)
  const iterations = configs.current.effectiveOptions?.iterations ?? args.version.options.iterations
  let done = 0
  const runOne = async (cfg: GeneratedConfig, ov: MemberOverrides | undefined) => {
    const out = await engine.run(cfg.text, {
      customContent: cfg.customContent,
      iterations,
      seed,
      priority: 'manual',
      ...(args.signal ? { signal: args.signal } : {}),
      onProgress: (p) => args.onProgress?.(done + p.done, 2 * iterations),
    })
    done += iterations
    const run = await saveRun({
      run: {
        teamId: args.team.id,
        scriptVersion: args.version.n,
        fingerprint: teamFingerprint({
          team: args.team,
          version: args.version,
          inventory: args.inventory,
          workshop: [...args.workshop],
          builds: [...args.builds],
          ...(ov ? { overrides: ov } : {}),
          engineVersion: engine.version(),
        }),
        engine: { version: engine.version() },
        config: cfg.text,
        summary: summarizeResult(out.result, { gcsimKeys: cfg.gcsimKeys, members: args.team.members }),
        seed: out.seed,
        iterations: out.iterations,
        createdAt: Date.now(),
        origin: 'compare',
      },
      result: out.result,
    })
    return run.id
  }
  const currentRunId = await runOne(configs.current, undefined)
  const candidateRunId = await runOne(configs.candidate, overrides)
  return { currentRunId, candidateRunId }
}
