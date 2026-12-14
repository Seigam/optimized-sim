# 05 · Optimizer

## 1. Three modes

| Mode | What it maximizes | Speed | What it cannot see |
| --- | --- | --- | --- |
| **By target** | A single formula value (e.g. Raiden burst damage or the target formula in the Workshop) | Instant, thousands/millions of combinations | Rotation, energy shortfalls, buff durations, reaction frequency |
| **By simulation** | Team DPS or the selected character's DPS (gcsim) | Slow: hundreds of iterations per candidate | — |
| **Hybrid (recommended default)** | Simulation; candidates are first prefiltered by target | Medium | Candidates lost in the prefilter (see §5) |

The UI has two options ("By simulation" / "By target"); hybrid is enabled with the **"Prefilter by target"** switch while simulation is selected (on by default).

## 2. Inputs (Optimize screen)

- The character to optimize (from within the team).
- Simulation target: team DPS / the character's DPS.
- Prefilter target: one of the character's formula targets or a Workshop target formula; prefilter size (default 200).
- Constraints: stat lower bounds (ER ≥ 200%, Crit Rate ≥ 60% …), and "ER from the rotation ≥ X%" from the team's energy calculation (§7).
- Sets to try (multi-select): "Emblem 4", "Emblem 2 + Gladiator 2", "Emblem 2 + Noblesse 2", beta sets in the Workshop, rainbow.
- Main stat choices: allowed main stats for sands / goblet / circlet.
- Options: use other characters' artifacts, exclude locked ones, include experiment (Workshop) content, iterations per candidate.

## 3. Pipeline

```
1. Candidate pool
   GO inventory → filters (set, main stat, lock, ownership) → per-slot artifact lists
2. Formula scoring (in target mode and hybrid)
   GO Pando solver (game-opt/solver + gi/pando-solver), multi-worker branch and bound
   constraints are applied in the formula → best K candidates (in target mode K = number of results to show,
   in hybrid K = prefilter size)
3. Simulation verification (in simulation mode and hybrid)
   for each candidate: the team's setup lines are regenerated with the candidate's equipment
   (if the candidate takes a piece from another team member, that member's equipment is updated too)
   → sim-runtime queue (low priority)
4. Successive halving
   round 1: all candidates × 100 iterations → top 25%
   round 2: the rest × 300 iterations → top 10
   round 3: the rest × 1000 iterations → final ranking
5. Result
   simulation rank, target rank, difference vs. the current build, confidence interval
```

### Why successive halving?
The "18,412 combinations → 200 candidates × 300 rounds" figure on the screen is a flat calculation; running every candidate with the same number of iterations is unnecessary. Bad candidates are evident with few iterations too. Successive halving cuts the total iterations by roughly half. Exact numbers will be set after the performance measurement in Phase 1.

