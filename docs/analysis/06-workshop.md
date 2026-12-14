# 06 · Workshop: custom content

Purpose: to try beta leaks and arbitrary ideas **in both the formula and the simulation** before they reach the game.

## 1. Common properties

Every Workshop item:
- `id`, `name`, `kind`, `version` (increments on every save), `createdAt`, `updatedAt`
- `source`: free text ("6.x beta notes") + `verified: boolean` (shown as an "unverified" label in the UI)
- `notes`: free note
- `usedBy`: which teams / targets use it (computed)
- **Versioning:** runs write the content version into the fingerprint; when the content changes, results that use it become "out of date".
- **Sharing:** if the "Hide beta content in shared links" setting is on, content with `verified: false` is not included in shared links.

## 2. Kinds and engine mapping

| Kind | Formula engine (by target) | Simulation (gcsim) | v1? |
| --- | --- | --- | --- |
| Custom enemy | Level and resistances go into the formula | **Built-in**: `target` lines | Yes |
| Permanent, unconditional buff | Fixed modifier in Pando | **Built-in**: `add stats` line | Yes |
| Target formula | Combination of Pando nodes | Not needed | Yes |
| Triggered buff (character) | Condition switch ("assume active") | **Extension**: `osim_buff` | Later phase |
| Team buff | Condition switch | **Extension** | Later phase |
| Enemy debuff (DEF/resistance reduction) | Enemy modifier in Pando | **Extension** (permanent resistance reduction can also be written to the `target` line) | Partial |
| Custom character | Pando page generated from data | **Extension**: generic character module | Later phase |
| Custom character bound to an engine character (`engineCharacter`, e.g. GI 7.4 beta Pingmo: in the engine, not in GO) | Not computed (GO lacks the character); counts by its engine region for teammates' team conditions | **Built-in**: the engine's own character (`pingmo char …` lines, no slot, no extension) | Yes (working copy) |
| Custom artifact set (beta) | Set counts replaced, set effects as buffs (region selectors and team conditions checked against the team; a no-stack group counts once per character) | Extension (`osim_buff` per wearer; team conditions ≥ 0.5.0) | Yes (working copy) |
| Custom weapon (beta) | Weapon replaced: Lv 90 base ATK + substat, passive as buffs (same team-condition rules) | Extension (`osimweapon<type>` keys + `osim_buff` per wearer; team conditions ≥ 0.5.0; energy / All Elemental DMG / several moves ≥ 0.6.0) | Yes (working copy) |
| Character fix (`CharacterCorrection`, §6a), incl. the engine's opt-in **beta kit** | Base / ascension stats and matched talent tables; the beta kit is simulation only | Extension: corrections ≥ 0.2.0; beta kit ≥ 0.6.0 | Yes (working copy) |

In the UI this distinction is shown with the dot color: green = ready, yellow = needs the optimized-sim extension.

## 3. Custom enemy (`CustomEnemy`)

```ts
CustomEnemy {
  level: number                      // 100
  hp: number | 'infinite'            // infinite HP = gcsim damage mode off
  targets: { x: number; y: number; radius: number }[]   // position map
  resist: Record<Element | 'physical', number>          // 0.1 = 10%
  freezeResist: number
  particles?: { threshold: number; element?: Element }
  endWhenDead: boolean
}
```

Translation to gcsim: one line per target; the base resistance is written with `resist=`, and elements that differ are written additionally (gcsim **adds** element resistance on top of the base: Electro 20% → `resist=0.1 electro=0.1`).

## 4. Buff (`CustomBuff`)

