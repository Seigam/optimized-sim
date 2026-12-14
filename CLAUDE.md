# CLAUDE.md — optimized-sim

The app code, built from the analysis and designs in `docs/`. This repository (GitHub `Seigam/optimized-sim`) is
**public**: commit and push only when the maintainer asks, never commit personal data (the git-ignored
`fixtures/user-go-database.json`, `*.osim-pack.json`, `*.osim.json`), and keep user names and machine-specific
paths out of code and docs.

The app: one browser app that combines Genshin Optimizer's inventory (GO, TypeScript, MIT) with
gcsim team simulation (Go → WebAssembly). English UI, English code and comments.

## Read first

- `docs/analysis/00-overview.md` … `09-*.md` — what the app does, data model, simulation, optimizer, Workshop.
- `docs/design/screens/EN-*.png` — the target look of every screen (1440 px wide).
- `docs/design/source/EN-*.dc.html` — the same screens as HTML with exact sizes, colors and copy.
  When porting a screen, read its `.dc.html` for numbers; the PNG for the overall look.

## Layout

```
optimized-sim/
├─ apps/web/                 React 19 + Vite app (routes, screens, React glue)
│  ├─ src/screens/<area>/    one folder per screen area (see "Routes")
│  ├─ src/data/              React hooks over storage/inventory (owned by the data layer)
│  └─ public/engine/         main.wasm + wasm_exec.js + version.json + talents.json (talent tables + beta kits; built by tools/wasm-build; COMMITTED)
├─ packages/<name>/src/      TS packages, imported as @osim/<name> (no package.json each)
│  core · storage · inventory · keymap · config-gen · sim-runtime · results · optimizer ·
│  workshop · gcsl-editor · ui
├─ engine/                   gcsim fork (Go): upstream copy + optimized-sim extension
├─ tools/                    vite aliases, typecheck, wasm-build, design-export,
│                            engine-patches/cons-on.mjs + engine-tables/generate.mjs (engine code generators)
├─ fixtures/                 test data (user-go-database.json is the maintainer's PRIVATE data, git-ignored; gcsim-sample.json = gcsim's own sample test data)
├─ genshin-optimizer-master/ Genshin-only subset of GO (19 libs, en locale; master 39eccbe = 10.40.0+), committed, read-only (via @genshin-optimizer/* aliases)
├─ gcsim-main/               gcsim upstream source, optional read-only reference for the parity check (git-ignored)
└─ vercel.json               static deploy: npm ci, npm run build, dist/, extensionless paths → index.html
```

Dependency direction (one-way): `apps/web → ui, results, optimizer, gcsl-editor, workshop, inventory,
sim-runtime, config-gen, storage, core`; `optimizer → config-gen, sim-runtime, inventory, workshop, core`;
`config-gen → keymap, inventory, workshop, core`; `workshop → keymap, inventory, core`; `inventory → keymap, storage, core`; `keymap → nothing (GO consts)`;
`core → nothing`.
Only `apps/web`, `ui` and `gcsl-editor` may import React.

## Commands (run from the repository root)

- `npm run dev` — dev server on http://localhost:5317
- `npm test` — Vitest (node environment; use `// @vitest-environment jsdom` per file if needed)
- `npm run typecheck` — tsc over our code; type errors inside genshin-optimizer-master/ are ignored by design
- `npm run build` — production build
- `npm run build:wasm` — builds engine/ → apps/web/public/engine/ (also talents.json; refuses to build when
  `node tools/engine-patches/cons-on.mjs --check` or `node tools/engine-tables/generate.mjs --check` fails — run them without
  `--check` after adding a character or syncing upstream; then also `node packages/results/scripts/generate-buff-sources.mjs`,
  whose `--check` runs in the tests)
- Go 1.27.5: the build scripts use `$GO`, else `~/sdk/go1.27.5/bin/go(.exe)` when it exists, else `go` on PATH.
- Deploy: the host (Vercel, `vercel.json`) only runs `npm ci && npm run build` — no Go, no downloads. So **after any `engine/`
  change run `npm run build:wasm` and commit `apps/web/public/engine/` with it**, or the site keeps the old engine. The
  build is reproducible (`-trimpath -buildvcs=false`: same `engine/` source → same `main.wasm` hash), so a rebuild without
  engine changes leaves runs up to date.

## Rules

- **Never modify `genshin-optimizer-master/` or `gcsim-main/`.** Engine changes go in `engine/`. The GO folder is a
  Genshin-only subset (no Star Rail / ZZZ, no GO apps, English localization only): to use another GO library copy that whole
  library from the same GO commit (39eccbe) and add its `tsconfig.base.json` path (docs/analysis/02-architecture.md "As built");
  an import outside the subset fails the build.
- Import GO code through aliases (`@genshin-optimizer/gi/db`, `gi/formula`, `gi/consts`, `gi/assets` …).
  Proven to work: `ArtCharDatabase` + `importGOOD`, and `gi/formula` (`charData`, `weaponData`,
  `artifactsData`, `teamData`, `withMember`, `genshinCalculatorWithEntries`, `own.final.atk`).
