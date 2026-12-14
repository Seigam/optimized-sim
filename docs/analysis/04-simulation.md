# 04 · Simulation: embedding gcsim

## 1. Engine fork (`engine/`)

- `engine/` → a GitHub fork of gcsim (e.g. `Seigam/optimized-sim-engine`), as a git submodule.
- Branches: `upstream-main` (mirror of the upstream project), `osim` (our changes; the default branch).
- *As built (2026-12-14):* `engine/` is a folder of this repository (no separate fork, no submodule); every change to the
  upstream copy is listed in `engine/OSIM-CHANGES.md`, which is the guide for an upstream sync, and the WebAssembly build
  is committed in `apps/web/public/engine/` (02 "As built").
- Our code lives in **new files** as much as possible (`pkg/osim/...`, `internal/characters/osimgeneric/...`); touching upstream files is kept to a minimum so merging stays easy.
- License: AGPL-3.0. The fork must be public; the address of the engine source is shown in the app's "About" section.

### Syncing with upstream
1. gcsim's `main` is pulled into the `upstream-main` branch.
2. It is merged into the `osim` branch; conflicts are resolved.
3. `go test ./...` + our extension tests.
4. WASM is rebuilt, the engine version changes in the app (old runs get a "different engine version" note).

## 2. App side: `packages/sim-runtime`

- Based on gcsim's `ui/packages/executors` package: `Executor` interface (`ready`, `running`, `validate`, `sample`, `run(cfg, onUpdate)`, `cancel`, `buildInfo`).
- **WasmExecutor**: the helper worker compiles the module once; N simulation workers + 1 aggregator worker. At most 4 pending iterations per worker, interim result publishing (gcsim's values are kept).
- **ServerExecutor** (later phase): `http://localhost:54321` (changeable in settings), same interface.
- **Queue**: priority job queue (manual run > optimizer candidates), cancellation, progress events.
- **Seeds**: the seed used in each run is stored; the optimizer applies the same seed sequence to every candidate (see 05, common random numbers).

## 3. Script generation: `packages/config-gen`

The text sent to the engine consists of three sections:

```
# Setup · generated from inventory, locked          ← produced by config-gen
raiden char lvl=90/90 cons=2 talent=9,9,10;
raiden add weapon="engulfinglightning" refine=1 lvl=90/90;
raiden add set="emblemofseveredfate" count=4;
raiden add stats hp=4780 atk=311 er=0.518 electro%=0.466 cr=0.311;   # main stats
raiden add stats cr=0.07 cd=0.21 atk%=0.058 er=0.11 ...;              # substats
...
# Experiment · from Workshop                         ← produced by config-gen (from Workshop selections)
target lvl=100 hp=4000000 resist=0.1 electro=0.1 physical=0.2 pos=0,2.4 radius=1;
osim_buff("beta-electro-resonance", "team");        ← only if the engine extension is present
options iteration=1000 swap_delay=12;
# Rotation                                           ← the user's script version
active raiden;
while 1 { ... }
```

Rules:
- Setup lines are **regenerated from the inventory on every run**; the user cannot edit them (locked and dimmed in the editor).
- Main stat values are computed from level and rarity with GO's `getMainStatDisplayValue` function.
- Substats are summed in a single line; percentage stats are divided by 100.
- Set counts are written according to the 2-piece/4-piece rules (gcsim also clamps to 2 and 4).
- If there is an unsupported character (not in gcsim), generation stops and the UI says "not in the simulation engine"; custom characters in the Workshop are run with the generic module (see 06).
- Workshop lines come from the team's Workshop selections and the "Experiment content" switches.

### 3a. Pasted gcsim configs (working copy)

A script may carry its own setup, e.g. a full config pasted from gcsim. Its top-level `<name> char|add`, `target`,
`energy` and `options` statements win: a member with a script `char` line gets no inventory lines, a script `target`
replaces the default/Workshop enemy (with its energy line), a script `options` key overrides the generated one, and
runs use those effective options. The optimizer cannot optimize a member whose build comes from the script.
Lines such as `---- title ----` are not comments in gcsim (`-` is minus); the Issues panel names them and offers to
comment them out.

## 4. Validation and diagnostics

- On every edit (debounced), WASM `validateConfig` is called: a syntax error → a line/column marker in the editor.
- Post-run diagnostics (from the result): failed actions, bursts without enough energy, action wait times → a warning on the relevant rotation line ("Xingqiu burst waited for energy in 8 of 1000 iterations").
- Autocomplete: `keys.gen.json` from the gcsim editor package (character, weapon, set, action keys) + the action list of the character at the cursor; where possible, "wait time at this moment" information from the sample iteration of the last run.

## 5. Results: `packages/results`

Summaries the screens need are extracted from gcsim's `SimulationResult` (schema 4.2) structure:

| Screen element | Source field |
| --- | --- |
| Team DPS, deviation, min/max, percentiles | `statistics.dps` (`OverviewStats`: mean, sd, min, max, q1–q3, histogram) |
| DPS distribution histogram | `statistics.dps.histogram` |
| Character shares and DPS | `statistics.character_dps` |
| Element shares | `statistics.dps_by_element` / `element_dps` |
| Reaction counts | `statistics.source_reactions` |
| Damage over time | `statistics.damage_buckets` |
| Time on field | `statistics.field_time` |
| Action counts, failed actions | `statistics.character_actions`, `statistics.failed_actions` |
| Energy | `statistics.total_source_energy` + sample iteration |
| Event log | `Sample.logs` (`GenerateSampleWithSeed` / WASM `sample`) |
| Hit breakdown, buff impact | `Sample.logs` damage lines (stat mods, `pre_damage_mods`, `def_mods`, `resist_mods`), their `calc` lines and the flat-damage `pre_damage_mods` events (`sampleHits`, `buffImpact` in `hits.ts`); per source group (everything a member brings removed from each hit at once, not the sum of each buff alone): `effectWithout`, `buffGroupImpact` |

The hit breakdown recomputes each hit with the engine's formula (`engine/pkg/enemy/damage.go`) and removes one buff
at a time (everything else unchanged) to get the expected damage it added. A hit whose logged numbers are not
reproduced within 0.1 % is `approximate` (no effects); what the log can't settle (CRIT Rate capped at 100 %, EM inside
reaction damage, unknown stats) is an unknown effect, never a guess. Buff sources are resolved by an injectable
`BuffSourceResolver` (app: Workshop items → engine map → `sampleBuffSources` team heuristic).

