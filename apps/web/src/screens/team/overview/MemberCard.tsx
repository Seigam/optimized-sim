// One member of the team (EN-Team): element, DPS share, portrait, level / constellation,
// weapon (or a beta weapon), set bonus + talents, three key stats and the simulated DPS.
// Workshop characters (no GO formula): where their artifact stats come from + CR / CD / ER at the start of the latest run.
import type { MemberKey, SetOverride, Team, WeaponOverride, WorkshopItem } from '@osim/core'
import {
  type ArtifactSetKey,
  artifactSetName,
  type CharacterKey,
  characterWeaponType,
  type WeaponKey,
  weaponName,
  weaponRarity,
} from '@osim/inventory'
import { engineCharacterFacts } from '@osim/keymap'
import { Badge, CharacterAvatar, cn, ElementBadge, elementTint, IconPlus, RarityBar, StatLine } from '@osim/ui'
import {
  activeCorrection,
  customCharacterLevel,
  defaultWeaponFor,
  setOverrideFormula,
  weaponOverrideFormula,
  withSetOverrides,
  withWeaponOverrides,
} from '@osim/workshop'
import { Link } from '@tanstack/react-router'
import { Component, type ReactNode, useMemo } from 'react'
import { useCharacter, useCharacterStats, useEquipment } from '../../../data'
import type { MemberInfo } from '../../teams/members'
import { fmtInt, fmtShare, shortSetName } from '../../teams/teamsModel'
import { keyStatChips, type MemberResult, memberRole, setBonusLine } from './memberDetails'
import { SetBonusControl } from './SetBonusControl'
import { WeaponControl } from './WeaponControl'
import { WorkshopStats } from './WorkshopStats'
import type { RunStatsView, StatSourceView } from './workshopStatsModel'

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn()
  } catch {
    return undefined
  }
}

export interface MemberCardProps {
  teamId: string
  info: MemberInfo
  /** all members, for team buffs in the stats */
  team: readonly MemberKey[]
  /** every member's set override (the stats include them: set counts, beta set bonuses) */
  setOverrides?: Team['setOverrides'] | undefined
  /** Workshop items (beta sets) */
  items: readonly WorkshopItem[]
  /** saves this member's set override (undefined = as equipped) */
  onSetOverride: (ov: SetOverride | undefined) => Promise<void>
  /** every member's weapon override (the stats include them: beta weapon stats and passives) */
  weaponOverrides?: Team['weaponOverrides'] | undefined
  /** saves this member's weapon override (undefined = as equipped) */
  onWeaponOverride: (ov: WeaponOverride | undefined) => Promise<void>
  result: MemberResult | undefined
  /** Workshop characters: where the artifact stats come from (undefined while the script loads) */
  statSource?: StatSourceView | undefined
  /** Workshop characters: CR / CD / ER at the start of the latest run */
  runStats?: RunStatsView | undefined
  /** highlighted card (top DPS) */
  top: boolean
  databaseLabel: string
}

const shortName = (k: ArtifactSetKey) => shortSetName(safe(() => artifactSetName(k)) ?? k)

/** CR / CD / ER (or HP / ER / Heal for supports) from GO's formula in the team context (set and weapon overrides included). */
function KeyStats({
  charKey,
  team,
  setOverrides,
  weaponOverrides,
  items,
  share,
}: {
  charKey: CharacterKey
  team: readonly MemberKey[]
  setOverrides: Team['setOverrides'] | undefined
  weaponOverrides: Team['weaponOverrides'] | undefined
  items: readonly WorkshopItem[]
  share: number | undefined
}) {
  const opts = useMemo(() => {
    const t = {
      members: [...team],
      ...(setOverrides ? { setOverrides } : {}),
      ...(weaponOverrides ? { weaponOverrides } : {}),
    }
    return withWeaponOverrides(
      withSetOverrides({ team }, setOverrideFormula(t, charKey, items)),
      weaponOverrideFormula(t, charKey, items),
    )
  }, [team, setOverrides, weaponOverrides, items, charKey])
  const stats = useCharacterStats(charKey, opts)
  if (!stats) return null
  return keyStatChips(stats, memberRole(share)).map((c) => (
    <StatLine key={c.key} layout="inline" label={c.label} value={c.value} />
  ))
}

