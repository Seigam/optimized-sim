# 09 · Risks and open questions

## 1. Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| **AGPL obligation**: when distributing or serving a modified gcsim, the source must be opened | Certain | Medium | Engine fork is public; source link in the app; the project's license is chosen to be AGPL-compatible |
| **WASM performance** may be insufficient for the optimizer | Medium | High | Phase 1.1 measurement; successive halving; common seeds; local engine server option |
| **Drifting from upstream projects**: GO and gcsim change fast | High | Medium | `engine/` is a copy of gcsim whose every change is listed in `engine/OSIM-CHANGES.md` (the sync guide); GO is vendored from one fixed commit; our own code in separate files; regular sync (on every game update). As of 2026-12-14 gcsim `main` has 7 commits newer than our copy (not merged yet) |
| **Using GO libraries from outside** (path aliases, TS 6 settings, Nx-specific generation) | Medium | Medium | Done (2026-12-14): the 19 GO libraries the app reaches are vendored unmodified in `genshin-optimizer-master/` (Genshin only, GO `master` at `39eccbe`, MIT license included) and reached through the path aliases (02 "As built") |
| **Key and stat mapping errors** produce wrong simulations | Medium | High | Generated mapping + comparison tests against gcsim's own GOOD converter |
| **Adding a custom character to gcsim** may require a large change in the core | Medium | Medium | Phase 5.3 research; if needed, custom characters are supported only on the formula side |
| **Browser storage** may fill up (results, sample logs) | Low | Medium | IndexedDB; per-team result limit; sample logs are optional |
| **Game data and images** belong to HoYoverse | — | Medium | Non-commercial use like GO/gcsim; images from GO's assets; no commercial use |
| **Sharing beta / leaked content** may cause problems with the game's rules | Low | Low | Maintainer's decision (2026-12-14): the beta kits in the engine (Pingmo, Keqing) and `docs/beta/` are part of the public repository; beta Workshop items travel as packs that stay out of git; shared links hide beta content by default |
| **Enka access** is not directly possible from the browser (CORS) | Certain | Low | Deferred to Phase 6; a small proxy or the user's GOOD file |

## 2. Questions awaiting a decision

1. **The project's license.** Options:
   - *All AGPL-3.0*: simplest, fully compatible with the engine.
   - *Our code MIT, engine AGPL*: our code can be used freely elsewhere; but the distributed combined application still carries the AGPL obligation.
   Recommendation: **all AGPL-3.0** (the repo is already public, the engine is an inseparable part).
2. **Where the engine fork lives.** *Decided (2026-12-14):* the `engine/` folder of this repository, with its WebAssembly build committed (`apps/web/public/engine/`), so a static host builds the site without Go (02 "As built"). The separate repo + submodule recommended earlier was dropped.
3. **Distribution.** *Decided (2026-12-14):* web, as a static site on Vercel (`vercel.json`, README "Deploying"). A desktop wrapper (Tauri) with the local engine server stays possible later.
4. **Images.** *Decided:* character, weapon and artifact images come from GO's assets (bundled with the build).
5. **Optimizer defaults.** Prefilter size, successive halving rounds, iterations per candidate: after the Phase 1.1 measurement.
6. **Work split.** In a two-person team, who takes which phase / package? Natural split: one takes `sim-runtime` + `engine` + `optimizer`, the other `storage` + `inventory` + `ui` + screens.
7. **Spelling of the app name.** "optimized-sim" or "Optimized Sim" in the UI? The designs and the app use "optimized-sim".