## 6. optimized-sim engine extension (later phase)

Three additions will be needed on the engine side (details in 06):

1. **Custom content registration**: a new function in WASM, `registerCustomContent(json)`. Called before the worker is initialized; takes buff, debuff, and custom character definitions.
2. **gcsl built-in function**: `osim_buff(id, scope)`. Attaches a registered buff to the team, a character, or the enemy; subscribes triggers to the engine's event system and applies stat and damage modifiers (gcsim's `AddStatMod` / `AddAttackMod` pattern).
3. **Generic character module**: `internal/characters/osimgeneric`. A single character implementation that runs on multiplier tables, action durations, and particle and energy values; created with a dynamic key for each registered custom character. Since gcsim's character keys are a compile-time enum, **dynamic key support is a separate research task** (see 08, Phase 5).

In a build without the extension these lines are not generated; the UI shows the relevant content with a yellow dot, "optimized-sim extension required".

## 7. Performance notes

- gcsim's own UI uses 3–8 workers by default; we start with 8 and leave it to settings.
- The time for one team × 1000 iterations in the browser has **not been measured**. The first task of Phase 1 is a measurement (see 08): the optimizer's "200 candidates × 300 iterations" assumption will be corrected based on this measurement.
- No event log (sample) is produced for optimizer candidates; only aggregate statistics are collected.
