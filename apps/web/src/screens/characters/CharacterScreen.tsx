// /characters/$charKey — character detail (EN-Character): header with level, constellation
// and talents; final stats from GO's formula; role in teams with the latest DPS share; an
// optimizer recommendation; equipment tiles (weapon + 5 artifacts) with edit / change / unequip.
import { charKeyToLocCharKey, getCharLevelString } from '@genshin-optimizer/gi/consts'
import type { OptimizeJob, Team } from '@osim/core'
import {
  type ArtifactSlotKey,
  artifactSlotName,
  type CharacterKey,
  characterElement,
  characterName,
  characterRarity,
  characterRegion,
  characterWeaponType,
  formatStat,
  getInventory,
  type ICachedCharacter,
  weaponTypeName,
} from '@osim/inventory'
import {
  Button,
  Card,
  CardHeader,
  CharacterAvatar,
  Dot,
  ElementBadge,
  EmptyState,
  elementColor,
  elementTint,
  IconArrowLeft,
  IconEdit,
  IconPlus,
  Notice,
  Page,
  ProgressBar,
  rarityColor,
  SectionTitle,
  StatTile,
  safeAsset,
  useGoAssets,
} from '@osim/ui'
import { activeCorrection, correctionSummary, hasFormulaEffect } from '@osim/workshop'
import { Link, useParams } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useCharacter, useCharacterStats, useEquipment, useWorkshopItems } from '../../data'
import { ArtifactEditDialog } from '../artifacts/ArtifactEditDialog'
import { ArtifactTile } from '../artifacts/ArtifactTile'
import { SLOT_ORDER } from '../artifacts/artifactModel'
import { WeaponCard } from '../weapons/WeaponCard'
import { WeaponEditDialog } from '../weapons/WeaponEditDialog'
import { CharacterEditDialog } from './CharacterEditDialog'
import type { TeamWithRun } from './characterModel'
import { fmtInt, fmtPct } from './common'
import { EquipArtifactDialog, EquipWeaponDialog } from './EquipDialogs'
import { useMemberOptimizeJobs, useTeamsWithRuns } from './teamData'

export function CharacterScreen() {
  const { charKey } = useParams({ from: '/characters/$charKey' })
  const key = charKey as CharacterKey
  const char = useCharacter(key)
  if (!char) {
    return (
      <Page>
        <BackLink />
        <Card padding="lg">
          <EmptyState
            title="This character is not in the database"
            description="Add it from the Characters screen, or import your account."
            action={
              <Button asChild>
                <Link to="/characters">Back to characters</Link>
              </Button>
            }
          />
        </Card>
      </Page>
    )
  }
  return <CharacterDetail char={char} />
}

function BackLink() {
  return (
    <Link
      to="/characters"
      className="inline-flex min-h-7 items-center gap-1.5 self-start text-13 text-muted hover:text-text"
    >
      <IconArrowLeft size={14} /> Characters
    </Link>
  )
}

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn()
  } catch {
    return undefined
  }
}