```ts
CustomBuff {
  scope: 'character' | 'team' | 'enemy'
  appliesTo: 'all' | { element: Element } | 'active' | { character: CharacterKey } | { region: Region }
  effects: { stat: StatKey | 'dmg_bonus' | 'def_shred' | 'res_shred'; value: number; window?: { fromS: number; toS: number } }[]
  timing:
    | { kind: 'permanent' }
    | { kind: 'triggered'; trigger: Trigger; durationS: number; cooldownS: number; maxStacks: number; refresh: 'reset' | 'extend' | 'ignore';
        refreshOn?: Trigger }                       // ≥ 0.5.0
  requires?: { region: Region; atLeast: 1..4 }     // team condition, ≥ 0.5.0
  stackKey?: string                                 // same key → no stacking, ≥ 0.5.0
}
Trigger = { event: 'burst' | 'skill' | 'normal' | 'charged' | 'plunge' | 'reaction' | 'swap' | 'damage'; by: 'any' | { element } | { character } | { region };
            reaction?: ReactionKey; alsoOn?: Event[]; move?: Move | Move[] }     // a list ≥ 0.6.0
Move = 'normal' | 'charged' | 'plunging' | 'skill' | 'burst'
Region = 'mondstadt' | 'liyue' | 'inazuma' | 'sumeru' | 'fontaine' | 'natlan' | 'nodkrai' | 'snezhnaya'
```

- `permanent` + `character`/`team` → `add stats` lines (built-in, v1).
- Working copy: two effect keys beyond GO stats, for testing how a "+x%" is applied — `mv_` (talent multiplier ×(1+x), flat DMG
  additions not scaled) and `specialDmg_` (separate final multiplier, the game's "elevated"); both also per move/element
  (`skill_mv_`, `electro_specialDmg_` …). Simulation only (engine extension ≥ 0.3.0).
- `triggered` or `enemy` → engine extension.
- Working copy, **effect extras** (engine extension ≥ 0.6.0, `EFFECT_EXTRAS_MIN_OSIM`): `energy` ("Energy restored (per
  trigger)": flat energy to each target every time the triggered buff fires; only with a triggered timing, no time window,
  more than 0 and at most 100; simulation only), `elemental_dmg_` ("All Elemental DMG Bonus": the seven elements, not
  physical; the formula adds it to each `<element>_dmg_`), and several moves in a move filter (`move: ['normal', 'charged',
  'plunging']`; one move stays a plain string, so older JSON is unchanged, and a one-move list is sent as the string).
  On older engines such buffs are left out with a comment line; beta sets / weapons using them make the member unsupported.
- Working copy, **team conditions** (engine extension ≥ 0.5.0, `TEAM_CONDITIONS_MIN_OSIM`): `{ region }` selectors (who gets
  it / who triggers it), `requires` (the buff does nothing unless the team has ≥ n members of a region, the owner
  included — a party "Contract level" = Liyue members), `stackKey` (buffs with the same key do not stack on a character;
  the most recent wins), `trigger.alsoOn` (more events, same filters), `trigger.move` (only hits of a move; only when every
  event is `damage`/`reaction`) and `timing.refreshOn` (while active, another event restarts the duration — never
  shortens it, no stack, no cooldown). Regions follow the engine catalog's zones (`@osim/inventory characterRegions`:
  Zibai = Liyue + Nod-Krai, Fatui / Travelers / Aloy / Skirk = none). On older engines such buffs are left out with a
  comment line; beta sets / weapons using them make the member unsupported.
- Formula: a region selector reaches the team members of that region; an unmet `requires` gives no buffs and a note
  ("needs 2 Liyue members, team has 1"); buffs with the same stack key count once per receiving character.
- In the formula engine a triggered buff appears as an "assumed-active condition" (it can be toggled in the target formula).

Example in the design: the **"Beta · Electro resonance ×2"** team buff; Electro members only; ATK +25%, Electro DMG +15%, ER +10% for the first 4 s; when an Electro character uses their burst, 12 s, 20 s cooldown, at most 1 stack.

## 5. Target formula (`TargetFormula`)

```ts
TargetFormula {
  character: CharacterKey
  terms: { enabled: boolean; source: CharacterKey; hit: HitKey; multiplier: number; mode: 'avg' | 'crit' | 'noncrit' }[]
  assumptions: { buffIds: string[]; conditionals: Record<string, number | boolean>; enemyId?: string; targetCount: number }
}
```

