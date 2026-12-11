# optimized-sim

**Inventory + team simulation + optimizer** for Genshin Impact, in one app.

- Enter your inventory (characters, weapons, artifacts) once, or import it from a GOOD file.
- Build a team; the setup lines of the gcsim script are generated from your inventory, you only write the rotation.
- Scan builds quickly against a damage formula, then verify the best ones in a real team simulation.
- Try beta leaks and your own ideas in the **Workshop**: custom characters, buffs, team buffs, enemies and target formulas.

The project builds on two open-source projects: [Genshin Optimizer](https://github.com/frzyc/genshin-optimizer) (MIT) and [gcsim](https://github.com/genshinsim/gcsim) (AGPL-3.0).

> **Status:** analysis and design phase. No application code yet.

## Documents

| | |
| --- | --- |
| [Analysis](docs/analysis/00-overview.md) | Goals, review of the source projects, architecture, data model, simulation, optimizer, Workshop, screens, roadmap, risks |
| [Design](docs/design/README.md) | Screenshots, static HTML versions and design sources for 16 screens |
| [Roadmap](docs/analysis/08-roadmap.md) | Phases, work items and acceptance criteria |
| [Open questions](docs/analysis/09-risks-and-open-questions.md) | Decisions needed before we start (including the license) |

![Team › Results](docs/design/screens/EN-Results.png)

## Planned repository layout

```
apps/web/            React application
packages/            core, storage, inventory, keymap, config-gen, sim-runtime,
                     results, optimizer, workshop, gcsl-editor, ui
engine/              gcsim fork (git submodule, AGPL-3.0)
vendor/              Genshin Optimizer fork (git submodule, MIT)
tools/               keymap-gen, wasm-build, design-export
docs/                analysis/ and design/
```

Details: [docs/analysis/02-architecture.md](docs/analysis/02-architecture.md).

## License

Not chosen yet; options and a recommendation are in [09-risks-and-open-questions.md](docs/analysis/09-risks-and-open-questions.md). Because the gcsim engine is AGPL-3.0, the source of our modified engine will stay public.

Genshin Impact, its game data and its images belong to HoYoverse. This project is not affiliated with HoYoverse.