### Common random numbers
All candidates are simulated with the **same seed sequence** (gcsim's `RunWithSeededConfig` pattern; on the WASM side the worker is given a seed list). This way the difference between two candidates comes from the build, not from random noise; a reliable ranking is obtained with fewer iterations.

### Confidence
For each candidate the mean ± standard error is stored. If the difference between two candidates in the ranking is smaller than the confidence interval, the UI adds a "statistically indistinguishable" note.

## 4. Result screen needs

For each candidate:
- set combination and set per piece (the five-color strip in the design),
- main stats (sands / goblet / circlet), active set bonuses and their values in this build (e.g. Emblem 4-piece: +64% burst damage),
- per slot: set, main stat, two key substats, **source** ("on Raiden", "idle in inventory", "from Xiangling"),
- stat differences (current → candidate),
- target value and target rank, simulation DPS and its rank, difference vs. current,
- warnings: the effect of a piece taken from another character on that character's DPS (from simulation if that character is in the team, otherwise only a "loses its piece" notice).

Actions:
- **Equip**: equips the candidate's pieces (`location` is updated in the GO database); the slot of the character the piece was taken from becomes empty.
- **Simulate side by side**: two full runs with the current and the candidate build, compared on the Results screen.
- **Save as build**: the team's loadout is linked to a `saved` build; the inventory does not change.

## 5. Known limits and decisions

- **Prefilter loss:** a candidate that ranks 201st by formula but would be the best in simulation can slip through. Ways to reduce this: increase the prefilter size; write the formula target in the Workshop closer to the rotation (e.g. "Raiden Q + 2 N3C"); keep constraints (the ER lower bound) realistic.
- **Weapon:** in v1 the weapon is fixed (current). Optimizing weapon choice is a later phase (the Pando solver can also take the weapon as a candidate).
- **Optimizing multiple characters together** (distributing the shared artifact pool among team members) is not in v1; it is done one character at a time, in sequence.
- GO's old solver (`gi/solver`, Waverider) is not used.

## 6. Performance targets (to be verified)

| Step | Target |
| --- | --- |
| Formula scoring, ~20,000 combinations | < 5 s |
| Hybrid, 200 candidates, successive halving, 8 workers | < 5 min |
| UI | Screens do not freeze while the optimizer runs; progress and interim ranking are visible live |

## 7. Energy Recharge from the rotation

How much ER each member needs is a property of the team's rotation, not of one formula. The optimizer measures it the
way gcsim's substat optimizer does (`pkg/optimization/opt_energy.go`, `optstats.OptimizerERStat`) and turns it into a
constraint for the character being optimized.

**Energy run** (engine extension ≥ 0.7.0, `ENERGY_NEEDED_MIN_OSIM`; `SimEngine.energy`, engine contract in
`packages/core/src/engine.ts`): the config of the team's latest script version (built like every run of the team:
`buildTeamConfig` with the Workshop content and `engineOsim`) runs 500 iterations with burst energy ignored, so every
burst goes off when the rotation asks. For each counted burst the engine takes the energy gained since the previous one —
flat energy, and particle energy divided by the ER at the time (raw) — and ER needed = max(1, (cost − flat) / raw). Per
iteration and character: `erNeeded` (the highest over the bursts), `additional` (ER needed − the ER the character had when
its particles arrived; negative = to spare), `bursts`; `null` when a burst gets no particle energy and the flat energy
falls short (no ER can reach it). The first burst is skipped (characters start full) unless the version starts with
empty energy (`ScriptOptions.startEnergy: 'empty'` → `includeFirstBurst`).

**Percentiles** (`@osim/optimizer` `energy.ts`): read like gcsim (sorted ascending, index ⌊n × p⌋, the last for 100 %);
`null` entries sort above every number, so a percentile that lands on one is "not reachable", and their share is shown.
Choices: median, 80 % of iterations (gcsim's own choice, the default), 95 %, every iteration. The choice is a UI setting,
not stored with the calculation.

**Members**: engine characters map to team members through the run's `gcsimKeys` (inventory members by their gcsim key,
Workshop characters `osimcustom<n>`, engine-bound ones such as Pingmo by their engine key).

