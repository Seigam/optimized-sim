// View model of the Results screen's "Stats at the start" card (and the CRIT Rate note the team Overview's Workshop
// member chips share): each member's stats when the simulation starts, from gcsim's snapshot (@osim/results
// startStats.ts). Pure: no React.
import { DMG_ELEMENTS, type DmgElement, type ResultMember, type StartStats } from '@osim/results'
import { fmtInt, fmtPct } from './format'

/** The part of a CRIT Rate (fraction) above 100%, or undefined when it is not above (below 0.05% counts as not). */
export function critExcess(cr: number): number | undefined {
  const over = cr - 1
  return over >= 0.0005 ? over : undefined
}

/** "1.7% over 100% at the start" */
export const critExcessNote = (over: number): string => `${fmtPct(over)} over 100% at the start`

/** The tooltip of a CRIT Rate above 100%. */
export const critExcessTitle = (over: number): string =>
  `${critExcessNote(over)}: the part over 100% does nothing (buffs that start later only add to it)`

const label = (e: DmgElement) => e[0]?.toUpperCase() + e.slice(1)
const isDmgElement = (e: string): e is DmgElement => (DMG_ELEMENTS as readonly string[]).includes(e)

export interface DmgBonusCell {
  /** the element shown: the member's own, or physical for a member built for physical damage */
  element: DmgElement
  /** "Hydro" */
  label: string
  /** "46.6%" */
  value: string
  /** "+12.0% all" when the member has DMG Bonus for every hit */
  note: string | undefined
  /** every non-zero DMG Bonus: "Hydro DMG Bonus 46.6% · DMG Bonus on every hit 12.0%" */
  title: string
}

/**
 * The DMG Bonus to show for a member of element `element` (gcsim's result element): that element's, except for a
 * member with no bonus of its element but a physical one (a physical build) — and physical for anything that is not
 * an element.
 */
export function dmgBonusOf(start: StartStats, element: string): DmgBonusCell {
  const own: DmgElement = isDmgElement(element) ? element : 'physical'
  const shown: DmgElement = own !== 'physical' && start.dmg[own] === 0 && start.dmg.physical > 0 ? 'physical' : own
  const parts = [`${label(shown)} DMG Bonus ${fmtPct(start.dmg[shown])}`]
  for (const e of DMG_ELEMENTS)
    if (e !== shown && start.dmg[e] !== 0) parts.push(`${label(e)} DMG Bonus ${fmtPct(start.dmg[e])}`)
  if (start.allDmg !== 0) parts.push(`DMG Bonus on every hit ${fmtPct(start.allDmg)}`)
  return {
    element: shown,
    label: label(shown),
    value: fmtPct(start.dmg[shown]),
    note: start.allDmg !== 0 ? `${start.allDmg > 0 ? '+' : '−'}${fmtPct(Math.abs(start.allDmg))} all` : undefined,
    title: parts.join(' · '),
  }
}

export interface StartStatsRow {
  member: ResultMember
  /** false: the result has no start stats for this member (the cells say "—") */
  known: boolean
  hp: string
  atk: string
  def: string
  /** "Base HP 12,397" (tooltips of HP / ATK / DEF) */
  baseTitles: { hp: string; atk: string; def: string } | undefined
  em: string
  er: string
  cr: string
  /** "1.7% over 100% at the start" when CRIT Rate is above 100% */
  crOver: string | undefined
  crTitle: string | undefined
  cd: string
  dmg: DmgBonusCell | undefined
  heal: string
}

export interface StartStatsTable {
  rows: StartStatsRow[]
  /** some member has a Healing Bonus (the column is shown) */
  showHeal: boolean
}

const NONE = '—'

/** The card's rows, in the result's order; undefined when no member has start stats (an older result). */
export function startStatsTable(members: readonly ResultMember[]): StartStatsTable | undefined {
  if (!members.some((m) => m.start)) return undefined
  const rows = members.map((member): StartStatsRow => {
    const s = member.start
    if (!s)
      return {
        member,
        known: false,
        hp: NONE,
        atk: NONE,
        def: NONE,
        baseTitles: undefined,
        em: NONE,
        er: NONE,
        cr: NONE,
        crOver: undefined,
        crTitle: undefined,
        cd: NONE,
        dmg: undefined,
        heal: NONE,
      }
    const over = critExcess(s.cr)
    return {
      member,
      known: true,
      hp: fmtInt(s.hp),
      atk: fmtInt(s.atk),
      def: fmtInt(s.def),
      baseTitles: {
        hp: `Base HP ${fmtInt(s.baseHp)}`,
        atk: `Base ATK ${fmtInt(s.baseAtk)} (character + weapon)`,
        def: `Base DEF ${fmtInt(s.baseDef)}`,
      },
      em: fmtInt(s.em),
      er: fmtPct(s.er),
      cr: fmtPct(s.cr),
      crOver: over !== undefined ? critExcessNote(over) : undefined,
      crTitle: over !== undefined ? critExcessTitle(over) : undefined,
      cd: fmtPct(s.cd),
      dmg: dmgBonusOf(s, member.element),
      heal: fmtPct(s.heal),
    }
  })
  return { rows, showHeal: members.some((m) => (m.start?.heal ?? 0) > 0) }
}
