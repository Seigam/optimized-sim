# optimized-sim · Project analysis: overview

> Status: analysis and design phase (2026-12-11). No application code yet.
> The documents in this folder are numbered in reading order.

## 1. What are we building?

**optimized-sim** combines two open-source Genshin Impact tools in a single application:

| Source | What it provides | What it means for us |
| --- | --- | --- |
| **Genshin Optimizer (GO)** | Inventory (characters, weapons, artifacts), the GOOD format, damage formula engine, artifact build solver | Foundation for the inventory and for "by target" optimization |
| **gcsim** | Team simulator: plays a rotation from a script (gcsl) and produces a DPS distribution over thousands of iterations | Foundation for a realistic team DPS measure and for "by simulation" optimization |

What neither can do alone, and where our real value lies:

1. **Simulation straight from the inventory.** The user enters their character, weapon, and artifacts once (or imports them with a GOOD file); the setup lines of the team script are generated from the inventory. When an item changes, the result is marked "out of date".
2. **Simulation-verified optimization.** The formula scans thousands of builds in seconds, and the best ones are re-ranked in a real team simulation ("prefilter by target, verify by simulation"). Energy shortfalls, rotation delays, and reaction share, which the formula cannot see, are factored into the result.
3. **Workshop (custom content).** To try beta leaks or arbitrary ideas, you can define custom characters, buffs, team buffs, enemies, and target formulas; these can be used in both the formula engine and the simulation.

## 2. Scope

**In the first release (v1):**
- GOOD import/export, inventory screens (character, artifact, weapon)
- Teams, gcsim script generated from the inventory, script editor
- Simulation in the browser (WebAssembly), detailed result report
- Optimizer: by target, by simulation, hybrid
- Workshop: custom enemy, permanent buff, target formula (those that need no engine changes)

**In later releases:**
- Workshop content that needs an engine extension: triggered buffs, team buffs, enemy debuffs, custom characters
- Local engine server (faster local simulation)
- Import by Enka UID, reading artifacts from screenshots
- Turkish UI (for now the UI is English only)
- Share links

**Out of scope (for now):** account/server sync, mobile app, Star Rail / Zenless support (present in GO but not our target).

## 3. Users and usage

- Players who do theorycrafting, build teams, and compare builds.
- Advanced users who want to try beta / leaked content before the official release.
- The application runs entirely on the client side; data stays in the user's browser. A server is needed only for optional features (Enka proxy, sharing).

## 4. Glossary

| Term | Meaning |
| --- | --- |
| **GOOD** | Genshin Open Object Description: the JSON format that describes the inventory; browser apps and GO use it |
| **gcsl** | gcsim's configuration and script language (`raiden char lvl=90/90 ...`, `while 1 { ... }`) |
| **Setup lines** | The character, weapon, set, and stat lines in the script; generated from the inventory, not edited by the user |
| **Rotation** | The section of the script with the action order written by the user |
| **Target** | The value maximized in the formula engine (e.g. Raiden burst damage) |
| **Target formula** | A custom target defined in the Workshop, made up of a weighted sum of several hits |
| **Candidate build** | An artifact (and weapon) combination evaluated by the optimizer |
| **Prefilter** | Picking the best N candidates by target and simulating only those |
| **Workshop** | The area for defining custom content |
| **optimized-sim extension** | Code we will add to our gcsim fork that carries Workshop content into the engine |
| **Generic character module** | A single character implementation in gcsim that runs on data (multiplier tables, durations) and plays custom characters |
| **Run** | A simulation of a team with a specific script version, and its result |

## 5. Document map

| Document | Contents |
| --- | --- |
| [01-source-projects.md](01-source-projects.md) | Review of GO and gcsim: what we take, what we don't, licenses |
| [02-architecture.md](02-architecture.md) | Technology choices, repository structure, module boundaries, data flow |
| [03-data-model.md](03-data-model.md) | Entities, storage, migrations, import/export |
| [04-simulation.md](04-simulation.md) | Embedding gcsim, script generation, engine extension |
| [05-optimizer.md](05-optimizer.md) | Target, simulation, and hybrid optimization pipeline |
| [06-workshop.md](06-workshop.md) | Custom content types and how they map to the engines |
| [07-screens.md](07-screens.md) | Screen inventory, behaviors, design files |
| [08-roadmap.md](08-roadmap.md) | Phases, work items, acceptance criteria |
| [09-risks-and-open-questions.md](09-risks-and-open-questions.md) | Risks, decisions to be made |

Designs: [../design/README.md](../design/README.md)
