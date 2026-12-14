// Live validation of the full config (setup + rotation) with the engine's validateConfig, debounced.
import type { ValidateIssue } from '@osim/core'
import { getEngine } from '@osim/sim-runtime'
import { useEffect, useState } from 'react'

export type ValidationState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'valid' }
  | { status: 'invalid'; issues: ValidateIssue[] }
  /** the engine could not be used (not loaded, failed to start) */
  | { status: 'unavailable'; message: string }

export function useValidation(config: string | null, customContent: string | null, delayMs = 450): ValidationState {
  const [state, setState] = useState<ValidationState>({ status: 'idle' })
  useEffect(() => {
    if (config === null) {
      setState({ status: 'idle' })
      return
    }
    let cancelled = false
    setState((s) => (s.status === 'unavailable' ? s : { status: 'checking' }))
    const timer = setTimeout(async () => {
      try {
        const engine = getEngine()
        await engine.ready()
        const res = await engine.validate(config, { customContent })
        if (cancelled) return
        setState(res.ok ? { status: 'valid' } : { status: 'invalid', issues: res.issues })
      } catch (e) {
        if (!cancelled) setState({ status: 'unavailable', message: e instanceof Error ? e.message : String(e) })
      }
    }, delayMs)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [config, customContent, delayMs])
  return state
}