**Required ER** (GO units, ≥ 100 %):
- inventory members whose build the run used: their build's **formula** final ER at the time of the run
  (`EnergyNeeds.formulaEr`, and `formulaErWorkshop` with the team's Workshop buffs for "Include experiment content")
  + `additional` at the percentile × 100. `additional` is a difference, so it can be added to any measure of the same
  build's ER; measuring in formula ER keeps the constraint consistent with how the optimizer checks candidates — what
  the formula and the engine count differently (buffs the formula assumes, temporary ER buffs the engine saw at particle
  time; set / weapon overrides' beta groups are formula buffs too) cancels out. The base is frozen at the run, so
  changing the build later moves only "ER now" (the current build's formula ER) and the margin, not the requirement;
- Workshop characters, builds written by the script and members without an inventory build (the formula cannot see
  them): `erNeeded` at the percentile × 100 — absolute, the effective ER in the fight — compared with the **ER in the
  run**: the median of `erNeeded − additional` over the iterations with a counted, reachable burst (the ER the particles
  arrived with in the worst window; the real ER when it is constant). The samples' `er` is not used: it is read right
  after `simulation.New`, before the script's `osim_buff` lines (Workshop beta set bonuses such as Empyrean Sojourn's
  2-piece +20 % ER, beta weapon passives, Workshop buffs) apply, so `er + additional` would understate the need.

A member with **no burst counted in any iteration** gets no requirement and an explicit note: a rotation that waits for a
full gauge (`.x.energy == .x.energymax`) never bursts when burst energy is ignored.

Margin = ER now (or in the run) − required; in rolls = margin / the average 5★ ER substat roll (the mean of GO's four
tiers, 5.505 %; gcsim's substat optimizer uses 0.0551).

**Constraint**: on the Optimize screen the selected character's required ER at the chosen percentile (rounded up to
0.1 %) becomes "ER from the rotation ≥ X%" — on by default when there is one, replaced by a manual ER constraint, can be
switched off. The job then carries `{ stat: 'enerRech_', min: X }` in `constraints` (checked like any constraint in all
three paths: by target, prefilter, and "Checking constraints" without a prefilter) and `OptimizeJob.energy`
(`{ min, percentile, computedAt, scriptVersion }`), noted as "ER ≥ 141% from the rotation (80% of iterations)";
restoring the job's form restores the switch. Stored jobs without the field are unchanged. A burst that is not reachable
at the percentile, or no burst counted at all, gives no constraint (the panel says so).

**Engine without the energy run** (extension < 0.7.0, or a worker build answering `NO_ENERGY_RUN`): Calculate is disabled
with "… requires the optimized-sim engine extension 0.7.0 or newer …" (rebuild with `npm run build:wasm`).

**Persistence**: the latest calculation per team (`EnergyNeeds` in `@osim/core`; slot table `energy_needs`, schema v2,
keyed by team id): script version, input fingerprint (`teamFingerprint`, the same "out of date" check as runs via
`staleReasons`, plus a newer script version), engine version, seed, iterations, `includeFirstBurst`, the member ↔ gcsim
key map, the formula ER of the inventory builds and the engine samples. Derived data: deleted with the team, cleared by a
backup restore and not written to backups.

## 8. Substat rolls (builds written in the script, Workshop stats)

A pasted gcsim config writes each member's artifacts as totals in one statement — main stats and substats summed,
fractions for % stats — e.g. `pingmo add stats hp=5079 atk=329 atk%=0.565 hydro%=0.466 er=1.1008 cr=0.416 cd=0.8093
hp%=0.105 def%=0.073 def=44;`. The artifact optimizer cannot optimize such a build (`scriptBuildBlock`: there are no
pieces to choose). The **roll optimizer** (`@osim/optimizer` `rolls.ts`) moves whole *average 5★ substat rolls* between
chosen stats (default ER, CRIT Rate, CRIT DMG, ATK%), keeping the number of rolls, the main stats and every other stat,
with the ER the rotation needs as a floor, and keeps the distribution with the best simulated DPS. It works for any
member whose build is a script `add stats` statement (Workshop / engine-bound characters such as Pingmo included),
and for a Workshop character's own **Workshop stats** (Typical / Custom, below) when its team script writes none.

**The statement** (`findScriptStatsLine(rotation, gcsimKey)`): the member's single top-level `<name> add stats …;`
statement, found with config-gen's `scanScriptSetup` (offsets, multi-line statements, comments) and names resolved like
config-gen resolves script members (`canonicalGcsimName`: `keq` → `keqing`). Keys are gcsim's `add stats` keys
(`gcsimStatKeys`, generated from the engine); a key written twice is added up as gcsim does; `label=` is allowed. A
problem instead of a line: no such statement, several (e.g. gcsim's own main-stat line + substat line — merge them),
or one that cannot be read (`random` substats, a value that is not a number, an unknown key).

**Units** (from Genshin Optimizer's tables, `allStats.art`, gcsim keys and units; literal fallbacks in the code):

| Stat | `ROLL_VALUE` (mean of the four 5★ tiers) | Main stat at +20 (`MAIN_STAT_VALUE`) |
| --- | --- | --- |
| `er` | 0.05505 (= `ER_SUBSTAT_ROLL` 5.505%) | 0.518 |
| `cr` / `cd` | 0.03305 / 0.06605 | 0.311 / 0.622 |
| `atk%` / `hp%` / `def%` | 0.04955 / 0.04955 / 0.06195 | 0.466 / 0.466 / 0.583 |
| `em` | 19.815 | 186.5 |
| `atk` / `hp` / `def` | 16.535 / 253.94 / 19.675 | plume 311 / flower 4780 / — |
| `<element>%` / `phys%` / `heal` | (never substats) | 0.466 / 0.583 / 0.359 |

**Main stats** (`guessMainStats(stats, element)`, changeable on the screen): every sands × goblet × circlet choice is
scored, lexicographically: (1) fewest main stats the totals cannot hold (a stat below its main stat values, beyond
rounding); (2) fewest DMG Bonus / Healing totals left unexplained (they are never substats); (3) fewest substat rolls
above their caps; (4) the least spread Σ (rolls ÷ cap)². Every 5★ main stat is worth ≈ 9.4 average rolls of its stat,
so all readings leave the same total of substat rolls and differ only in where they sit; real substats spread, so in
effect the stat with the most rolls in total carries the main stat. Ties: sands ER first; goblet the character's
element, ATK%, HP%, DEF%, EM, Physical; circlet CRIT Rate first. The two lines above: Pingmo → ER sands (20.0 ER rolls
in all vs 11.4 ATK%), Hydro goblet, CRIT Rate circlet (12.6 vs 12.3 rolls, nearly even); Keqing → ATK% sands (the only
one its totals hold), Electro goblet, CRIT Rate circlet (24.0 CRIT Rate rolls vs 17.4 CRIT DMG). A line written as
"N average rolls" on top of other main stats (e.g. Pingmo with an ATK% sands: exactly 20 ER rolls) reads differently;
the user switches the slot.

**The space** (`rollSpace({ stats, main, movable, erFloor })`): per movable stat, current rolls = (value − its main
stat parts) ÷ `ROLL_VALUE` (flower HP 4780 and plume ATK 311 are always main parts); whole rolls = the floor, except a
count within 0.02 below a whole number counts as that number (totals are written rounded: Keqing's `cr=0.793` with a
CRIT DMG circlet is 23.99 → 24); the fraction stays with its stat. `total` = Σ whole rolls; `caps` = 6 × the pieces
that can carry the stat as a substat (5 pieces, minus each whose main stat it is); `floors.er` = the ER floor.
`problems` block the search (a movable stat below its main stat value, fewer than two stats, no whole rolls, an ER floor
above the ER cap or above the total); `notes` do not (a stat above its cap — it can give rolls, not take them —, ER not
movable while the rotation needs more, a fixed stat below its main stat value).

**ER floor** (`erFloorRolls({ currentErRolls, required, erInRun })`): from the energy run (§7) — engine members:
`required` = ER needed at the chosen percentile, `erInRun` = the ER in the run (`memberEnergy(...).required` /
`.erNow`, GO units) — whole rolls = ⌈current ER rolls + (required − erInRun) ÷ 5.505⌉, never below 0. The run is the
team with the line as written, so the difference converts directly into rolls. The Optimize screen passes the **whole**
ER rolls the statement had **in the energy run's script version** (`currentDistribution` of that version's line; the
fraction stays in place, so starting from the fractional count would ask for up to one roll too many, and after an Apply
the current line no longer describes the run).

**Writing back**: `statsWithRolls` (each movable stat moved by whole rolls from its written value, so the fraction
stays; other stats untouched), `renderStatsLine` (same name and order as written; changed values with 4 decimals for
fractions, 1 for flat stats, trailing zeros dropped; untouched values byte-identical; a stat the line lacked is appended;
a key written twice gets the total in its first place and 0 in the others), `replaceStatsLine` (by offsets; refuses a
rotation whose text at those offsets is not the statement any more).

**Search** (`searchRolls`, pure, with an injected batch `evaluate`):
1. simulate the current distribution;
2. bring ER to its floor: ER rolls above it are freed in chunks (steps coarse → fine, then single rolls), each chunk
   going to the movable stat that simulates best with it (all candidates of a chunk in one batch); missing ER rolls are
   taken the same way from the stat whose loss hurts least. The result is the search's `start` (kept even when it
   simulates worse than now — the floor is what the rotation needs); `current` is reported when it differs;
3. rounds: every move of `step` rolls (default 4, 2, 1) from one movable stat to another (source ≥ its floor, target
   ≤ its cap) is simulated in one batch; the best replaces the incumbent when it gains more than
   max(0.1% of the incumbent's mean, ½ standard error of the difference √(sd₁²/n₁ + sd₂²/n₂))
   (`rollGainThreshold`, `ROLL_MIN_GAIN`, `ROLL_NOISE_FACTOR`), else the next smaller step is tried; at most
   `maxRounds` (40) improving moves. The candidates share the incumbent's seeds, which usually makes the noise of a
   difference far smaller than the independent SE, but an ER change can shift burst timings and desynchronize the
   random streams — ½ SE keeps such a search from walking on noise, and 0.1% is below what one roll of a useful stat
   moves DPS (≈ 0.3–1%).
No distribution is simulated twice (cache by `rollKey`); `history` lists every evaluation in order. Cancel throws an
`AbortError`. Progress phases: "Simulating the current rolls", "Placing the freed ER rolls" / "Adding the ER rolls the
rotation needs", "Moving 4 rolls" … "Moving 1 roll", "Done".

**Simulation** (`runRollOptimization(args: RollRunArgs | WorkshopRollRunArgs)`): each distribution becomes the team's
config through `buildTeamConfig` over the script version with the member's statement replaced (Workshop content and
builds as for any run; a member `unsupported` stops it up front), run with **one seed for every distribution**
(`newSeedBase` → `roundSeed`, common random numbers), 300 iterations each by default (`ROLL_ITERATIONS`), optimizer
priority, 4 in flight; the goal (team or the member's DPS) is read like the simulation stage (`readSimMetrics`).
Progress is also reported per finished run (`batch`). Result: the search result plus `bestLine`, `bestRotation` (for
"Apply to the script") and `seed`.

**Workshop stats** (the Workshop source): a Workshop character's setup writes its artifact stats into every team config
it is in (`CustomCharacterSetup.stats`: 'typical' = two `add stats` lines, 'custom' = `customStats` as one line, 'none';
`@osim/workshop` `setupStats(item)` = what they add up to). When the team's script has no stats statement for the member
(and no `char` line for it) and the saved item adds stats (Typical, or Custom with values), those stats are what the
roll optimizer moves. Contract (added, the script path unchanged): `WorkshopRollRunArgs` = `RollRunArgs` without `line`
plus `source: { kind: 'workshop', item }` (`WorkshopStatsSource`; `RollRunArgs.source?: { kind: 'script' }` =
`ScriptStatsSource`, `isWorkshopRollRun`); the space is `rollSpace` of `setupStats(item)`. Each distribution is simulated with
`buildTeamConfig` over the version **as it is** and a Workshop list in which that item is `withWorkshopStats(item,
stats)` — `simulation.setup.stats: 'custom'`, `customStats` = the distribution's stats as the custom line writes them
(`customStatValues`: 4 / 1 decimals, zeros left out) — nothing else of the item or the list changes (Typical: its two
lines become one line with the same totals). Refused up front: a member that is not `custom:<item.id>`, an item missing
from `workshop`, a member the script builds (`char` line: the Workshop stats are not used) and an item without stats.
Result: `bestStats` (what "Apply to the Workshop item" saves as `customStats`), `bestLine` = `customStatsLine(<gcsim
key>, bestStats)` (the line the config gets), `bestRotation` = the version's rotation unchanged. A script that writes a
statement for such a member is the script source as before; the Workshop stats then add up with it in the config
(the Optimize screen says so: only the statement's rolls move, main stats are guessed from the statement alone).
ER floor of the Workshop source: the energy run's ER needed and ER in the run as above, counted from the item's
**current** ER rolls — only while the energy calculation is up to date for the team (the item's version is in its
fingerprint, `energyStaleness`); out of date → no floor from it (the reason is shown, ER keeps its whole rolls or moves
freely). Apply (Optimize screen): the item is read again; nothing is saved when its stats (`setupStats`) are no longer
the run's starting stats ("changed since the run") or already the best ("already applied"); otherwise a new item
version through the Workshop's save path (`saveWorkshopItem`, history recorded) with `stats: 'custom'` and the best
stats — Typical becomes Custom. The stats then reach **every team with the character** whose script has no statement of
its own (and add up in those that have one); the runs of every team with the character (the item's version is in their
fingerprint) and the team's energy calculation go out of date.

**Limits**: average rolls, not real tiers (a distribution is a theoretical build of the same quality); main stats,
sets and every stat outside `movable` stay as written; the ER floor comes from the energy run of the line as written —
rerun it after applying a result if ER buffs depend on the moved stats.