- **Do not run `npm install`.** Everything needed should already be in package.json. If something is
  truly missing, write it in your final report instead of installing (parallel agents share package.json).
- **No `dangerouslySetInnerHTML`, no `innerHTML` with data.** Imported files, scripts and names are untrusted.
- `fixtures/user-go-database.json` is the maintainer's own account data (git-ignored; most inventory / config-gen /
  optimizer / workshop tests load it through `@osim/inventory` `testing.ts`): use it in tests and dev, never print it
  whole, never send it anywhere, never copy it outside this folder, never commit it (`git add -f` included).
- English UI text. Numbers via `Intl.NumberFormat('en')`.
- Styling: Tailwind v4 with the theme tokens in `apps/web/src/styles.css` (`bg-bg`, `bg-card`, `text-text-2`,
  `text-jade` …). Use the tokens, not raw hex, except element/rarity colors via the provided helpers.
- Strict TS (`exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`). Code must pass `npm run typecheck`.
- Tests next to code as `*.test.ts(x)`. Every package gets tests for its logic.
- Keep files you don't own untouched. If you need a change in someone else's file, note it in your report.

## Routes (TanStack Router, code-based, defined in apps/web/src/router.tsx)

| Path | Screen file | Design |
| --- | --- | --- |
| `/` | redirect → `/teams` | |
| `/teams` | `screens/teams/TeamsScreen.tsx` | EN-Teams |
| `/teams/$teamId` | `screens/team/TeamLayout.tsx` (header + tabs) → index `TeamOverviewScreen.tsx` | EN-Team |
| `/teams/$teamId/script` | `screens/team/ScriptScreen.tsx` | EN-Script |
| `/teams/$teamId/optimize` | `screens/team/OptimizeScreen.tsx` | EN-Optimize |
| `/teams/$teamId/results` and `/teams/$teamId/results/$runId` | `screens/team/ResultsScreen.tsx` | EN-Results |
| `/characters` | `screens/characters/CharactersScreen.tsx` | EN-Characters |
| `/characters/$charKey` | `screens/characters/CharacterScreen.tsx` | EN-Character |
| `/artifacts` | `screens/artifacts/ArtifactsScreen.tsx` | EN-Artifacts |
| `/artifacts/new`, `/artifacts/$artifactId` | `screens/artifacts/ArtifactEditScreen.tsx` | EN-Artifact-Edit |
| `/weapons` | `screens/weapons/WeaponsScreen.tsx` | EN-Weapons |
| `/workshop` | redirect → `/workshop/character` | |
| `/workshop/$kind` and `/workshop/$kind/$itemId` | `screens/workshop/WorkshopLayout.tsx` → `Workshop{Character,Correction,ArtifactSet,Weapon,Buff,Enemy,Target}Screen.tsx` | EN-Workshop-* (no design for Correction, ArtifactSet, Weapon) |
| `/settings` | `screens/settings/SettingsScreen.tsx` | EN-Settings |
| `/import` | `screens/import/ImportScreen.tsx` | EN-Import |

`$kind` ∈ `character | correction | artifactSet | weapon | buff | enemy | target` (`/workshop/correction/new` = character picker).

## Cross-package contracts

These signatures are fixed so packages written in parallel fit together. Extend, don't change.

- `@osim/core` — domain types (Team, Script, Run, Build, Workshop items, OptimizeJob, Settings) and the
  `SimEngine` interface (`validate`, `run`, `sample`). Already written; read it first.
