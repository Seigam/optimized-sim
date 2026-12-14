# optimized-sim engine interface (OSIM.md)

The contract the TypeScript side (`@osim/sim-runtime`, `@osim/config-gen`, `@osim/workshop`) codes
against. The engine is gcsim compiled to WebAssembly plus the optimized-sim extension
(`pkg/osim`, `pkg/osim/tables`, `pkg/osim/betakit`, `internal/characters/osimgeneric`, `internal/weapons/osimweapon`).
Extension version: **0.7.0**
(0.7.0: the energy run — export `osimEnergySeeded`, `osimInfo().energyRun`, §10;
0.6.0: character beta kits — correction `betaKit`, the `beta` profile param, `osimInfo().betaKits` / `betaKitsOn`,
`talents.json` `betaKit`; first: Keqing's GI 7.4 beta kit — buff effects `energy` and `elemental_dmg_`, trigger `move` as an
array; 0.5.0: buff `{ region }` selector, `requires`, `stackKey`, trigger `alsoOn` / `move`, `refreshOn`; 0.4.0: beta weapons;
0.3.0: `mv_` and `specialDmg_` buff effects; 0.2.0: corrections)
(`pkg/osim/version.go`). What changed in the gcsim source: [OSIM-CHANGES.md](OSIM-CHANGES.md).

Contents: 1 Build output · 2 WASM exports · 3 Call order · 4 Errors · 5 `registerCustomContent` JSON ·
6 Config lines per Workshop kind · 7 Results · 8 Native CLI · 9 Known limits · 10 Energy run

---

## 1. Build output

`npm run build:wasm` (`tools/wasm-build/build.mjs`) writes `apps/web/public/engine/`:

| File | Content |
| --- | --- |
| `main.wasm` | the engine (≈ 45 MB uncompressed) |
| `wasm_exec.js` | Go's JS glue from the same Go toolchain (`<GOROOT>/lib/wasm/wasm_exec.js`) |
| `talents.json` | talent multiplier tables of every character for character corrections (§5.5) and the characters with a beta kit (`betaKit`, ≥ 0.6.0), `engine` = the `hash` below |
| `version.json` | `{ "hash": "<sha256(main.wasm), 12 hex>", "go": "go1.27.5", "osim": "0.7.0" \| null, "builtAt": "<ISO time>" }` |

- `hash` is the engine version to store with runs ("different engine version" note when it changes).
- **Detecting the extension** (`engineHasOsim()`): `version.osim !== null`, or at runtime
  `typeof globalThis.registerCustomContent === 'function'`. `osimInfo()` gives details (section 2).
- `node tools/wasm-build/smoke.mjs` loads the built files in Node and exercises every export.
- `node tools/wasm-build/parity/parity.mjs` proves the fork simulates exactly like upstream gcsim.

## 2. WASM exports

Each `WebAssembly.Instance` (one per Web Worker) sets these functions on its `globalThis` once
`go.run(instance)` has started. All arguments are strings unless noted. All state (parsed config,
registered custom content) is per instance.

| Export | Returns | Notes |
| --- | --- | --- |
| `validateConfig(cfg)` | `string`: parsed config (gcsim `ActionList`) as JSON, or error JSON | Parses only; nothing runs (an unknown `osim_buff` id is not caught here). |
| `sample(cfg, seed)` | `string`: gcsim `Sample` JSON (one iteration with the full event log), or error JSON | `seed`: decimal uint64 string. |
| `initializeWorker(cfg)` | `null`, or error JSON string | Parses the config and keeps it for `simulate*`. |
| `simulate()` | `Uint8Array` (msgpack `agg.Summary` of one iteration), or error JSON string | Random seed (crypto). Upstream export. |
| `simulateSeeded(seed)` | same as `simulate()` | **osim.** Fixed seed (decimal uint64 string). Same seeds → same iterations, also across native and WASM. Use it for reproducible runs and the optimizer's common random numbers (e.g. seeds `base+1 … base+N`). |
| `initializeAggregator(cfg)` | `string`: `SimulationResult` JSON without statistics, or error JSON | Also resets the aggregators. |
| `aggregate(buf)` | `null`, or error JSON string | `buf`: a `simulate*()` result (copy it across workers with `postMessage`). |
| `flush()` | `{ result: string, hash: string }`, or error JSON string | `result`: full `SimulationResult` JSON (schema 4.2) of everything aggregated so far. Can be called repeatedly for interim results. |
| `osimEnergySeeded(seed, includeFirstBurst)` | `string`: `{"characters":[{key, energyMax, er, erNeeded, additional, bursts}]}` for one iteration, or error JSON | **osim ≥ 0.7.0.** The energy run (§10): one iteration of the `initializeWorker` config with burst energy ignored, with gcsim's "ER needed" calculation. `seed` as `simulateSeeded`; `includeFirstBurst`: boolean (missing = false). |
| `registerCustomContent(json)` | `""` on success, else error JSON with `items` | **osim.** Section 5. |
| `osimInfo()` | `string` JSON | **osim.** `{ version, builtins: ["osim_buff"], buffs: [ids], slots: [{ slot, key, registered, id?, name?, template?, templateFrames? }], statKeys: [...], reactions: [...], corrections: true, correctable: [gcsim keys], corrected: [gcsim keys], weapons: true, weaponKeys: ["osimweaponsword", "osimweaponclaymore", "osimweaponpolearm", "osimweaponbow", "osimweaponcatalyst"], betaWeapons: [gcsim keys], betaKits: { [gcsim key]: { label } }, betaKitsOn: [gcsim keys], energyRun: true }` (`energyRun` since 0.7.0: the engine has `osimEnergySeeded`, §10; `corrections` … `corrected` since 0.2.0: corrections are supported, every character a correction can name, the characters the registered content corrects; `weapons` … `betaWeapons` since 0.4.0: beta weapons (§5.6) are supported, the reserved weapon keys in type order sword, claymore, polearm, bow, catalyst, the characters (sorted) the registered content gives a beta weapon; `betaKits` / `betaKitsOn` since 0.6.0: every character with a beta kit and its label — today `{ "keqing": { "label": "GI 7.4 beta (v7.3.50)" } }`, the same as `talents.json` — and the characters (sorted) the registered content switches to their beta kit, §5.5). `templateFrames` is `"ok"` when the template's frames are used, otherwise the reason they are not. |

## 3. Call order

Per instance, after `go.run(instance)`:

```
registerCustomContent(json)        // always first, also with no content: registerCustomContent("")
├─ helper worker:     validateConfig(cfg) | sample(cfg, seed)
├─ simulation worker: initializeWorker(cfg) → simulateSeeded(seed) × N   (or simulate() × N)
│                     energy run (≥ 0.7.0, §10): initializeWorker(cfg) → osimEnergySeeded(seed, first) × N  (no aggregator)
└─ aggregator:        initializeAggregator(cfg) → aggregate(buf) × N → flush() (any time, repeatable)
```

Rules:

- Call `registerCustomContent` in **every** instance (helper, each simulation worker, aggregator)
  **before** `validateConfig` / `sample` / `initializeWorker` / `initializeAggregator`. The parser
  needs custom characters' elements, the aggregator builds `character_details` from them, and
  `osim_buff` looks buffs up while iterations run.
- The registration replaces the previous one as a whole (`""` or `{}` clears everything). After a
  new registration, call `initializeWorker` / `initializeAggregator` again before the next iteration.
  Don't change content in the middle of a run.
- Send the same JSON to every instance of a run. Registration takes a few ms (≈ 15 ms in Node with a
  template character to read frames from); it is cheap enough to repeat per run.
- A config that uses `osimcustomN` whose slot is not registered fails at `simulate*` / `sample` /
  `initializeAggregator` with `osimcustomN: no custom character registered in slot N …`.
- Likewise a config where a character wields a beta weapon key (`osimweaponsword` …) without a beta
  weapon registered for that character fails there with
  `osimweaponsword: no beta weapon registered for keqing (registerCustomContent weapons)` (§5.6).

## 4. Errors

- Every export catches panics and returns error JSON instead of throwing: `{"error": "<message>"}`.
- Parse errors start with `ln<line>:<column>: ` (1-based, in the full config text), e.g.
  `{"error":"ln6:1: expecting ; at end of char action statement, got }"}`. Some config errors have no
  position (`{"error":"invalid weapon nope"}`).
- Runtime errors of gcsl built-ins (e.g. `osim_buff`) from `simulateSeeded` carry the real position:
  `ln5:10: osim_buff: unknown buff id "nope" (register it with registerCustomContent)`. Upstream
  `simulate()` reports `ln1:<byte offset>` for the same errors (it does not keep line positions).
- `registerCustomContent` errors list every invalid item; nothing is registered when any item is invalid:

