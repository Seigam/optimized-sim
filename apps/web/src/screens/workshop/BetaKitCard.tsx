// Workshop › Character fix: the "Kit" card — the live kit (default) or the engine's opt-in beta kit of the character
// (talents.json `betaKit`, engine osim ≥ 0.6.0, CharacterCorrection.betaKit). Shown only for characters the engine lists
// with a beta kit (or a fix that has it on). Simulation only; global like the rest of the fix.
import { BETA_KIT_MIN_OSIM, osimVersionAtLeast } from '@osim/core'
import { Badge, Notice, Segmented } from '@osim/ui'
import { WsCard } from './shared'

export interface BetaKitNote {
  /** what the beta kit changes, one paragraph */
  summary: string
  /** what the team needs for it (shown under the summary) */
  team?: string
}

/** What each engine beta kit changes, by gcsim key (docs/beta/*.md). */
export const BETA_KIT_NOTES: Readonly<Record<string, BetaKitNote>> = {
  keqing: {
    summary:
      'Keqing becomes Enlightened (Radiant Yang). Her Lightning Stiletto applies Thunderbrand; when the last hit of Starward Sword ' +
      'meets a Thunderbranded enemy she unleashes a Sublime Starslash (280% ATK, counts as Elemental Skill DMG; otherwise it applies ' +
      'Thunderbrand), and a charged attack does the same (Seal of Accord). Grand Accord: Normal and Charged Attacks deal ×1.15 DMG, ' +
      'Skill and Burst ×1.25. A4 also gives Elemental Mastery +80. C1: Electro DMG +15% for 10 s after she applies Thunderbrand. ' +
      'C2: a particle on every NA/CA hit on an Electro-affected enemy (once every 5 s), and the first hit of Starward Sword also ' +
      'unleashes a Starslash. C4: NA/CA DMG +20% after an off-field hit on a Thunderbranded enemy, and with Accord the Enlightened ' +
      "members' Skill and Burst DMG +20%. C6: each stack also gives CRIT DMG +6%. Talent multipliers are unchanged.",
    team:
      'Accord needs a Profound Yin teammate: Yelan, Shenhe or Xianyun (Zhongli and Pingmo count as both Yin and Yang). Grand Accord: ' +
      'a Yang and a Yin character use a Skill or Burst within 30 s of each other; it lasts 30 s, once every 18 s.',
  },
}

/** The note of a beta kit; a generic one for kits without a written summary. */
export function betaKitNote(gcsimKey: string, name: string): BetaKitNote {
  return (
    BETA_KIT_NOTES[gcsimKey] ?? { summary: `The engine's beta kit of ${name} (estimated beta data; it may change).` }
  )
}

export interface BetaKitCardProps {
  /** character display name */
  name: string
  /** the engine's beta kit of the character (talents.json); undefined = this engine build lists none (or still loading) */
  kit: { gcsimKey: string; label: string } | undefined
  /** talents.json is still loading (no "no beta kit" warning yet) */
  loading?: boolean | undefined
  /** the fix has the beta kit on */
  on: boolean
  /** teams with the character */
  teams: number
  /** the fix applies (status active) */
  active: boolean
  /** version.json `osim` (undefined while loading, null = plain gcsim) */
  engineOsim: string | null | undefined
  onChange: (on: boolean) => void
}

/**
 * "Kit": Live (default) or the beta kit, with what the beta kit changes, what the team needs for it, and that it is
 * simulation only and global. Warns when the engine cannot run it (older than 0.6.0, or no beta kit for the character).
 */
export function BetaKitCard({ name, kit, loading, on, teams, active, engineOsim, onChange }: BetaKitCardProps) {
  const note = kit ? betaKitNote(kit.gcsimKey, name) : undefined
  const oldEngine = engineOsim !== undefined && !osimVersionAtLeast(engineOsim, BETA_KIT_MIN_OSIM)
  const where = active
    ? `every team with ${name}${teams ? ` (${teams} ${teams === 1 ? 'team' : 'teams'})` : ''} while this fix is active`
    : 'every team with the character once this fix is active'
  return (
    <WsCard title="Kit" meta={on ? <Badge tone="jade">beta kit · simulation only</Badge> : 'live kit'} gap={10}>
      <Segmented
        aria-label={`${name}'s kit`}
        size="sm"
        value={on ? 'beta' : 'live'}
        onValueChange={(v) => onChange(v === 'beta')}
        options={[
          { value: 'live', label: 'Live (default)' },
          { value: 'beta', label: kit?.label ?? 'Beta kit' },
        ]}
        className="self-start"
      />
      {note && <p className="m-0 max-w-[900px] text-13 leading-[1.5] text-text-2">{note.summary}</p>}
      {note?.team && <p className="m-0 max-w-[900px] text-12 leading-[1.5] text-muted">{note.team}</p>}
      <span className="max-w-[900px] text-12 leading-[1.45] text-muted">
        <strong className="text-text-2">Simulation only</strong>: optimize by target and the character's stats keep the
        live kit. {on ? 'Applies to' : 'Switching it on applies it to'} {where}, also for scripts that write the
        character's own <code className="font-mono">char</code> line. Needs the optimized-sim engine {BETA_KIT_MIN_OSIM}{' '}
        or newer.
      </span>
      {on && !kit && !loading && (
        <Notice tone="error">
          This engine build has no beta kit for {name}: runs with {name} fail while the fix is active. Switch the kit
          back to Live.
        </Notice>
      )}
      {on && kit && oldEngine && (
        <Notice tone="warn">
          This engine build ({engineOsim ? `optimized-sim ${engineOsim}` : 'plain gcsim'}) cannot run beta kits (needs{' '}
          {BETA_KIT_MIN_OSIM}): teams with {name} report it instead of running. Rebuild the engine (npm run build:wasm)
          or switch back to Live.
        </Notice>
      )}
    </WsCard>
  )
}
