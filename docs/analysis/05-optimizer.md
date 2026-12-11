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
- Constraints: stat lower bounds (ER ≥ 200%, Crit Rate ≥ 60% …).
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
