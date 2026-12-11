# 01 · Source projects: Genshin Optimizer and gcsim

The review was done on zip copies downloaded on 2026-12-11 (`genshin-optimizer-master`, version 10.40.0; `gcsim-main`, result schema 4.2). The zip copies have no git history or submodules; the paths below are relative to each project's own root.

## 1. Genshin Optimizer (GO)

**Overview:** TypeScript, Nx 22.7.7 monorepo, Yarn 3.4.1, Node 24, TypeScript 6.0.3 (`exactOptionalPropertyTypes`, `moduleResolution: nodenext`), Vitest 3, Biome 2.5. License: **MIT**.

### 1.1 Applications
- `apps/frontend`: the live GO site (React 18.3, MUI 9.5, react-router 6, Vite 8). Uses the old calculation engine **Waverider** (`libs/gi/wr`).
- `apps/gi-frontend`: a half-finished app built on the new engine **Pando**, with only an optimize page and a settings page.
- `apps/sr-frontend`, `apps/zzz-frontend`, `apps/somnia`: other games and a Discord bot; not relevant to us.

### 1.2 Libraries and their value to us

| Library | Contents | Decision |
| --- | --- | --- |
| `libs/gi/consts` | Character, weapon, set, stat keys (`KamisatoAyaka`, `critRate_`) | **Take.** Depends only on `common/util` |
| `libs/gi/stats` | Generated game data (`allStat_gen.json`, ~2.3 MB) | **Take** |
| `libs/gi/good` | GOOD schema, `validateGOODImport`, `parseGOODImport` | **Take** |
| `libs/gi/schema` | Character, weapon, artifact zod schemas | **Take** |
| `libs/gi/db` | `ArtCharDatabase`: 14 data managers, GOOD import/export, migrations (DB version 26) | **Take, replace the storage layer** (see 03) |
| `libs/pando/engine` | New formula engine, no internal dependencies | **Take** |
| `libs/game-opt/engine`, `game-opt/formula`, `game-opt/solver` | Calculation layer on top of Pando and the multi-worker branch-and-bound solver | **Take** |
| `libs/gi/formula` | Genshin character/weapon/set sheets on Pando (132 characters, no React) | **Take**: target optimization builds on this |
| `libs/gi/pando-solver` | Genshin settings for the Pando solver (set filters, candidate lists) | **Take** |
| `libs/gi/wr`, `gi/sheets`, `gi/uidata`, `gi/solver` | Old engine and React-bound sheet code | **Don't take** (outdated; the GO README also says "deprecated") |
| `libs/gi/art-scanner` | Reading artifacts in the browser with Tesseract | Later phase: reading from screenshots |
| `libs/gi/assets`, `assets-data` | Game images (characters, weapons, artifacts) | Can be used as an image source; see 09 for the copyright note |
| `libs/gi/ui`, `page-*`, `db-ui` | GO UI (MUI, React 18) | **Don't take**: we have our own design |

### 1.3 Difficulties of using GO from outside
- The libraries are not published on npm; they are consumed **as source** through 119 path aliases in `tsconfig.base.json` (`@genshin-optimizer/gi/consts` → `libs/gi/consts/src/index.ts`). We will do the same (see 02, §3).
- Web Workers are opened with the `new Worker(new URL(..., import.meta.url))` pattern: compatible with Vite, may cause problems with other bundlers.
- Game data is generated with Nx tasks from two submodules under `libs/gi/dm` (`GenshinData`, `HakushinData`). In the zip copy the submodules are empty but the generated files are present. **To refresh data on a game update, a real git clone with submodules is required.**
- `libs/gi/db` is tied to `localStorage` for storage (`DBLocalStorage`), but it can be swapped through the `DBStorage` interface.

### 1.4 GO's existing gcsim link
There is only one place: `libs/gi/page-team/src/CharacterDisplay/Tabs/TabTheorycraft/GcsimButton.tsx`. It generates a gcsim configuration text from a character's theorycraft build and copies it to the clipboard; it only lowercases the keys (`KaedeharaKazuha` → `kaedeharakazuha`). The stat mapping table (`GOODtoSRL`) can be reused.

## 2. gcsim

**Overview:** Go 1.27, UI in a pnpm 11.5.1 workspace (React 19, Vite, TanStack Router, Tailwind + Radix, visx, i18next). **License: current code is AGPL-3.0; v2.47.2 and earlier are MIT.**

### 2.1 Ways to embed the engine

| Way | Where | Note |
| --- | --- | --- |
| Go API | `pkg/simulator`: `Parse`, `RunWithConfig`, `GenerateSampleWithSeed` | For desktop/local server |
| **WebAssembly** | `cmd/wasm`: `validateConfig`, `initializeWorker`, `simulate`, `initializeAggregator`, `aggregate`, `flush`, `sample` | **Our main way.** Keeps package-level state, so it needs one instance per worker |
| Local server | `cmd/server` (chi, `localhost:54321`): `/validate`, `/run`, `/results`, `/sample`, `/cancel` | Later phase: fast local runs |