/** The formula can throw for characters GO does not model fully; the card then shows no stats. */
class StatsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override componentDidCatch(error: unknown) {
    console.warn('Member stats failed', error)
  }
  override render() {
    return this.state.failed ? <span className="text-12 text-muted">Stats unavailable</span> : this.props.children
  }
}

export function MemberCard({
  teamId,
  info,
  team,
  setOverrides,
  weaponOverrides,
  items,
  onSetOverride,
  onWeaponOverride,
  result,
  statSource,
  runStats,
  top,
  databaseLabel,
}: MemberCardProps) {
  const character = useCharacter(info.charKey)
  const equipment = useEquipment(info.charKey)
  const override = setOverrides?.[info.member]
  const weaponOverride = weaponOverrides?.[info.member]

  const level = info.kind === 'custom' ? customCharacterLevel(info.custom?.simulation.setup).level : character?.level
  const cons = info.kind === 'custom' ? (info.custom?.simulation.setup?.cons ?? 0) : character?.constellation
  const levelLine = level !== undefined ? `Lv ${fmtInt(level)} · C${cons ?? 0}` : undefined

  let body: ReactNode
  if (info.kind === 'custom') {
    const setup = info.custom?.simulation.setup
    const talents = setup?.talents ?? [9, 9, 9]
    body = info.custom ? (
      <>
        <div className="flex items-center gap-2">
          <Badge tone="jade" dot="var(--color-jade)">
            Workshop character
          </Badge>
        </div>
        <div className="text-13 text-muted">
          {info.custom.engineCharacter
            ? `The engine's built-in ${engineCharacterFacts(info.custom.engineCharacter)?.name ?? info.custom.engineCharacter} (beta kit)`
            : 'Generic character module'}{' '}
          · talents {talents.join('/')}
        </div>
        <WeaponControl
          name={info.name}
          member={info.member}
          weaponType={info.custom.base.weapon}
          equipped={`${setup?.weapon || defaultWeaponFor(info.custom.base.weapon)} R${setup?.refine ?? 3}`}
          equippedRarity={undefined}
          override={weaponOverride}
          items={items}
          onChange={onWeaponOverride}
        />
        <SetBonusControl
          name={info.name}
          equipped={setup?.set ? 'Set of the Workshop item' : undefined}
          override={override}
          items={items}
          nameOf={shortName}
          onChange={onSetOverride}
        />
        <WorkshopStats
          teamId={teamId}
          itemId={info.custom.id}
          source={statSource}
          run={runStats ?? { kind: 'loading' }}
        />
      </>
    ) : (
      <div className="text-13 text-muted">This Workshop character was deleted. Edit the members to replace it.</div>
    )
  } else if (!character) {
    body = (
      <div className="flex flex-col gap-1.5 text-13 text-muted">
        <span>Not in {databaseLabel}.</span>
        <Link to="/import" className="font-semibold text-jade hover:underline">
          Import your account
        </Link>
      </div>
    )
  } else {
    const weapon = equipment?.weapon
    const weaponLine = weapon
      ? `${safe(() => weaponName(weapon.key as WeaponKey)) ?? weapon.key} R${weapon.refinement}`
      : 'No weapon'
    const wRarity = weapon ? safe(() => weaponRarity(weapon.key as WeaponKey)) : undefined
    const sets = setBonusLine(
      Object.values(equipment?.artifacts ?? {}).map((a) => a?.setKey),
      (k) => safe(() => artifactSetName(k as ArtifactSetKey)) ?? k,
    )
    const t = character.talent
    // an active Workshop fix that simulates the engine's beta kit (global: every team with the character)
    const fix = info.charKey ? activeCorrection(info.charKey, items) : undefined
    body = (
      <>
        {fix?.betaKit && (
          <Link
            to="/workshop/$kind/$itemId"
            params={{ kind: 'correction', itemId: fix.id }}
            className="self-start"
            title={`Workshop fix "${fix.name}": simulated with the engine's beta kit (the stats below use the live kit)`}
          >
            <Badge tone="jade" dot="var(--color-jade)">
              Beta kit · Workshop fix
            </Badge>
          </Link>
        )}
        <WeaponControl
          name={info.name}
          member={info.member}
          weaponType={info.charKey ? safe(() => characterWeaponType(info.charKey!)) : undefined}
          equipped={weaponLine}
          equippedRarity={wRarity}
          override={weaponOverride}
          items={items}
          onChange={onWeaponOverride}
        />
        <SetBonusControl
          name={info.name}
          equipped={sets}
          override={override}
          items={items}
          nameOf={shortName}
          onChange={onSetOverride}
          after={`· talents ${t.auto}/${t.skill}/${t.burst}`}
        />
        <div className="flex min-h-[26px] flex-wrap gap-1.5">
          {info.charKey && (
            <StatsBoundary>
              <KeyStats
                charKey={info.charKey}
                team={team}
                setOverrides={setOverrides}
                weaponOverrides={weaponOverrides}
                items={items}
                share={result?.share}
              />
            </StatsBoundary>
          )}
        </div>
      </>
    )
  }

  const nameNode =
    info.kind === 'custom' && info.custom ? (
      <Link
        to="/workshop/$kind/$itemId"
        params={{ kind: 'character', itemId: info.custom.id }}
        className="text-text hover:underline"
      >
        {info.name}
      </Link>
    ) : info.charKey && character ? (
      <Link to="/characters/$charKey" params={{ charKey: info.charKey }} className="text-text hover:underline">
        {info.name}
      </Link>
    ) : (
      info.name
    )

  return (
    <article
      aria-label={info.name}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-card bg-card',
        top ? 'border-2 border-jade' : 'border border-line',
      )}
    >
      <RarityBar rarity={info.rarity ?? 0} />
      <div className="relative h-[168px] shrink-0 overflow-hidden" style={{ background: elementTint(info.element) }}>
        <CharacterAvatar
          charKey={info.charKey}
          name={info.name}
          element={info.element}
          size={168}
          variant="icon"
          className="absolute top-0 left-1/2 -translate-x-1/2"
        />
        {info.element && <ElementBadge element={info.element} className="absolute top-2.5 left-2.5" />}
        {result && (
          <span className="absolute top-2.5 right-2.5 inline-flex h-[26px] items-center rounded-[13px] bg-black/55 px-2.5 text-13 font-extrabold">
            <span className="sr-only">DPS share </span>
            {fmtShare(result.share)}
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-baseline justify-between gap-2 bg-bg/72 px-3 py-2.5">
          <h3 className="m-0 min-w-0 truncate text-17 font-extrabold">{nameNode}</h3>
          {levelLine && <span className="shrink-0 text-12 text-text-2">{levelLine}</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 px-3.5 pt-3 pb-3.5">
        {body}
        <div className="mt-auto flex items-baseline justify-between border-t border-line pt-2">
          <span className="text-13 text-muted">Simulated DPS</span>
          <span className={cn('text-18 font-extrabold', !result && 'text-muted')}>
            {result ? fmtInt(result.dps) : '—'}
          </span>
        </div>
      </div>
    </article>
  )
}

/** Dashed tile for an empty slot (teams with fewer than four members). */
export function AddMemberCard({ onClick, free }: { onClick: () => void; free: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[300px] flex-col items-center justify-center gap-2.5 rounded-card border-[1.5px] border-dashed border-line-strong bg-transparent p-4 text-center text-13 text-muted transition-colors hover:border-faint hover:text-text-2"
    >
      <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-tile bg-card text-jade">
        <IconPlus size={18} />
      </span>
      <span className="text-15 font-extrabold text-text">Add member</span>
      <span className="max-w-[190px] leading-[1.5]">{free === 1 ? 'One slot is free' : `${free} slots are free`}</span>
    </button>
  )
}