- Value = Σ (hit damage × multiplier), in the selected mode.
- `HitKey` is a named damage node in GO's `gi/formula` character pages (e.g. Raiden burst first hit, the N3C sequence). The Workshop screen reads this list from the character.
- In the Optimizer it is selected as the target of "by target" mode and of the hybrid prefilter.

## 6. Custom character (`CustomCharacter`)

```ts
CustomCharacter {
  base: { element; weapon: WeaponType; rarity: 4 | 5; template?: CharacterKey }
  stats: { hp; atk; def; ascensionStat: { key: StatKey; value: number } }      // Lv 90
  talents: { normal: Hit[]; charged: Hit[]; plunge: Hit[]; skill: Hit[]; burst: Hit[] }
  Hit = { name; scaling: { stat: 'atk' | 'hp' | 'def' | 'em'; values: number[] /* Lv1–15 */ }[]; element; icd: IcdTag; duration?; cooldown? }
  passives: { key: 'A1' | 'A4' | 'C1' … 'C6'; text; buffId?: string; multiplierPatch?: … }[]
  simulation: { frames: Record<Action, number>; particles: { skill: number; element }; burstCost: number
                skillCooldownS; burstCooldownS
                setup?: { level?; cons?; talents?; weapon?; refine?; set?
                          stats?: 'typical' | 'custom' | 'none'; customStats?: Partial<Record<GcsimStatKey, number>> } }
}
```

- **Formula side:** a builder that generates a Pando character page from data (`workshop/formula-builder`). GO's character pages are hand-written TS; ours are generated from a table. Passives are linked as buffs.
- **Simulation side:** generic character module (Go). Action durations and particles are user input; missing ones are taken from the template character. The UI shows a clear "not as accurate as real characters" warning.
- **Open technical question:** gcsim character keys are a generated enum; reserving a key at runtime for custom characters requires a change in the engine core. The first work item of Phase 5 is this investigation.
- **Working copy — engine characters GO lacks** (`engineCharacter?: string`, a gcsim key): when the engine implements a
  character Genshin Optimizer does not have yet (a beta character added to `engine/`, today **Pingmo**), it joins teams
  as a Workshop character bound to that key. Workshop › New › “Beta character from the engine” lists them
  (`@osim/keymap engineOnlyCharacters()`, minus those already in the Workshop) and prefills name, element, weapon, rarity,
  Lv 90 base stats, ascension stat and burst energy from the engine catalog (`newEngineCharacter`). The engine character
  is simulated with its own kit, constellations and talent tables; the Workshop talents / passives / frames are kept
  (valid) but not used, `simulation.setup` (cons, talent levels, weapon, set, stats) applies. Validation: the key must be
  engine-only, element and weapon must match the engine's. Config: `pingmo char …` lines, no custom slot (other custom
  characters keep `osimcustom1…`), not registered in the content JSON (references to its Workshop id are written as the
  engine key), a script `pingmo char` line is the member; two members bound to the same key → unsupported. Formula: not
  computed, but counted for `requires` by the engine region (Pingmo = Liyue).
