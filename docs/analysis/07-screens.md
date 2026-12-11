# 07 · Screens

Design language **H ("Jade")**: charcoal gray background, jade green accent, Manrope typeface, rounded-corner cards, a narrow icon navigation rail on the left. The UI is English-only for now. All screenshots are under [../design/](../design/README.md); the numbers on the screens are sample data.

## 1. Navigation

Left rail: **Teams · Characters · Artifacts · Weapons · Workshop · Settings**. Sub-tabs inside a team: **Overview · Script · Optimize · Results**.

## 2. Screen inventory

| # | Screen | Image | Purpose | Main components | Data source | Phase |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Teams | `EN-Teams.png` | List of teams | Team cards (member tiles, DPS, status, share bar, tags), comparison selection, recent runs table | `teams`, `runs` | 1 |
| 2 | Team › Overview | `EN-Team.png` | Team summary | Member cards, simulation summary, share bar, rotation timeline | `teams`, inventory, latest `run` | 1 |
| 3 | Team › Script | `EN-Script.png` | gcsl script | Locked setup region, rotation editor, autocomplete, issues panel, action/snippet/experiment panel | `scripts`, `config-gen`, `validateConfig` | 3 |
| 4 | Team › Optimize | `EN-Optimize.png` | Build optimization | Criterion selection, settings, progress, results table with set column, selected build breakdown | `optimize_jobs` | 4 |
| 5 | Team › Results | `EN-Results.png` | Full simulation report | Summary cards, DPS distribution, element and reaction shares, character table, damage over time, field time, event log | `run_results`, `run_samples` | 3 |
| 6 | Characters | `EN-Characters.png` | Character list | Filter bar, character cards, best team DPS, Workshop badge | inventory, `runs` | 2 |
| 7 | Character | `EN-Character.png` | Character detail | Header card, stats, role in teams, recommendation box, equipment tiles (roll dots) | inventory, `runs`, `optimize_jobs` | 2 |
| 8 | Artifacts | `EN-Artifacts.png` | Artifact inventory | Filter panel, artifact tiles, bulk selection bar | inventory | 2 |
| 9 | Edit artifact | `EN-Artifact-Edit.png` | Add / edit | Set, slot, rarity, level, main stat, 4 substats (roll calculation), equip, lock, duplicate warning, preview | inventory | 2 |
| 10 | Weapons | `EN-Weapons.png` | Weapon inventory | Filters, weapon cards | inventory | 2 |
| 11 | Workshop › Character | `EN-Workshop-Character.png` | Custom character | Basics, multiplier table, passives, engine support, simulation values | `workshop` | 5 |
| 12 | Workshop › Buff | `EN-Workshop-Buff.png` | Buff and team buff | Scope, applies to, effects, when, impact, engine counterpart | `workshop` | 5 |
| 13 | Workshop › Enemy | `EN-Workshop-Enemy.png` | Custom enemy | Basics, resistances, position map, lines sent to the engine | `workshop` | 5 (in v1) |
| 14 | Workshop › Target formula | `EN-Workshop-Target.png` | Optimizer target | Hit terms, assumptions, formula preview, live value | `workshop`, formula engine | 4 |
| 15 | Settings | `EN-Settings.png` | Settings and data | Database slots, import/export, engine (WASM / local server), optimizer, Workshop, UI, about and license | `settings` | 1–6 |
| 16 | Import | `EN-Import.png` | Import preview | 3 steps, count cards, change table, options, impact | GOOD file, inventory diff | 1 |

## 3. Behavior notes

**Staleness ("out of date")**
- A yellow warning on the team card, team summary, results and the character page; it states what changed.
- The "Simulate" / "Run again" button is always visible.

**Script editor**
- The setup region is read-only and dimmed; it can be collapsed to a single line ("6–17 Xingqiu, Bennett, Xiangling · 12 lines · expand").
- Lines in the experiment region come from Workshop selections; each line shows its source (e.g. "Enemy: Abyss 12-3 twins").
- Version history: the current version of the script is saved with every simulation; "History · 12 versions".

**Optimize**
- Clicking a row updates the selected build breakdown.
- If the target rank and the simulation rank differ, an explanatory note is shown ("The build ranked 1st by formula drops to 3rd in simulation: ER falls to 214% and the burst is delayed in 31 of 1000 iterations").

**Workshop**
- Kind groups in the left list; each item has a status ("draft", "active in 2 teams", "off").
- The engine support panel is in the same place for every kind; yellow dot = needs an engine extension.

**Accessibility**
- All charts have `role="img"` and a summary `aria-label`; color alone never carries information (shares are also written as percentages).
- Touch targets ≥ 40 px; text contrast ≥ 4.5:1.

## 4. Small topics in the design not yet analyzed

- Team creation flow (Teams → "New team" → character selection → ready-made script snippet).
- The comparison screen ("Compare side by side") was not drawn separately; it is thought of as a two-column version of the Results screen.
- Empty states (first launch with no inventory: "Import your account").
