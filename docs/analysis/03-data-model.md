# 03 · Data model and storage

## 1. Entities

### 1.1 Inventory from GO (unchanged)
GO's `ArtCharDatabase` structure is used as is:

| Entity | Source type | Key fields |
| --- | --- | --- |
| Character | `ICharacter` / `ICachedCharacter` | `key`, `level`, `ascension`, `constellation`, `talent{auto,skill,burst}` |
| Weapon | `IWeapon` | `key`, `level`, `ascension`, `refinement`, `location` (equipped by), `lock` |
| Artifact | `IArtifact` | `setKey`, `slotKey`, `rarity`, `level`, `mainStatKey`, `substats[]`, `location`, `lock`, `unactivatedSubstats` |

GO's team, build, and optimize config managers (`teams`, `builds`, `optConfigs`, `pando*`) are **not used**; our team model is different (script and simulation oriented).

### 1.2 optimized-sim entities (`packages/core`)

```ts
Team {
  id: string
  name: string
  members: [CharacterKey, CharacterKey?, CharacterKey?, CharacterKey?]
  loadouts: Record<CharacterKey, LoadoutRef>   // "equipped in inventory" or a saved build
  scriptId: string                             // current script
  workshop: { enemyId?: string; buffIds: string[]; customCharacterIds: string[] }
  tags: string[]
  createdAt, updatedAt
}

LoadoutRef =
  | { kind: 'equipped' }                         // current equipment in the inventory
  | { kind: 'saved'; buildId: string }           // build saved by the optimizer or the user

Build {                                          // fixed equipment list for one character
  id, characterKey, name
  weaponId: string
  artifactIds: { flower, plume, sands, goblet, circlet: string | null }
  source: 'user' | 'optimizer'
}

Script {
  id, teamId
  versions: ScriptVersion[]                      // "History · 12 versions"
}
ScriptVersion {
  n: number
  rotation: string                               // gcsl written by the user (EXCLUDING setup lines)
  options: {
    iterations: number; swapDelay: number; extraOptions?: string
    startEnergy?: 'full' | 'empty'               // absent = 'full' (gcsim default); 'empty' → +params=[start_energy=0]
  }                                              //   on every generated char line (script char lines run as written)
  createdAt
}

Run {
  id, teamId, scriptVersion
  fingerprint: InputFingerprint                  // staleness tracking
  engine: { wasmHash: string; version: string }
  config: string                                 // full gcsl text sent to the engine
  summary: RunSummary                            // summary the screens need (small)
  resultRef: string                              // full SimulationResult (in a separate table, large)
  sampleRef?: string                             // event log sample (optional)
  createdAt, iterations, seed
}

InputFingerprint {
  characters: Record<CharacterKey, string>       // digest of character + weapon + 5 artifact states
  scriptHash: string
  workshop: Record<string, number>               // content ID → version
}

OptimizeJob {                                    // see 05
  id, teamId, targetCharacter
  mode: 'target' | 'simulation'
  prefilter: { enabled: boolean; size: number; targetId: string } | null
  simGoal: 'team_dps' | 'character_dps'
  constraints: StatConstraint[]
  setFilters: SetCombo[]
  mainStats: { sands: StatKey[]; goblet: StatKey[]; circlet: StatKey[] }
  options: { useOthersArtifacts: boolean; excludeLocked: boolean; includeWorkshop: boolean; itersPerCandidate: number }
  status, progress, results: OptimizeCandidateResult[]
  energy?: { min, percentile, computedAt, scriptVersion? } // "ER from the rotation ≥ min" (also in constraints), see 05 §7
}

EnergyNeeds {                                    // latest energy run of a team, see 05 §7 (derived data)
  teamId, scriptVersion, fingerprint: InputFingerprint, engine: { version, osim }
  seed, iterations, includeFirstBurst, createdAt
  gcsimKeys: member → gcsim key; formulaEr / formulaErWorkshop: member → formula ER (GO units) at the run
  characters: EnergyCharacterSamples[]           // per iteration erNeeded / additional / bursts (engine contract)
}
```

Workshop entities (`CustomCharacter`, `CustomBuff`, `CustomEnemy`, `TargetFormula`) are detailed in 06.

## 2. Storage (IndexedDB)

| Table | Contents | Expected size |
| --- | --- | --- |
| `go_db` | Key-value records of the GO database (`DBStorage` adapter) | 1–3 MB |
| `teams`, `builds`, `scripts` | Our entities | small |
| `workshop` | Workshop content (versioned) | small |
| `runs` | Run summaries | small |
| `run_results` | Full `SimulationResult` JSON | 100 KB – 1 MB per run |
| `run_samples` | Event log samples | can be several MB per run |
| `optimize_jobs` | Optimizer jobs and results | medium |
| `energy_needs` | Latest energy run per team (schema v2, keyed by team id; not in backups) | ≈ 50 KB per team (4 × 500 iterations × 3 series) |
| `settings` | Settings | small |

- **Retention limit:** the last 20 runs per team (configurable); older ones are deleted from `run_results` and `run_samples`, and the `runs` summary keeps a "full result deleted" marker.
- **Database slots:** GO's 4-slot concept is kept ("Database 1 … 4"); each slot is a separate IndexedDB database name.
- **GO adapter:** the `DBStorage` interface is implemented with an in-memory cache + delayed writes to IndexedDB (GO expects synchronous reads; everything is loaded into memory at startup).

## 3. Migrations