- **Team setup and artifact stats** (`simulation.setup: CustomCharacterSetup`, working copy): the defaults every team
  with the character gets — level (1–100), constellation, talent levels, weapon + refinement (gcsim key, default a
  Favonius weapon of the type at R3), a 4-piece set (gcsim key) — and the artifact stats, `stats`:
  - `'typical'` (default; absent = typical): 5★ main stats (HP flower, ATK plume, ATK% sands, own-element goblet, CRIT
    Rate circlet) + typical substats as two lines, unchanged byte for byte:
    `<key> add stats hp=4780 atk=311 atk%=0.466 <element>%=0.466 cr=0.311;` and
    `<key> add stats atk%=0.2 cr=0.3 cd=0.8 er=0.2 em=40;`.
  - `'custom'`: `customStats` (gcsim `add stats` keys → gcsim units, fractions for % stats: `cr: 0.7465` = 74.65% CRIT
    Rate, `er` without the base 100%) as **one** line in a fixed key order (hp, atk, def, hp%, atk%, def%, er, em, cr,
    cd, heal, pyro% … dendro%, phys%, dmg%, atkspd%), values written like the roll optimizer's statements (4 decimals
    for fractions, 1 for flat stats, trailing zeros dropped, so the line reads back as the same numbers), zeros left
    out, no line when nothing is left: `pingmo add stats hp=5079 atk=329 def=44 hp%=0.105 atk%=0.4659 def%=0.073
    er=0.2751 cr=0.7465 cd=1.2716 hydro%=0.466;`. `customStats` is kept while another mode is chosen.
  - `'none'`: no stats line (a bare character).

  `@osim/workshop` `customStats.ts`: `customStatsLine`, `customStatValues`, `formatStatValue`, `typicalStats(element)`,
  `setupStats(item)` (what a setting puts into the config: typical = both lines summed, custom = `customStats` as
  written, none = `{}`; the page's previews), `setupStatsLines`, `CUSTOM_STAT_KEYS`, `customStatLabel`. Validation:
  `stats` ∈ typical / custom / none; a `customStats` key that is not a gcsim `add stats` key or a value that is not a
  finite number is an issue at `simulation.setup.customStats.<key>`. Backups / packs keep both fields (`simulation` is
  stored as is). History names the change ("Stats: none → custom", "Custom stats changed", "Team defaults changed").
  **A team script's own `<key> add stats …;` line for the member stays additive** (the script's setup adds up; a
  script `<key> char` line replaces the whole Workshop setup): per-team stats live in the team's script, the Workshop
  setting is for teams without one (or set it to None when the script line is the whole build).
