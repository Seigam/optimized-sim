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
  options: { iterations: number; swapDelay: number; extraOptions?: string }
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
| optimized-sim backup | `.osim.json` (versioned envelope) | Inventory + teams + scripts + Workshop + settings; run results optional |
| Enka UID | Enka API → GOOD → same preview | Not directly reachable from the browser (CORS); a proxy is needed, see 09 |
| Artifact from screenshot | GO `art-scanner` | Later phase; the result lands in a "waiting for review" queue ("2 of 5 waiting for review" in the design) |

## 5. Uniqueness and duplicate detection

For the "Looks like an artifact you already have (98% match)" warning on the artifact edit screen, GO's artifact comparison logic (`ArtifactDataManager.findDups`) is used: same set, slot, main stat, and closeness of substat values.
