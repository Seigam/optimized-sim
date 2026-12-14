// Engine support (green / yellow dots), "used by", and the team's Workshop selection.
import {
  BETA_KIT_MIN_OSIM,
  type CharacterCorrection,
  type CustomBuff,
  type CustomCharacter,
  EFFECT_EXTRAS_MIN_OSIM,
  type OptimizeJob,
  type TargetFormula,
  TEAM_CONDITIONS_MIN_OSIM,
  type Team,
  type WorkshopItem,
} from '@osim/core'
import { engineCharacterFacts } from '@osim/keymap'
import { disabledCons } from './corrections'
import { formulaStats, statLabel } from './keys'
import { buffNeedsExtension, engineCharacterOf, requirementLabel, usesEffectExtras, usesTeamConditions } from './lines'
import { validateWorkshopItem } from './schema'
import {
  overrideBetaIds,
  overrideUsesSet,
  setGroupAsBuff,
  setUsesEffectExtras,
  setUsesTeamConditions,
  usesMultiplierKeys,
} from './sets'
import {
  overrideUsesWeapon,
  weaponUsesEffectExtras,
  weaponUsesMultiplierKeys,
  weaponUsesTeamConditions,
} from './weapons'

/** The formula engine has no counterpart for this effect (simulation only). */
const noFormula = (stat: string, value: number) => formulaStats(stat, value).length === 0

/** ready = green · needs-extension / partial = yellow · unsupported = red · not-needed = green */
export type SupportStatus = 'ready' | 'needs-extension' | 'partial' | 'unsupported' | 'not-needed'

export interface SupportLine {
  status: SupportStatus
  reason: string
}

export interface EngineSupport {
  /** worst of the two sides: ready / needs-extension / unsupported */
  status: 'ready' | 'needs-extension' | 'unsupported'
  reason: string
  /** "Optimize by target" (formula engine) */
  formula: SupportLine
  /** gcsim simulation */
  simulation: SupportLine
}

const rank: Record<SupportStatus, number> = {
  ready: 0,
  'not-needed': 0,
  partial: 1,
  'needs-extension': 1,
  unsupported: 2,
}

const correctionBuffIds = (c: CharacterCorrection) => Object.values(c.cons ?? {}).flatMap((e) => e?.buffIds ?? [])

