// Where a buff of the hit breakdown comes from, with app names: Workshop items (beta sets / weapons / buffs, keys
// `osim-…`, engine/OSIM.md §7), an optional engine mod-key map, then @osim/results' heuristic over the sample's team.
import type { CustomArtifactSet, CustomWeapon, MemberKey, Team, WorkshopItem } from '@osim/core'
import { artifactSetName } from '@osim/inventory'
import { fromGcsimArtifactSet } from '@osim/keymap'
import {
  type BuffSourceInfo,
  type BuffSourceResolver,
  buffPart,
  canonicalCharacterKey,
  chainBuffSources,
  type EngineBuffSource,
  elementName,
  prettyBuffKey,
  type ResultMember,
  sampleBuffSources,
} from '@osim/results'
import { membersUsingSet, membersUsingWeapon } from '@osim/workshop'
import { resultCharacterName, weaponDisplayName } from './members'

/**
 * Engine mod key → what it belongs to (gcsim key of the character / weapon / set / resonance element, `part` e.g.
 * "c2", "burst"): `engineBuffSource` from @osim/results (table generated from engine/), passed as `engineSource`.
 */
export type EngineBuffLookup = (modKey: string) => EngineBuffSource | undefined

/** "celestialgift" → "Celestial Gift" (GO name when the set maps to one). */
export function setDisplayName(gcsimKey: string): string {
  const go = fromGcsimArtifactSet(gcsimKey)
  return go ? artifactSetName(go) : prettyBuffKey(gcsimKey)
}

const PART_LABELS: Readonly<Record<string, string>> = {
  attack: 'Normal attack',
  charge: 'Charged attack',
  plunge: 'Plunging attack',
  skill: 'Skill',
  burst: 'Burst',
  passive: 'Passive',
  cons: 'Constellation',
}

/** "c2" → "C2", "a0" → "A0", "4pc" stays, "burst" → "Burst", anything else prettified. */
function partLabel(part: string | undefined): string | undefined {
  if (!part) return undefined
  if (/^[ca]\d$/i.test(part)) return part.toUpperCase()
  if (/^\d+pc$/i.test(part)) return part.toLowerCase()
  return PART_LABELS[part.toLowerCase()] ?? prettyBuffKey(part)
}

function holderInfo(
  members: readonly ResultMember[],
  indexes: number[],
): Pick<BuffSourceInfo, 'charIndex'> & { names: string } {
  const names = indexes.map((i) => members[i]?.name ?? `#${i + 1}`).join(', ')
  const only = indexes.length === 1 ? indexes[0] : undefined
  return { names, ...(only !== undefined ? { charIndex: only } : {}) }
}

const pickIndex = (h: { charIndex?: number }) => (h.charIndex !== undefined ? { charIndex: h.charIndex } : {})

const withNames = (head: string, names: string) => (names ? `${head} · ${names}` : head)

/** Engine map (when given) → display names. */
function engineSources(engine: EngineBuffLookup, members: readonly ResultMember[]): BuffSourceResolver {
  return (key) => {
    const src = engine(key)
    if (!src) return undefined
    // no part from the map: the one the key names ("durin-c2-electro" → C2, "ts-4pc" → 4pc)
    const detail = partLabel(src.part) ?? (src.owner === 'resonance' ? undefined : buffPart(key))
    const extra = detail ? { detail } : {}
    switch (src.owner) {
      case 'character': {
        const canonical = canonicalCharacterKey(src.key)
        const i = members.findIndex((m) => m.key === canonical)
        const m = members[i]
        return m
          ? { owner: 'character', label: m.name, charIndex: i, ...extra }
          : { owner: 'character', label: resultCharacterName(src.key), ...extra }
      }
      case 'weapon': {
        const h = holderInfo(
          members,
          members.flatMap((m, i) => (m.weapon.key === src.key ? [i] : [])),
        )
        return { owner: 'weapon', label: withNames(weaponDisplayName(src.key), h.names), ...extra, ...pickIndex(h) }
      }
      case 'set': {
        const h = holderInfo(
          members,
          members.flatMap((m, i) => ((m.sets[src.key] ?? 0) >= 2 ? [i] : [])),
        )
        return { owner: 'set', label: withNames(setDisplayName(src.key), h.names), ...extra, ...pickIndex(h) }
      }
      case 'resonance':
        return { owner: 'resonance', label: `${elementName(src.key)} resonance`, ...extra }
    }
    return undefined
  }
}

