// Test helpers (not exported from the package index): Workshop items used by several packages' tests.
// Import as `@osim/workshop/testing`.
import type {
  CustomArtifactSet,
  CustomCharacter,
  CustomWeapon,
  SetBonusEffect,
  SetBonusTrigger,
  WeaponPassiveEffect,
} from '@osim/core'
import { newEngineCharacter } from './templates'

/** GI 7.4 beta character Pingmo as a saved Workshop character bound to the engine's `pingmo` (id `wsc_pingmo`). */
export function pingmoCharacter(patch: Partial<CustomCharacter> = {}): CustomCharacter {
  return {
    ...newEngineCharacter('pingmo'),
    id: 'wsc_pingmo',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    source: 'GI 7.4 beta (v7.3.50)',
    ...patch,
  }
}

/** GI 7.4 beta set Empyrean Sojourn, 4-piece, second part: the Contract (= Liyue) team buff. */
export const EMPYREAN_SOJOURN_4PC_TEXT =
  "When the party's Contract level is at least Level 2, after the equipping character uses an Elemental Skill or Elemental Burst, all nearby party members under the effects of Contract have their DMG dealt increased by 30% for 7s. When an Elemental Skill hits an opponent, the duration of this effect is refreshed. This effect can be triggered even when the equipping character is off-field. DMG Bonuses provided by Artifact Sets with the same name do not stack."

/** The three effect groups of Empyrean Sojourn ("Contract" modelled as region Liyue). */
export function empyreanSojournBonuses(): { 2: SetBonusEffect[]; 4: SetBonusEffect[] } {
  return {
    2: [
      {
        text: 'Energy Recharge +20%.',
        scope: 'character',
        appliesTo: 'wearer',
        effects: [{ stat: 'enerRech_', value: 20 }],
        timing: { kind: 'permanent' },
      },
    ],
    4: [
      {
        text: "Increases the equipping character's Elemental Skill and Elemental Burst DMG by 25%.",
        scope: 'character',
        appliesTo: 'wearer',
        effects: [
          { stat: 'skill_dmg_', value: 25 },
          { stat: 'burst_dmg_', value: 25 },
        ],
        timing: { kind: 'permanent' },
      },
      {
        text: EMPYREAN_SOJOURN_4PC_TEXT,
        scope: 'team',
        appliesTo: { region: 'liyue' },
        effects: [{ stat: 'dmg_', value: 30 }],
        timing: {
          kind: 'triggered',
          trigger: { event: 'skill', alsoOn: ['burst'], by: 'wearer' },
          durationS: 7,
          cooldownS: 0,
          maxStacks: 1,
          refresh: 'reset',
          refreshOn: { event: 'damage', by: 'wearer', move: 'skill' },
        },
        requires: { region: 'liyue', atLeast: 2 },
        noStack: true,
      },
    ],
  }
}

/** The trigger of Adeptal Cadence and its energy: any party member's Normal / Charged / Plunging Attack hits an enemy. */
const cadenceTrigger = (): SetBonusTrigger => ({ event: 'damage', by: 'any', move: ['normal', 'charged', 'plunging'] })

/**
 * The three passive groups of Pingmo's GI 7.4 beta signature polearm: (a) Adeptal Melody, ATK +20–40% for 20 s after
 * the wielder's skill or burst; (b) Adeptal Cadence, All Elemental DMG +20–48% for 4 s (once every 2 s) when any party
 * member's Normal / Charged / Plunging Attack hits; (c) the wielder regenerates 2 Energy on the same hits. A Liyue
 * wielder shares (a) and (b) with the whole party (`widenIfWearerFrom`), not the energy.
 */
export function pingmoPolearmPassive(): WeaponPassiveEffect[] {
  return [
    {
      text: 'After the equipping character uses an Elemental Skill or Elemental Burst, ATK is increased by 20% for 20s (Adeptal Melody).',
      scope: 'character',
      appliesTo: 'wearer',
      widenIfWearerFrom: 'liyue',
      effects: [{ stat: 'atk_', values: [20, 25, 30, 35, 40] }],
      timing: {
        kind: 'triggered',
        trigger: { event: 'skill', alsoOn: ['burst'], by: 'wearer' },
        durationS: 20,
        cooldownS: 0,
        maxStacks: 1,
        refresh: 'reset',
      },
      noStack: true,
    },
    {
      text: "When any party member's Normal, Charged or Plunging Attacks hit an opponent, the equipping character gains Adeptal Cadence: All Elemental DMG Bonus +20% for 4s. Once every 2s. If the equipping character is from Liyue, nearby party members also receive 100% of Adeptal Melody's and Adeptal Cadence's bonuses.",
      scope: 'character',
      appliesTo: 'wearer',
      widenIfWearerFrom: 'liyue',
      effects: [{ stat: 'elemental_dmg_', values: [20, 27, 34, 41, 48] }],
      timing: {
        kind: 'triggered',
        trigger: cadenceTrigger(),
        durationS: 4,
        cooldownS: 2,
        maxStacks: 1,
        refresh: 'reset',
      },
      noStack: true,
    },
    {
      text: 'On the same hits, the equipping character regenerates 2 Energy (once every 2s).',
      scope: 'character',
      appliesTo: 'wearer',
      effects: [{ stat: 'energy', values: [2, 2, 2, 2, 2] }],
      timing: {
        kind: 'triggered',
        trigger: cadenceTrigger(),
        durationS: 0.1,
        cooldownS: 2,
        maxStacks: 1,
        refresh: 'reset',
      },
      noStack: true,
    },
  ]
}

/** Pingmo's GI 7.4 beta signature polearm as a saved, active Workshop beta weapon (id `wsw_pingmo_polearm`). */
export function pingmoPolearm(patch: Partial<CustomWeapon> = {}): CustomWeapon {
  return {
    kind: 'weapon',
    id: 'wsw_pingmo_polearm',
    name: "Pingmo's polearm",
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    source: 'GI 7.4 beta',
    verified: false,
    notes: '',
    status: 'active',
    weaponType: 'polearm',
    rarity: 5,
    baseAtk: 674.33,
    substat: { key: 'critRate_', value: 22.05 },
    passiveName: 'Adeptal Melody / Adeptal Cadence',
    passive: pingmoPolearmPassive(),
    ...patch,
  }
}

/** Empyrean Sojourn as a saved, active Workshop beta set (id `wsa_empyrean`). */
export function empyreanSojourn(patch: Partial<CustomArtifactSet> = {}): CustomArtifactSet {
  return {
    kind: 'artifactSet',
    id: 'wsa_empyrean',
    name: 'Empyrean Sojourn',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    source: 'GI 7.4 beta',
    verified: false,
    notes: '',
    status: 'active',
    rarity: 5,
    bonuses: empyreanSojournBonuses(),
    ...patch,
  }
}