/** Where an item runs: the formula engine (optimize by target) and the simulation. */
export function engineSupport(
  item: WorkshopItem,
  opts: {
    engineHasOsim?: boolean | undefined
    engineHasCorrections?: boolean | undefined
    /** the engine is 0.4.0 or newer (reserved beta weapon keys); undefined = not known */
    engineHasBetaWeapons?: boolean | undefined
    /** the engine is 0.5.0 or newer (team conditions); undefined = not known */
    engineHasTeamConditions?: boolean | undefined
    /** the engine is 0.6.0 or newer (energy, All Elemental DMG Bonus, several moves); undefined = not known */
    engineHasEffectExtras?: boolean | undefined
    /** the engine is 0.6.0 or newer (opt-in beta kits of character fixes); undefined = not known */
    engineHasBetaKits?: boolean | undefined
  } = {},
): EngineSupport {
  const ext = opts.engineHasOsim === false ? ' This engine build does not have the extension.' : ''
  /** the "team conditions need 0.5.0" note of items that use them */
  const teamNote = (uses: boolean) =>
    uses
      ? ` Team conditions (region, team requirement, no-stack, extra trigger events, move filter, refresh) need extension ${TEAM_CONDITIONS_MIN_OSIM} or newer${
          opts.engineHasTeamConditions === false ? '; this engine build is older, so they are left out or reported' : ''
        }.`
      : ''
  /** the "energy / All Elemental DMG / several moves need 0.6.0" note of items that use them */
  const extrasNote = (uses: boolean) =>
    uses
      ? ` Energy restored, All Elemental DMG Bonus and several moves in one move filter need extension ${EFFECT_EXTRAS_MIN_OSIM} or newer${
          opts.engineHasEffectExtras === false ? '; this engine build is older, so they are left out or reported' : ''
        }.`
      : ''
  let formula: SupportLine
  let simulation: SupportLine
  switch (item.kind) {
    case 'enemy':
      formula = { status: 'ready', reason: 'Level and resistances are used directly.' }
      simulation = {
        status: 'ready',
        reason:
          item.hp !== 'infinite' && !item.endWhenDead
            ? 'Supported directly by the simulation engine. Finite HP without "end when dead" cannot be expressed, so HP is left out.'
            : 'Supported directly by the simulation engine (target lines).',
      }
      break
    case 'buff': {
      const ignored = item.effects.filter((e) => noFormula(e.stat, e.value)).map((e) => statLabel(e.stat))
      const triggered = item.timing.kind === 'triggered'
      const team = usesTeamConditions(item)
      const extras = usesEffectExtras(item)
      const req = item.requires
        ? ` The team condition (${requirementLabel(item.requires)}) is checked against the team.`
        : ''
      formula =
        ignored.length === 0
          ? {
              status: 'ready',
              reason: `${triggered ? 'Ready: treated as an "assumed active" condition at full stacks.' : 'Ready.'}${req}`,
            }
          : ignored.length === item.effects.length
            ? { status: 'unsupported', reason: `Not used by the formula engine: ${ignored.join(', ')}.` }
            : { status: 'partial', reason: `Ready, except ${ignored.join(', ')} (simulation only).${req}` }
      simulation = buffNeedsExtension(item)
        ? {
            status: 'needs-extension',
            reason: `Permanent buffs are converted to gcsim's own add stats lines. ${
              triggered
                ? 'This buff is triggered'
                : item.scope === 'enemy'
                  ? 'This is an enemy debuff'
                  : item.appliesTo === 'active'
                    ? 'This buff follows the on-field character'
                    : team
                      ? 'This buff uses team conditions'
                      : 'This buff uses stats or time windows add stats cannot express'
            }, so it needs the optimized-sim extension.${teamNote(team)}${extrasNote(extras)}${ext}`,
          }
        : { status: 'ready', reason: "Converted to gcsim's own add stats lines." }
      break
    }
    case 'target':
      formula = { status: 'ready', reason: 'Workshop buffs and enemies are read directly.' }
      simulation = { status: 'not-needed', reason: 'Not needed — formulas are evaluated directly.' }
      break
    case 'character': {
      const engine = engineCharacterOf(item)
      if (engine) {
        const name = engineCharacterFacts(engine)?.name ?? engine
        formula = {
          status: 'unsupported',
          reason: `Genshin Optimizer does not have ${name}, so the formula engine cannot compute this character; optimize by simulation. It still counts for teammates' team conditions (its engine region).`,
        }
        simulation = {
          status: 'ready',
          reason: `Simulated by the engine's built-in ${name}: its own kit, base stats, constellations and talents (beta data, estimates in the engine). Talents, frames and passives entered here are not used; the team setup (constellation, talent levels, weapon, set, stats) is. Needs no extension.`,
        }
        break
      }
      formula = {
        status: 'unsupported',
        reason: 'Custom characters are not in the formula engine yet; optimize them by simulation.',
      }
      simulation = {
        status: 'needs-extension',
        reason: `Runs on optimized-sim's generic character module. Action durations and particles come from the values you enter; not as exact as real characters.${ext}`,
      }
      break
    }
    case 'artifactSet': {
      const groups = [...item.bonuses[2], ...item.bonuses[4]]
      const effects = groups.flatMap((g) => g.effects)
      const textOnly = groups.filter((g) => g.effects.length === 0).length
      const ignored = [...new Set(effects.filter((e) => noFormula(e.stat, e.value)).map((e) => statLabel(e.stat)))]
      const triggered = groups.some((g) => g.timing.kind === 'triggered' && g.effects.length > 0)
      const textNote = textOnly
        ? ` ${textOnly} ${textOnly === 1 ? 'part has' : 'parts have'} game text only (not simulated).`
        : ''
      formula =
        effects.length === 0
          ? { status: 'unsupported', reason: `No effects to compute yet.${textNote}` }
          : ignored.length === 0
            ? {
                status: 'ready',
                reason: `${triggered ? 'Ready: triggered parts count as active at full stacks.' : 'Ready.'}${textNote}`,
              }
            : ignored.length === new Set(effects.map((e) => statLabel(e.stat))).size
              ? { status: 'unsupported', reason: `Not used by the formula engine: ${ignored.join(', ')}.${textNote}` }
              : { status: 'partial', reason: `Ready, except ${ignored.join(', ')} (simulation only).${textNote}` }
      const team = setUsesTeamConditions(item)
      const needsExt =
        team || groups.some((g) => g.effects.length > 0 && buffNeedsExtension(setGroupAsBuff(g, 'wearer')))
      const mv = usesMultiplierKeys(item)
        ? ' Talent-multiplier and separate-multiplier effects need extension 0.3.0 or newer.'
        : ''
      simulation = needsExt
        ? {
            status: 'needs-extension',
            reason: `Each wearer gets the bonus as osim_buff lines (triggered, team or enemy parts need the optimized-sim extension).${mv}${teamNote(team)}${extrasNote(setUsesEffectExtras(item))}${ext}${textNote}`,
          }
        : effects.length === 0
          ? { status: 'unsupported', reason: `Nothing to simulate yet.${textNote}` }
          : { status: 'ready', reason: `Each wearer gets the bonus as gcsim's own add stats lines.${textNote}` }
      break
    }
    case 'weapon': {
      const groups = item.passive
      const effects = groups.flatMap((g) => g.effects)
      const textOnly = groups.filter((g) => g.effects.length === 0).length
      const ignored = [...new Set(effects.filter((e) => noFormula(e.stat, e.values[0])).map((e) => statLabel(e.stat)))]
      const triggered = groups.some((g) => g.timing.kind === 'triggered' && g.effects.length > 0)
      const textNote = textOnly
        ? ` ${textOnly} passive ${textOnly === 1 ? 'part has' : 'parts have'} game text only (not simulated).`
        : ''
      const statsNote = 'Base ATK and the secondary stat replace the equipped weapon.'
      formula =
        ignored.length === 0
          ? {
              status: 'ready',
              reason: `${statsNote}${triggered ? ' Triggered passive parts count as active at full stacks.' : ''}${textNote}`,
            }
          : ignored.length === new Set(effects.map((e) => statLabel(e.stat))).size
            ? {
                status: 'partial',
                reason: `${statsNote} The passive is not used by the formula engine: ${ignored.join(', ')} (simulation only).${textNote}`,
              }
            : {
                status: 'partial',
                reason: `${statsNote} Passive ready, except ${ignored.join(', ')} (simulation only).${textNote}`,
              }
      const mv = weaponUsesMultiplierKeys(item)
        ? ' Talent-multiplier and separate-multiplier effects need extension 0.3.0 or newer.'
        : ''
      const old =
        opts.engineHasBetaWeapons === false ? ' This engine build is older than 0.4.0 and cannot run it.' : ext
      simulation = {
        status: 'needs-extension',
        reason: `Runs as the engine's generic ${item.weaponType} (optimized-sim extension 0.4.0 or newer) with this base ATK and secondary stat at Lv 90; the passive becomes osim_buff lines per wielder at the chosen refinement.${mv}${teamNote(weaponUsesTeamConditions(item))}${extrasNote(weaponUsesEffectExtras(item))}${old}${textNote}`,
      }
      break
    }
    case 'correction': {
      const formulaParts =
        item.base !== undefined || item.ascensionStat !== undefined || Object.keys(item.talents ?? {}).length > 0
      const simOnly =
        item.energyCost !== undefined || disabledCons(item).length > 0 || correctionBuffIds(item).length > 0
      // the beta kit is simulation only: the formula keeps GO's (live) kit
      const kit = item.betaKit === true
      const kitNote = kit ? ' The beta kit is simulation only: the formula keeps the live kit.' : ''
      formula = !formulaParts
        ? simOnly
          ? {
              status: 'unsupported',
              reason: `Energy cost, switched-off constellations and constellation effects are simulation only.${kitNote}`,
            }
          : kit
            ? { status: 'unsupported', reason: kitNote.trim() }
            : { status: 'ready', reason: 'Nothing changed yet.' }
        : simOnly || kit
          ? {
              status: 'partial',
              reason: `Base stats, ascension stat and talent tables apply; ${
                simOnly ? 'energy cost and constellation changes are simulation only.' : 'the rest is simulation only.'
              }${kitNote}`,
            }
          : {
              status: 'ready',
              reason: 'Base stats, ascension stat and talent tables apply (talent tables where they match GO’s data).',
            }
      const old =
        opts.engineHasCorrections === false
          ? ' This engine build is older than 0.2.0 and cannot apply it.'
          : kit && opts.engineHasBetaKits === false
            ? ` This engine build is older than ${BETA_KIT_MIN_OSIM} and cannot run the beta kit: teams with the character report it instead of running.`
            : ext
      simulation = {
        status: 'needs-extension',
        reason: `Sent to the engine as a character correction (optimized-sim extension 0.2.0 or newer), for every team with the character.${
          kit ? ` Simulated with the engine's beta kit (extension ${BETA_KIT_MIN_OSIM} or newer).` : ''
        }${old}`,
      }
      break
    }
  }
  const worst = rank[formula.status] >= rank[simulation.status] ? formula : simulation
  const status = rank[worst.status] === 0 ? 'ready' : rank[worst.status] === 1 ? 'needs-extension' : 'unsupported'
  // a custom character "works" (simulation) even though the formula side is missing
  if (item.kind === 'character' && engineCharacterOf(item))
    return { status: 'ready', reason: simulation.reason, formula, simulation }
  if (item.kind === 'character' || item.kind === 'correction' || item.kind === 'weapon')
    return { status: 'needs-extension', reason: simulation.reason, formula, simulation }
  return { status, reason: worst.reason, formula, simulation }
}

export interface UsedBy {
  teams: Team[]
  /** target formulas that assume this buff / enemy */
  targets: TargetFormula[]
  /** custom characters whose passives use this buff */
  characters: CustomCharacter[]
  /** optimizer jobs that use this target formula */
  jobs: OptimizeJob[]
  /** character corrections that add this buff to a constellation */
  corrections: CharacterCorrection[]
}

/** Teams, target formulas, custom characters (and optimizer jobs) that use an item. */
export function usedBy(
  item: Pick<WorkshopItem, 'id' | 'kind'>,
  teams: readonly Team[],
  opts: { items?: readonly WorkshopItem[] | undefined; jobs?: readonly OptimizeJob[] | undefined } = {},
): UsedBy {
  const items = opts.items ?? []
  const id = item.id
  const out: UsedBy = { teams: [], targets: [], characters: [], jobs: [], corrections: [] }
  switch (item.kind) {
    case 'enemy':
      out.teams = teams.filter((t) => t.workshop.enemyId === id)
      out.targets = items.filter((i): i is TargetFormula => i.kind === 'target' && i.assumptions.enemyId === id)
      break
    case 'buff': {
      // characters bound to an engine character attach no passive buffs
      out.characters = items.filter(
        (i): i is CustomCharacter =>
          i.kind === 'character' && !engineCharacterOf(i) && i.passives.some((p) => p.buffId === id),
      )
      out.corrections = items.filter(
        (i): i is CharacterCorrection =>
          i.kind === 'correction' && i.status === 'active' && correctionBuffIds(i).includes(id),
      )
      const viaChar = new Set(out.characters.map((c) => c.id))
      const viaFix = new Set<string>(out.corrections.map((c) => c.character))
      out.teams = teams.filter(
        (t) =>
          t.workshop.buffIds.includes(id) ||
          t.workshop.customCharacterIds.some((c) => viaChar.has(c)) ||
          t.members.some((m) => viaChar.has(m.slice('custom:'.length)) || viaFix.has(m)),
      )
      out.targets = items.filter((i): i is TargetFormula => i.kind === 'target' && i.assumptions.buffIds.includes(id))
      break
    }
    case 'character':
      out.teams = teams.filter((t) => t.workshop.customCharacterIds.includes(id) || t.members.includes(`custom:${id}`))
      break
    case 'target':
      out.jobs = (opts.jobs ?? []).filter(
        (j) => j.targetId === `workshop:${id}` || j.prefilter?.targetId === `workshop:${id}`,
      )
      break
    case 'artifactSet':
      // members' set overrides (a GO set it stands in for is global and depends on the inventory: not listed)
      out.teams = teams.filter((t) => t.members.some((m) => overrideUsesSet(t.setOverrides?.[m], id)))
      break
    case 'weapon':
      // members' weapon overrides (a GO weapon it stands in for is global and depends on the inventory: not listed)
      out.teams = teams.filter((t) => t.members.some((m) => overrideUsesWeapon(t.weaponOverrides?.[m], id)))
      break
    case 'correction': {
      // global: every team with the character (the item itself may be off; callers check the status)
      const c = items.find((i): i is CharacterCorrection => i.kind === 'correction' && i.id === id)
      const character = (item as Partial<CharacterCorrection>).character ?? c?.character
      if (character) out.teams = teams.filter((t) => t.members.includes(character))
      break
    }
  }
  return out
}

/**
 * The Workshop items a team uses: its enemy, buffs, custom characters (selected or members),
 * the buffs those characters' passives link to, and the beta artifact sets / beta weapons of its members' set and
 * weapon overrides. Pass the result to workshopConfigLines / workshopCustomContent (beta sets and weapons produce no
 * lines there; config-gen expands them per wearer).
 */
export function teamWorkshopItems(
  team: Pick<Team, 'members' | 'workshop'> & Partial<Pick<Team, 'setOverrides' | 'weaponOverrides'>>,
  all: readonly WorkshopItem[],
): WorkshopItem[] {
  const byId = new Map(all.map((i) => [i.id, i]))
  const ids = new Set<string>()
  if (team.workshop.enemyId) ids.add(team.workshop.enemyId)
  for (const b of team.workshop.buffIds) ids.add(b)
  for (const c of team.workshop.customCharacterIds) ids.add(c)
  for (const m of team.members) if (m.startsWith('custom:')) ids.add(m.slice('custom:'.length))
  for (const m of team.members) for (const id of overrideBetaIds(team.setOverrides?.[m])) ids.add(id)
  for (const m of team.members) {
    const w = team.weaponOverrides?.[m]
    if (w) ids.add(w.weaponId)
  }
  for (const id of [...ids]) {
    const it = byId.get(id)
    // a character bound to an engine character uses the engine's own passives, not linked buffs
    if (it?.kind === 'character' && !engineCharacterOf(it)) for (const p of it.passives) if (p.buffId) ids.add(p.buffId)
  }
  return [...ids].map((id) => byId.get(id)).filter((i): i is WorkshopItem => !!i)
}

/** Whether an item may be marked active (valid, references resolved). */
export function canActivate(item: WorkshopItem, items?: readonly WorkshopItem[]): boolean {
  return validateWorkshopItem(item, { items }).ok
}

/** Short description of a buff's kind for lists: "team buff", "character buff", "enemy debuff". */
export function buffKindLabel(b: Pick<CustomBuff, 'scope'>): string {
  return b.scope === 'team' ? 'team buff' : b.scope === 'enemy' ? 'enemy debuff' : 'character buff'
}
