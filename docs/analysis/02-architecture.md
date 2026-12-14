# 02 · Architecture

## 1. Core decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Application type | Single-page application running in the browser (static hosting) | Both source projects run in the browser; no server needed, data stays with the user |
| Language | TypeScript (strict) + Go (engine fork only) | GO libraries are TS, gcsim is Go; we rewrite neither |
| UI | React 19, Vite, TanStack Router | Same stack as the gcsim UI; since we don't take GO's React-bound code, there is no React 18 constraint |
| Styling | Tailwind CSS v4 + Radix primitives, design tokens as CSS variables | The gcsim UI is also Tailwind + Radix; the H ("Jade") palette is turned into a token file |
| State management | GO database's own subscription pattern (`follow`/`trigger`) for the inventory, Zustand for UI state | Use GO's data layer unchanged |
| Storage | IndexedDB (Dexie) | The ~5 MB localStorage limit is not enough for run history and scripts |
| Package management | pnpm workspace | The gcsim UI uses pnpm; GO libraries are linked as source via path aliases |
| Engine | gcsim fork, compiled to WebAssembly | The AGPL fork is kept separate and open |
| Testing | Vitest (unit), Playwright (end-to-end), Go tests (engine extension) | Same tools as the source projects |
| Formatting/linting | Biome | Both source projects use Biome |

## 2. Repository structure (target)

```
optimized-sim/
├─ apps/
│  └─ web/                    # React app: routes, screens, component composition
├─ packages/
│  ├─ core/                   # Pure TS domain model: Team, Script, Run, Workshop entities, IDs
│  ├─ storage/                # IndexedDB schema, GO DBStorage adapter, migrations, backups
│  ├─ inventory/              # Wrapper around the GO database: import diff, queries, selectors
│  ├─ keymap/                 # GO ↔ gcsim key mapping (generated table + exceptions)
│  ├─ config-gen/             # Inventory + team + Workshop → gcsl setup lines
│  ├─ sim-runtime/            # WASM worker pool, local server client, run queue, cancellation
│  ├─ results/                # SimulationResult → summaries the screens need (distribution, shares, time series); sample → event log, hit / buff breakdown
│  ├─ optimizer/              # Candidate generation (Pando solver), prefilter, simulation verification pipeline
│  ├─ workshop/               # Workshop schemas, validation, formula and engine mapping
│  ├─ gcsl-editor/            # CodeMirror language package (from the gcsim editor package), locked regions, diagnostics
│  └─ ui/                     # Design system: tokens, button, card, chip, switch, table, charts
├─ engine/                    # gcsim fork (AGPL), in this repository; optimized-sim extensions live here
├─ genshin-optimizer-master/  # Genshin-only subset of GO (MIT), unmodified, committed (see "As built" below)
├─ tools/
│  ├─ keymap-gen/             # Generates the mapping and compatibility table from the key lists of both projects
│  ├─ wasm-build/             # Builds main.wasm from engine/ and copies it under apps/web/public
│  └─ design-export/          # Converts design files to static HTML and PNG
├─ docs/
│  ├─ analysis/                 # These documents
│  └─ design/                # Screenshots and design sources
└─ .github/workflows/         # CI: lint, test, WASM build, app build
```

Why submodules? Both upstream projects are under active development; on a game update we will need to pull data and new characters from them. Instead of copying, a fork + submodule lets us keep our own changes on a separate branch and merge from upstream.

**As built (2026-12-14): no submodules.** The site is deployed by a static host (Vercel) that builds with plain
`npm ci && npm run build`, so every build input is in the repository:
- `engine/` is a copy of gcsim with our changes listed file by file in `engine/OSIM-CHANGES.md` (that list is how an
  upstream sync is done); its WebAssembly build `apps/web/public/engine/` is committed with every engine change, so
  the host needs no Go toolchain.