```json
{
  "error": "invalid custom content: buff \"x\": unknown stat key \"atk%\"; character \"c\": slot must be 1-4, got 7",
  "items": [
    { "kind": "buff", "id": "x", "message": "unknown stat key \"atk%\"" },
    { "kind": "character", "id": "c", "message": "slot must be 1-4, got 7" }
  ]
}
```

`kind` is `buff`, `character`, `correction` (§5.5; `id` = its `character` as sent), `weapon` (§5.6, ≥ 0.4.0; `id` = its
`id`, else its `character` as sent) or `content` (whole document, e.g. invalid JSON). Validating a single
Workshop item = registering a document that contains just that item (plus the buffs its passives use)
in the helper worker.

## 5. `registerCustomContent` JSON

```ts
interface Content {
  version?: 1
  buffs?: CustomBuff[]                               // scope character | team | enemy
  debuffs?: CustomBuff[]                             // same objects, scope forced to "enemy"
  characters?: (CustomCharacter & { slot: 1 | 2 | 3 | 4 })[]
  corrections?: Correction[]                         // §5.5, extension ≥ 0.2.0
  weapons?: BetaWeapon[]                             // §5.6, extension ≥ 0.4.0
}
```

The objects are `packages/core/src/workshop.ts` `CustomBuff` and `CustomCharacter` **as stored**;
extra fields (`createdAt`, `source`, `verified`, `notes`, `status`, `version` …) are ignored.
Only add `slot` to characters. Enemies (`CustomEnemy`) and target formulas are not registered:
enemies are plain config lines (section 6), target formulas never reach the engine.

### 5.1 Units and keys

