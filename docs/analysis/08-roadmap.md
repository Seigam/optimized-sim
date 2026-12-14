# 08 · Roadmap and work items

Sizes are relative: **S** (≤ 1 day), **M** (2–4 days), **L** (1–2 weeks). At the end of each phase there is a working, demonstrable release.

> **As built (2026-12-14):** 0.2 and 0.3 were done without submodules — `engine/` and a Genshin-only subset of GO
> (`genshin-optimizer-master/`) are folders of this repository, npm instead of pnpm, no CI yet; see 02 "As built" and
> README "What the build uses" / "Deploying (Vercel)".

## Phase 0 · Repo and infrastructure

| # | Work item | Size | Acceptance criteria |
| --- | --- | --- | --- |
| 0.1 | License decision (see 09) and `LICENSE` file | S | Decision written down, file in the repo |
| 0.2 | gcsim fork (`optimized-sim-engine`), `upstream-main` and `osim` branches | S | Fork is open, `engine/` submodule is linked |
| 0.3 | GO fork, `vendor/genshin-optimizer` submodule (real clone + data submodules) | S | `libs/gi/dm` submodules are populated; GO's own tests pass |
| 0.4 | pnpm workspace, `tsconfig.base.json` (compatible with GO's settings), Biome, Vitest | M | Empty packages build; GO's `gi/consts` and `gi/good` libraries are imported from one of our packages and tested |
| 0.5 | `tools/wasm-build`: `engine/` → `main.wasm` | S | `pnpm build:wasm` produces output; Go version is pinned |
| 0.6 | CI (GitHub Actions): lint, type check, test, WASM and app build | M | Green on PRs |
| 0.7 | `packages/ui`: H tokens (color, type, spacing), base components (Button, Card, Chip, Switch, Segmented, Tabs, Table, Input, Select) | M | Storybook or a sample page; contrast check |

## Phase 1 · MVP: team simulation from the inventory

| # | Work item | Size | Acceptance criteria |
| --- | --- | --- | --- |
| 1.1 | **Performance measurement:** Raiden National script × 1000 iterations, WASM in the browser, 1/4/8 workers | S | Timings documented; the assumptions in 05 updated |
| 1.2 | `packages/storage`: IndexedDB schema, GO `DBStorage` adapter, database slots | M | GO database opens and closes in IndexedDB; a GOOD file with 1,284 artifacts loads |
| 1.3 | `tools/keymap-gen` + `packages/keymap`: GO ↔ gcsim key and stat mapping, compatibility table | M | A mapping or "unsupported" for all GO character/weapon/set keys; Traveler exceptions tested |
| 1.4 | `packages/config-gen`: inventory → setup lines | M | For the sample builds in GO, the generated lines give the same stats as the output of gcsim's own GOOD converter (test) |
| 1.5 | `packages/sim-runtime`: WasmExecutor, queue, cancellation, progress | L | 1000 iterations without freezing the UI; cancellation works; same seed gives the same result |
| 1.6 | `packages/results`: summary extraction | M | Team DPS, shares, min/max match the gcsim CLI output |
| 1.7 | `packages/core`: Team, Script, Run, fingerprint and staleness | M | When an artifact changes, the relevant team becomes "out of date" and the reason is stated |
| 1.8 | Import: GOOD → diff → preview (Import screen) | M | New/changed/missing are counted correctly; options are applied |
| 1.9 | Screens: Teams, Team › Overview (with a simple rotation text box), the database and engine sections of Settings | L | End to end: load GOOD → build a team → simulate → DPS and shares are visible |

**Phase 1 exit:** The user loads a GOOD file, builds a team, simulates it with a ready-made rotation, and sees the result; when an artifact changes, the result goes out of date.

## Phase 2 · Inventory screens

| # | Work item | Size | Acceptance criteria |
| --- | --- | --- | --- |
| 2.1 | Characters list (filter, sort, best team DPS) | M | Matches the design; smooth with 40+ characters |
| 2.2 | Character detail (stats from GO's formula, role in teams, equipment) | M | Stats match GO's own calculation |
| 2.3 | Artifacts inventory (filter panel, roll dots, substat efficiency, bulk actions) | L | Filtering 2,000 artifacts < 100 ms; virtual list |
| 2.4 | Add/edit artifact (roll calculation, main stat value, duplicate warning) | M | Roll count matches GO's calculation; duplicate detection works |
| 2.5 | Weapons inventory | S | Matches the design |
| 2.6 | GOOD export, optimized-sim backup (`.osim.json`), restore | M | Backup → restore into a clean database → everything is identical |

## Phase 3 · Script editor and results

| # | Work item | Size | Acceptance criteria |
| --- | --- | --- | --- |
| 3.1 | `packages/gcsl-editor`: gcsim Lezer language, highlighting, locked region, folding | M | The setup region cannot be edited; the rotation can be edited |
| 3.2 | Live validation (`validateConfig`) and issues panel | S | Syntax error on the correct line |
| 3.3 | Autocomplete (keys + character actions) | M | Action list based on the character at the cursor |
| 3.4 | Post-run diagnostics (energy, failed action) → line warnings | M | Warning on the correct line, count consistent with the result |
| 3.5 | Script version history, snippets | S | Can revert to a previous version |
| 3.6 | Results screen: all charts, character table, event log (sample) | L | Matches the design; values consistent with `SimulationResult` |
| 3.7 | Side-by-side comparison (two runs) | M | Differences between the two results are highlighted |

## Phase 4 · Optimizer

| # | Work item | Size | Acceptance criteria |
| --- | --- | --- | --- |
| 4.1 | By target: run the Pando solver in a team context, constraints, set and main stat filters | L | Same best build as GO's new optimize page for the same input |
| 4.2 | Workshop target formula (formula side) and Target formula screen | M | Formula value matches the hand-calculated one |
| 4.3 | By simulation: candidate → setup lines → queue, common seeds | M | Running the same candidate twice gives the same result |
| 4.4 | Successive halving + confidence interval | M | Total iterations ≥ 40% fewer than the flat method; ranking unchanged (test set) |
| 4.5 | Optimize screen: results table, set column, selected build breakdown, sources, warnings | L | Matches the design |
| 4.6 | Equip / save as build / simulate side by side | M | Inventory is updated correctly; warning for the character the piece was taken from is correct |

## Phase 5 · Workshop

| # | Work item | Size | Acceptance criteria |
| --- | --- | --- | --- |
| 5.1 | Custom enemy (built-in `target` lines) + its screen | M | Generated lines are validated in gcsim; the position map is editable |
| 5.2 | Permanent buff → `add stats` + formula modifier | M | Formula and simulation see the same stat increase |
| 5.3 | **Research:** design of the engine extension (`registerCustomContent`, `osim_buff`, dynamic character key) | M | Written design note (ADR) + a small proof of concept |
| 5.4 | Engine extension: triggered buff, team buff, enemy debuff (Go + tests) | L | The sample buff's effect matches the hand-calculated expectation; gcsim's own tests still pass |
| 5.5 | Buff screen (scope, effects, trigger, impact preview) | M | Matches the design |
| 5.6 | Custom character: formula builder (Pando page generation) | L | A page generated from a template character's data gives the same damage as the real page |
| 5.7 | Custom character: generic character module (Go) | L | Simulation with a template character's data is reasonably close to the real character's DPS (difference documented) |
| 5.8 | Custom character screen | M | Matches the design |

## Phase 6 · Completion

| # | Work item | Size | Acceptance criteria |
| --- | --- | --- | --- |
| 6.1 | Local engine server (ServerExecutor) and its setting | M | Same script, same seed → same result as WASM |
| 6.2 | Enka UID import (a small Worker if a proxy is needed) | M | Goes through the preview screen |
| 6.3 | Reading artifacts from screenshots (GO art-scanner) | M | The "waiting for review" queue works |
| 6.4 | Turkish localization | M | All strings translated; number format follows the locale |
| 6.5 | Share link (with the hide-beta-content setting) | M | A team opened from the link is shown read-only |

## Ongoing work

- **Game update:** update the GO and gcsim forks from upstream → regenerate the data and key mapping → check the compatibility table → flag new characters.
- **Design:** new screens are drawn first on the design canvas, `docs/design/` is updated.
- **Docs:** the analysis document related to a code change is updated in the same PR.
