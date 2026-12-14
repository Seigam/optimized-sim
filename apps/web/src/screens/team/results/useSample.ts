// The run's sample iteration (event log): the stored one, or simulated on demand with the engine's
// `sample` and then stored with the run (run_samples) so it is only computed once.
import { asResult } from '@osim/results'
import { getEngine } from '@osim/sim-runtime'
import type { StoredRun } from '@osim/storage'
import { useEffect, useState } from 'react'
import { saveRunSample, useRunSample } from '../../../data'

export type SampleState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; sample: unknown; seed: string }
  | { status: 'error'; message: string }

/** Seed of the debug iteration: the result's sample_seed (what gcsim uses), else the run seed. */
export function sampleSeedOf(run: StoredRun, result: unknown): string {
  return asResult(result).sample_seed || run.seed
}

/**
 * @param enabled start generating when true (e.g. once the cards that need it are on screen)
 * @param customContent registerCustomContent JSON for configs that use the optimized-sim extension
 */
export function useSampleFor(
  run: StoredRun | null | undefined,
  result: unknown,
  enabled: boolean,
  customContent: string | null,
): { state: SampleState; retry: () => void } {
  const stored = useRunSample(run?.sampleRef)
  const [generated, setGenerated] = useState<{ runId: string; state: SampleState } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const seed = run && result ? sampleSeedOf(run, result) : ''

  const needsGenerate = !!run && !run.sampleRef && !!result && enabled
  const runId = run?.id
  const config = run?.config

  useEffect(() => {
    if (!needsGenerate || !runId || !config) return
    let cancelled = false
    setGenerated({ runId, state: { status: 'loading' } })
    ;(async () => {
      try {
        const engine = getEngine()
        await engine.ready()
        const out = await engine.sample(config, seed, { customContent })
        if (cancelled) return
        const sample: unknown = typeof out === 'string' ? JSON.parse(out) : out
        const err =
          typeof sample === 'object' && sample !== null && 'error' in sample
            ? String((sample as { error: unknown }).error)
            : null
        if (err) throw new Error(err)
        setGenerated({ runId, state: { status: 'ready', sample, seed } })
        // keep it with the run; the live query then serves it from storage
        saveRunSample(runId, sample).catch(() => {})
      } catch (e) {
        if (!cancelled)
          setGenerated({ runId, state: { status: 'error', message: e instanceof Error ? e.message : String(e) } })
      }
    })()
    return () => {
      cancelled = true
    }
    // attempt: retry button
  }, [needsGenerate, runId, config, seed, customContent, attempt])

  let state: SampleState = { status: 'idle' }
  if (run?.sampleRef) {
    if (stored === undefined) state = { status: 'loading' }
    else if (stored === null) state = { status: 'error', message: 'The stored event log is missing.' }
    else state = { status: 'ready', sample: stored, seed }
  } else if (generated && generated.runId === runId) {
    state = generated.state
  } else if (needsGenerate) {
    state = { status: 'loading' }
  }
  return { state, retry: () => setAttempt((a) => a + 1) }
}
