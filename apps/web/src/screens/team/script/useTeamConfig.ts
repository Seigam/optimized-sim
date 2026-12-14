// The generated config of a team (setup + experiment + options from the inventory and Workshop, plus a
// rotation) — shared by the Script and Results screens. config-gen throws for problems it cannot
// express; the error is returned as text.

import { buildTeamConfig, type GeneratedConfig } from '@osim/config-gen'
import type { ScriptOptions, ScriptVersion, Team } from '@osim/core'
import { engineHasOsim, engineOsimVersion } from '@osim/sim-runtime'
import { useMemo, useRef } from 'react'
import { useAllWorkshopItems, useBuilds, useInventory, useInventoryVersion } from '../../../data'
import { setupKeyOf } from './scriptSetup'

/**
 * The rotation to generate the setup with while the user types: the editor's rotation, but only updated when the
 * setup statements in it change (`<char> char`, `target`, `energy`, `options`). The generated setup depends on
 * those (the script's own setup wins), not on the rest of the rotation, so typing actions does not regenerate it.
 */
export function useSetupRotation(rotation: string): string {
  const key = useMemo(() => setupKeyOf(rotation), [rotation])
  const held = useRef({ key, rotation })
  if (held.current.key !== key) held.current = { key, rotation }
  return held.current.rotation
}

export interface TeamConfigState {
  config: GeneratedConfig | null
  error: string | null
  /** inputs still loading (Workshop items, builds) */
  loading: boolean
}

/**
 * @param base version number and rotation to generate with (the locked part depends only on the rotation's own
 *   setup statements; pass a rotation from useSetupRotation so typing in the editor does not regenerate the config)
 * @param options the options to write in the options line (draft iterations / swap delay)
 */
export function useTeamConfig(
  team: Team | null | undefined,
  base: { n: number; rotation: string } | undefined,
  options: ScriptOptions | undefined,
): TeamConfigState {
  const inventory = useInventory()
  const inventoryVersion = useInventoryVersion()
  const workshop = useAllWorkshopItems()
  const builds = useBuilds()
  const optionsKey = options ? JSON.stringify(options) : ''
  return useMemo<TeamConfigState>(() => {
    if (!team || !base || !options) return { config: null, error: null, loading: true }
    if (!workshop || !builds) return { config: null, error: null, loading: true }
    const version: ScriptVersion = { n: base.n, rotation: base.rotation, options, createdAt: 0 }
    try {
      const config = buildTeamConfig({ team, version, inventory, workshop, builds, engineHasOsim: engineHasOsim(), engineOsim: engineOsimVersion() })
      return { config, error: null, loading: false }
    } catch (e) {
      return { config: null, error: e instanceof Error ? e.message : String(e), loading: false }
    }
  }, [team, base?.n, base?.rotation, optionsKey, workshop, builds, inventory, inventoryVersion])
}