WASM build: `task wasm` (`GOOS=js GOARCH=wasm`), needs `wasm_exec.js`. `cmd/wasm/gc.go` sets GOGC=400 and a 128 MiB soft memory limit.

### 2.2 Packages we can take from the gcsim UI (`ui/packages/*`)

| Package | Contents | Decision |
| --- | --- | --- |
| `executors` | `WasmExecutor` (helper + aggregator + N workers), `ServerExecutor`, `Executor` interface | **Take, adapted** (`sim-runtime`) |
| `types` | TS types generated from Protobuf (`SimulationResult`, `Sample`) | **Take** |
| `editor` | CodeMirror/Lezer language for gcsl, `keys.gen.json`, autocomplete | **Take** (`gcsl-editor`) |
| `ui/src/features/simulator/good` | GOOD → gcsim character converter (`parseFromGOOD`, `GOODKeytoGCSIMKey`) | Logic is taken, rewritten inside `config-gen` |
| `ui/src/features/simulator/enka` | Enka → GOOD converter | Later phase |
| `components` | Result views, sample log viewer | The data-processing part can be taken; the views are rewritten with our design |
| `workers` | Cloudflare Worker: sharing, Enka proxy, images | As an example for the Enka proxy |

### 2.3 Script language (gcsl) and custom content support

- **Enemy (`target`)**: level, HP, overall and per-element resistance, position (`pos`), radius, preset enemy types (`type=`), freeze resistance, particle settings. Multiple `target` lines mean multiple targets. **A custom enemy needs no engine changes.**
- **Stats (`add stats`)**: adds permanent stats to a character; the same line is summed when repeated. **Permanent, unconditional buffs can be converted to this.**
- **Built-in functions** (`pkg/gcs/eval/sysfunc.go`): `f`, `rand`, `randnorm`, `print`, `wait`/`sleep`, `delay`, `type`, `execute_action`, `set_target_pos`, `set_player_pos`, `set_default_target`, `set_swap_icd`, `set_particle_delay`, `kill_target`, `is_target_dead`, `pick_up_crystallize`, `set_starting_verdant_dew`, `movement`, trigonometry, `is_even`, `set_on_tick`. **There is no function that adds stats or buffs** → an engine extension is needed for triggered buffs, team buffs, and enemy debuffs.
- **Characters** are written in Go code under `internal/characters/*` and register themselves in `init()` with `core.RegisterCharFunc`; the keys are a generated enum (`pkg/core/keys/character.dm.go`). **A custom character needs a generic character module and dynamic key support.**

### 2.4 Existing optimizer
`pkg/optimization`: an optimizer that only distributes **substats** to the KQM standard; it works only from the command line and uses `os.Exit` and `log.Panic`. **There is no optimizer that picks artifacts/sets.** Our optimizer does not use it; candidates are produced by the GO solver.

### 2.5 Code generation and data
- `pipeline/`: generates `*.dm.go` and UI JSONs from game data; requires a datamine source. The generated files are present in the repository.
- `protos/`: Go and TS types via `buf generate`.
- `pkg/sharekey`: the result signing key is secret; without it, results are produced unsigned (not a problem for us).

## 3. Mapping between the two projects

| Topic | GO | gcsim | Solution |
| --- | --- | --- | --- |
| Character key | `KaedeharaKazuha` | `kaedeharakazuha` | Lowercase + exception table (Traveler: GO `TravelerAnemo` ↔ gcsim `aetheranemo`/`lumineanemo`) |
| Weapon / set key | `EngulfingLightning` | `engulfinglightning` | Lowercase + exception table |
| Stat key | `critRate_`, `atk_`, `eleMas` | `cr`, `atk%`, `em` | The `GOODtoSRL` table in GO |
| Percentages | `31.1` (percent) | `0.311` (ratio) | Stats ending in `_` are divided by 100 |
| Main stat value | Computed from level and rarity | Direct value | Computed with GO `getMainStatDisplayValue` and written out |
| Supported characters | ~140 | Fewer, new characters delayed | Generated compatibility table; unsupported characters are flagged in the UI |

The mapping table will not be written by hand but **generated by a tool** from the key lists of the two sides (`tools/keymap`, see 08 Phase 1).

## 4. License summary

| Component | License | Consequence |
| --- | --- | --- |
| GO libraries | MIT | Freely usable with the copyright notice retained |
| gcsim (current) | AGPL-3.0 | If we distribute the modified engine or serve it over a network, **we must open its source**. The repository is public anyway; the engine fork must be kept open too |
| gcsim ≤ v2.47.2 | MIT | Not preferred, since new characters would be missing |
| Game data and images | Owned by HoYoverse | GO and gcsim use them too; no commercial use should be made (see 09) |

The project's own license has not been chosen yet; recommendation and options are in 09.