- **Workshop character page — stats** (both the engine-bound and the generic editor):
  - **Stats** card: Typical / Custom / None (segmented); Typical lists the typical values, None says the stats then
    come only from a team's script. Custom shows the stat grid: HP, ATK, DEF (flat), HP%, ATK%, DEF%, Energy
    Recharge ("without the base 100%"), Elemental Mastery, CRIT Rate, CRIT DMG, own-element DMG Bonus; "More stats":
    the other elements, Physical DMG Bonus, Healing Bonus (DMG Bonus / ATK SPD when a copied line has them). Percent
    fields show and take percentages (74.65) and store fractions (0.7465), rounded as the line writes them (2 decimals
    of a percentage, 1 of a flat stat); an emptied field removes the stat. "Start from typical" fills the grid with the
    typical values; "Copy from <team>" fills it from a team script's stats line for the character (draft only; saved
    with the page's Save). One muted line: these stats go into every team with the character; a team's script can add
    its own line on top and the two add up. While the draft adds stats (Typical, or Custom with a value) and some team's
    script writes its own stats line for the character (not script-built: `addUpTeams`), a warn note names those teams
    ("… write Pingmo's stats in their script: there these stats come on top of the script's line, so Pingmo would get
    both. To keep each team's own stats, leave this on None and edit them under “Stats in teams”.").
  - **Stats in teams** card: one row per team with the character as a member (link to the team). Per row: where the
    stats come from (`memberStatSource`, `apps/web/src/screens/team/memberStats.ts`): "The team's script, line N" (N =
    the Script tab's line, i.e. the whole generated config: team/overview `editorLine`; no number when the config
    cannot be generated), "The Workshop's typical / custom stats", both ("… : they add up", warn tone), none, built by
    the script, or why the script's statement cannot be read; the weapon and set (the team's override — beta weapon
    with refinement, beta set — or the Workshop default); the character's stats at the start of the team's latest run
    (gcsim's snapshot, `resultMembers(result, resultContextFor(team, items))`): CRIT Rate (over 100% in the warn tone,
    "x% over 100%"), CRIT DMG, ATK, HP, Energy Recharge, own-element DMG — "from an older run" when the run is out of
    date, "Not simulated yet" without a run. A team whose script writes the stats gets **Edit**: the same grid prefilled
    from the line, a live preview "After the edit · estimate from the latest run" (`withAddedStats(start, line, edited)`,
    only from an up-to-date run) and **Save to the team's script**: the statement re-rendered with `renderStatsLine` /
    `replaceStatsLine` (a cleared stat is written as 0) and saved right away as a new script version (note "<name>'s
    stats edited in the Workshop"), separate from the item's Save. It re-reads the script first and refuses ("Not saved:
    the team's script changed since the editor was opened (vN → vM)…") when the version or rotation changed. While the
    Workshop draft's stats differ from the saved item's, every row whose config uses the Workshop setting shows "After
    saving the Workshop stats · estimate from the latest run" (before = saved values, after = draft), from an
    up-to-date run only. View model `screens/workshop/statsModel.ts`, cards `StatsCard.tsx` / `StatsInTeamsCard.tsx`,
    scripts of all the teams in one live query (`statsData.ts`).
  - The former "In a team" card is **Team defaults**: level, constellation, talents, weapon, set and the setup lines,
    with the note that a team can override the weapon / set on its Overview and add stats in its script.

## 6a. Character fix (`CharacterCorrection`) — added in the working copy

Corrects a character the engine already implements (estimated data for new characters, beta changes). One item per
character, global while active. Fields (all optional, missing = built-in): level-90 base HP/ATK/DEF, ascension stat,
talent multiplier tables (the engine's own tables, listed with labels and built-in values in `talents.json`),
constellations C1–C6 (`builtIn` on/off + Workshop buffs that apply from that constellation), burst energy cost.

- **Simulation:** engine extension ≥ 0.2.0 (`engine/OSIM.md` §5.5): base stat factors, ascension stat, tables written in
  place, constellation switches through `ConsOn(n)` (every constellation check in the character code), energy cost.
- **Formula:** base and ascension stats as buffs; talent tables patched in GO's `skillParam` where the built-in values
  match (most rows); constellation switches, extra effects and energy are simulation-only.
- **History:** every Workshop item keeps its earlier saved states (restore = save as a new version); a fix can be reset
  to the built-in values as a new version.
- **Beta kit** (`betaKit?: boolean`, engine extension ≥ 0.6.0, `BETA_KIT_MIN_OSIM`): when the engine has an opt-in beta kit
  for the character (`talents.json` `characters.<key>.betaKit = { label }`, today only Keqing: "GI 7.4 beta (v7.3.50)",
  the Enlightenment rework in `docs/beta/keqing-7.3.50.md`), the fix page shows a **Kit** card: Live (default) or the beta
  kit. `betaKit: true` goes into the fix's engine JSON (only when on; the engine sets the character param `beta=1` before
  construction, so it also works for a script's own `char` line). Simulation only (the formula keeps GO's live kit); global
  like the rest of the fix; the run fingerprint follows the fix's version. On an older engine an active fix with the beta
  kit makes the member `unsupported` (never silently the live kit). A `betaKit` for a character the engine has no kit for
  is a registration error; the editor warns when talents.json does not list one. Shown in the fix list ("beta kit · 6
  teams"), the config comment ("# Fix · Keqing: beta kit"), the Character screen and team Overview cards ("Beta kit ·
  Workshop fix").

## 6b. Beta artifact sets and beta weapons — team conditions

A set bonus group / weapon passive group (`SetBonusEffect`, `WeaponPassiveEffect`) is a buff relative to the wearer:
`appliesTo` and trigger `by` may be `'wearer'` (also in `refreshOn.by`), and every team-condition field above is available
(`{ region }`, `requires`, `alsoOn`, `move`, `refreshOn`). Instead of a free stack key a group has `noStack: true`
("bonuses of sets with the same name do not stack"), expanded to `stackKey` `<setId>.<part>.<index>` (weapons:
`<weaponId>.<index>`, the same for every refinement and wielder). Example: GI 7.4 beta set **Empyrean Sojourn**, 4pc #2 =
`scope: team`, `appliesTo: { region: 'liyue' }`, DMG +30% for 7 s after the wearer's skill or burst (`alsoOn: ['burst']`),
refreshed when the wearer's skill hits (`refreshOn: { event: 'damage', by: 'wearer', move: 'skill' }`),
`requires: { region: 'liyue', atLeast: 2 }`, `noStack: true` ("Contract" modelled as region Liyue).

A group may also have `widenIfWearerFrom?: Region` ("Whole team if the wearer / wielder is from …"): when the holder's
regions include it, the group's `appliesTo` becomes `'all'` — resolved by the app when the group is expanded for one
holder (`setWearer(member, label, items)` carries the holder's regions; a Workshop character bound to an engine character
counts by its engine region: Pingmo = Liyue), so it needs nothing from the engine and never reaches the content JSON. In
the formula, Workshop members bound to an engine character are not computed, but their beta set / weapon groups that reach
others (whole team, element, region) count for their teammates. Example (test fixture `pingmoPolearm()`): Pingmo's GI 7.4
beta signature polearm, 5★, base ATK 674.33, CRIT Rate 22.05%: (a) Melody — ATK +20…40% for 20 s after the wielder's skill
or burst; (b) Cadence — All Elemental DMG +20…48% for 4 s, cooldown 2 s, when any member's Normal / Charged / Plunging
Attack hits (`move: ['normal', 'charged', 'plunging']`); (c) the wielder gets 2 Energy on the same hits (`energy`, 0.1 s,
cooldown 2 s); (a) and (b) `widenIfWearerFrom: 'liyue'`; all three `noStack`.

## 6c. Sharing beta content

Whoever prepares a beta shares it from the Workshop sidebar: **Export…** saves the chosen items and everything they use
as a pack (`.osim-pack.json`, no teams, no inventory; data model §4); **Import…** adds the Workshop items of someone
else's pack after a review. Importing never breaks the user's data: it only adds records — nothing that is here is
changed, replaced or deleted. An item whose id is taken (another version, or another kind under that id) comes in as a
copy "<name> (imported)" under a new id, with the references inside the imported items rewired to it; an item that is
already here (or was imported before) is skipped, so a second import adds nothing. Character fixes (global for every team
with that character) and beta sets / weapons that stand in for a GO set / weapon everywhere (`goSetKey`, `goWeaponKey`)
arrive switched off, so no existing team changes until the user switches them on in their Workshop page (Status →
Active, Save). Teams of the pack are imported in Settings › Import & export (there, global items arrive switched off only
when the database already has teams).

## 7. Validation rules

- Reasonable ranges for numeric fields (e.g. resistance −1 … 1, multipliers 0 … 50).
- For a triggered buff: duration > 0, cooldown ≥ 0, stacks ≥ 1.
- Team conditions: known region names; a selector object has exactly one of element / character / region; `atLeast` a
  whole number 1–4; `alsoOn` known events, not the main event, no repeats; `move` only when every event is
  `damage`/`reaction`; `refreshOn` only on triggered timing and itself a valid trigger; `noStack` boolean; `stackKey`
  1–200 characters.
- Effect extras: `energy` only with a triggered timing, without a time window, 0 < value ≤ 100; a move list is non-empty
  without repeats; `widenIfWearerFrom` a known region and not on enemy debuffs. A fix's `betaKit` is a boolean.
- A custom character has at least one normal attack and one damaging talent. One bound to an engine character
  (`engineCharacter`): the key is an engine-only character, element and weapon equal the engine's.
- Every saved item is checked with **a sample run** on both the formula side and (if supported) the engine side; if there is an error the item stays with an "invalid" label and cannot be used in teams.