- GO's own migrations (`libs/gi/db/src/Database/migrate.ts`, DB version 26) run as is for GO data.
- For our tables, `packages/storage/migrations/NNN-*.ts`; each migration is idempotent and tested.
- If there is a version difference when the app starts, an automatic backup is taken first (see §4), then the migration runs.

## 4. Import and export

| Operation | Format | Note |
| --- | --- | --- |
| GOOD import | GOOD v1–v3 | Preview screen: new / changed / not in file; options: keep locks, keep team assignments, delete those not in the file (off by default, irreversible warning) |
| GOOD export | GOOD v3 | Inventory only |
| optimized-sim backup | `.osim.json` (versioned envelope) | Inventory + teams + scripts + Workshop + settings; run results optional. Restoring **replaces** the slot |
| optimized-sim pack | `.osim-pack.json` (`format: 'osim-pack'`, `version: 1`) | Chosen Workshop items + teams with their scripts (all versions) and the saved builds their loadouts use, plus every Workshop item those use; no inventory, runs or settings. Importing **only adds** records (see below) |
| Enka UID | Enka API → GOOD → same preview | Not directly reachable from the browser (CORS); a proxy is needed, see 09 |
| Artifact from screenshot | GO `art-scanner` | Later phase; the result lands in a "waiting for review" queue ("2 of 5 waiting for review" in the design) |

**Packs** keep beta content (Workshop characters, fixes, beta sets and weapons, buffs) and the teams built on it in a
file that can be added to any slot later without wiping anything (`OsimPack` in `@osim/core`; `@osim/storage` `pack.ts`
reads and writes it, `@osim/workshop` `planPackImport` decides what an import does). What a pack contains: the chosen
Workshop items and teams, each team's script with every version, the saved builds its loadouts point at, and — added
automatically — every Workshop item they use: a team's enemy, buffs, custom characters and `custom:` members, beta set
picks (4-piece and both 2+2 picks), beta weapons, the active fix of each of its characters, and transitively what
those items point at (Workshop characters in buff / set / weapon groups, custom characters' passive buffs, a fix's
constellation buffs, a target formula's buffs and enemy). Version history is included unless switched off.

Import = **add only**: no record that is in the slot is ever changed, replaced or deleted — a pack may be someone else's
beta content, and importing it must not break the user's data. One transaction of `bulkAdd`s (a record whose id
appeared since the review fails the whole import, nothing written); runs, results, optimizer jobs, energy runs,
settings and the inventory are not touched. Two scopes: **Settings** (`'all'`: Workshop items, teams, scripts, builds)
and **Workshop** (`'workshop'`: only the Workshop items; the pack's teams are counted, "import them in Settings").

| In the pack | Not in this slot | Same id here, same content | Same id here, different content | Same id, other kind |
| --- | --- | --- | --- | --- |
| Workshop item | **new**: added as it is (history kept) | **same**: nothing | **copy**: added under a new id of its kind (`wsc_` / `wsx_` / `wsa_` / `wsw_` / `wsb_` / `wse_` / `wst_`, core `workshopIdPrefix`), "<name> (imported)", version 1, no history, timestamps now | **copy**, as for different content |
| Team (+ script) | **new**: added as it is (a script id that is taken gets a new id) | **same**: nothing (`updatedAt`, script id ignored) | **copy**: new `team_` / `script_` ids, "<name> (from pack)" | — |
| Saved build | **new** | **same**: nothing | **kept**: the build here stays; teams using it are warned | — |

- "Same content" ignores key order (a file's records come back in schema order), id, version, timestamps, history and
  `status` (the user's on / off choice). An item that is the same but uses items that come in as copies is copied too.
- **Already imported**: an item of the same kind named "<name>" or "<name> (imported)" whose content equals the pack
  item's (name and status ignored) is "same" ("Already imported as …"); a team that equals an earlier import's copy
  likewise. Matching is consistent across references (copies that point at each other are found together), so
  importing a pack a second time writes nothing.
- **Rewiring**: every reference to an item that is written under a new id (or found as an earlier copy) inside the
  records the import writes points to that id — core `remapWorkshopIds` (buff / set bonus group / weapon passive group
  `{ character }` refs, custom character passive buffs, fix constellation buffs, target buffs and enemy) and
  `remapTeamWorkshopIds` (enemy, buffs, custom characters, `custom:` members and the keys of loadouts / set and weapon
  overrides, beta set picks, beta weapons). They walk the same field list as `itemReferences` / `packReferences`.
- **Global effects arrive switched off**: a character fix (global for every team with that character), a beta set with
  `goSetKey` and a beta weapon with `goWeaponKey` (stand-ins for a GO set / weapon everywhere) that are active in the
  pack are written with `status: 'off'` — always in the Workshop scope, in the Settings scope when the slot already has a
  team (a restore into an empty database keeps the pack's status so its teams work as before). They stay visible in the
  Workshop list ("off") and are switched on in their Workshop page (Status → Active, Save).

Notes (nothing blocked): another item of the same kind and name (both are kept), another Workshop character bound to
the same engine character (both kept, each team uses one of them), a second fix for a character (which one applies when
both are on: the most recently saved active one), references that now point at copies, items that arrive switched off
(and the teams that use them). Warnings: team members not in this slot's inventory, custom members / Workshop items /
saved builds missing after the import, saved builds whose GO weapon / artifact ids are not in this slot's inventory
(builds point at items by their id in the database they were made in).

## 5. Uniqueness and duplicate detection

For the "Looks like an artifact you already have (98% match)" warning on the artifact edit screen, GO's artifact comparison logic (`ArtifactDataManager.findDups`) is used: same set, slot, main stat, and closeness of substat values.