- `genshin-optimizer-master/` holds only the Genshin libraries of Genshin Optimizer that our code reaches (computed
  from tsc's file list and the production bundle): `gi/{assets,consts,db,dm,dm-localization (en only),formula,good,keymap,schema,stats,util,wr-types}`,
  `common/{database,pipeline,util}`, `game-opt/{engine,formula,solver}`, `pando/engine`, plus GO's `LICENSE`,
  `README.md`, `package.json` and `tsconfig.base.json` (the libraries' tsconfigs extend it); `master` at `39eccbe`.
  No Honkai: Star Rail or Zenless Zone Zero code. Updating GO = replacing these folders from a newer GO commit;
  using another GO library = copying that whole library from the same commit and adding its `tsconfig.base.json` path.
- Upstream gcsim (`gcsim-main/`) stays out of the repository; only the parity check uses it.

## 3. Linking the GO libraries

- The `vendor/genshin-optimizer` submodule is **not a package** of the workspace; it enters the build only through the path aliases in `tsconfig.base.json`:
  `@genshin-optimizer/gi/consts` → `vendor/genshin-optimizer/libs/gi/consts/src/index.ts` (and others, see 01 §1.2).
- On the Vite side, `vite-tsconfig-paths` resolves the same aliases.
- GO's Nx generation tasks (data generation) do not run in our build; the generated files come ready in the submodule. On a game update the submodule is updated (see 08, "data update").
- GO's TypeScript settings (`exactOptionalPropertyTypes`, `nodenext`) are carried into our `tsconfig`; otherwise the GO sources won't compile.
- Dependency boundary: `packages/*` may import only these GO libraries: `gi/consts`, `gi/stats`, `gi/good`, `gi/schema`, `gi/db`, `gi/formula`, `gi/pando-solver`, `pando/engine`, `game-opt/*`, `common/util`, `common/database`. Enforced with a Biome/ESLint rule.

## 4. Module responsibilities and dependency direction

```
apps/web
  └─▶ ui, results, optimizer, gcsl-editor, workshop, inventory, sim-runtime, config-gen, storage, core
optimizer ─▶ config-gen, sim-runtime, inventory, workshop, core, (GO: pando-solver, formula)
config-gen ─▶ keymap, inventory, workshop, core
workshop  ─▶ core, (GO: formula, pando/engine)
inventory ─▶ storage, core, (GO: db, good, schema, stats, consts)
sim-runtime ─▶ core   (only exchanges messages with the engine)
results   ─▶ core     (gcsim types)
storage   ─▶ core
core      ─▶ (no dependencies)
```

Rule: arrows are one-way; `core` depends on nothing; no package other than `apps/web` imports React (only `ui` and `gcsl-editor` provide React components).

## 5. Runtime and threads

```
Main thread (React)
 ├─ Inventory / team / Workshop editing  ─▶ IndexedDB
 ├─ Simulation request ─▶ sim-runtime queue
 │     ├─ helper worker: compiles main.wasm once, shares the module
 │     ├─ N simulation workers (default 8, 1–30 in settings): each one an engine instance
 │     └─ aggregator worker: collects iteration summaries, publishes interim results
 └─ Optimizer request ─▶ optimizer
       ├─ Pando solver workers: score candidates by formula (prefilter)
       └─ sim-runtime: simulates the selected candidates sequentially/in parallel
```

- Because the gcsim WASM module keeps package-level state, **a separate instance runs in each worker** (the layout in gcsim's own UI).
- The optimizer and the user's manually started simulation share the same worker pool; priority queue: manually started > optimizer.
- Cancellation: queued jobs are dropped, `cancel` is sent to running workers.
- If local server mode is chosen, the same `Executor` interface works over HTTP (gcsim's `ServerExecutor` pattern).

## 6. Core data flows

**Import:** GOOD file → `good.validateGOODImport` → diff against the existing database (new/changed/missing) → user preview → confirm → GO `importGOOD` → the latest run of the affected teams is marked "out of date".

**Simulation:** Team + script version + Workshop selections → `config-gen` produces the setup lines → combined with the user's rotation → `validateConfig` → `sim-runtime` → `SimulationResult` → `results` summaries → run record in IndexedDB.

**Staleness tracking:** Each run stores a fingerprint of its inputs (character/weapon/artifact versions, script version, Workshop content versions, engine version). If an inventory change breaks the fingerprint, the result appears "out of date" and what changed is shown ("Bennett's artifact changed — result is out of date").

**Optimization:** see 05.

## 7. Build and deployment

- `pnpm build:wasm` → `tools/wasm-build` → Go WASM build inside `engine/` → `apps/web/public/engine/main.<hash>.wasm` + `wasm_exec.js`.
- `pnpm build` → static output with Vite. Hosting: any static host (GitHub Pages, Cloudflare Pages).
- The WASM file is named by its content hash; this hash is stored in the run record as the engine version.
- CI: on every PR format check, type check, unit tests, WASM build, app build; on the main branch additionally a Playwright smoke test.

## 8. Code conventions (suggestion)

- The domain model lives in `core` as pure functions and zod schemas; UI state is not leaked into components.
- IDs: string IDs generated with `nanoid`; GO's own IDs (artifact ID) are kept.
- Number formatting in the UI uses `Intl.NumberFormat`; only the `en` locale for now.
- UI text is written with i18n keys from day one (Turkish will be added later).
- Untrusted data (imported file, script) is never rendered with `innerHTML`.
