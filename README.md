# optimized-sim

**Inventory + team simulation + optimizer** for Genshin Impact, in one app.

- Enter your inventory (characters, weapons, artifacts) once, or import it from a GOOD file.
- Build a team; the setup lines of the gcsim script are generated from your inventory, you only write the rotation.
- Scan builds quickly against a damage formula, then verify the best ones in a real team simulation.
- Try beta leaks and your own ideas in the **Workshop**: custom characters, buffs, team buffs, enemies and target formulas.

The project builds on two open-source projects: [Genshin Optimizer](https://github.com/frzyc/genshin-optimizer) (MIT) and [gcsim](https://github.com/genshinsim/gcsim) (AGPL-3.0).

> **Status:** working app (inventory, Workshop, team simulation, optimizer). Developer notes and rules: [CLAUDE.md](CLAUDE.md).

## Run it

```
npm install
npm run dev
```

Open http://localhost:5317 and import your inventory (**Import**: a GOOD file or a full Genshin Optimizer export).
With your GO export saved as `fixtures/user-go-database.json` (git-ignored, never committed), http://localhost:5317/?fixture=user
loads it into an empty inventory; most tests use that file too.

Other commands: `npm test` · `npm run typecheck` · `npm run build` · `npm run build:wasm` (rebuilds the engine into
`apps/web/public/engine/`; needs Go 1.27.5: `$GO`, `~/sdk/go1.27.5` or `go` on PATH).

### What the build uses

Everything the site needs is in this repository, so `npm ci && npm run build` builds it anywhere (no Go, no downloads):

| Folder | What |
| --- | --- |
| `engine/` | our fork of [gcsim](https://github.com/genshinsim/gcsim) (AGPL-3.0) with the optimized-sim extension (`engine/OSIM.md`, changes in `engine/OSIM-CHANGES.md`) |
| `apps/web/public/engine/` | that engine built to WebAssembly (`main.wasm`, `wasm_exec.js`, `version.json`, `talents.json`); committed — rebuild with `npm run build:wasm` and commit it with every `engine/` change |
| `genshin-optimizer-master/` | the **Genshin-only part** of [Genshin Optimizer](https://github.com/frzyc/genshin-optimizer) (MIT, `LICENSE` inside), unmodified, from `master` at commit `39eccbe` (2026-11-23, package version 10.40.0): the 19 libraries the app and its tests use (`libs/gi/*`, `libs/common/*`, `libs/game-opt/*`, `libs/pando/engine`), with English localization only. No Honkai: Star Rail / Zenless Zone Zero libraries, no GO apps. Reached through the `@genshin-optimizer/*` aliases in `tsconfig.base.json` |

`gcsim-main/` (upstream gcsim, git-ignored) is optional: only `tools/wasm-build/parity` compares the fork against it.

### Deploying (Vercel)

The app is a static site: everything runs in the browser (simulations in Web Workers, data in IndexedDB), so any
static host works. `vercel.json` sets it up for Vercel: framework "Other", `npm ci`, `npm run build`, output `dist/`,
and paths without a file extension (`/teams/…`, `/characters/…`) rewritten to `index.html` for the client-side router.
Import the repository in Vercel and deploy; nothing else to configure. The build output is about 170 MB (most of it
Genshin Optimizer's images and the 47 MB engine).


## What works

| Area | Screens | Notes |
| --- | --- | --- |
| Inventory | Characters, Character, Artifacts (+ edit dialog), Weapons | GO database in IndexedDB, GO formula for stats, GO swap rules for equipping |
| Import / data | Import, Settings | GOOD / full GO export with a diff preview, GOOD export, `.osim.json` backup/restore, `.osim-pack.json` packs (chosen Workshop items + teams with their scripts; an import only adds records — clashes come in as copies, character fixes and set / weapon stand-ins arrive switched off when the database has teams — and never changes or deletes what is there), 4 database slots |
| Simulation | Teams, Team › Overview, Script, Results | gcsim fork in WASM, 8 workers (1000 iterations ≈ 0.8 s), locked setup lines generated from the inventory, out-of-date tracking; Results shows which buffs made the damage (per hit, per stint, Buff impact card by source or by buff) |
| Optimizer | Team › Optimize | By target (GO's Pando solver), by simulation, hybrid with successive halving and common seeds; **Energy Recharge for this rotation** (the ER every member, Workshop characters too, needs for the script — gcsim's own ER calculation, engine extension 0.7.0) becomes an "ER from the rotation ≥ X%" constraint for the character you optimize |
| Workshop | Custom character, **character fix** (incl. the engine's **beta kits**), **beta artifact set**, **beta weapon**, buff / team buff / enemy debuff, enemy, target formula; version history on every item; **Import… / Export…** of Workshop items as packs, to share beta content (someone else's items come in as copies when they clash, fixes and stand-ins switched off; nothing you have changes) | Engine extension `osim_buff`, `osimcustom1–4`, corrections (see `engine/OSIM.md`) |

Pasting a full gcsim config into a team's Script works as in gcsim: the script's own `char`/`add`,
`target`, `energy` and `options` lines replace the generated ones (see CLAUDE.md, config-gen contract).

On Team › Optimize, **Energy Recharge for this rotation** › *Calculate* simulates the latest script version 500 times with
burst energy ignored and measures, per member and burst, the ER that would have been enough (gcsim's substat-optimizer
calculation). Each member shows the ER needed at the chosen share of iterations (*Median*, *80% of iterations* — gcsim's
choice, the default —, *95%*, *Every iteration*), the ER it has now (Workshop characters such as Pingmo and builds written
by the script: the ER it had in the run, Workshop effects included), the margin and that margin in average 5★ ER substat
rolls (≈ 5.5%). A member whose rotation waits for a full gauge shows "No burst in the energy run" instead. Pick *Optimize* on a member to optimize it with "ER from the rotation ≥ X%" as a constraint (on by default;
a manual ER constraint replaces it; it can be switched off). The result is kept per team and marked out of date when the
script or the team's inputs change.

**Substat rolls** (Team › Optimize, *Optimize rolls*): for a member whose artifacts the script writes as one `<key> add stats …;` statement (a pasted gcsim config, Workshop Pingmo), moves whole average 5★ substat rolls between ER, CRIT and the stats you pick, simulates every distribution with the team and keeps the best, with the rotation's ER need as the ER floor; *Apply to the script* saves the new statement as a new script version.

The Script tab's options menu ("1,000 iterations ▾": iterations, swap delay, **starting energy**) is saved per script
version. Starting energy *Full* is gcsim's default; *Empty* starts every character with 0 energy by adding
`+params=[start_energy=0]` to the generated `char` lines. A `char` line the script writes itself runs as written: the menu
names those members, add the param to their line.

## Character fixes

Workshop › Character fixes corrects a character the engine already has: level-90 base HP/ATK/DEF, the ascension
stat, every talent multiplier table (from `/engine/talents.json`), each constellation's built-in effect on/off
(simulation only) plus Workshop buffs as extra effects from that constellation, and burst energy. A fix is global
while active, makes affected runs out of date, and keeps a version history (restore an old version or reset to the
built-in values). Base stats and talent tables also apply to the GO formula where the table can be matched.

**Beta kits** (engine extension 0.6.0): when the engine has an opt-in beta kit for a character, its fix page starts with
a **Kit** card — *Live (default)* or the beta kit. Switching it on (and saving the fix) simulates that character with the
beta kit in every team that has it, while the fix is active — also when a pasted script writes the character's own
`char` line. It is **simulation only**: optimize by target and the character's stats keep the live kit. The fix list says
"beta kit · 6 teams", and team Overview cards show a "Beta kit · Workshop fix" badge. On an older engine the character is
reported instead of simulated with the live kit. Today the engine has one:

- **Keqing — GI 7.4 beta (v7.3.50)** (`docs/beta/keqing-7.3.50.md`): she becomes **Enlightened** (Radiant Yang). Her
  Lightning Stiletto applies **Thunderbrand**; the last hit of Starward Sword on a Thunderbranded enemy (and a charged
  attack — Seal of Accord) unleashes a **Sublime Starslash** (280% ATK, Elemental Skill DMG). **Grand Accord**: Normal and
  Charged Attacks ×1.15, Skill and Burst ×1.25. A4 adds Elemental Mastery +80. C1: Electro DMG +15% after applying
  Thunderbrand; C2: 100% particle chance and a Starslash on Starward Sword's first hit; C4: NA/CA DMG +20% after off-field
  hits on Thunderbranded enemies, and with Accord the Enlightened members' Skill/Burst DMG +20%; C6: also CRIT DMG +6% per
  stack. Talent multipliers are unchanged. Accord needs at least one Radiant Yang and one Profound Yin in the party:
  Radiant Yang = Chongyun, Xiao, Ganyu, Yanfei, Keqing, Hu Tao; Profound Yin = Yelan, Shenhe, Xianyun; Zhongli and Pingmo
  count as both — so Keqing's Accord effects work with e.g. Yelan, Shenhe, Xianyun, Zhongli or Pingmo. Grand Accord: a
  Yang and a Yin character use a Skill or Burst within 30 s of each other; it lasts 30 s, once every 18 s.

  To switch it on: Workshop › Character fixes › Keqing (or **+ New › Character fix › Keqing**) › Kit › *GI 7.4 beta
  (v7.3.50)* › Save. Set it back to *Live* (or switch the fix off) to simulate the live Keqing again.

## Beta artifact sets

Workshop › Artifact sets defines sets the game does not have yet (2-piece and 4-piece effect groups, permanent or
triggered, on the wearer / team / enemy). On a team's Overview, click a member's set line to change only the set bonus
(as equipped, none, 4-piece, 2+2 with beta or game sets); stats stay. Simulation, formula and optimizer follow the
override. Members whose build comes from a pasted script cannot be overridden (use inventory builds for them).

Groups can also carry **team conditions** (engine extension 0.5.0): apply to or be triggered by the members of a region
("Liyue members"), work only when the team has at least n members of a region ("Contract level ≥ 2"), trigger on more
than one event (skill or burst), count only hits of one move, refresh their duration on another event ("when an Elemental
Skill hits, the duration is refreshed"), and not stack with the same set on another member. Example: GI 7.4 beta set
**Empyrean Sojourn** — 2pc ER +20%; 4pc Skill/Burst DMG +25%, and while the party's Contract level is ≥ 2, after the
wearer's Skill or Burst all Liyue members deal +30% DMG for 7 s (refreshed by the wearer's Skill hits; does not stack).
"Contract" is modelled as region **Liyue** (Contract level = number of Liyue members). Regions follow the engine's character
zones (Zibai counts as Liyue and Nod-Krai; Tartaglia, Arlecchino, Travelers, Aloy, Skirk have none). On an older engine
members wearing such a set are reported instead of simulated. Beta weapon passives and Workshop buffs have the same
options (buffs: a free "stack key" instead of the no-stack checkbox).

Engine extension 0.6.0 adds **Energy restored (per trigger)** (flat energy each time a triggered effect fires;
simulation only), **All Elemental DMG Bonus** (the seven elements, not physical; the formula adds it to each element) and
**several moves** in "Only hits of" (e.g. Normal, Charged or Plunging Attack). On an older engine they are left out
(buffs) or the member is reported (beta sets and weapons). Set and weapon groups can also apply to the **whole team if the
wearer / wielder is from a region** ("if the equipping character is from Liyue, nearby party members also receive the
bonus"); this is resolved by the app per holder (Pingmo counts as Liyue) and needs nothing from the engine.

## Beta weapons

Workshop › Weapons defines weapons the game does not have yet: type, rarity, Lv 90 base ATK, secondary stat and a
passive with R1–R5 values. On a team's Overview, click a member's weapon line to give them a beta weapon of their type
and a refinement; artifacts stay. Simulated at Lv 90/90 (engine extension 0.4.0, reserved `osimweapon<type>` keys).
Like beta sets, members whose build comes from a pasted script need "Use inventory builds instead" first.

Example (engine 0.6.0): **Pingmo's GI 7.4 beta signature polearm** — 5★, Lv 90 base ATK 674.33, CRIT Rate 22.05%;
*Adeptal Melody*: after the wielder's Skill or Burst, ATK +20/25/30/35/40% for 20 s; *Adeptal Cadence*: when any party
member's Normal, Charged or Plunging Attack hits, All Elemental DMG +20/27/34/41/48% for 4 s (once every 2 s) and the
wielder regenerates 2 Energy; a Liyue wielder gives Melody and Cadence to the whole party (not the energy). Entered as
three passive groups (Melody, Cadence, Energy; each "does not stack"; Melody and Cadence "whole team if the wielder is
from Liyue"). When Pingmo wields it, teammates' formulas get Melody and Cadence too.

## Characters added to the engine

Upstream gcsim does not have these yet (details: `engine/OSIM-CHANGES.md`):

- **Vodyanitsa** — from the open upstream pull request genshinsim/gcsim#3274 (counted frames), with fixes.
  No plunging attacks.
- **Vesna** — written here from Genshin Optimizer's data. **Frames, hitboxes, particles and the Sword Essence
  refill (6 wind pinions = 1 Essence) are estimates**; listed in `engine/internal/characters/vesna/config.yml`.
  GO's own Vesna formula has C3/C5 swapped (C3 = burst there); the engine follows the game text (C3 = skill).
- **Pingmo** (GI 7.4 beta, v7.3.50 data; 5★ Hydro polearm, Liyue) — written here from the beta data
  (`docs/beta/pingmo-7.3.50.md`); beta numbers may still change. The whole kit is simulated: Sub-Space realm
  (Creation / Epiphany), Enigma manifestations and Vistas, Cleansing, A1 / A4, all constellations, and the 7.x
  **Enlightenment** mechanic (Accord / **Grand Accord**: Pingmo counts as Radiant Yang and Profound Yin, so she gives the
  party Accord alone). Element gauge, ICD groups, hitbox sizes and particles come from attack data the user supplied
  (2026-12-14: skill and burst hits 1U without ICD, 5 particles each; Vistas and the Enigma application share the
  Pingmo_GadgetAttack ICD, 1 application per 1.5 s). **Frames, hitmarks and hitbox offsets are estimates**, listed in
  `engine/internal/characters/pingmo/config.yml`.

  Genshin Optimizer does not have Pingmo, so she joins teams through the Workshop: **Workshop › New › Beta character
  from the engine › Pingmo** creates a Workshop character bound to the engine's `pingmo` (element, weapon, rarity,
  Lv 90 stats and ascension stat from the engine). Pick her in New team / Edit members like any Workshop character.
  Her level (1–100; the config writes the ascension cap with it, e.g. `lvl=100/100`), constellation, talent levels,
  weapon, 4-piece set and stats are set under "In a team" on her Workshop page (default Lv 90, C0, 9/9/9, Favonius
  Lance R3, typical stats); the config writes plain `pingmo char …` lines (no extension
  needed), and a pasted script's own `pingmo char` line wins. She counts as Liyue for team conditions. Not in the
  formula engine (optimize by target / build suggestions): simulation only. The same menu entry lists every future
  character the engine has and GO lacks.

  The beta Workshop items (Pingmo, Keqing fixes, Empyrean Sojourn, Pingmo's polearm) are saved as a clean pack,
  `docs/beta/gi-7-4-beta-v7-3-50-workshop-2026-12-14.osim-pack.json` (Workshop › "Import…"), and together with the two
  Pingmo teams as `docs/beta/gi-7-4-beta-v7-3-50-2026-12-14.osim-pack.json` (Settings › Import & export › "Import a pack");
  both are kept locally and git-ignored, see `docs/beta/README.md`.

Genshin Optimizer's made-up test content (character **Somnia**, weapon **Quantum Catalyst**) is hidden
everywhere (`packages/inventory/src/nonGame.ts`); it stays in the GO database untouched.

## Known limits

- Not in gcsim, so they can't be simulated: a few characters, 2 weapons and 8 sets (`packages/keymap`;
  none of the characters are in this inventory). A Workshop custom character can stand in.
- GO's new formula library undercounts Raiden Shogun's A4 (ER → Electro DMG) — affects "by target" numbers
  only; the simulation is correct.
- Custom characters are approximations (no stances, shields, heals). Beta weapons are always Lv 90/90.
- Local engine server mode, Enka UID import and screenshot scanning are shown as "coming later".

## Documents

| | |
| --- | --- |
| [Analysis](docs/analysis/00-overview.md) | Goals, review of the source projects, architecture, data model, simulation, optimizer, Workshop, screens, roadmap, risks |
| [Design](docs/design/README.md) | Screenshots, static HTML versions and design sources for 16 screens |
| [Roadmap](docs/analysis/08-roadmap.md) | Phases, work items and acceptance criteria |
| [Open questions](docs/analysis/09-risks-and-open-questions.md) | Risks and open decisions (including the license) |
| [Beta content](docs/beta/README.md) | Beta kits in the engine and the beta Workshop items |

![Team › Results](docs/design/screens/EN-Results.png)

## License

Not chosen yet; options and a recommendation are in [09-risks-and-open-questions.md](docs/analysis/09-risks-and-open-questions.md). Because the gcsim engine is AGPL-3.0, the source of our modified engine will stay public.

Genshin Impact, its game data and its images belong to HoYoverse. This project is not affiliated with HoYoverse.