- `@osim/config-gen`:
  ```ts
  buildTeamConfig(args: {
    team: Team; version: ScriptVersion; inventory: Inventory; workshop: WorkshopItem[];
    builds?: Build[]; overrides?: Partial<Record<MemberKey, { weaponId?: string; artifactIds?: Partial<Record<ArtifactSlotKey, string | null>> }>>;
    engineHasOsim: boolean
  }): GeneratedConfig
  interface GeneratedConfig {
    text: string                                   // full config sent to the engine
    regions: Record<'setup' | 'experiment' | 'options' | 'rotation', { from: number; to: number }> // 1-based lines, inclusive
    lineSources: Record<number, string>            // line → "Enemy: Abyss 12-3 twins", "Raiden · artifacts" …
    unsupported: { member: MemberKey; reason: string }[]
    customContent: string | null                   // JSON for registerCustomContent (engine/OSIM.md §5), null if none
    gcsimKeys: Partial<Record<MemberKey, string>>  // member → key in the config/result (e.g. "raiden", "osimcustom1", engine-bound "pingmo")
    scriptSetup?: ScriptSetupInfo                  // what the rotation's own setup statements override (below)
    effectiveOptions?: {                           // what the engine will use
      iterations: number; swapDelay: number; fromScript: { iterations: boolean; swapDelay: boolean }
      startEnergy: 'full' | 'empty'                // the version's ScriptOptions.startEnergy (absent = 'full')
    }
  }
  ```
  **Starting energy** (`ScriptOptions.startEnergy?: 'full' | 'empty'`, per script version, absent = `'full'` = gcsim's
  default): `'empty'` adds `+params=[start_energy=0]` to every **generated** `char` line — inventory members, Workshop
  characters (`osimcustom<n>`), engine-bound ones (`pingmo`) — merged into an existing `+params` list
  (`setCharParams`, `START_ENERGY_EMPTY`, `packages/config-gen/src/params.ts`; one pass over the setup / experiment regions
  in `buildTeamConfig`, line source "… · starting energy 0"). gcsim has no `options` key for it, so the script's own
  `char` lines are **not touched** (the script's setup wins): `scriptStartEnergy(team, rotation, scan?, items?)` says what
  they set; the Script screen's Options menu names script-built members without it (`startEnergyScriptMembers`). Absent /
  `'full'`: config text and `scriptHash` byte-identical to before (`'empty'` enters the hash); storage drops `'full'` on save
  (`normalizeScriptOptions`), backups accept both.
  **The script's setup wins** (a pasted gcsim config runs as in gcsim): top-level `<name> char|add …;`,
  `target`, `energy`, `options` in the rotation are scanned (`scanScriptSetup`, `packages/config-gen/src/script.ts`).
  A member with a script `char` line gets no inventory lines (one `# X · build from the script` comment; its
  fingerprint digest is `SCRIPT_BUILD_DIGEST`); a script `add` without `char` stays additive; a script `char` for
  someone not in the team is `unsupported`; a script `target` replaces the default/Workshop enemy target lines and
  the default energy line (the default enemy = target + energy), a script `energy` replaces generated energy;
  a script `options` key overrides that key of the generated options line. Run progress, side-by-side runs, the
  Options menu and history use `effectiveOptions`. The optimizer refuses to optimize a member built by the script
  (`scriptBuildBlock` in `@osim/optimizer`). Decorative lines (`---- title ----`, which gcsim reads as minus
  signs) get an Issues hint and a "comment out" fix (`decorativeLineHints`, `commentOutDecorativeLines`).
- `@osim/workshop` (engine syntax: `engine/OSIM.md`):
  `workshopConfigLines(items: WorkshopItem[], ctx: { members: MemberKey[]; engineHasOsim: boolean }): { text: string; source: string }[]`
  (enemy `target` lines, `add stats` / `osim_buff` lines; placed in the experiment region),
  `customCharacterSetup(item: CustomCharacter, slot?: number): { lines: string[]; gcsimKey: string }` (slot 1–4 → `osimcustom<slot>`;
  config-gen gives custom members slots 1, 2 … in team order; a character bound to an engine character, below, uses that key and
  needs no slot; `simulation.setup.level` 1–100, default 90 → `lvl=<level>/<cap>` via `customCharacterLevel`, weapon stays 90/90;
  artifact stats by `simulation.setup.stats`: 'typical' (default, the two typical `add stats` lines, byte-identical to before),
  'custom' (`customStats`: gcsim `add stats` keys → fractions for %, one line in a fixed key order, `customStats.ts`
  `customStatsLine` / `setupStats(item)`), 'none'), and
  `workshopCustomContent(items: WorkshopItem[], ctx: { customSlots: Record<string, number> }): string | null` (registerCustomContent JSON).
- `@osim/sim-runtime`: `getEngine(): SimEngine` (singleton over the WASM worker pool; `registerCustomContent` is called in
  every worker before each job, see engine/OSIM.md §3) and `engineHasOsim(): boolean` (from `/engine/version.json` `osim`).
  Seeded runs use the engine's `simulateSeeded`.
- Formula: `@osim/inventory` `computeCharacterStats`, `listFormulaTargets` (ids like `RaidenShogun.burst.dmg`), `computeTarget`;
  stats come out in GO units (25 = 25%, `enerRech_` includes the base 100%).
- **ER the rotation needs** (osim ≥ 0.7.0, `ENERGY_NEEDED_MIN_OSIM` in `@osim/core`; engine/OSIM.md §10): engine export
  `osimEnergySeeded(seed, includeFirstBurst)` (`engine/pkg/osim/energy.go` `AttachEnergy`: a copy of gcsim's substat-optimizer
  collector `optstats.OptimizerERStat`, run with burst energy ignored; per counted burst ER needed = max(1, (cost − flat) / raw
  particle energy)) → `SimEngine.energy?(config, EnergyRunOptions): EnergyOutput` (`@osim/sim-runtime` `WasmEngine.energy`,
  same queue / seeds as `run`, default 500 iterations; `engineHasEnergyRun()`, `NO_ENERGY_RUN`). Per character and iteration:
  `erNeeded`, `additional` (= erNeeded − the ER the particles arrived with; null = unreachable), `bursts`, `er` (start ER,
  WITHOUT the config's `osim_buff` lines). `includeFirstBurst` = the script's `startEnergy` 'empty'. Math: `@osim/optimizer`
  `energy.ts` (`memberEnergy`, `energyRequirement`, `engineEffectiveEr`, percentiles 50 / 80 default (gcsim) / 95 / 100,
  `ER_SUBSTAT_ROLL` 5.505%): inventory members whose build the run used → required = their formula final ER at the run
  (`EnergyNeeds.formulaEr`) + additional; Workshop / engine-bound / script-built members → erNeeded at the percentile, compared
  with the ER in the run (median erNeeded − additional), never `er`. Stored per team in the slot store `energy_needs`
  (schema v2, `EnergyNeeds` in core; not in backups, a restore clears it; staleness = run fingerprint + script version);
  `apps/web` `screens/team/optimize/energyRun.ts` (`calculateEnergyNeeds`, `useEnergyRun`), `EnergyCard.tsx` (Optimize screen:
  every member incl. Workshop characters, percentile select, "Optimize <name>"; `rotationUsesBurst` tells "never bursts in this
  rotation" from "waits for energy"). Constraint: "ER from the rotation ≥ X%" on by default for the selected character (a manual
  `enerRech_` constraint replaces it), recorded as `OptimizeJob.energy` and a job note.
- **Substat rolls of a build written in the script** (`@osim/optimizer` `rolls.ts`, docs/analysis/05-optimizer.md §8): members
  whose artifacts are one script statement `<name> add stats …;` (pasted gcsim configs; Workshop / engine-bound characters
  like Pingmo, and inventory characters whose `char` line the script writes — the artifact optimizer refuses those).
  `findScriptStatsLine` (scanScriptSetup offsets, `canonicalGcsimName` aliases), `guessMainStats`, `rollSpace` (average 5★
  rolls `ROLL_VALUE` from GO's tiers, main parts removed, caps 6 × pieces that can carry the stat, ER floor), `erFloorRolls`,
  `searchRolls` (current → ER floor → greedy pair moves of 4 / 2 / 1 rolls, kept only above max(0.1%, ½ SE)),
  `runRollOptimization` (each distribution = the team config with the statement replaced, one seed for all, 300 iterations).
  UI: `screens/team/optimize/RollOptimizer.tsx` / `RollPanel.tsx` / `rollModel.ts` / `rollRun.ts` (module-scope runner, not
  persisted), entered from the Energy card's "Optimize rolls", the header picker ("<name> · substat rolls") or the script-build
  block message. Nothing changes until "Apply to the script" (`saveScriptVersion`, a new script version with a note).
  **Workshop stats source** (a Workshop character whose team script has no stats statement and no `char` line for it, and
  whose saved item adds stats — Typical, or Custom with values): `@osim/optimizer` `WorkshopRollRunArgs` (`source: { kind:
  'workshop', item }`, `isWorkshopRollRun`, `withWorkshopStats(item, stats)`): each distribution = the team config built
  with that item as `stats: 'custom', customStats: <distribution>` (rotation unchanged), `RollRunResult.bestStats`.
  App: `rollModel.ts` `memberRollSource` (`RollSource` = script | workshop, `RollProblem.fix: 'workshop'`; the script
  statement wins, with a `workshopAddsUp` note when the item's stats add up with it), `workshopStatsTeams` (the panel
  names every team that gets the Workshop stats), `workshopApplyPlan`; `rollRun.ts` `prepareWorkshopRollRun`,
  `applyWorkshopRollResult` — **"Apply to the Workshop item"**: a new item version through `saveWorkshopItem` (Typical
  becomes Custom), refused when the item's stats changed since the run. ER floor from the item's current stats only while
  the team's energy calculation is up to date.
- **Character stats at the start / where a member's stats come from**: `@osim/results` `startStats.ts`: `startStatsOf`
  reads gcsim's `character_details[i].snapshot` (final stats after setup, before the first action; gcsim stat order
  `GCSIM_STAT_ORDER`; HP / ATK / DEF totals, ER / CRIT with their bases, fractions), `addedStatsOf` (the `add stats` lines
  summed), `withAddedStats(start, before, after)` (exact estimate after changing `add stats` values); `ResultMember.start` /
  `addedStats`. `apps/web` `screens/team/memberStats.ts` `memberStatSource({ team, member, rotation, items })`: the member's
  gcsim key, the Workshop stats setting, script-built or not, and the script's own `<name> add stats` statement (rotation
  line; the Script tab's line = team/overview `editorLine(line, config.regions.rotation.from)`). A Workshop character's
  stats are additive: the Workshop setting + the team script's line. UI: Results "Stats at the start" card
  (`results/StartStatsCard.tsx`, after Per character; CRIT Rate over 100% called out); team Overview Workshop member cards:
  a stats-source line + CR / CD / ER from the latest run (`overview/WorkshopStats.tsx`, `useWorkshopStats.ts`); Workshop
  character page: **Stats** (Typical / Custom / None, stat grid, "Copy from <team>", a warning naming teams whose script
  line the Workshop stats would add up with) and **Stats in teams** (per team: source, weapon / set, latest run's start
  stats, previews, and **Edit → Save to the team's script**, a new script version that refuses when the script changed
  since the editor opened) — `screens/workshop/StatsCard.tsx`, `StatsInTeamsCard.tsx`, `statsModel.ts`, `statsData.ts`.
- **Hit breakdown** (`@osim/results` `hits.ts`, Results screen): `sampleHits(sample): Hit[]` — every enemy hit of the
  debug iteration with its `calc` line (`formula`), flat additions and buffs (stat / attack / enemy DEF / enemy RES mods,
  flat additions, reaction bonuses), each with `effect` = expected damage added (the hit recomputed without that one
  buff; `null` = unknown, never guessed; `approximate` hits get none); `buffImpact(hits, { fromFrame?, toFrame?,
  charIndex? })` aggregates per buff key; `effectWithout(hit, drop)` removes several buffs from one hit at once (a buff
  whose removal is unknown stays in and is counted) and `buffGroupImpact(hits, groupOf, filter?)` sums that per group
  (the Buff impact "By source" view: everything a member brings — kit, weapon, set — together, not the sum of each
  alone). Sources are injectable (`BuffSourceResolver`, `chainBuffSources`,
  `sampleBuffSources` heuristic); app names in `screens/team/results/buffNames.ts` (`resultBuffSources`: Workshop
  `osim-…` keys → `engineSource` → heuristic; group names from the Workshop group text's "Title: …"). UI: `HitDialog`
  (Event log damage rows), `StintDialog` (Field time stints), `BuffImpactCard`; both use `BuffImpactTable` (view model
  `impactModel.ts`): "By source" (default, one row per member + "Team & other", expandable) and "By buff" (top
  `TOP_BUFFS` = 10, "Show all", then buffs without effect), one line per buff (raw key in the tooltip).
  **Engine mod key → owner**: `engineBuffSource(modKey)` (`@osim/results` `buffSources.ts`: character / weapon / set /
  resonance gcsim key + character `part` c1…c6 / a1 / a4 / skill / burst …; exact key, then the longest template like
  `durin-c2-*`), table `buffSources.generated.ts` generated from engine/ (`NewBase` / `NewBaseWithHitlag` key expressions,
  owners from `Register{Char,Weapon,Set}Func`; keys of several owners — Traveler, shared weapon keys — are left out) by
  `node packages/results/scripts/generate-buff-sources.mjs` (`--verbose` lists what it could not attribute);
  `buffSources.test.ts` runs `--check`, so regenerate after changing engine characters / weapons / sets.
  Test data: `fixtures/sample-hits.json` (a slice of a real debug sample, 9 hits).
- Data hooks for screens: `apps/web/src/data/index.ts` (useTeams, useTeam, useTeamScript, useRuns, useLatestRun, useRunResult,
  useCharacters, useEquipment, useCharacterStats, useWorkshopItems, useSettings … and mutations). Read it before writing a screen.
- UI kit: `@osim/ui` (see `apps/web/src/screens/dev/UiGallery.tsx` at `/dev/ui` for every component). Team section screens
  render only their body; set the header via `useTeamTitle` / `<TeamHeaderActions>` from `screens/team/TeamLayout.tsx`.
  Screens wrap content in `<Page>` (or `<SidePanel/>` + `<Page>`).
- **Character fixes** (Workshop kind `correction`, `CharacterCorrection` in core): one per character, **global** while
  `active` (every team with that character, no per-team selection). Engine form and `talents.json`: engine/OSIM.md §5.5
  (osim ≥ 0.2.0, `CORRECTIONS_MIN_OSIM`). `@osim/workshop` `corrections.ts` (`correctionToEngine`, `teamCorrections` …);
  `workshopCustomContent` writes `corrections`; `buildTeamConfig({ engineOsim })` adds the members' fixes and the
  constellation-gated extra buffs (only when the member's constellation — inventory or the script's `cons=` — is ≥ n);
  `teamFingerprint` includes them. Formula side: `@osim/inventory` `setFormulaCorrections` (base/ascension as user buffs,
  talent tables patched in place in GO's `skillParam`, matched by value, restored before each apply). Energy,
  switched-off constellations and extra effects are simulation-only.
  **Beta kits** (`CharacterCorrection.betaKit?: boolean`, osim ≥ 0.6.0, `BETA_KIT_MIN_OSIM` in `@osim/core`, re-exported by
  `@osim/config-gen`): the engine's opt-in beta kit of a character it lists in `talents.json`
  (`characters.<key>.betaKit = { label }`, `TalentsManifest`; today only `keqing`, "GI 7.4 beta (v7.3.50)",
  `docs/beta/keqing-7.3.50.md`; absent in older talents.json → no Kit card). `correctionToEngine` writes `betaKit: true`
  only when on (other JSON byte-identical); `hasEngineEffect` counts it; `normalizeCorrection` drops `false`; summary /
  comment "beta kit", diff "Kit: live → beta kit". `manifestBetaKit(manifest, key)`, `betaKitCharacters(manifest)`,
  `correctionBetaKitIssue` (editor warning: no kit in this engine build — the engine would refuse it). Config-gen: an active
  fix with `betaKit` on an engine < 0.6.0 → member `unsupported` (never the live kit silently); a script `char` line still
  gets it (the engine sets `beta=1` by key). Simulation only (`toFormulaCorrection` ignores it; `engineSupport` notes it).
  UI: `screens/workshop/BetaKitCard.tsx` (Kit card at the top of the fix page, summaries in `BETA_KIT_NOTES`), "Beta kit ·
  Workshop fix" badge on team Overview member cards, a line in the Character screen's fix hint. Backups keep `betaKit`.
- **Beta artifact sets** (Workshop kind `artifactSet`, `CustomArtifactSet`; `SetBonusEffect` = buff-like group with
  `'wearer'` refs) are used through `Team.setOverrides[member]` (`SetOverride`: `none` | `4pc` | `2+2` of `SetPick` beta/game):
  the member keeps the pieces' stats, only the set bonus changes. `@osim/workshop` `sets.ts` expands groups per wearer (buff ids
  `<setId>.<2|4>.<i>@<member>`); `@osim/config-gen` `sets.ts` drops the pieces' `add set` lines and adds game `add set` /
  beta `osim_buff` lines; a script-built member or a script `add set` line blocks the override (`unsupported`). `goSetKey`:
  an active set stands in for a GO set the engine lacks, globally. Formula: `FormulaOptions.setCounts` (`{}` = no set bonus)
  + beta groups as formula buffs; optimizer by target keeps set counts fixed (`buildTargetProblem({ fixedSets })`), set
  filters are ignored. Fingerprint: `InputFingerprint.setOverrides` + set versions. Deleting a set clears its overrides.
- **Team conditions** (beta set groups, beta weapon passive groups and Workshop buffs; engine osim ≥ 0.5.0,
  `TEAM_CONDITIONS_MIN_OSIM` in `@osim/core`, re-exported by `@osim/config-gen` next to `MULTIPLIER_KEYS_MIN_OSIM`; engine/OSIM.md
  §5.2): `{ region }` selectors for `appliesTo` / trigger `by` (`Region` = mondstadt … snezhnaya), `requires: { region, atLeast 1–4 }`
  (inert unless the team has that many members of the region, owner included), trigger `alsoOn` / `move` (move only when every
  event is damage/reaction), triggered `timing.refreshOn` (another trigger; while active expiry = max(expiry, now + duration)),
  `CustomBuff.stackKey` and group `noStack` (→ `stackKey` `<setId>.<part>.<index>` / `<weaponId>.<index>`, one per group for every
  wearer and refinement). `@osim/workshop`: `setGroupAsBuff(group, wearerRef, stackKey?)` resolves 'wearer' in `refreshOn.by` too;
  `usesTeamConditions`, `setUsesTeamConditions`, `weaponUsesTeamConditions`; `buffNeedsExtension` is true for region / requires /
  stackKey (never `add stats`); content JSON adds `requires` / `stackKey` only when set (older buffs' JSON unchanged). Older
  engine: beta sets / weapons using them → member `unsupported`; Workshop buffs → a `#` comment line and left out of the
  content (`workshopConfigLines` / `workshopCustomContent` take `engineOsim`). Formula: region selector = members of that region,
  unmet `requires` → no buffs + an `ignored` note, `stackOnce()` counts a stack key once per receiving character (set/weapon
  formula paths, target formulas, optimizer). Regions: `@osim/inventory` `characterRegions(key)` = the engine catalog's zone
  (`@osim/keymap` `gcsimRegionsOf`, table `gcsimCharacterRegions` generated from `engine/pkg/catalog/character.dm.go` by
  `packages/keymap/scripts/generate.mjs`, checked by keymap.test.ts; Zibai = liyue + nodkrai, Fatui / Travelers / Aloy / Skirk /
  Nicole = none), GO's `region` only for characters the engine lacks; Workshop custom characters have none, except those bound to an
  engine character (its engine region: Pingmo = Liyue). Test fixture:
  `@osim/workshop/testing` `empyreanSojourn()` (GI 7.4 beta set, "Contract" = Liyue).
- **Effect extras** (osim ≥ 0.6.0, `EFFECT_EXTRAS_MIN_OSIM` in `@osim/core`, re-exported by `@osim/config-gen`; engine/OSIM.md
  §5.2): effect keys `energy` ("Energy restored (per trigger)": flat energy to each target every time a triggered buff /
  group fires; triggered timing only, no window, 0 < value ≤ 100; formula: ignored, simulation only) and `elemental_dmg_`
  ("All Elemental DMG Bonus", 7 elements; formula: `formulaStats` → each `<element>_dmg_`; `formulaStat` = the first),
  `@osim/workshop` `EXTRA_EFFECT_KEYS` / `isExtraEffectKey`; trigger / `refreshOn` `move?: TriggerMove | TriggerMove[]`
  (`moveList`, `moveFilter` — one move stays a plain string, the content JSON sends a one-move list as the string —
  `moveFilterLabel`; UI chips). `usesEffectExtras(x)`, `setUsesEffectExtras`, `weaponUsesEffectExtras`,
  `effectExtrasEngineProblem(osim)`, `buffEngineProblem(x, osim)` (team conditions + extras); gated like team conditions:
  older engine → Workshop buffs become a `#` comment and leave the content; beta sets / weapons → member `unsupported`.
  `engineSupport({ engineHasEffectExtras })`.
- **"Whole team if the wearer is from"** (`SetBonusEffect.widenIfWearerFrom?: Region`, also weapon passive groups; needs
  nothing from the engine): resolved in TS when a group is expanded for one holder — `setWearer(member, label, items?)`
  carries `regions` (`memberRegions`, engine-bound Workshop characters by their engine region); `setGroupAsBuff(group, ref,
  stackKey?, wearerRegions?)` / `groupWidened` turn `appliesTo` into `'all'`; config-gen passes the items. Formula:
  `setOverrideFormula` / `weaponOverrideFormula` also expand the overrides of members bound to an engine character (not
  computed themselves; their groups that reach others count for teammates). Test fixture: `@osim/workshop/testing`
  `pingmoPolearm()` (Pingmo's GI 7.4 beta signature polearm: Melody / Cadence / Energy groups).
- **Beta weapons** (Workshop kind `weapon`, `CustomWeapon`: Lv 90 base ATK + substat, passive groups with R1–R5 values) are
  used through `Team.weaponOverrides[member]` (`{ weaponId, refinement }`; type must match). Engine osim ≥ 0.4.0
  (`BETA_WEAPONS_MIN_OSIM`): reserved weapon keys `osimweapon<type>` (engine/OSIM.md §5.6) take base ATK/substat from the
  content document's `weapons` list; the passive is per-wearer `osim_buff` lines (`<weaponId>.r<R>.<i>@<member>`).
  `@osim/workshop` `weapons.ts`, `@osim/config-gen` `weapons.ts` (script-built members → `unsupported`; `goWeaponKey`
  stand-ins), formula `FormulaOptions.weapons`, fingerprint `InputFingerprint.weaponOverrides`; deleting a weapon clears its
  overrides. Always simulated at Lv 90/90.
- **Engine characters Genshin Optimizer lacks** (`CustomCharacter.engineCharacter?: string`, a gcsim key; today GI 7.4 beta
  **Pingmo**, `pingmo`): a Workshop custom character bound to a character the engine implements and GO does not. `@osim/keymap`:
  `gcsimCharacterFacts` (generated by `packages/keymap/scripts/generate.mjs` from `engine/pkg/catalog/{character,curve}.dm.go`:
  element, weapon, rarity, Lv 90/90 base HP/ATK/DEF = base × curve[89] + the MaxLevel-90 promotion, ascension stat in GO units,
  burst energy; checked by keymap.test.ts), `engineCharacterFacts(key)`, `engineOnlyCharacters()` (implemented keys with no GO key,
  no `osimcustom*` / travelers), `engineOnlyCharacter(key)`. `@osim/workshop`: `newEngineCharacter(key)` (prefilled, active, setup
  C0 9/9/9 Favonius R3 typical stats), `availableEngineCharacters(items)` (Workshop › New › "Beta character from the engine"),
  `engineCharacterOf`, `memberEngineCharacter(member, items)`, `engineBoundMembers(members, items)`; validation: engine-only key,
  element / weapon equal the engine's. Simulated by the engine's own character (kit, cons, talent tables); the item's talents /
  passives / frames / particles / energy are kept but unused (passive buffs are not attached or pulled into the team);
  `simulation.setup` applies. Config-gen: gcsim key = `engineCharacter` (plain gcsim lines in the experiment region, no extension,
  no custom slot: `customSlots(members, items)` skips it), never in the content JSON (`{ character: <workshop id> }` refs in buffs,
  set / weapon override groups are written as the engine key), a script `<engineKey> char` line is that member
  (`scriptSetupOf` / `scriptConstellations` / `withoutScriptSetup` / `memberGcsimKeys` take optional Workshop `items` for this —
  pass them), two members bound to one key → `unsupported`; fingerprint = `'custom'` + the item version. Team conditions: the member
  has its engine region (`memberRegions(member, items)`, `engineCharacterRegions`); formula: not computed, but counted for
  `requires` via `FormulaBuffContext.engineMembers` (set / weapon override formulas, optimizer and Workshop previews pass them).
- Buff effect keys beyond GO stats: `mv_` (talent multiplier ×(1+x)) and `specialDmg_` (separate final multiplier,
  gcsim Elevation), also per move/element; simulation only, engine osim ≥ 0.3.0 (`MULTIPLIER_KEYS_MIN_OSIM`).
- **Workshop history** (all kinds): `saveWorkshopItem` pushes the replaced state into `item.history` (`@osim/workshop`
  `history.ts`, `HISTORY_LIMIT` 50); restoring saves it as a new version.
- **Packs** (`.osim-pack.json`, `OsimPack` in `@osim/core`: `format: 'osim-pack'`, `version: 1`, name, note, chosen
  Workshop items + teams with their scripts (all versions) and the saved builds their loadouts use; no inventory, runs or
  settings) are imported by **adding records only: nothing in the slot is ever changed, replaced or deleted** (a pack may
  be someone else's beta content; a backup restore replaces the slot). References live in core so storage can use them
  (`packReferences(team)`, `itemReferences(item, items?)`, `packClosure(ids, teams, items)`; re-exported by
  `@osim/workshop`): enemy, buffs, custom characters / `custom:` members, beta set picks (4pc and both 2+2), beta weapons,
  the active fix of each real member, and transitively Workshop-character refs, passive buffs, fix cons buffs, target
  buffs / enemy. Rewiring uses the same walk (one field list, `mapItemReferences` / team walk in core `pack.ts`):
  `remapWorkshopIds(item, map)`, `remapTeamWorkshopIds(team, map)` (also `custom:` keys of loadouts / set and weapon
  overrides). Workshop id prefixes: core `workshopIdPrefix(kind)` (`wsc` `wsx` `wsa` `wsw` `wsb` `wse` `wst`; storage's
  WorkshopRepo uses it). `@osim/storage` `pack.ts`: `createPack(storage, { name, note?, workshopIds, teamIds, includeHistory? })`
  (adds the closure; items by Workshop kind then name, teams by name), `parsePack` / `parsePackText` (`packEnvelopeSchema`,
  newer version refused, teams ↔ scripts must match, no duplicate ids), `packFileName(name)` → `<slug>-YYYY-MM-DD.osim-pack.json`,
  `packImportState`, `writePackImport(storage, writes)` (one rw transaction, **bulkAdd** on workshop / teams / scripts /
  builds only: an id that is already there fails the whole import). `@osim/workshop` `planPackImport(pack, current, { now,
  newId, scope? })` (pure; `scope` `'all'` = Settings, default; `'workshop'` = only the Workshop items, `skippedTeams` =
  the pack's teams): `PackChange` = `new | same | copy | kept`. Item id not here → new (as is, history kept); same id and
  kind, same content (key order, id, version, timestamps, history, `status` ignored) → same; otherwise (other content,
  other kind, or it uses items that come in as copies) → copy: new id `workshopIdPrefix`, "<name> (imported)", version 1,
  no history, timestamps now — or same "Already imported as …" when an item of that kind named "<name>" / "<name>
  (imported)" has the same content (name, status ignored); matching is consistent across references (greatest fixpoint),
  so a second import writes nothing. References to items written under new ids (or matched to earlier copies) are
  rewired in every written item and team. **Global effects arrive switched off**: an active fix, set with `goSetKey`,
  weapon with `goWeaponKey` is written `status: 'off'` — always in scope 'workshop', in 'all' when the slot already has a
  team (a restore into a slot without teams keeps the pack's status); `PackItemRow.switchedOff`, summary `switchedOff`.
  Team new → as is (a taken script id → new id); equal (`updatedAt`, script id ignored, rewired) → same; different → copy
  (new `team_` / `script_` ids, "<name> (from pack)"; same when an earlier import's copy is there). Build new → written;
  existing → same / kept. Notes: same name, same engine character, second fix (which applies when both are on), rewired
  refs, switched-off items (and teams using them). Warnings: members not in the inventory, custom members / items / saved
  builds missing after the import, builds whose weapon / artifact ids are not in the inventory. UI: Settings › Import &
  export tiles "Export a pack" / "Import a pack" and the **Workshop sidebar "Import…" / "Export…"** (`WorkshopPacks.tsx`:
  scope 'workshop', export dialog in Workshop mode — no teams, name "Workshop items"); shared dialogs
  `screens/settings/PackDialogs.tsx` (review grouped by Workshop kind, file errors listed in the dialog), view logic
  `packModel.ts`; mutations `createPackFile`, `readPackFile(text, scope?)` (parse + plan), `importPack(pack, scope?)` (plans
  again at apply time); the Import screen sends `osim-pack` files to Settings. The user's beta content is kept as packs
  (local, git-ignored; `docs/beta/README.md`): the clean Workshop pack `docs/beta/gi-7-4-beta-v7-3-50-workshop-2026-12-14.osim-pack.json`
  (Pingmo, Keqing fixes, Empyrean Sojourn, Pingmo's polearm; no history, no teams) and the full pack
  `docs/beta/gi-7-4-beta-v7-3-50-2026-12-14.osim-pack.json` (also the two Pingmo teams and three test buffs since deleted
  from the database); `apps/web/src/data/pack.test.ts` checks that both still parse and import into an empty slot (skipped
  when absent) — a schema change that breaks them must migrate the files.
- Hidden GO test content: `@osim/inventory` `nonGame.ts` (Somnia, Quantum Catalyst) — `characters()`/`weapons()` skip them,
  `allCharacters()`/`allWeapons()` don't.
- `@osim/inventory`: `getInventory(): Inventory` (singleton over GO's ArtCharDatabase) — see its index.ts.