- **Stat values are in GO units**: keys ending in `_` are percent numbers (`atk_: 25` = +25% ATK,
  converted to gcsim's 0.25); other keys are flat (`atk: 100`, `eleMas: 80`, `*_dmgInc: 1000`).
- **Elements** are GO `ElementKey`s: `anemo geo electro hydro pyro cryo dendro`, plus `physical` where
  an attack element is meant.
- **Character references** (`appliesTo.character`, `trigger.by.character`, `refreshOn.by.character`, `base.template`,
  the second argument of `osim_buff`) accept, case- and punctuation-insensitive: a GO `CharacterKey`
  (`RaidenShogun`, `KaedeharaKazuha`, `TravelerElectro` = aether/lumine, whichever is on the team), a
  gcsim key or alias (`raidenshogun`, `raiden`, `kazuha`), `osimcustom1`…`osimcustom4`, the Workshop `id`
  of a custom character in the same document, or `"self"` (the character a passive belongs to).
  A referenced character that is not on the team is simply not affected / never triggers.
- **Regions** (`{ region }` selectors and `requires.region`, ≥ 0.5.0; case- and punctuation-insensitive): `mondstadt`
  `liyue` `inazuma` `sumeru` `fontaine` `natlan` `nodkrai` `snezhnaya`. A member matches by gcsim's character zone
  (catalog `region`); Zibai counts as both `liyue` and `nodkrai` (as in gcsim's own Liyue counts, e.g. Lithic weapons).
  Characters without a zone and custom characters (`osimcustomN`) match no region: travelers, Aloy, and — by gcsim's
  data — Tartaglia and Arlecchino (zone "Fatui"), Skirk and Nicole; Odette and Sandrone count as `snezhnaya`. Unknown
  region → registration error `unknown region "<raw>" (mondstadt, liyue, …)`.

### 5.2 Buff (`CustomBuff`)

```ts
{
  id: string                                  // what osim_buff("<id>") refers to; unique
  name?: string
  scope: 'character' | 'team' | 'enemy'       // enemy: only enemy effects allowed
  appliesTo: 'all' | 'active' | { element } | { character } | { region }          // { region } ≥ 0.5.0
  effects: { stat: string; value: number; window?: { fromS: number; toS: number } }[]
  timing:
    | { kind: 'permanent' }
    | { kind: 'triggered'; trigger: Trigger;
        durationS: number; cooldownS: number; maxStacks: number; refresh: 'reset' | 'extend' | 'ignore'
        refreshOn?: Trigger }                                                     // ≥ 0.5.0
  requires?: { region: Region; atLeast: 1 | 2 | 3 | 4 }                           // ≥ 0.5.0
  stackKey?: string                                                               // ≥ 0.5.0
}
Trigger = {
  event: 'burst' | 'skill' | 'normal' | 'charged' | 'plunge' | 'reaction' | 'swap' | 'damage'
  by: 'any' | { element } | { character } | { region }                            // { region } ≥ 0.5.0
  reaction?: string
  alsoOn?: Trigger['event'][]                                                     // ≥ 0.5.0
  move?: Move | Move[]                                                            // ≥ 0.5.0; an array ≥ 0.6.0
}
Move = 'normal' | 'charged' | 'plunging' | 'skill' | 'burst'
```

A selector object (`appliesTo`, `by`) has exactly one of `element`, `character`, `region`; an object with two or
none is a JSON error of the whole document (`selector takes only one of element, character or region`).

**Who gets it** (`appliesTo`): `all` = every team member; `{ element }` = members of that element;
`{ character }` = that member; `{ region }` = members of that region (§5.1; ≥ 0.5.0); `active` = every member, but only
while that member is on the field.
`scope` `character` / `team` is descriptive (the targets come from `appliesTo`); `scope: "enemy"`
(or the `debuffs` list) applies the enemy effects to **every enemy** and rejects character effects.
A team buff may mix character and enemy effects.

**Team requirement** (`requires`, ≥ 0.5.0): the buff does nothing for the whole run unless the team has at least
`atLeast` members of `region` (the owner/wearer counts like any member) — e.g. a party "Contract level" that counts
Liyue characters. Checked once when `osim_buff` attaches it (the team is fixed then). When unmet: no mods, no
triggers; `osim_buff` still returns 1 the first time (0 after), and the debug log gets `osim_buff inactive: <id>` with
`reason` (`requires at least 2 liyue members, the team has 1`), `requires_region`, `requires_at_least`, `team_count`.
Errors: `requires: unknown region "…" (…)`, `requires.atLeast must be 1-4, got 5`.

**Stack key** (`stackKey`, ≥ 0.5.0): buffs with the same `stackKey` do not stack on a character ("DMG bonuses from
artifact sets with the same name do not stack"). All of their mods use the key prefix `osim-stack-<stackKey>`
(`osim-stack-<stackKey>`, `-atk`, `-cd`, `-e<n>[-<element>]`) instead of `osim-<id>`, so applying one replaces the
other's mod on that character / enemy: **the most recent application wins** (its values, stacks and expiry; with
`refresh: "reset"` and equal durations that is also the latest expiry). Event subscriptions and the attached check stay
per buff, so every wearer's trigger still works on its own. Give the same key only to buffs with the same effects
(e.g. the same set part on two wearers). Leading/trailing spaces are ignored; `""` = no stack key.

**Effect stat keys** (`osimInfo().statKeys` lists them all):

| Key | Effect (gcsim) | Unit |
| --- | --- | --- |
| `hp` `atk` `def` | flat HP / ATK / DEF (stat mod) | flat |
| `hp_` `atk_` `def_` | HP% / ATK% / DEF% | % |
| `eleMas` | Elemental Mastery | flat |
| `enerRech_` `critRate_` `critDMG_` `heal_` | ER / CRIT Rate / CRIT DMG / Healing Bonus | % |
| `<element>_dmg_` (incl. `physical_dmg_`) | elemental / physical DMG bonus | % |
| `elemental_dmg_` | All Elemental DMG Bonus: the 7 element DMG bonuses (Pyro … Geo; not physical, not `dmg%`) as one stat mod — ≥ 0.6.0 | % |
| `dmg_`, `all_dmg_` | all DMG bonus (gcsim `dmg%`) | % |
| `atkSPD_` | ATK SPD (normal attack frames) | % |
| `normal_dmg_` `charged_dmg_` `plunging_dmg_` `skill_dmg_` `burst_dmg_` | DMG bonus on those attacks (attack mod) | % |
| `<move>_critRate_`, `<move>_critDMG_` | CRIT on those attacks (`<move>` as above) | % |
| `<element>_critRate_`, `<element>_critDMG_` | CRIT on attacks of that element | % |
| `dmgInc`, `all_dmgInc`, `<move>_dmgInc`, `<element>_dmgInc` | flat DMG added to matching hits (like Zhongli/Shenhe-style "DMG increase") | flat |
| `mv_`, `<move>_mv_`, `<element>_mv_` | talent multiplier of matching hits ×(1 + value%) (flat DMG not scaled) — ≥ 0.3.0 | % |
| `specialDmg_`, `<move>_specialDmg_`, `<element>_specialDmg_` | separate multiplier: final DMG of matching hits ×(1 + value%), gcsim `Elevation` (adds up with other "elevated" bonuses) — ≥ 0.3.0 | % |
| `cdRed_`, `skillCDRed_`, `burstCDRed_` | cooldown reduction of skill+burst / skill / burst | % |
| `def_shred_`, `enemyDefRed_` | enemy DEF −value% | % |
| `res_shred_` | enemy RES −value% for all elements and physical | % |
| `<element>_res_shred_` | enemy RES −value% for one element | % |
| `<element>_enemyRes_` | enemy RES +value% (GO sign: `-20` = shred 20%) | % |
| `energy` | flat Energy given to each target character **every time a triggered buff accepts a trigger** (gcsim `AddEnergy`, like a particle-free energy gain; ER does not scale it): value × 1, not multiplied by stacks, `window` ignored, `refreshOn` gives none; an `active` buff gives it to the active member only. **Triggered buffs only**: in a permanent buff it is a registration error (`energy only works in triggered buffs`); value ≥ 0 (`effect energy: value must be a finite number >= 0, got -1`). Not a mod: it never shows in stats — ≥ 0.6.0 | flat |

`<move>`: `normal` (normal attacks), `charged` (charged and aimed shots), `plunging`, `skill` (tap
and hold), `burst`. "Skill"/"burst" attacks are by gcsim attack tag, so e.g. a burst's DoT counts.
Attack-mod effects do not apply to transformative reaction damage (gcsim rule). Unknown keys are a
registration error (gcsim spellings like `atk%` are rejected on purpose: one unit convention).

**Timing**

- `permanent`: active from the `osim_buff` call to the end of the run (enemy debuffs also reach
  enemies added later).
- `triggered`: listens to `trigger.event` (and `trigger.alsoOn`) from the `osim_buff` call on:

| `event` | Fires when | "by" is |
| --- | --- | --- |
| `burst` `skill` `normal` `charged` `plunge` | the action starts (before its hits; `charged` includes bow aimed shots) | the active character |
| `swap` | a character is swapped in | the character swapped in |
| `reaction` | a reaction happens; `reaction` filters it (below), missing/`any` = every reaction | the character whose attack caused it |
| `damage` | any damage instance on an enemy (reactions included) | the attacking character; **`{ element }` matches the damage element**, not the character's |

  `reaction` names (case/punctuation-insensitive): `overload(ed)`, `superconduct`, `melt`, `vaporize`,
  `frozen`/`freeze`, `electrocharged`/`ec`, `swirl` (any) / `swirlhydro` `swirlcryo` `swirlelectro`
  `swirlpyro`, `crystallize`, `aggravate`, `spread`, `quicken`, `bloom`, `hyperbloom`, `burgeon`,
  `burning`, `lunarcharged`, `lunarbloom`, `lunarcrystallize`, `stellarconduct`, `stellarswirl`,
  `shatter(ed)`.

- `by`: `any`, `{ element }` (the acting character's element; for `damage` the damage element),
  `{ character }` or `{ region }` (≥ 0.5.0: the acting character's region, also for `damage`). `active` is not allowed.
- **`alsoOn`** (≥ 0.5.0): more events that fire the same trigger, with the same `by` / `reaction` / `move` filters
  (e.g. `{ event: "skill", alsoOn: ["burst"] }` = "after using a Skill or Burst"). Every name is validated
  (`unknown trigger.alsoOn event "…"`); duplicates and repeats of `event` are ignored. `reaction` only filters the
  `reaction` event.
- **`move`** (≥ 0.5.0): only hits of that move: the attack's gcsim tag, with the same tag lists as the `<move>_dmg_`
  keys (`skill` = tap and hold). Only allowed when every event (`event` + `alsoOn`) is `damage` or `reaction`
  (`trigger.move only works with damage or reaction events, got "skill"`); for `reaction` it is the tag of the attack
  that caused the reaction. Reaction damage itself (e.g. an overload hit) has its own tag, so `damage` + `move: "skill"`
  is "an Elemental Skill hits an opponent". Unknown: `trigger.move: unknown move "…" (normal, charged, plunging, skill, burst)`
  (one message per unknown move). **≥ 0.6.0**: `move` (and `refreshOn.move`) may also be an array, a hit of any of the
  moves matches (`["normal", "charged", "plunging"]` = "a Normal, Charged or Plunging Attack hits"); duplicates are ignored,
  `""` / `[]` = no filter, a non-string element is a JSON error of the document. A single string is accepted as before.
- **`refreshOn`** (≥ 0.5.0, triggered buffs only — `refreshOn needs a triggered buff` otherwise): a second trigger of the
  same shape (`event`, `by`, `reaction`, `alsoOn`, `move`; errors say `refreshOn…` instead of `trigger…`). When it fires
  **while the buff is active**, the expiry becomes now + duration (never earlier than it was, which only matters for
  `refresh: "extend"`); stacks, the windows' start and the cooldown are unchanged (the cooldown neither blocks it nor
  starts). While the buff is inactive it does nothing. `by: { character }` / `"self"` resolve like the trigger's; a
  character not on the team never refreshes. Example: "when an Elemental Skill hits an opponent, the duration is
  refreshed" = `refreshOn: { event: "damage", by: { character: <wearer> }, move: "skill" }`.
- **Stacks**: each accepted trigger adds a stack up to `maxStacks` (default 1); every effect value is
  multiplied by the current stacks. When the buff expires, stacks go back to 0.
- **refresh** (default `reset`), when a trigger arrives while the buff is active:
  `reset` = expiry becomes now + duration and windows restart; `extend` = expiry += duration;
  `ignore` = expiry unchanged. All three add a stack.
- **cooldown**: after an accepted trigger, further triggers are ignored for `cooldownS`.
- **window** `{ fromS, toS }`: the effect only counts from `fromS` to `toS` seconds after the buff
  (re)started (for a permanent buff: after the `osim_buff` call). Example: "ER +10% for the first 4 s".
- Seconds are converted to frames ×60, rounded. Durations must be > 0; cooldown ≥ 0.

### 5.3 Custom character (`CustomCharacter` + `slot`)

```ts
{
  slot: 1..4                                  // runs as osimcustom<slot>
  id: string; name?: string
  base: { element: ElementKey; weapon: 'sword'|'claymore'|'polearm'|'bow'|'catalyst'; rarity: 4|5; template?: CharacterKey }
  stats: { hp; atk; def; ascensionStat: { key: <plain stat key>; value } }   // level 90/90 base values
  talents: { normal: Hit[]; charged: Hit[]; plunge: Hit[]; skill: Hit[]; burst: Hit[] }
  passives: { key: 'A1'|'A4'|'C1'..'C6'; text: string; buffId?: string }[]
  simulation: {
    frames: { attack?; charge?; plunge?; skill?; burst?; dash?; jump? }        // total animation, frames
    particles: { skill: number; element?: ElementKey }                         // per skill cast
    burstCost: number; skillCooldownS: number; burstCooldownS: number
  }
}
Hit = {
  name: string
  scaling: { stat: 'atk'|'hp'|'def'|'em'; values: number[] }[]   // 1–15 values (talent Lv1–15), 1.2 = 120%
  element?: Element          // default: physical for normal/charged/plunge (char element for catalysts), char element for skill/burst
  icd?: string               // none | normal | charged | skill | skillhold | burst   (default by talent group)
  hitFrame?: number          // frames after the action starts; default: template's, else a typical value
  // optional osim extensions (not in workshop.ts yet):
  step?: number              // normal attacks: hits with the same step land in the same `attack` (1-based, no gaps)
  count?: number; intervalFrames?: number   // repeat the hit (damage over time)
  durability?: number        // element gauge ×100: 25 = 1U (default), 50 = 2U
  radius?: number            // circle hitbox around the target (default 2 normal/charged, 3 plunge, 5 skill/burst)
  plunge?: 'low'|'high'|'collision'         // default from the name: contains "low" / "high", else collision
  strike?: 'default'|'slash'|'blunt'|'pierce'|'spear'                       // default from weapon/talent
}
```

How it runs:

- **Base stats**: `stats.hp/atk/def` are the level 90/90 base values (ascension included);
  `ascensionStat` takes a plain stat key (`critRate_`, `atk_`, `eleMas`, `<element>_dmg_`, `heal_` …) in GO
  units. Other levels follow the growth curves and ascension steps of the template (else Raiden
  Shogun for 5★, Xiangling for 4★), scaled to match. Use `lvl=90/90` for exact values.
- **Normal attack**: without `step`, each `talents.normal` entry is one step of the chain (`attack`
  in the script does the next step; the chain length is the number of steps). `charge` after a
  normal attack uses `talents.charged`; bows' `aim` uses the charged hits too. `low_plunge` /
  `high_plunge` need an airborne state (Xianyun), as for every gcsim character; `collision=1` adds
  the collision hits. A single "Plunge DMG" entry serves both plunges.
- **Talent level**: `talent=a,s,b` in the config picks the multiplier (index = level − 1); C3 adds +3
  to the skill, C5 to the burst. Values past the table use its last value.
- **Scaling**: the first `scaling` entry is the main multiplier (ATK, or HP/DEF/EM via gcsim's
  `UseHP`/`UseDef`/`UseEM`); further entries add flat damage = stat × multiplier at the moment the hit
  is queued.
- **Skill**: hits as listed; on the first enemy hit of a cast it creates `particles.skill`
  particles (fractions: 2.5 = 2 or 3 at 50%) of `particles.element` (default: the character's
  element); a skill without hits creates them at its end. Cooldown `skillCooldownS` from the cast.
- **Burst**: needs full energy (`burstCost` = energy max), drains it ~5 frames into the cast,
  cooldown `burstCooldownS` from the cast.
- **Frames**: with a `template`, the engine runs the template character once in a scratch
  simulation and copies its frames: the cancel table of every normal attack step, charged/aimed
  shot, plunges, skill (tap) and burst, plus the frames its hits land on (used for hits without
  `hitFrame`, by index). `simulation.frames.<action>` (total animation length) stretches the table
  (template or default) to that length; `attack` applies to every normal attack step; `dash` / `jump`
  replace the default dash/jump length. Without a template: typical frames per weapon type.
  `osimInfo().slots[i].templateFrames` says whether the template could be used.
- **Passives**: a passive with `buffId` attaches that buff (must be in the same document) when the
  character is initialized: `A1`/`A4` always, `C1`–`C6` when `cons` ≥ n. Use `appliesTo:
  { character: "self" }` (or the custom character's `id`) for self-buffs. Passive `text` is ignored.
- Hits use ICD group default. Normal/charged hits of melee weapons apply the usual small hitlag;
  hits of normal, charged and plunging attacks run on the character's clock (delayed by hitlag),
  skill and burst hits on the global clock.

Validation (each problem becomes an `items` entry): element (not physical), weapon, rarity 4|5,
hp/atk/def > 0, ≥ 1 normal hit, ≥ 1 skill or burst hit, burstCost > 0, 1–15 multiplier values in
0…50, known `icd`/`strike`/`plunge`, frames 0…1200, hitFrame 0…3600, count ≤ 600 with
intervalFrames ≥ 1, passives' buffs present, template a real (non-custom) character.

### 5.5 Character corrections (`corrections`, extension ≥ 0.2.0)

Corrections change a character the engine already implements (estimated data, beta changes). The app
builds them from `CharacterCorrection` (`packages/core/src/workshop.ts`); this is the engine form:

```ts
interface Content {
  // … (5.)
  corrections?: {
    character: string                         // resolved like §5.1 (GO key, gcsim key/alias); not on the team → ignored
    baseFactor?: { hp?: number; atk?: number; def?: number }   // multiplies base HP / ATK / DEF at every level (1 = unchanged), > 0
    ascensionStat?: { stat: string; value: number }            // GO stat key + A6 value in GO units; replaces the built-in
                                                               // ascension bonus; the engine applies the ascension-phase
                                                               // fraction of the built-in one (0, 0, ¼, ½, ½, ¾, 1 for a 5★ A0…A6)
                                                               // (`key` is accepted instead of `stat`)
    tables?: Record<string, unknown>          // talent table name (talents.json) → the whole table, exactly the structure of
                                              // the built-in one (talents.json `values`; fractions: 1.2 = 120%)
    disabledCons?: number[]                   // 1…6: the character's own effect of that constellation is off
                                              // (C3/C5 talent level +3 included); the character still counts
                                              // its constellation for everything else
    energyCost?: number                       // burst energy cost (≥ 0)
    betaKit?: boolean                         // ≥ 0.6.0: run the character's beta kit (talents.json betaKit) instead of the live one
  }[]
}
```

- **Lifetime.** Like the rest of the document: every `registerCustomContent` call replaces all
  corrections. Tables that are not in the new document go back to their built-in values (`""` / `{}`
  restores every table). Corrections are applied when a character is created (beta kit, base stats,
  ascension stat, constellation switches, energy) and, for tables, for the whole run.
- **Errors.** Every problem is an `items` entry with `kind: "correction"` and `id` = the `character` as
  sent, in the usual error JSON (§4: `{ error, items }`; there is no separate `{ ok, errors }` form), and
  nothing is registered: unknown character, a custom slot (`osimcustomN`: edit the Workshop character
  instead), the same character corrected twice, unknown table name (the message lists the character's
  tables), a table whose structure differs from the built-in one (the message names the first
  mismatch, e.g. `table "attack": [2]: expected 2 entries, got 1 (shape [6 2 15])`), a non-number /
  non-finite / negative table value, `baseFactor` ≤ 0, an unknown ascension stat key, a constellation
  that is not an integer 1…6, a negative `energyCost`, `betaKit: true` for a character without a beta kit
  (`betaKit: bennett has no beta kit (beta kits: keqing)`; a traveler GO key names both keys).
- **Characters.** `character` is resolved like §5.1. A GO traveler key (`TravelerAnemo`) means both
  `aetheranemo` and `lumineanemo`; their talent tables are the same tables. `osimInfo().correctable`
  lists every character key a correction can name (all implemented characters, no custom slots).
- **Base stats.** `baseFactor` multiplies the character's own base HP / ATK / DEF (level curve +
  ascension, from the catalog) at every level; the weapon's base ATK is not scaled. Applied right
  after gcsim computes base stats, so everything that reads them (HP-scaling, Bennett's burst …) sees
  the corrected values.
- **Ascension stat.** Plain stat keys a character can ascend in: `hp_ atk_ def_ critRate_ critDMG_
  enerRech_ heal_ eleMas physical_dmg_ <element>_dmg_`. The built-in ascension stat is removed and the
  new one added with the fraction the built-in stat has at the character's ascension phase
  (`lvl=…/<max>`), e.g. Raiden ER 32 % → `critRate_ 20`: +20 % CRIT at A6, +15 % at A5 (`lvl=70/80`).
- **Constellation switches** work because every `c.Base.Cons` comparison in `internal/characters/**`
  goes through `ConsOn(n)` (OSIM-CHANGES.md). A disabled constellation is off wherever the character's
  code checks it — including code of higher constellations that reuses it (Beidou C2 off at C4 = C1
  behaviour for her burst bounces). `.char.cons` in scripts and other characters' / weapons' code
  still see the real constellation count. Known exception: Columbina's Lunar elevation table is
  indexed by the constellation count; switching off C1 removes all of it, switching off C2…C6 alone
  does not change it.
- **Energy cost** replaces the character's `EnergyMax` after it is created (before the starting
  energy is set: a full start is a full start at the new cost; `start_energy` is capped by it).
- **Beta kit** (`betaKit`, ≥ 0.6.0). Some characters' packages also implement a reworked kit from a game beta, next to
  the live kit; `talents.json` (`characters.<key>.betaKit = { label }`) and `osimInfo().betaKits` list them — today only
  **Keqing**, `"GI 7.4 beta (v7.3.50)"` (her Enlightenment rework, `docs/beta/keqing-7.3.50.md`). The beta kit is selected
  by the character profile param **`beta=1`**: `keqing char lvl=90/90 cons=0 talent=9,9,9 +params=[beta=1];` (works in
  pasted scripts; `0` or no param = live kit; any other value fails the run with `keqing: unknown beta kit beta=2 (beta=1
  selects the beta kit, 0 the live kit)`; on a character without a beta kit the param is ignored, like other unknown
  gcsim params). `betaKit: true` makes the engine set `beta=1` on that character's profile **before the character is
  created** (hook `character.OnProfile`, first thing in `core.AddChar`), so generated and script-written `char` lines
  behave alike; it overrides an explicit `beta=0` on the line (the correction is global) and keeps the line's other params;
  the parsed config itself is not modified (a copy of its params map). `betaKit: false` or missing = live kit.
  `osimInfo().betaKitsOn` lists the characters the registered content switches. A beta kit's talent tables are the
  character's tables (correctable as usual); its other numbers are the package's (§9).
- **Talent tables** are the package variables of `zz_<char>.dm.go` (travelers:
  `traveler/common/<element>/stats.go`), registered by generated `zz_osim_tables.go` files. Corrected
  values are written into the same arrays, so code that holds a table sees them; a character that
  copies a table value at creation time still sees the corrected value (tables are set before
  characters are created). A table can be ragged (Vesna's normal attack: 6 steps, step 3 has 2 hits):
  send exactly the structure of the built-in `values`.

**`talents.json`** (built next to `main.wasm` by `npm run build:wasm`, served at `/engine/talents.json`;
≈ 342 KB, 1183 tables, 131 character keys, 1 beta kit):

```ts
interface TalentsManifest {
  version: 1
  engine: string                              // = version.json hash
  characters: Record<string /* gcsim key */, {
    tables: {                                 // in source order (normal attack first, then skill, burst)
      name: string                            // the key for corrections.tables
      group: 'attack' | 'skill' | 'burst' | 'other'
      labels: string[]                        // game labels from the package's config.yml ("Wind Pinion DMG"),
                                              // one per 15-value row in row order; "" when unknown
      shape: number[]                         // largest length per nesting level, e.g. [15], [6, 2, 15]
                                              // (steps × hits × levels); rows are always 15 talent levels
      values: unknown                         // built-in values, nested arrays (the exact structure to send)
    }[]
    betaKit?: { label: string }               // ≥ 0.6.0: the character has a beta kit (correction betaKit); absent = none
  }>
}
```

`betaKit` comes from the character package's `betakit.Register(keys.X, "<label>")` call (`pkg/osim/betakit`; the label
is a string literal that `tools/engine-tables/generate.mjs` reads); `osimInfo().betaKits` reports the same registry at
runtime (the smoke test checks they agree).

- `group` comes from the config.yml mapping (`attack(…)` / `skill(…)` / `burst(…)`; the group of the
  table's first row). A table whose config entry is a second value of a game line (`name(Label|1)`)
  gets the label `"Label (value 2)"` (e.g. `"Low/High Plunge DMG (value 2)"` for `highPlunge`).
- Travelers list every gcsim key (`aetheranemo`, `lumineanemo` …) with the same tables. Their tables have
  no config.yml mapping: labels are `""` and `group` comes from the talent file that uses the table
  (`skill.go` → skill …).

Example entries:

```json
"vesna": { "tables": [
  { "name": "attack", "group": "attack", "shape": [6, 2, 15],
    "labels": ["1-Hit DMG", "2-Hit DMG", "3-Hit DMG", "3-Hit DMG", "4-Hit DMG", "5-Hit DMG", "6-Hit DMG"],
    "values": [[[0.4042, …15 values]], [[0.48676, …]], [[0.28079, …], [0.28079, …]], [[…]], [[…]], [[…]]] },
  { "name": "pinion", "group": "skill", "shape": [15], "labels": ["Wind Pinion DMG"],
    "values": [0.104, 0.1118, 0.1196, 0.13, 0.1378, 0.1456, 0.156, 0.1664, 0.1768, 0.1872, 0.1976, 0.208, 0.221, 0.234, 0.247] },
  …
] }
```

```json
{ "corrections": [
  { "character": "Vesna", "tables": { "pinion": [0.208, 0.2236, …15 values] } },
  { "character": "RaidenShogun", "disabledCons": [2], "energyCost": 80, "baseFactor": { "atk": 1.05 },
    "ascensionStat": { "stat": "enerRech_", "value": 30 } },
  { "character": "Keqing", "betaKit": true }
] }
```

#### Keqing's GI 7.4 beta kit (what `beta=1` runs)

From `docs/beta/keqing-7.3.50.md` (beta data, may change); estimates and choices in
`internal/characters/keqing/config.yml`. The multiplier tables are the live ones (unchanged in the beta).

- **Enlightenment** (`internal/template/enlightenment`): Keqing is Radiant Yang. The aspects are a fixed table by
  character key — Radiant Yang: Chongyun, Xiao, Ganyu, Yanfei, Keqing, Hu Tao; Profound Yin: Yelan, Shenhe, Xianyun;
  both: Zhongli, Pingmo — and count whatever kit runs (live kits do not read them). Accord = the party has a Yang and a
  Yin (a "both" character counts for each); Grand Accord = a Yang and a Yin skill/burst within 30 s, lasts 30 s, 18 s
  cooldown (`.status.grand-accord`).
- **Thunderbrand**: per-opponent mark, 10 s (enemy status `keqing-thunderbrand`; "Stormscar" in the Seal of Accord text is
  read as the same mark). Applied with Accord by the Lightning Stiletto hit; by the burst's final strike (Accord) or, with
  C2, first strike (no Accord needed) on an unmarked opponent.
- **Sublime Starslash**: 280% ATK Electro, Elemental Skill DMG (1U, no ICD, single target, 10 frames after the trigger —
  estimates). Unleashed per marked opponent hit by the final strike (Accord) / the first strike (C2) — the burst does
  **not** consume the mark — and by **Seal of Accord** (Accord): when a Charged Attack lands and a marked opponent is within
  8 m, the mark on her target (the primary target if marked, else the closest marked one) is dispelled for 1 Starslash
  (once per Charged Attack).
- **Grand Accord**: Normal/Charged Attacks ×1.15, Elemental Skill (incl. Starslash) / Burst ×1.25 of the original DMG = the
  talent multiplier, read when the attack is created (gcsim's precedent: Wriothesley C2, Neuvillette A1); flat DMG added
  later is not scaled, plunges are not affected.
- **A4** also EM +80. **C1** + Electro DMG +15% for 10 s after Keqing applies Thunderbrand. **C2** particle chance 100%
  (5 s CD) + the first-strike Starslash. **C4** + Normal/Charged Attack DMG +20% for 10 s after an off-field member's attack
  damages a marked opponent; Accord: Enlightened members' Skill/Burst DMG +20% (whole run). **C6** each entity also CRIT DMG
  +6% for 8 s.
- gcsl: `.keqing.beta` (1/0), `.keqing.thunderbrand` (remaining frames on the primary target).

### 5.6 Beta weapons (`weapons`, extension ≥ 0.4.0)

A beta weapon is a weapon that is not in the game or the engine yet (Workshop). The engine only
needs its numbers; it runs under a **reserved weapon key per weapon type**:

| `weaponType` | Key in the config |
| --- | --- |
| `sword` | `osimweaponsword` |
| `claymore` | `osimweaponclaymore` |
| `polearm` | `osimweaponpolearm` |
| `bow` | `osimweaponbow` |
| `catalyst` | `osimweaponcatalyst` |

The content lists **one entry per wielder**: which character holds which numbers.

```ts
interface Content {
  // … (5.)
  weapons?: {
    character: string                         // the wielder, resolved like §5.1: GO key, gcsim key/alias, osimcustomN, the id of a
                                              // custom character in the same document; a GO traveler key = aether and lumine; not "self"
    id?: string                               // Workshop weapon id (error items, event log)
    name?: string
    weaponType: 'sword' | 'claymore' | 'polearm' | 'bow' | 'catalyst'
    baseAtk: number                           // level 90 base ATK, > 0 and ≤ 10000
    substat?: { key: string; value: number } | null   // level 90 secondary stat: plain GO stat key + value in GO units
  }[]
}
```

How it runs:

- **Config line**: the wielder uses the reserved key of the weapon's type,
  `keqing add weapon="osimweaponsword" refine=5 lvl=90/90;` (§6.6). The character must have an entry
  in `weapons`, and its `weaponType` must match the key.
- **Base ATK** goes into the character's base ATK (gcsim `BaseATK`, where a real weapon's base ATK
  goes), so ATK% scales it and everything that reads base ATK (Bennett's burst …) sees it. The Go
  tests prove a beta sword with Dull Blade's base ATK at 70/70 or 90/90 gives bit-identical damage to
  Dull Blade at that level (50 seeds).
- **Substat** is added to the character's base stats, like an `add stats` line: `critRate_ 25` =
  `add stats cr=0.25` (bit-identical when that line comes after the character's other `add stats`
  lines). Keys: the plain stats `hp hp_ atk atk_ def def_ eleMas enerRech_ critRate_ critDMG_ heal_
  physical_dmg_ <element>_dmg_` (also `dmg_`, `all_dmg_`, `atkSPD_`); value ≥ 0, at most 1000 for percent
  keys (ending in `_`) and 100000 for flat keys. `null` or missing = no substat.
- **`lvl=` and `refine=` are ignored**: the values are the level 90 values whatever the config says
  (both still show in `character_details[i].weapon`). Write `lvl=90/90` (the parser requires a level)
  and the refinement the passive buffs were built for.
- **The passive is not handled by the engine.** The app expands it into ordinary buffs per wielder
  (ids like `<weaponId>.r<R>.<i>@<member>`, an app convention; for the engine they are plain buff ids),
  registers them in `buffs` of the same document and attaches them with `osim_buff` (§6.3).
- **Errors at registration** (`kind: "weapon"`, `id` = the item's `id`, else its `character` as sent;
  nothing is registered): missing or unknown character, `"self"`, a character that already has a beta
  weapon in the document (a traveler GO key claims both aether and lumine), unknown `weaponType`,
  `baseAtk` not a finite number in (0, 10000], unknown substat key, substat value negative, not finite
  or above the limit.
- **Errors when the run starts** (`simulate*` / `sample` / `initializeAggregator`, error JSON): a reserved key
  for a character without an entry, `osimweaponsword: no beta weapon registered for keqing
  (registerCustomContent weapons)` (WASM and CLI; Go tests run it without stats instead); a key of
  another type than the registered one, `keqing wields osimweaponclaymore but the beta weapon
  registered for keqing is a sword (osimweaponsword)`.
- **Lifetime**: like the rest of the document; every registration replaces all beta weapons (`""` /
  `{}` removes them). `osimInfo().betaWeapons` lists the characters that have one.
- gcsim does not check a weapon's class against the character (a sword key on a claymore user runs),
  neither does the extension; only the key must match the registered `weaponType`.

```json
{ "weapons": [
  { "character": "Keqing", "id": "beta-lightblade", "name": "Beta Lightblade", "weaponType": "sword",
    "baseAtk": 674, "substat": { "key": "critDMG_", "value": 44.1 } }
] }
```

### 5.4 Examples

The full example used by the Go tests and the smoke test is
[`pkg/osim/testdata/content.json`](pkg/osim/testdata/content.json) with the config
[`pkg/osim/testdata/team.txt`](pkg/osim/testdata/team.txt).

Team buff, triggered ("Beta · Electro resonance ×2" from the design):

```json
{
  "id": "beta-electro-resonance", "name": "Beta · Electro resonance ×2",
  "scope": "team", "appliesTo": { "element": "electro" },
  "effects": [
    { "stat": "atk_", "value": 25 },
    { "stat": "electro_dmg_", "value": 15 },
    { "stat": "enerRech_", "value": 10, "window": { "fromS": 0, "toS": 4 } }
  ],
  "timing": { "kind": "triggered", "trigger": { "event": "burst", "by": { "element": "electro" } },
              "durationS": 12, "cooldownS": 20, "maxStacks": 1, "refresh": "reset" }
}
```

Character buff, permanent (a passive of custom character `beta-hero`):

```json
{ "id": "beta-hero-a4", "scope": "character", "appliesTo": { "character": "self" },
  "effects": [{ "stat": "skill_dmg_", "value": 30 }, { "stat": "critRate_", "value": 10 }],
  "timing": { "kind": "permanent" } }
```

Enemy debuff, triggered by a character:

```json
{ "id": "beta-electro-shred", "scope": "enemy", "appliesTo": "all",
  "effects": [{ "stat": "electro_res_shred_", "value": 20 }, { "stat": "def_shred_", "value": 10 }],
  "timing": { "kind": "triggered", "trigger": { "event": "skill", "by": { "character": "beta-hero" } },
              "durationS": 10, "cooldownS": 0, "maxStacks": 1, "refresh": "reset" } }
```

Stacking buff on reactions:

```json
{ "id": "ec-stacks", "scope": "character", "appliesTo": { "character": "Fischl" },
  "effects": [{ "stat": "electro_dmg_", "value": 8 }],
  "timing": { "kind": "triggered", "trigger": { "event": "reaction", "by": "any", "reaction": "electrocharged" },
              "durationS": 6, "cooldownS": 0.5, "maxStacks": 3, "refresh": "reset" } }
```

Beta artifact set team part (≥ 0.5.0; GI 7.4 beta "Empyrean Sojourn" 4pc: "when the party's Contract level is at least
2, after the wearer uses a Skill or Burst, party members under Contract get DMG +30% for 7 s; a Skill hit refreshes the
duration; same-name set bonuses do not stack"; Contract = Liyue members), one buff per wearer (here Xiangling):

```json
{ "id": "empyrean.4.1@xiangling", "scope": "team", "appliesTo": { "region": "liyue" },
  "effects": [{ "stat": "dmg_", "value": 30 }],
  "timing": { "kind": "triggered",
              "trigger": { "event": "skill", "alsoOn": ["burst"], "by": { "character": "xiangling" } },
              "durationS": 7, "cooldownS": 0, "maxStacks": 1, "refresh": "reset",
              "refreshOn": { "event": "damage", "by": { "character": "xiangling" }, "move": "skill" } },
  "requires": { "region": "liyue", "atLeast": 2 },
  "stackKey": "empyrean.4.1" }
```

`pkg/osim/buff_team_test.go` (`TestEmpyreanSojournShape`) runs it with one and two wearers.

Custom character (abridged; full version in `content.json`):

```json
{
  "slot": 1, "id": "beta-hero", "name": "Beta Hero",
  "base": { "element": "electro", "weapon": "sword", "rarity": 5, "template": "Keqing" },
  "stats": { "hp": 13103, "atk": 323, "def": 799, "ascensionStat": { "key": "critDMG_", "value": 38.4 } },
  "talents": {
    "normal": [
      { "name": "1-Hit DMG", "step": 1, "scaling": [{ "stat": "atk", "values": [0.41, 0.44, 0.48, 0.52, 0.55, 0.59, 0.64, 0.69, 0.74, 0.8, 0.86, 0.92, 0.98, 1.04, 1.1] }] },
      { "name": "2-Hit DMG", "step": 2, "scaling": [{ "stat": "atk", "values": [0.41, 0.44, 0.48, 0.52, 0.55, 0.59, 0.64, 0.69, 0.74, 0.8, 0.86, 0.92, 0.98, 1.04, 1.1] }] },
      { "name": "3-Hit DMG", "step": 3, "scaling": [{ "stat": "atk", "values": [0.27, 0.29, 0.32, 0.35, 0.37, 0.4, 0.43, 0.46, 0.5, 0.54, 0.58, 0.62, 0.66, 0.7, 0.74] }] },
      { "name": "3-Hit DMG", "step": 3, "scaling": [{ "stat": "atk", "values": [0.3, 0.32, 0.35, 0.38, 0.41, 0.44, 0.48, 0.51, 0.55, 0.59, 0.64, 0.68, 0.73, 0.78, 0.82] }] }
    ],
    "charged": [{ "name": "Charged Attack DMG", "scaling": [{ "stat": "atk", "values": [0.77, 0.83, 0.9, 0.99, 1.05, 1.12, 1.22, 1.32, 1.42, 1.53, 1.65, 1.78, 1.91, 2.04, 2.17] }] }],
    "plunge": [{ "name": "Plunge DMG", "scaling": [{ "stat": "atk", "values": [0.64] }] }],
    "skill": [
      { "name": "Slash DMG", "element": "electro", "hitFrame": 40,
        "scaling": [{ "stat": "atk", "values": [1.68, 1.81, 1.93, 2.1, 2.23, 2.35, 2.52, 2.69, 2.86, 3.02, 3.19, 3.36, 3.57, 3.78, 3.99] },
                    { "stat": "em", "values": [0.5] }] }
    ],
    "burst": [
      { "name": "Consecutive Slash DMG", "element": "electro", "count": 8, "intervalFrames": 8,
        "scaling": [{ "stat": "atk", "values": [0.24, 0.26, 0.28, 0.3, 0.32, 0.34, 0.37, 0.4, 0.43, 0.47, 0.5, 0.53, 0.56, 0.6, 0.63] }] }
    ]
  },
  "passives": [{ "key": "A4", "text": "Skill DMG +30%, CRIT Rate +10%.", "buffId": "beta-hero-a4" }],
  "simulation": { "frames": { "skill": 36 }, "particles": { "skill": 2.5, "element": "electro" },
                  "burstCost": 40, "skillCooldownS": 7.5, "burstCooldownS": 12 }
}
```

## 6. Config lines per Workshop kind

Config regions (see `docs/analysis/04-simulation.md`): setup (characters), experiment (Workshop),
options, rotation. gcsl comments start with `#`.

### 6.1 Custom enemy → built-in `target` lines (no extension needed)

One `target` line per entry of `CustomEnemy.targets`:

```
target lvl=<level> pos=<x>,<y> radius=<r> resist=<base> <element>=<extra> … [hp=<hp>] [freeze_resist=<f>] [particle_threshold=<dmg> particle_drop_count=<n> particle_element=<element>];
```

| Option | Meaning |
| --- | --- |
| `lvl=` | enemy level 1–100 |
| `pos=x,y` `radius=` | position and hitbox radius (default radius 1); the player stands at 0,0 |
| `resist=` | adds this to **all** eight resistances (7 elements + physical), 0.1 = 10% |
| `<element>=` (`pyro hydro dendro electro cryo anemo geo physical`) | adds to that one resistance **on top of** `resist=` (and of earlier mentions): Electro 20% with base 10% is `resist=0.1 electro=0.1`, not `electro=0.2` |
| `hp=` | enemy HP; turns on damage mode: the iteration ends when **every** target is dead (`duration` is ignored), and then **every** target line must have `hp=` (parse error otherwise) |
| `freeze_resist=` | 0–1 |
| `particle_threshold=` `particle_drop_count=` `particle_element=` | drop `particle_drop_count` particles of `particle_element` (or `none`: clear) every `particle_threshold` damage dealt to this target |

Mapping: `level` → `lvl`; `resist` → pick a base (e.g. the most common value) for `resist=` and write
the difference for every element that differs (or `resist=0` and all eight explicitly);
`hp: 'infinite'` → no `hp=` (fixed-duration run, `options duration=`); a finite `hp` → `hp=` on every
target, which also means the run ends when all are dead (`endWhenDead: false` with finite HP cannot be
expressed: leave `hp=` out); `freezeResist` → `freeze_resist`; `particles` →
`particle_threshold=<threshold> particle_drop_count=<dropEnergy ?? 1> particle_element=<element ?? none>`.

```
target lvl=100 resist=0.1 electro=0.1 physical=0.2 pos=0,2.4 radius=1;
target lvl=100 resist=0.1 pos=2,3 radius=1.5 particle_threshold=250000 particle_drop_count=1;
```

A permanent enemy RES reduction can also be folded into the `target` line; DEF reduction and
triggered debuffs need `osim_buff`.

### 6.2 Permanent buff (character / team) → `add stats` (no extension needed) or `osim_buff`

For `timing.kind: "permanent"` with only plain stats, `appliesTo` `all` / `{element}` /
`{character}` and no `window`: one `add stats` line per affected member, values converted to gcsim
units (percent keys ÷ 100):

| GO key | `add stats` key | | GO key | `add stats` key |
| --- | --- | --- | --- | --- |
| `hp` | `hp` | | `critRate_` | `cr` |
| `hp_` | `hp%` | | `critDMG_` | `cd` |
| `atk` | `atk` | | `heal_` | `heal` |
| `atk_` | `atk%` | | `<element>_dmg_` | `<element>%` |
| `def` | `def` | | `physical_dmg_` | `phys%` |
| `def_` | `def%` | | `dmg_` / `all_dmg_` | `dmg%` |
| `eleMas` | `em` | | `atkSPD_` | `atkspd%` |
| `enerRech_` | `er` | | | |

```
raiden add stats atk%=0.25 electro%=0.15;      # Workshop: "Beta permanent buff"
```

Everything else (`active`, windows, move/element-specific keys, `*_dmgInc`, cooldown keys, enemy
keys) needs `osim_buff`, which also works for plain permanent buffs: `osim_buff("<id>");`.
Difference: `add stats` values are part of the character's stats (shown in `character_details`);
`osim_buff` stats are buffs (gcsim mods).

### 6.3 Triggered buffs, team buffs, enemy debuffs → `osim_buff` (extension)

```
osim_buff("<buff id>");                 # targets from appliesTo
osim_buff("<buff id>", "<target>");     # override: "team" (= appliesTo), "all", "active", "enemy", or a character
```

- Put the calls in the experiment region, **before the rotation** (they are statements: a call
  after an endless `while 1 { … }` never runs). They take effect from that point of the run
  (frame 0/1 when they come first).
- Calling the same id (with the same target) again does nothing; the function returns 1 when it
  attached, 0 when it already was. A buff whose `requires` is unmet (§5.2) also returns 1 the first time; it stays
  inactive for the run.
- Second argument: a character (`"raiden"`, `"osimcustom1"`, a GO key …) attaches the buff to that
  member only; `"enemy"` is accepted for readability on enemy-only buffs.
- An unknown id stops the iteration with an error (section 4); `validateConfig` does not check ids.
- Passive buffs of custom characters are attached automatically (section 5.3); emitting
  `osim_buff` for them as well is harmless.

### 6.4 Custom character → `osimcustom<slot>`

The registered `slot` decides the key: slot 1 → `osimcustom1` … slot 4 → `osimcustom4`. Use it like any
character, with the usual weapon/set/stats lines (`customCharacterSetup(item, slot)` →
`{ gcsimKey: "osimcustom<slot>", lines }`):

```
osimcustom1 char lvl=90/90 cons=0 talent=9,9,9;
osimcustom1 add weapon="mistsplitterreforged" refine=1 lvl=90/90;
osimcustom1 add set="thunderingfury" count=4;
osimcustom1 add stats hp=4780 atk=311 atk%=0.466 electro%=0.466 cr=0.311;
...
active osimcustom1;
osimcustom1 skill, burst, attack:3, charge;
```

- Pick a weapon of the character's weapon type (gcsim does not check it; passives of mismatched
  weapons may misbehave).
- Actions: `attack`, `charge`, `aim` (bows), `skill`, `burst`, `low_plunge` / `high_plunge` (airborne
  only; `[collision=1]`), `dash`, `jump`, `walk`, `swap`. No `hold` variants or character-specific
  params.
- Sword/polearm users need an `attack` before `charge` (gcsim rule); after the last step of the
  chain the next `attack` is N1 again.

### 6.5 Target formula

Not sent to the engine.

### 6.6 Beta weapon → `osimweapon<type>`

The member's weapon line uses the reserved key of the weapon's type; the content entry (§5.6) gives
the numbers, the passive comes as buffs:

```
keqing add weapon="osimweaponsword" refine=5 lvl=90/90;     # Workshop: "Beta Lightblade" R5
...
osim_buff("beta-lightblade.r5.0@keqing");                   # its passive (experiment region)
```

```json
{ "weapons": [{ "character": "keqing", "id": "beta-lightblade", "weaponType": "sword", "baseAtk": 674,
                "substat": { "key": "critDMG_", "value": 44.1 } }],
  "buffs": [{ "id": "beta-lightblade.r5.0@keqing", "scope": "character", "appliesTo": { "character": "keqing" },
              "effects": [{ "stat": "skill_dmg_", "value": 40 }], "timing": { "kind": "permanent" } }] }
```

- One entry per member that wields it; two members with the same beta weapon are two entries.
- A custom character (`osimcustomN`) can wield one: name it by its slot key or Workshop `id`.

## 7. Results

- Custom characters appear under their key: `character_details[i].name === "osimcustom1"`, and
  per-character statistics are in team order as usual. Map `osimcustom<slot>` back to the Workshop
  character through the slot used for the run.
- `osim_buff` activity shows in the event log (`sample`) as user events
  `osim_buff attached: <id>` (with `stack_key` when set) / `osim_buff triggered: <id>` (with stacks, expiry, cooldown)
  / `osim_buff refreshed: <id>` (refreshOn; stacks, expiry) / `osim_buff inactive: <id>` (unmet `requires`, with the
  reason), and as mods named `osim-<id>`, `osim-<id>-atk`, `osim-<id>-cd`, `osim-<id>-e<n>[-<element>]` (enemies) —
  `osim-stack-<stackKey>…` for buffs with a stack key. (`<id>` there is followed by `@<target>` for a target override
  and `#<owner index>` for a "self" buff of a passive.)
- The custom character logs `osim custom character` at start (id, name, template).
- A beta weapon shows as its reserved key: `character_details[i].weapon` = `{ name: "osimweaponsword", refine,
  level, max_level }` (the config's values, which the engine ignores); its base ATK and substat are in
  `character_details[i].snapshot` (not in `stats`, the config's `add stats`). It logs a weapon event
  `osim beta weapon` at start (id, name, key, base_atk, substat, substat_value; gcsim units).

## 8. Native CLI

`OSIM_CONTENT=<content.json> go run ./cmd/gcsim -c <config>` registers the same JSON before parsing
(`-out <file>` writes the `SimulationResult`, `-sample <file>` a sample). Without `OSIM_CONTENT`,
configs that use `osimcustomN` or a beta weapon key (`osimweapon<type>`) fail. Corrections (§5.5) in the document apply to every iteration of the
run; an invalid document stops the CLI with the same message as the WASM error.

## 9. Known limits

- At most 4 custom characters at a time (slots 1–4) per instance; a team can use them all.
- Custom characters are approximations: no hold skills, stances, infusions, shields, heals, HP
  drain, special states or character conditions (`.osimcustom1.xxx`); constellations only through
  passive buffs and the fixed C3 (skill) / C5 (burst) +3 talent levels; one circle hitbox around the
  primary target per hit; ICD group default; particles only from the skill; template frames are
  read from the template's tap skill and plain actions (state-dependent frames such as Raiden's
  Musou chain are not reproduced).
- Buffs can change stats, attack bonuses (DMG/CRIT/flat DMG by move or element), cooldowns, and
  enemy DEF/RES. Not supported: shield strength, incoming healing, movement, talent level boosts,
  infusions, reaction-specific bonuses (e.g. `vaporize_dmg_`, `swirl_dmg_`), energy or stamina effects.
- Enemy debuffs hit every enemy; triggered debuffs do not reach enemies that spawn while active.
- Stat buffs are read when each attack snapshots (gcsim's normal behaviour), not frozen at trigger time.
- `validateConfig` only parses: unknown `osim_buff` ids and unregistered custom character slots
  surface when iterations run.
- Registered content is global per instance (and per process in the native CLI); replacing it while
  a run is in progress is not supported.
- `simulate()` keeps gcsim's random seeds; use `simulateSeeded` for reproducibility.
- Beta weapons (§5.6): one beta weapon per character per registration (per instance), so two teams
  run with the same registration give a character the same one; the stats are the level 90 values
  (no level scaling, `lvl=` is ignored; no refinement either: the passive is the app's buffs); the
  weapon class is not checked against the character, as in gcsim.
- Character corrections (§5.5): talent tables are corrected for the whole instance (they are shared
  package data), so a correction also reaches a character that is not on the team (harmless: nothing
  reads its tables) and a template probe of a custom character (frames only, unaffected). Switching
  a constellation off only affects that character's own code: `.char.cons`, weapons, artifacts and other
  characters still see the real count; Columbina's elevation bonus is indexed by the count (§5.5).
  Values a character derived from a table at package initialisation (Go `init`; none does today) would not follow a
  correction. No per-hit corrections (frames, hitboxes, ICD, particles, cooldowns): only base stats,
  ascension stat, multiplier tables, constellation switches, the energy cost and the beta kit switch.
- Beta kits (§5.5): only what a character package implements (today Keqing's GI 7.4 beta kit); its numbers that are
  not talent tables (Starslash 280%, Grand Accord 115%/125%, C1/C4/C6 values …) are Go constants, not correctable.
  Beta data and the many estimates (frames, ICD, "nearby", mark rules) are listed in the package's `config.yml`.
  The Enlightenment aspects (§5.5 Keqing) are a fixed table: a live kit is Enlightened too, which only matters to
  characters that read it (Pingmo, Keqing's beta kit).
- `energy` buff effects (§5.2) are flat and once per accepted trigger; there is no "energy over time" and no ER scaling.
- The energy run (§10) is gcsim's `ignore_burst_energy` mode: a rotation that reads energy behaves differently there,
  see §10 "Limits".

## 10. Energy run (`osimEnergySeeded`, extension ≥ 0.7.0)

"How much Energy Recharge does each member need for this rotation?" — gcsim's own answer, the calculation its substat
optimizer uses (`pkg/optimization/optstats.OptimizerERStat`, reduced like `CustomEnergyAggBuffer.Add`; the optimizer
then takes the 80th percentile of "additional ER" over 350 iterations, `pkg/optimization/opt_energy.go`), one iteration
per call. Engine side: `pkg/osim/energy.go` (`AttachEnergy`, a copy of the collector: `optstats` cannot be imported,
it imports `pkg/simulation`, which imports `pkg/osim`).

**Version gate.** `version.json` `osim` ≥ `"0.7.0"` (`ENERGY_NEEDED_MIN_OSIM` in `@osim/core`; `engineHasEnergyRun()` in
`@osim/sim-runtime`), at runtime `typeof globalThis.osimEnergySeeded === 'function'` or `osimInfo().energyRun`. An older
engine has no export: the app's worker answers an energy request with "this engine build has no energy run
(osimEnergySeeded): it needs the optimized-sim extension 0.7.0 or later" (`NO_ENERGY_RUN`).

**Call order** (a simulation worker, §3): `registerCustomContent(json)` → `initializeWorker(cfg)` →
`osimEnergySeeded(seed, includeFirstBurst)` × N. No aggregator. Seeds as for `simulateSeeded` (the app uses
`iterationSeed(base, i)` = base + i + 1); same seed → byte-identical JSON, natively and in WASM.

**What one call does.** It copies the parsed config, sets `Settings.IgnoreBurstEnergy = true` on the copy (gcsim's
`options ignore_burst_energy=true`: every burst goes off when the rotation asks for it, energy or not; its cost is still
drained) — the parsed config is not modified, so `simulate` / `simulateSeeded` keep running the config as written — runs
`simulation.New`, attaches the collector (after the characters are initialized, before the run) and runs one iteration.

**Result** (characters in the config's order; fractions: 1.3 = 130 %):

```json
{"characters":[
  {"key":"raidenshogun","energyMax":90,"er":2.77728,"erNeeded":1.866716867469879,"additional":-1.1075510843373497,"bursts":3},
  {"key":"xingqiu","energyMax":80,"er":1.9875318020000001,"erNeeded":2.6859375000000005,"additional":0.6984056979999995,"bursts":4},
  …
]}
```

(`fixtures/sample-config.txt`, seed 1, first burst not counted.)

| Field | Meaning |
| --- | --- |
| `key` | gcsim key as in the config / result (`raidenshogun`, `osimcustom1`, `pingmo` …) |
| `energyMax` | burst cost (`EnergyMax` after corrections, §5.5 `energyCost`) |
| `er` | ER at the start of the iteration, read when the collector is attached: base, ascension, weapon, artifacts, `add stats`, and what initialization sets up (weapon / set / character passives, resonance). Not buffs the script attaches when it starts (`osim_buff` calls run with the script): those are in the weighted ER below |
| `erNeeded` | number ≥ 1, or `null` (below) |
| `additional` | number (negative = surplus), or `null` (below) |
| `bursts` | bursts counted |

Errors: the usual error JSON (§4): `osimEnergySeeded: call initializeWorker first`, `osimEnergySeeded expects a seed
string`, `osimEnergySeeded: seed must be a decimal uint64 string`, and run errors with their config position like
`simulateSeeded` (`ln33:10: osim_buff: unknown buff id "nope" (register it with registerCustomContent)`).

**Semantics.** A burst is an `OnEnergyBurst` event (the burst's energy being drained). Its **window** is the time since
the same character's previous burst (or the start of the iteration). In a window the collector sums, from
`OnEnergyChange`:

- **raw** = Σ particle energy ÷ the character's ER when it arrived (the particle's value before ER, off-field reduction
  included). Particle energy is the amount gcsim computes, **before the energy cap** (energy wasted at full still counts:
  the window measures what came, not what fit);
- **flat** = Σ non-particle energy (`AddEnergy`: e.g. Raiden's burst restoring the team, normal-attack energy, the buff
  `energy` effect of §5.2), not scaled by ER; an energy loss counts only as far as it drained energy;
- **weighted ER** = Σ (ER × raw) ÷ Σ raw — the ER the particles came with; the ER at the burst when the window has no
  particle energy.

Per burst: **ER needed** = max((cost − flat) ÷ raw, 1). Without particle energy: 1 when flat ≥ cost, otherwise the burst
is **unreachable** (no ER makes it). Per iteration and character, over the **counted** bursts — every burst but the
character's first one, or all of them with `includeFirstBurst`:

- `erNeeded` = the highest ER needed; 1 when no burst is counted;
- `additional` = the highest (ER needed − weighted ER): how much ER the build lacks for that burst; 1 − `er` when no
  burst is counted;
- both `null` when a counted burst is unreachable;
- `bursts` = the number of counted bursts.

The per-burst numbers are bit-identical to `OptimizerERStat`'s (`pkg/osim/energy_test.go` compares them). Differences from
gcsim's reduction, on purpose: `includeFirstBurst` (gcsim always skips the first burst, since characters start with full
energy and that window says nothing); a window without particle energy is 1 or unreachable (`null`) where gcsim writes
999999999999.9 for both; no counted burst gives `additional` 1 − `er` (gcsim 1 − 99999999999 with one burst).

**`includeFirstBurst`**: only meaningful when the characters start with no energy (`+params=[start_energy=0]`,
`ScriptOptions.startEnergy: 'empty'`); with a full start the first window is usually unreachable or far too high.

**App side** (`@osim/sim-runtime`): `WasmEngine.energy(config, opts)` (`SimEngine.energy`, `EnergyRunOptions` /
`EnergyOutput` in `@osim/core`): default 500 iterations, queued like `run()` (priority, preemption, abort), iteration i with
`iterationSeed(seed, i)` on the simulation workers (`{ type: 'energy', run, itr, seed, first }` → `{ type: 'energized',
run, itr, json | error }`), collected per character into `erNeeded` / `additional` / `bursts` arrays in iteration order
(`EnergyCollector`, `parseEnergyIteration`); engine errors become `EngineError`s with config positions. Test helper:
`nodeEnergy(cfg, n, { base, content, includeFirstBurst })` in `nodeEngine.ts`.

**Limits** (gcsim's `ignore_burst_energy` mode):

- A rotation that reads energy runs differently: `.char.energy == .char.energymax` may never hold (energy is drained by
  every burst), so a burst waiting for it does not happen and its character shows no counted burst (1). `.char.burst.ready`
  ignores energy in this mode. Write the bursts unconditionally for an energy run.
- Only bursts that drain energy through gcsim's `ConsumeEnergy` are seen; a drain still pending when the iteration ends
  is not counted.
- Damage, buffs and everything else run as in a normal iteration, but this is not a damage run (bursts go off without
  their energy).