function CharacterDetail({ char }: { char: ICachedCharacter }) {
  const key = char.key
  const [editing, setEditing] = useState(false)
  const [artEdit, setArtEdit] = useState<{ id: string; slot?: ArtifactSlotKey } | null>(null)
  const [pickSlot, setPickSlot] = useState<ArtifactSlotKey | null>(null)
  const [weaponEdit, setWeaponEdit] = useState<string | null>(null)
  const [pickWeapon, setPickWeapon] = useState(false)
  const eq = useEquipment(key)
  const stats = useCharacterStats(key)
  const teams = useTeamsWithRuns()
  // Simulated teams first (highest team DPS), then the others.
  const myTeams = useMemo(
    () =>
      (teams ?? [])
        .filter((t) => t.team.members.includes(key))
        .sort((a, b) => (b.latest?.summary.teamDps.mean ?? -1) - (a.latest?.summary.teamDps.mean ?? -1)),
    [teams, key],
  )
  const jobs = useMemberOptimizeJobs(
    key,
    myTeams.map((t) => t.team.id),
  )

  const name = characterName(key)
  const element = safe(() => characterElement(key)) ?? 'physical'
  const weaponType = characterWeaponType(key)
  const rarity = characterRarity(key)
  const region = characterRegion(key)
  const eleColor = elementColor(element)
  const maxLv = Number(getCharLevelString(char.level, char.ascension).split('/')[1]) || 90

  const statTiles: { label: string; key: string }[] = [
    { label: 'HP', key: 'hp' },
    { label: 'ATK', key: 'atk' },
    { label: 'DEF', key: 'def' },
    { label: 'EM', key: 'eleMas' },
    { label: 'Crit Rate', key: 'critRate_' },
    { label: 'Crit DMG', key: 'critDMG_' },
    { label: 'Energy Recharge', key: 'enerRech_' },
    { label: `${element[0]?.toUpperCase()}${element.slice(1)} DMG`, key: `${element}_dmg_` },
  ]
  if ((stats?.['heal_'] ?? 0) > 0) statTiles.push({ label: 'Healing Bonus', key: 'heal_' })

  return (
    <Page>
      <BackLink />
      <div className="flex flex-wrap items-stretch gap-3.5">
        {/* Header */}
        <section
          aria-labelledby="char-name"
          className="flex min-w-0 flex-[1.4_1_520px] flex-wrap overflow-hidden rounded-card bg-card"
        >
          <Portrait charKey={key} name={name} element={element} rarity={rarity} />
          <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-3.5 p-5">
            <div>
              <h1 id="char-name" className="m-0 text-[30px] leading-[1.2] font-extrabold tracking-[-0.01em]">
                {name}
              </h1>
              <div className="text-muted">
                {weaponTypeName(weaponType)} · {rarity}★
                {region ? ` · ${region[0]?.toUpperCase()}${region.slice(1)}` : ''}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-13">
                <span className="text-muted">Level</span>
                <strong>{getCharLevelString(char.level, char.ascension).replace('/', ' / ')}</strong>
              </div>
              <ProgressBar
                value={char.level}
                max={Math.max(maxLv, 90)}
                height={6}
                label="Level"
                valueText={`${char.level} of ${maxLv}`}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-13 text-muted">Constellation · C{char.constellation}</span>
              <div className="flex gap-1.5" role="img" aria-label={`Constellation ${char.constellation} of 6`}>
                {[1, 2, 3, 4, 5, 6].map((c) => (
                  <span
                    key={c}
                    aria-hidden="true"
                    className="h-6 w-[22px]"
                    style={{
                      clipPath: 'polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)',
                      background: c <= char.constellation ? eleColor : 'var(--color-raised)',
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              {(
                [
                  ['auto', 'Normal'],
                  ['skill', 'Skill'],
                  ['burst', 'Burst'],
                ] as const
              ).map(([k, label]) => (
                <TalentRing key={k} value={char.talent[k]} label={label} color={eleColor} />
              ))}
              <Button icon={<IconEdit />} className="mb-[22px] ml-auto" onClick={() => setEditing(true)}>
                Edit
              </Button>
            </div>
          </div>
        </section>

        {/* Stats */}
        <section
          aria-labelledby="char-stats"
          className="flex min-w-0 flex-[1_1_340px] flex-col gap-2.5 rounded-card bg-card p-4"
        >
          <div className="flex items-baseline justify-between gap-2">
            <SectionTitle id="char-stats">Stats</SectionTitle>
            <span className="text-12 text-muted">GO formula · own equipment, no team buffs</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {statTiles.map((s) => (
              <StatTile key={s.key} label={s.label} value={stats ? formatStat(s.key, stats[s.key] ?? 0) : '—'} />
            ))}
          </div>
          <CorrectionHint charKey={key} stats={stats} />
        </section>

        {/* Role in teams */}
        <RoleCard
          charKey={key}
          name={name}
          element={element}
          teams={myTeams}
          jobs={jobs ?? []}
          loading={teams === undefined}
        />
      </div>

      {/* Equipment */}
      <section aria-labelledby="char-eq" className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <SectionTitle id="char-eq" className="text-18">
            Equipment
          </SectionTitle>
          <span className="inline-flex items-center gap-1.5 text-13 text-muted">
            Dots show how many times a substat rolled <Dot color="var(--color-jade)" size={7} />
          </span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
          {eq?.weapon ? (
            <WeaponCard
              weapon={eq.weapon}
              eyebrow={`Weapon · ${weaponTypeName(weaponType)}`}
              compact
              onOpen={() => setWeaponEdit(eq.weapon?.id ?? null)}
              footer={
                <div className="relative z-10 flex gap-1.5">
                  <Button size="xs" onClick={() => setPickWeapon(true)}>
                    Change…
                  </Button>
                </div>
              }
            />
          ) : (
            <EmptySlot label="No weapon" onPick={() => setPickWeapon(true)} />
          )}
          {SLOT_ORDER.map((slot) => {
            const art = eq?.artifacts[slot]
            return art ? (
              <ArtifactTile
                key={slot}
                art={art}
                compact
                onOpen={() => setArtEdit({ id: art.id })}
                footer={
                  <div className="relative z-10 flex gap-1.5">
                    <Button size="xs" onClick={() => setPickSlot(slot)}>
                      Change…
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => getInventory().unequipArtifact(art.id)}>
                      Unequip
                    </Button>
                  </div>
                }
              />
            ) : (
              <EmptySlot
                key={slot}
                label={`No ${artifactSlotName(slot, true).toLowerCase()}`}
                onPick={() => setPickSlot(slot)}
                onAdd={() => setArtEdit({ id: 'new', slot })}
              />
            )
          })}
        </div>
      </section>

      <CharacterEditDialog charKey={key} open={editing} onOpenChange={setEditing} />
      <ArtifactEditDialog
        artifactId={artEdit?.id ?? 'new'}
        open={artEdit !== null}
        onClose={() => setArtEdit(null)}
        initial={artEdit?.slot ? { slotKey: artEdit.slot, location: getLoc(key) } : undefined}
        onShowArtifact={(id) => setArtEdit({ id })}
      />
      <EquipArtifactDialog
        charKey={key}
        slot={pickSlot}
        open={pickSlot !== null}
        onOpenChange={(o) => !o && setPickSlot(null)}
      />
      <WeaponEditDialog weaponId={weaponEdit} open={weaponEdit !== null} onClose={() => setWeaponEdit(null)} />
      <EquipWeaponDialog charKey={key} type={weaponType} open={pickWeapon} onOpenChange={setPickWeapon} />
    </Page>
  )
}

/**
 * "Base stats edited by a Workshop fix" with the corrected base values (formula), when an active fix changes them; "beta
 * kit" when the fix simulates the engine's beta kit (the stats here keep the live kit).
 */
function CorrectionHint({ charKey, stats }: { charKey: CharacterKey; stats: Record<string, number> | undefined }) {
  const fixes = useWorkshopItems('correction')
  const fix = fixes ? activeCorrection(charKey, fixes) : undefined
  if (!fix || (!hasFormulaEffect(fix) && !fix.betaKit)) return null
  const parts = correctionSummary(fix).filter(
    (p) => p.startsWith('base') || p === 'ascension stat' || p.includes('talent'),
  )
  return (
    <Notice
      tone="info"
      action={
        <Link to="/workshop/$kind/$itemId" params={{ kind: 'correction', itemId: fix.id }}>
          Open fix
        </Link>
      }
    >
      <span className="flex flex-col gap-0.5">
        {parts.length > 0 && <span>Edited by a Workshop fix: {parts.join(', ')}</span>}
        {fix.betaKit && (
          <span>Simulated with the engine's beta kit (Workshop fix); the stats here use the live kit.</span>
        )}
        {stats && parts.length > 0 && (
          <span className="font-normal">
            Base HP {fmtInt(stats['base_hp'] ?? 0)} · ATK {fmtInt(stats['base_atk'] ?? 0)} (with weapon) · DEF{' '}
            {fmtInt(stats['base_def'] ?? 0)}
          </span>
        )}
      </span>
    </Notice>
  )
}

/**
 * The header's picture column: the character's name card art (GO `banner`) as the background, darkened toward the
 * bottom, with the front icon standing on it. The column stretches with the row, so the art fills whatever height the
 * neighbouring cards give it; without the art (still loading, unknown key) the element tint stays.
 */
function Portrait({
  charKey,
  name,
  element,
  rarity,
}: {
  charKey: CharacterKey
  name: string
  element: string
  rarity: number
}) {
  const assets = useGoAssets()
  const [broken, setBroken] = useState<string | null>(null)
  const banner = assets ? safeAsset(() => assets.characterAsset(charKey, 'banner')) : undefined
  const showBanner = banner !== undefined && broken !== banner
  return (
    <div
      className="relative flex min-h-[290px] flex-[0_0_220px] items-end justify-center overflow-hidden"
      style={{ background: elementTint(element), borderLeft: `4px solid ${rarityColor(rarity)}` }}
    >
      {showBanner && (
        <img
          src={banner}
          alt=""
          aria-hidden="true"
          draggable={false}
          onError={() => setBroken(banner)}
          className="absolute inset-0 size-full object-cover object-[70%_center] opacity-55"
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, transparent 0%, transparent 35%, color-mix(in srgb, ${elementColor(element)} 18%, var(--color-card)) 100%)`,
        }}
      />
      <CharacterAvatar
        charKey={charKey}
        name={name}
        element={element}
        size={216}
        variant="icon"
        className="rounded-none! bg-transparent!"
      />
      <ElementBadge element={element} className="absolute top-3 left-3" />
    </div>
  )
}

function getLoc(key: CharacterKey) {
  return charKeyToLocCharKey(key)
}

function TalentRing({ value, label, color }: { value: number; label: string; color: string }) {
  const frac = Math.min(1, value / 10)
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        role="img"
        aria-label={`${label} level ${value}`}
        className="flex size-[54px] items-center justify-center rounded-full"
        style={{ background: `conic-gradient(${color} 0 ${frac * 360}deg, var(--color-raised) 0 360deg)` }}
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-card text-17 font-extrabold">
          {value}
        </span>
      </div>
      <span className="text-12 text-muted">{label}</span>
    </div>
  )
}

function EmptySlot({ label, onPick, onAdd }: { label: string; onPick: () => void; onAdd?: () => void }) {
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-2.5 rounded-tile border-[1.5px] border-dashed border-line-strong p-4 text-center">
      <span className="text-13 font-semibold text-muted">{label}</span>
      <div className="flex flex-wrap justify-center gap-1.5">
        <Button size="xs" onClick={onPick}>
          Equip…
        </Button>
        {onAdd && (
          <Button size="xs" variant="ghost" icon={<IconPlus size={12} />} onClick={onAdd}>
            New
          </Button>
        )}
      </div>
    </div>
  )
}

interface RoleProps {
  charKey: CharacterKey
  name: string
  element: string
  teams: TeamWithRun[]
  jobs: OptimizeJob[]
  loading: boolean
}

/** Teams listed before "Show all" (the cards of the header row stretch to the tallest one). */
const ROLE_TEAMS = 3

function RoleCard({ charKey, name, element, teams, jobs, loading }: RoleProps) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? teams : teams.slice(0, ROLE_TEAMS)
  return (
    <Card aria-labelledby="char-role" className="min-w-0 flex-[1_1_300px]">
      <CardHeader
        title="Role in teams"
        titleId="char-role"
        meta={teams.length > ROLE_TEAMS ? `${fmtInt(teams.length)} teams` : undefined}
      />
      {loading ? null : teams.length === 0 ? (
        <span className="text-13 text-muted">{name} is not in a team yet. Add them to a team to simulate.</span>
      ) : (
        shown.map(({ team, latest }) => {
          const me = latest?.summary.characters.find((c) => c.member === charKey)
          if (!latest || !me) {
            return (
              <Link
                key={team.id}
                to="/teams/$teamId"
                params={{ teamId: team.id }}
                className="flex justify-between gap-2 rounded-tile-sm border border-dashed border-line-strong px-3 py-2.5 text-muted hover:border-faint"
              >
                <span className="font-semibold text-text-2">{team.name}</span>
                <span>{latest ? 'no data for this member' : 'not simulated'}</span>
              </Link>
            )
          }
          return (
            <Link
              key={team.id}
              to="/teams/$teamId/results"
              params={{ teamId: team.id }}
              className="flex flex-col gap-1.5 rounded-tile-sm bg-raised px-3 py-2.5 text-text hover:brightness-110"
            >
              <span className="flex justify-between gap-2">
                <span className="truncate font-semibold">{team.name}</span>
                <strong>{fmtInt(me.dps.mean)}</strong>
              </span>
              <ProgressBar value={me.share} height={6} track="bg" color={elementColor(element)} />
              <span className="text-12 text-muted">
                {fmtPct(me.share)} of team DPS ({fmtInt(latest.summary.teamDps.mean)}) ·{' '}
                {new Date(latest.createdAt).toLocaleDateString('en', { day: 'numeric', month: 'short' })}
              </span>
            </Link>
          )
        })
      )}
      {!loading && teams.length > ROLE_TEAMS && (
        <Button
          variant="link"
          size="xs"
          className="self-start"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? `Show the top ${ROLE_TEAMS}` : `Show all ${fmtInt(teams.length)} teams`}
        </Button>
      )}
      <Recommendation name={name} teams={teams.map((t) => t.team)} jobs={jobs} />
    </Card>
  )
}

/** The optimizer's latest finding for this character, or a pointer to the Optimize tab. */
function Recommendation({ name, teams, jobs }: { name: string; teams: Team[]; jobs: OptimizeJob[] }) {
  const job = jobs[0]
  const team = job ? teams.find((t) => t.id === job.teamId) : teams[0]
  let title: string
  let note: string
  let action = 'Open Optimize'
  if (!team) {
    return (
      <div className="mt-auto flex flex-col gap-2 rounded-tile-sm bg-jade-tint p-3">
        <span className="leading-[1.4] font-semibold">Put {name} in a team to find a better build</span>
        <span className="text-12 text-jade-soft">The optimizer tries builds in a full team simulation.</span>
        <Button asChild variant="jade-outline">
          <Link to="/teams">Go to teams</Link>
        </Button>
      </div>
    )
  }
  const best = job?.results[0]
  const cur = job?.current
  if (job && best) {
    const goal = job.simGoal === 'character_dps' ? 'character' : 'team'
    const b = goal === 'team' ? (best.sim?.team?.mean ?? best.sim?.mean) : (best.sim?.character?.mean ?? best.sim?.mean)
    const c = goal === 'team' ? (cur?.sim?.team?.mean ?? cur?.sim?.mean) : (cur?.sim?.character?.mean ?? cur?.sim?.mean)
    const changed = cur ? SLOT_ORDER.filter((s) => best.artifactIds[s] !== cur.artifactIds[s]) : []
    const weaponChanged = cur ? best.weaponId !== cur.weaponId : false
    const what = [...(weaponChanged ? ['weapon'] : []), ...changed.map((s) => artifactSlotName(s, true))]
    if (b !== undefined && c !== undefined && c > 0 && b > c * 1.002) {
      title = `Simulation found a better setup: ${goal} DPS +${((b / c - 1) * 100).toFixed(1)}%`
      note = what.length ? `Change the ${what.join(', ').replace(/, ([^,]*)$/, ' and $1')} · ${team.name}` : team.name
      action = 'Compare'
    } else if (job.mode === 'target' && best.targetValue !== undefined && cur?.targetValue) {
      const gain = best.targetValue / cur.targetValue - 1
      title =
        gain > 0.002
          ? `The optimizer found a build with +${(gain * 100).toFixed(1)}% on its target`
          : 'Your current build is the best the optimizer found'
      note = `${team.name} · ${new Date(job.createdAt).toLocaleDateString('en', { day: 'numeric', month: 'short' })}`
      action = gain > 0.002 ? 'Compare' : 'Open Optimize'
    } else {
      title = 'Your current build is the best the optimizer found'
      note = `${team.name} · ${new Date(job.createdAt).toLocaleDateString('en', { day: 'numeric', month: 'short' })}`
    }
  } else {
    title = `No optimizer run for ${name} yet`
    note = `Try builds for ${name} in ${team.name}`
    action = 'Optimize'
  }
  return (
    <div className="mt-auto flex flex-col gap-2 rounded-tile-sm bg-jade-tint p-3">
      <span className="leading-[1.4] font-semibold">{title}</span>
      <span className="text-12 text-jade-soft">{note}</span>
      <Button asChild variant="jade-outline" className="h-10 text-14">
        <Link to="/teams/$teamId/optimize" params={{ teamId: team.id }}>
          {action}
        </Link>
      </Button>
    </div>
  )
}