// Workshop keys (engine/OSIM.md §7): `osim-<buffId>[@<target>][#<owner>][-atk|-cd|-e<n>[-<element>]]`, stack keys
// `osim-stack-<stackKey>…`. Beta set groups: buff id `<setId>.<2|4>.<i>@<member>`, stack key `<setId>.<2|4>.<i>`;
// beta weapon groups: `<weaponId>.r<R>.<i>@<member>`, stack key `<weaponId>.<i>`. Workshop ids may contain "-" and
// "_" (nanoid), so items are found by prefix (`osim-<id>.`, `osim-<id>@` …) and members by the team's member keys.
const STACK = 'osim-stack-'
/** what follows a set / weapon id: `.<2|4>.<i>` or `.r<R>.<i>` / `.<i>`, then the rest (`@<member>…`, `-atk` …) */
const SET_REST = /^\.([24])\.(\d+)(.*)$/
const WEAPON_REST = /^\.(?:r[1-5]\.)?(\d+)(.*)$/
/** end of a Workshop buff id inside a mod key */
const ID_END = /^(?:$|[@#.]|-atk|-cd|-e\d)/

/** A group's own title when its text starts with one ("Adeptal Melody: when using …" → "Adeptal Melody"). */
export function groupTitle(text: string | undefined): string | undefined {
  const m = /^\s*([^:.\n]{2,40}):\s/.exec(text ?? '')
  return m?.[1]?.trim() || undefined
}

/** Workshop items behind `osim-…` keys; any other key is left to the next resolver. */
function workshopSources(
  items: readonly WorkshopItem[],
  members: readonly ResultMember[],
  team: Team | null | undefined,
): BuffSourceResolver {
  // longest ids first, so an id that starts like another one cannot shadow it
  const sorted = [...items].sort((a, b) => b.id.length - a.id.length)
  const memberKeys = members
    .map((m) => m.member)
    .filter((m): m is string => !!m)
    .sort((a, b) => b.length - a.length)
  /** holders: the member named after "@" in the rest of the key, else `fallback` (the team's overrides) */
  const holders = (rest: string, fallback: () => MemberKey[]) => {
    const named = rest.startsWith('@') ? memberKeys.find((m) => rest.startsWith(`@${m}`)) : undefined
    const keys: string[] = named ? [named] : fallback()
    return holderInfo(
      members,
      keys.map((k) => members.findIndex((x) => x.member === k)).filter((i) => i >= 0),
    )
  }
  return (key) => {
    if (!key.startsWith('osim-')) return undefined
    const body = key.startsWith(STACK) ? key.slice(STACK.length) : key.slice('osim-'.length)
    for (const item of sorted) {
      if (!body.startsWith(item.id)) continue
      const after = body.slice(item.id.length)
      if (item.kind === 'artifactSet') {
        const m = SET_REST.exec(after)
        if (!m) continue
        const s = item as CustomArtifactSet
        const part = Number(m[1]) as 2 | 4
        const index = Number(m[2])
        const h = holders(m[3] ?? '', () => (team ? membersUsingSet(team, s.id) : []))
        const many = (s.bonuses[part]?.length ?? 0) > 1
        return {
          owner: 'set',
          label: withNames(s.name, h.names),
          detail: `${part}pc · Workshop`,
          name: groupTitle(s.bonuses[part]?.[index]?.text) ?? `${part}-piece bonus${many ? ` (${index + 1})` : ''}`,
          ...pickIndex(h),
        }
      }
      if (item.kind === 'weapon') {
        const m = WEAPON_REST.exec(after)
        if (!m) continue
        const w = item as CustomWeapon
        const index = Number(m[1])
        const h = holders(m[2] ?? '', () => (team ? membersUsingWeapon(team, w.id) : []))
        const many = w.passive.length > 1
        return {
          owner: 'weapon',
          label: withNames(w.name, h.names),
          detail: 'Workshop',
          name: groupTitle(w.passive[index]?.text) ?? `${w.passiveName || 'Passive'}${many ? ` (${index + 1})` : ''}`,
          ...pickIndex(h),
        }
      }
      if (ID_END.test(after)) return { owner: 'workshop', label: 'Workshop buff', name: item.name }
    }
    // a Workshop buff with its own stack key
    if (key.startsWith(STACK)) {
      const sk = key.slice(STACK.length)
      const b = items.find(
        (i) => i.kind === 'buff' && i.stackKey && (sk === i.stackKey || sk.startsWith(`${i.stackKey}-`)),
      )
      if (b) return { owner: 'workshop', label: 'Workshop buff', name: b.name }
    }
    return { owner: 'workshop', label: 'Workshop' }
  }
}

export interface ResultBuffSourceOptions {
  /** the debug iteration (its team, weapons and sets) */
  sample: unknown
  members: readonly ResultMember[]
  team?: Team | null | undefined
  /** Workshop items (all kinds), for `osim-…` keys */
  items?: readonly WorkshopItem[] | undefined
  /** engine mod key → owner; when it does not know a key, the sample heuristic still runs */
  engineSource?: EngineBuffLookup | undefined
}

/** Source of every buff key of the hit breakdown: Workshop → engine map → sample heuristic. */
export function resultBuffSources(opts: ResultBuffSourceOptions): BuffSourceResolver {
  const { members } = opts
  return chainBuffSources(
    workshopSources(opts.items ?? [], members, opts.team),
    opts.engineSource ? engineSources(opts.engineSource, members) : undefined,
    sampleBuffSources(opts.sample, {
      names: (i) => members[i]?.name ?? `#${i + 1}`,
      weaponName: weaponDisplayName,
      setName: setDisplayName,
    }),
  )
}

/** Display name of a buff: the resolver's name (Workshop items) or the prettified key. */
export function buffName(key: string, kind: Parameters<BuffSourceResolver>[1], source: BuffSourceInfo | undefined) {
  return source?.name ?? prettyBuffKey(key, kind)
}
