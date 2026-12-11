# 09 · Risks and open questions

## 1. Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| **AGPL obligation**: when distributing or serving a modified gcsim, the source must be opened | Certain | Medium | Engine fork is public; source link in the app; the project's license is chosen to be AGPL-compatible |
| **WASM performance** may be insufficient for the optimizer | Medium | High | Phase 1.1 measurement; successive halving; common seeds; local engine server option |
| **Drifting from upstream projects**: GO and gcsim change fast | High | Medium | Fork + submodule; our own code in separate files; regular sync (on every game update) |
| **Using GO libraries from outside** (path aliases, TS 6 settings, Nx-specific generation) | Medium | Medium | Early proof of concept in Phase 0.4; if needed, copy only the required libraries under `packages/go-*` with a copyright notice (fallback plan) |
| **Key and stat mapping errors** produce wrong simulations | Medium | High | Generated mapping + comparison tests against gcsim's own GOOD converter |
| **Adding a custom character to gcsim** may require a large change in the core | Medium | Medium | Phase 5.3 research; if needed, custom characters are supported only on the formula side |
| **Browser storage** may fill up (results, sample logs) | Low | Medium | IndexedDB; per-team result limit; sample logs are optional |
| **Game data and images** belong to HoYoverse | — | Medium | Non-commercial use like GO/gcsim; images from GO's assets; no commercial use |
| **Sharing beta / leaked content** may cause problems with the game's rules | Low | Low | Beta content stays local only; hidden by default in shared links |
| **Enka access** is not directly possible from the browser (CORS) | Certain | Low | Deferred to Phase 6; a small proxy or the user's GOOD file |

## 2. Questions awaiting a decision

1. **The project's license.** Options:
   - *All AGPL-3.0*: simplest, fully compatible with the engine.
   - *Our code MIT, engine AGPL*: our code can be used freely elsewhere; but the distributed combined application still carries the AGPL obligation.
   Recommendation: **all AGPL-3.0** (the repo is already public, the engine is an inseparable part).
2. **Where the engine fork lives.** A separate repo such as `Seigam/optimized-sim-engine`, or an `engine/` folder in the main repo (subtree)? Recommendation: separate repo + submodule (easy to sync with upstream).
3. **Distribution.** Web only (GitHub Pages / Cloudflare Pages), or also a desktop wrapper (Tauri) later? The local engine server makes sense on desktop.
4. **Images.** Should character and weapon images be taken from GO's assets, or should the first release ship with placeholders (the initial-letter blocks in the design)?
5. **Optimizer defaults.** Prefilter size, successive halving rounds, iterations per candidate: after the Phase 1.1 measurement.
6. **Work split.** In a two-person team, who takes which phase / package? Natural split: one takes `sim-runtime` + `engine` + `optimizer`, the other `storage` + `inventory` + `ui` + screens.
7. **Spelling of the app name.** "optimized-sim" or "Optimized Sim" in the UI? The designs currently use "optimized-sim".
