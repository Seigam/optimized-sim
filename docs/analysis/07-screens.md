# 07 · Screens

Design language **H ("Jade")**: charcoal gray background, jade green accent, Manrope typeface, rounded-corner cards, a narrow icon navigation rail on the left. The UI is English-only for now. All screenshots are under [../design/](../design/README.md); the numbers on the screens are sample data.

## 1. Navigation

Left rail: **Teams · Characters · Artifacts · Weapons · Workshop · Settings**. Sub-tabs inside a team: **Overview · Script · Optimize · Results**.

## 2. Screen inventory

| # | Screen | Image | Purpose | Main components | Data source | Phase |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Teams | `EN-Teams.png` | List of teams | Team cards (member tiles, DPS, status, share bar, tags), comparison selection, recent runs table | `teams`, `runs` | 1 |
| 2 | Team › Overview | `EN-Team.png` | Team summary | Member cards, simulation summary, share bar, rotation timeline | `teams`, inventory, latest `run` (Workshop members: its `run_results` start stats), `scripts` | 1 |
| 3 | Team › Script | `EN-Script.png` | gcsl script | Locked setup region, rotation editor, autocomplete, issues panel, action/snippet/experiment panel | `scripts`, `config-gen`, `validateConfig` | 3 |
| 4 | Team › Optimize | `EN-Optimize.png` | Build optimization | Criterion selection, settings, progress, results table with set column, selected build breakdown | `optimize_jobs` | 4 |
| 5 | Team › Results | `EN-Results.png` | Full simulation report | Summary cards, DPS distribution, element and reaction shares, character table, stats at the start, buff impact, damage over time, field time, event log; hit and stint breakdown dialogs | `run_results`, `run_samples` | 3 |
| 6 | Characters | `EN-Characters.png` | Character list | Filter bar, character cards, best team DPS, Workshop badge | inventory, `runs` | 2 |
| 7 | Character | `EN-Character.png` | Character detail | Header card (picture column: GO name card art behind the front icon, fills the row's height), stats, role in teams (top 3 by team DPS, "Show all N teams"), recommendation box, equipment tiles (roll dots) | inventory, `runs`, `optimize_jobs` | 2 |
| 8 | Artifacts | `EN-Artifacts.png` | Artifact inventory | Filter panel, artifact tiles, bulk selection bar | inventory | 2 |
| 9 | Edit artifact | `EN-Artifact-Edit.png` | Add / edit | Set, slot, rarity, level, main stat, 4 substats (roll calculation), equip, lock, duplicate warning, preview | inventory | 2 |
| 10 | Weapons | `EN-Weapons.png` | Weapon inventory | Filters, weapon cards | inventory | 2 |
| 11 | Workshop › Character | `EN-Workshop-Character.png` | Custom character | Basics, multiplier table, passives, engine support, simulation values | `workshop` | 5 |
| 12 | Workshop › Buff | `EN-Workshop-Buff.png` | Buff and team buff | Scope, applies to, effects, when, impact, engine counterpart | `workshop` | 5 |
| 13 | Workshop › Enemy | `EN-Workshop-Enemy.png` | Custom enemy | Basics, resistances, position map, lines sent to the engine | `workshop` | 5 (in v1) |
| 14 | Workshop › Target formula | `EN-Workshop-Target.png` | Optimizer target | Hit terms, assumptions, formula preview, live value | `workshop`, formula engine | 4 |
| 15 | Settings | `EN-Settings.png` | Settings and data | Database slots, import/export, engine (WASM / local server), optimizer, Workshop, UI, about and license | `settings` | 1–6 |
| 16 | Import | `EN-Import.png` | Import preview | 3 steps, count cards, change table, options, impact | GOOD file, inventory diff | 1 |

## 3. Behavior notes

**Staleness ("out of date")**
- A yellow warning on the team card, team summary, results and the character page; it states what changed.
- The "Simulate" / "Run again" button is always visible.

**Team › Overview: Workshop member cards** (EN-Team draws inventory members only)
- GO's formula cannot compute a Workshop character (e.g. the engine-bound beta character Pingmo), so under its weapon
  and set controls the card has, instead of the inventory members' formula chips:
  - One short line saying where its artifact stats come from in this team (`memberStatSource`): "Stats: the team's
    script (line 32)", "Stats: Workshop item · typical" / "· custom", "Stats: Workshop item (typical) + the team's script
    (line 32) — they add up" (amber: gcsim adds both up), "No artifact stats: the Workshop item has none and the script
    adds none" (amber), "Built by the script" (the script's own `<key> char` line writes the whole build), "Stats: the
    team's script — check its stats statement" (amber; a statement that cannot be read, the reason in the tooltip).
    "Workshop item" links the item page, the script part the team's Script tab; the line number is the Script tab's
    (the generated lines come first); the longer explanation is the tooltip.
  - CR / CD / ER chips (the inventory chips' style; % with the bases: ER 127.5%) from the latest run's stats at the
    start (the snapshot of the Results card below; tooltip "At the start of the latest run (before buffs that start
    later)"); CRIT Rate above 100% amber ("1.7% over 100% at the start" in its tooltip). An out-of-date run: the chips
    muted + "from an older run"; no run: "Simulate to see stats"; a run without the member's start stats (older engine,
    member added later): "Run again to see stats".
- Inventory members keep their formula chips (CR / CD / ER; supports HP / ER / Heal) exactly as before. Files:
  `screens/team/overview/WorkshopStats.tsx` (view), `workshopStatsModel.ts` (view model), `useWorkshopStats.ts`
  (script, generated config for the line number and the run's result — loaded only when the team has a Workshop member).

**Script editor**
- The setup region is read-only and dimmed; it can be collapsed to a single line ("6–17 Xingqiu, Bennett, Xiangling · 12 lines · expand").
- Lines in the experiment region come from Workshop selections; each line shows its source (e.g. "Enemy: Abyss 12-3 twins").
- Version history: the current version of the script is saved with every simulation; "History · 12 versions".

**Results: which buffs made the damage** (debug iteration, no design)
- Event log: a damage row opens the hit breakdown — damage and expected damage, the formula in one line
  (talent × ATK (+ flat) · DMG · CRIT · DEF · RES · reaction = damage) and the buffs grouped by the part they change
  (ATK, DMG Bonus, CRIT, Reaction, Enemy DEF, Enemy RES, Flat damage) with source, value, remaining time and
  damage added; buffs that were rejected or had no effect sit behind a toggle.
- Field time: a stint opens the team's damage during it by character and the buff impact of its hits.
- Buff impact card (after Per character): damage added over the iteration, filter by whose damage. "By source" (default):
  one row per team member (kit, weapon and set removed together) plus "Team & other", each expandable to its buffs;
  "By buff": the top 10 buffs, the rest behind "Show all". One line per buff, so the card stays short. The stint
  dialog (Field time) uses the same table.
- "Damage added" = the hit's expected damage minus the same hit with only that buff removed; shares don't add up
  (buffs multiply). A hit the formula can't reproduce shows "—".

**Results: stats at the start** (no design; a card in the Per character card's style, right after it)
- "Stats at the start": one row per member (portrait, name, constellation · weapon) with HP, ATK, DEF, EM (integers;
  the base of HP / ATK / DEF in the tooltip), Energy Recharge, CRIT Rate, CRIT DMG (with their bases: 127.5%), DMG Bonus
  of the member's own element (physical for a physical build; "· +12.0% all" when it has DMG Bonus on every hit; every
  non-zero bonus in the tooltip) and Healing Bonus (only when some member has one). Source: gcsim's
  `character_details[i].snapshot` (`@osim/results` `startStats.ts`) — the engine's stats after setup. Answers "what CRIT
  Rate does my character have" also for Workshop characters, which GO's formula cannot compute.
- CRIT Rate above 100% is amber with "1.7% over 100% at the start" under it (tooltip: the part over 100% does nothing).
- Caption: "The engine's stats when the simulation starts: weapon, artifacts, set bonuses and the buffs that are on from
  the start. Buffs that start later are not included; the Event log's hit details show each hit's own CRIT Rate and
  DMG." Hidden for results without the snapshot (older engines). `screens/team/results/StartStatsCard.tsx`, view model
  `startStatsModel.ts`.

**Optimize**
- Clicking a row updates the selected build breakdown.
- If the target rank and the simulation rank differ, an explanatory note is shown ("The build ranked 1st by formula drops to 3rd in simulation: ER falls to 214% and the burst is delayed in 31 of 1000 iterations").
- **Energy Recharge for this rotation** (no design; a full-width card in the design's card style between the criterion
  cards and the settings / results columns, because it is about the whole team and leads into picking whom to optimize):
  a tile per team member — Workshop characters included (e.g. the engine-bound beta character Pingmo, which has no
  artifacts) — with ER needed (at the chosen percentile) · ER now (inventory builds: the current build's formula ER) or
  ER in the run (Workshop characters and builds written by the script) · margin, the margin in ER rolls ("≈ 12 ER rolls
  to spare" / "short ≈ 2 rolls"), a note when some iterations are not reachable by ER, "No burst in the energy run — does
  the rotation wait for energy?" when none was counted, and the basis ("Inventory build", "Build from the script",
  "Workshop character"). Header: percentile select ("Median", "80% of iterations", "95% of
  iterations", "Every iteration"), Calculate / Recalculate (progress bar + Cancel while it runs), "For script vN · date ·
  500 iterations", and an amber line when the script version or the team's inputs changed since. Inventory members have
  "Optimize <name>" (switches the character picker in the header; each character keeps its own form), the optimized one
  shows "Optimizing"; Workshop members get "Optimize rolls" (below) or say what makes their substat rolls optimizable.
  Clear messages for an engine without the energy run ("… requires the optimized-sim engine extension 0.7.0 …"), a team
  without a script and engine errors.
- Settings › Constraints: "ER from the rotation ≥ X%" (jade dot) for the selected character, on by default; × switches it
  off (then "+ ER from the rotation ≥ X%" brings it back); a manual ER constraint replaces it (a line says so); a muted /
  amber line when it is not reachable at the percentile, the character is not in the calculation, or it is out of date.
- **Substat rolls · <name>** (no design; in the card style of the settings / results columns, which it replaces — the
  criterion cards and the artifact notices are hidden meanwhile; the Energy card stays): for a member whose artifacts
  the script writes as ONE `<key> add stats …;` statement with the totals (a pasted gcsim config; a Workshop character
  such as the engine-bound Pingmo) — the **script source** — or a Workshop character whose team script has no stats
  statement (and no `char` line) for it while its Workshop item has Typical or Custom stats — the **Workshop source**
  (rollModel `memberRollSource` → `RollSource` `{ kind: 'script', line, key, workshopAddsUp? } | { kind: 'workshop',
  key, item, mode, stats, text }`). Logic: `@osim/optimizer` rolls.ts (05-optimizer.md §8); screen side
  `screens/team/optimize/RollOptimizer.tsx` (wiring), `RollPanel.tsx` (view), `rollModel.ts` (adapters), `rollRun.ts`
  (runner, `prepareRollRun` / `prepareWorkshopRollRun`).
  - Entry points: "Optimize rolls" on the Energy card tile of a member with such a statement or such Workshop stats
    (builds written by the script, Workshop characters; "Optimizing rolls" while open; the tooltip says whether the
    script's statement or the Workshop stats move; before any energy calculation a row lists them, labelled "Stats
    written in the script:", "Workshop stats:" or "Substat rolls:" when mixed); the header picker ("<name> · substat
    rolls" next to the inventory characters); the block message of an inventory member whose build the script writes
    ("Or optimize <name>’s substat rolls in the script’s stats statement"). A team without inventory characters opens the
    first one directly. A Workshop member with neither (Workshop stats None or Custom without values, no statement): the
    tile and the panel say to choose Custom or Typical stats in its Workshop item or to write a statement
    (`pingmo add stats …;`); a member that the script builds without a statement, or whose statement went away or
    cannot be read, gets the problem and an example statement. Picking an artifact character (header picker, "Optimize
    <name>") switches back; each member keeps its own roll form (the last run's settings come back with its result).
  - Script source whose member's Workshop item also adds stats (Typical / Custom): a warn note under the statement —
    "<name>’s Workshop item adds Typical stats too: in this team’s config they add up with the statement. Only the
    statement’s rolls move, and the main stats are guessed from the statement alone."
  - Workshop source: the statement box is labelled "<name>’s Workshop stats (Custom)" / "(Typical)" and shows the line
    the config gets (`customStatsLine`; Typical = its two lines summed, "Applying a result saves them as Custom stats");
    a warn note names the teams: "Every team with <name> that has no stats statement of its own gets these Workshop
    stats: A and B. In C they add up with the script’s own statement. Applying a result changes <name>’s stats in all of
    them." (teams with the member by `memberStatSource`: no statement and not script-built / own statement; loaded with
    `useTeams` + `useTeamScripts`). Texts say "Workshop stats" where the script source says "statement" ("Rolls in the
    Workshop stats", "(as set in the Workshop)", "The new Workshop stats"). ER floor: from the energy calculation only
    while it is up to date for the team (else "The energy calculation is out of date (…), so it gives no ER floor for
    <name>'s Workshop stats." and ER keeps its rolls / moves freely). **Apply to the Workshop item** ("Saves a new
    version of <name>’s Workshop item with these stats as Custom stats (its Typical stats become Custom). Every team that
    uses <name>’s Workshop stats gets them. Nothing changes until you apply.") reads the item again and saves through
    `saveWorkshopItem` (history recorded): then "Saved as <name>’s Workshop stats (version N)[: its Typical stats are now
    Custom stats]. Every team with <name> …", with an energy calculation "The ER calculation used <name>’s earlier
    Workshop stats, so it is now out of date: recalculate it on the Energy card above.", and "The runs of A, B and C are
    now out of date (the Workshop item’s version is part of their inputs): run them again." Refused with "Not saved:
    <name>’s Workshop stats changed since this run. Run again to apply a result." when the saved stats are no longer the
    run's start; "<name>’s Workshop item (version N) already has these stats." when they are the best; in the panel
    "Applied: <name>’s Workshop item (version N) has these stats." / "nothing to apply" / "changed since this run". A
    Workshop run's result is not shown once the script writes a statement for the member (and vice versa).
  - Left card: the statement as written (monospace); main stats per slot (Selects, prefilled with `guessMainStats` from
    the totals and the element, "guess" hint, "Back to the guess"); movable stats as toggle chips (default ER · Crit
    Rate · Crit DMG · ATK%, the others available); **ER floor** (raised tile) — from the energy calculation at the
    Energy card's percentile: "At least N ER rolls. Pingmo needs X% ER at 80% of iterations (energy calculation of
    script vN); that run had Y% with Z ER rolls in the statement" (`memberEnergy` → `required` and the ER in the run →
    `erFloorRolls`, counted from the statement's ER rolls in the calculation's script version, so an applied result does
    not shift it; an amber line + Recalculate when the calculation is out of date); without a usable calculation (none,
    member not in it, no burst counted, not reachable) the reason, "ER keeps its N whole rolls (as written)", the Energy
    card's Calculate action and "let ER move freely" (then "Keep ER as it is"); ER not movable: stays as written. Goal
    (Team DPS / <name> DPS), iterations per distribution (default 300), a summary (whole rolls, moves per round), Run /
    Cancel and why Run is disabled.
  - Right card: "Rolls in the statement" (stat · in the statement · one roll · rolls now, 1 decimal · floor · cap),
    `rollSpace` problems (amber, they block Run) and notes (neutral), progress (phase, round, distributions simulated,
    the batch in flight, best so far; kept after Cancel), errors, then the result: tiles Current → Start · ER floor →
    Best (DPS ± sd, % vs. current; Start only when the floor moved ER), "Rolls per stat" (each distribution, the best's
    change and value), the new statement (monospace, Copy) and **Apply to the script**.
  - Apply saves a new script version through the Script screen's save path (`saveScriptVersion`, options kept, note
    "Substat rolls of <name> (Optimize): ER 10 → 13 · …"), then "Saved as script vN" and, with an energy calculation,
    that it is now out of date. Nothing in the script changes until Apply. When only other lines changed since the run,
    the latest rotation gets the new statement; afterwards "Applied: script vN has this statement"; a best equal to the
    statement → nothing to apply; the statement itself changed → run again.
  - Runs live in module scope per team and member (`rollRun.ts`, like the energy run): they keep going when the user
    leaves the screen and show again on return; nothing is persisted (a reload forgets the run and its result).

**Workshop**
- Kind groups in the left list; each item has a status ("draft", "active in 2 teams", "off").
- The engine support panel is in the same place for every kind; yellow dot = needs an engine extension.
- Sidebar, under the title and "New": **Import…** and **Export…** (packs; no design; `screens/workshop/WorkshopPacks.tsx`,
  dialogs shared with Settings). "Import…" (file picker, `.json`) reads someone else's pack and opens the review titled
  "Import Workshop items" with the text "Adds the pack's Workshop items to <slot>. Nothing you already have is changed:
  items that clash with yours come in as copies named “(imported)”, and character fixes or set / weapon stand-ins arrive
  switched off." Rows grouped by Workshop kind (badges New / Copy / Same, an "arrives off" badge, notes, warnings), "This
  pack also has N teams; import them in Settings › Import & export." when it has teams, a summary line, **Import N items**
  (off when nothing would be written) and Cancel. A file that is not a pack shows its errors in the dialog. After the
  import a notice under the buttons gives the counts and, when items arrived switched off, how to switch them on ("open it
  in the Workshop, set its status to Active and save"). "Export…" opens the export dialog in Workshop mode: titled "Export
  Workshop items", no teams list, nothing chosen, name "Workshop items" — so whoever prepares betas shares them from here.

**Settings › Import & export: packs** (no design; tiles in the style of the other import / export tiles)
- "Export a pack" opens a dialog: pack name (default "optimized-sim pack"), optional note, Workshop items grouped like the
  Workshop list (Characters, Character fixes, Artifact sets, Weapons, Buffs, Team buffs, Enemies, Target formulas), teams
  (members, "uses N Workshop items"), "Include version history" (on). A chosen team checks and disables the items it uses
  ("used by <team>"), a chosen item the items it refers to. "Download pack" saves `<name slug>-YYYY-MM-DD.osim-pack.json`;
  the status line says "Pack downloaded: <file> (<n> Workshop items, <n> teams)."
- "Import a pack" (tile text: "Adds a pack's Workshop items and teams to <slot>. Nothing you already have is changed:
  clashing items and teams come in as copies; character fixes and set / weapon stand-ins arrive switched off when this
  database already has teams.") reads the file (`.json`) and shows the same review before anything is written: rows
  grouped by Workshop kind, then Teams and Builds, each with a badge (New, Copy, Same, Kept), what it is, notes (e.g. "This
  database has another version of it; the pack's is added as "Empyrean Sojourn (imported)".", "Uses "Contract (imported)"
  for the pack's "Contract".", "Arrives switched off: when on, it changes every team with Keqing.", "Another Empyrean
  Sojourn already exists; both are kept.") and warnings (amber, e.g. "Durin is not in this database's inventory."), a
  summary line ("3 new · 1 copy · 4 already here · 1 arrives switched off · 2 warnings"), "Import" (off when there is
  nothing to write) and "Cancel". The import plans again against the slot at that moment; the status line gives the
  counts. Nothing that is in the slot is changed or deleted (data model §4).
- The Import screen recognizes `osim-pack` files like backups and sends them to Settings › Import & export.

**Accessibility**
- All charts have `role="img"` and a summary `aria-label`; color alone never carries information (shares are also written as percentages).
- Touch targets ≥ 40 px; text contrast ≥ 4.5:1.

## 4. Small topics in the design not yet analyzed

- Team creation flow (Teams → "New team" → character selection → ready-made script snippet).
- The comparison screen ("Compare side by side") was not drawn separately; it is thought of as a two-column version of the Results screen.
- Empty states (first launch with no inventory: "Import your account").
