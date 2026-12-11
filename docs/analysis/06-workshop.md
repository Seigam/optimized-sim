# 06 · Workshop: custom content

Purpose: to try beta leaks and arbitrary ideas **in both the formula and the simulation** before they reach the game.

## 1. Common properties

Every Workshop item:
- `id`, `name`, `kind`, `version` (increments on every save), `createdAt`, `updatedAt`
- `source`: free text ("6.x beta notes") + `verified: boolean` (shown as an "unverified" label in the UI)
- `notes`: free note
- `usedBy`: which teams / targets use it (computed)
- **Versioning:** runs write the content version into the fingerprint; when the content changes, results that use it become "out of date".
- **Sharing:** if the "Hide beta content in shared links" setting is on, content with `verified: false` is not included in shared links.

## 2. Kinds and engine mapping

| Kind | Formula engine (by target) | Simulation (gcsim) | v1? |
| --- | --- | --- | --- |
| Custom enemy | Level and resistances go into the formula | **Built-in**: `target` lines | Yes |
| Permanent, unconditional buff | Fixed modifier in Pando | **Built-in**: `add stats` line | Yes |
| Target formula | Combination of Pando nodes | Not needed | Yes |
| Triggered buff (character) | Condition switch ("assume active") | **Extension**: `osim_buff` | Later phase |
| Team buff | Condition switch | **Extension** | Later phase |
| Enemy debuff (DEF/resistance reduction) | Enemy modifier in Pando | **Extension** (permanent resistance reduction can also be written to the `target` line) | Partial |
| Custom character | Pando page generated from data | **Extension**: generic character module | Later phase |
| Custom weapon / set | Data-driven page in Pando | Extension | Later |

In the UI this distinction is shown with the dot color: green = ready, yellow = needs the optimized-sim extension.

## 3. Custom enemy (`CustomEnemy`)

```ts
CustomEnemy {
  level: number                      // 100
  hp: number | 'infinite'            // infinite HP = gcsim damage mode off
  targets: { x: number; y: number; radius: number }[]   // position map
  resist: Record<Element | 'physical', number>          // 0.1 = 10%
  freezeResist: number
  particles?: { threshold: number; element?: Element }
  endWhenDead: boolean
}
```

Translation to gcsim: one line per target; the base resistance is written with `resist=`, and elements that differ are written additionally (gcsim **adds** element resistance on top of the base: Electro 20% → `resist=0.1 electro=0.1`).

## 4. Buff (`CustomBuff`)

```ts
CustomBuff {
  scope: 'character' | 'team' | 'enemy'
  appliesTo: 'all' | { element: Element } | 'active' | { character: CharacterKey }
  effects: { stat: StatKey | 'dmg_bonus' | 'def_shred' | 'res_shred'; value: number; window?: { fromS: number; toS: number } }[]
  timing:
    | { kind: 'permanent' }
    | { kind: 'triggered'; trigger: Trigger; durationS: number; cooldownS: number; maxStacks: number; refresh: 'reset' | 'extend' | 'ignore' }
}
Trigger = { event: 'burst' | 'skill' | 'normal' | 'charged' | 'plunge' | 'reaction' | 'swap' | 'damage'; by: 'any' | { element } | { character } ; reaction?: ReactionKey }
```

- `permanent` + `character`/`team` → `add stats` lines (built-in, v1).
- `triggered` or `enemy` → engine extension.
- In the formula engine a triggered buff appears as an "assumed-active condition" (it can be toggled in the target formula).

Example in the design: the **"Beta · Electro resonance ×2"** team buff; Electro members only; ATK +25%, Electro DMG +15%, ER +10% for the first 4 s; when an Electro character uses their burst, 12 s, 20 s cooldown, at most 1 stack.

## 5. Target formula (`TargetFormula`)

```ts
TargetFormula {
  character: CharacterKey
  terms: { enabled: boolean; source: CharacterKey; hit: HitKey; multiplier: number; mode: 'avg' | 'crit' | 'noncrit' }[]
  assumptions: { buffIds: string[]; conditionals: Record<string, number | boolean>; enemyId?: string; targetCount: number }
}
```

- Value = Σ (hit damage × multiplier), in the selected mode.
- `HitKey` is a named damage node in GO's `gi/formula` character pages (e.g. Raiden burst first hit, the N3C sequence). The Workshop screen reads this list from the character.
- In the Optimizer it is selected as the target of "by target" mode and of the hybrid prefilter.

## 6. Custom character (`CustomCharacter`)

```ts
CustomCharacter {
  base: { element; weapon: WeaponType; rarity: 4 | 5; template?: CharacterKey }
  stats: { hp; atk; def; ascensionStat: { key: StatKey; value: number } }      // Lv 90
  talents: { normal: Hit[]; charged: Hit[]; plunge: Hit[]; skill: Hit[]; burst: Hit[] }
  Hit = { name; scaling: { stat: 'atk' | 'hp' | 'def' | 'em'; values: number[] /* Lv1–15 */ }[]; element; icd: IcdTag; duration?; cooldown? }
  passives: { key: 'A1' | 'A4' | 'C1' … 'C6'; text; buffId?: string; multiplierPatch?: … }[]
  simulation: { frames: Record<Action, number>; particles: { skill: number; element }; burstCost: number }
}
```

- **Formula side:** a builder that generates a Pando character page from data (`workshop/formula-builder`). GO's character pages are hand-written TS; ours are generated from a table. Passives are linked as buffs.
- **Simulation side:** generic character module (Go). Action durations and particles are user input; missing ones are taken from the template character. The UI shows a clear "not as accurate as real characters" warning.
- **Open technical question:** gcsim character keys are a generated enum; reserving a key at runtime for custom characters requires a change in the engine core. The first work item of Phase 5 is this investigation.

## 7. Validation rules

- Reasonable ranges for numeric fields (e.g. resistance −1 … 1, multipliers 0 … 50).
- For a triggered buff: duration > 0, cooldown ≥ 0, stacks ≥ 1.
- A custom character has at least one normal attack and one damaging talent.
- Every saved item is checked with **a sample run** on both the formula side and (if supported) the engine side; if there is an error the item stays with an "invalid" label and cannot be used in teams.
