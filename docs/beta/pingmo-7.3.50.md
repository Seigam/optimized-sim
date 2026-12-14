# Pingmo — beta kit data (GI v7.3.50 beta, gachabase D49994921)

Source: https://gi.gachabase.net/characters/10000142/pingmo/beta?lang=en (read 2026-12-13). Beta data: may change.

- Id 10000142, 5★, **Hydro**, **Polearm**, association **Liyue** (assoc id 2). Birthday 1/1 (placeholder).
- Lv 90/90: Base HP 12368, Base ATK 359, Base DEF 811, ascension stat **CRIT DMG 38.4%**.
- Base values (Lv1): HP 962.8532 (curve id 21 = GROW_CURVE_HP_S5), ATK 27.93 (curve 31 = GROW_CURVE_ATTACK_S5),
  DEF 63.12065 (curve 21). Curve value at 90 = 8.739 (both).
- Ascension additions (asc 1…6): HP 825.5596, 1412.1414, 2194.2505, 2780.8323, 3367.414, 3953.9958;
  DEF 54.1215, 92.57625, 143.84924, 182.304, 220.75874, 259.2135;
  ATK 23.9457, 40.95975, 63.64515, 80.6592, 97.67325, 114.6873;
  CRIT DMG 0, 0.096, 0.192, 0.192, 0.288, 0.384.

## Talent tables (levels 1–15, fractions)

### Normal Attack — Cleansing Whispers (5 hits, N3 = 3 hits)
Columns: N1, N2, N3 (each of 3), N4, N5, Charged, Charged stamina, Plunge, Low plunge, High plunge
```
L1  0.426405 0.429372 0.170882 0.596625 0.737699 1.03888 25 0.639324 1.278377 1.596762
L2  0.461113 0.464321 0.184791 0.645188 0.797745 1.12344 25 0.691362 1.382431 1.726731
L3  0.49582  0.49927  0.1987   0.69375  0.85779  1.208   25 0.7434   1.486485 1.8567
L4  0.545402 0.549197 0.21857  0.763125 0.943569 1.3288  25 0.81774  1.635134 2.04237
L5  0.580109 0.584146 0.232479 0.811687 1.003614 1.41336 25 0.869778 1.739187 2.172339
L6  0.619775 0.624088 0.248375 0.867188 1.072237 1.51    25 0.92925  1.858106 2.320875
L7  0.674315 0.679007 0.270232 0.9435   1.166594 1.64288 25 1.011024 2.02162  2.525112
L8  0.728855 0.733927 0.292089 1.019813 1.260951 1.77576 25 1.092798 2.185133 2.729349
L9  0.783396 0.788847 0.313946 1.096125 1.355308 1.90864 25 1.174572 2.348646 2.933586
L10 0.842894 0.848759 0.33779  1.179375 1.458243 2.0536  25 1.26378  2.527025 3.15639
L11 0.902392 0.908671 0.361634 1.262625 1.561178 2.19856 25 1.352988 2.705403 3.379194
L12 0.961891 0.968584 0.385478 1.345875 1.664113 2.34352 25 1.442196 2.883781 3.601998
L13 1.021389 1.028496 0.409322 1.429125 1.767047 2.48848 25 1.531404 3.062159 3.824802
L14 1.080888 1.088409 0.433166 1.512375 1.869982 2.63344 25 1.620612 3.240537 4.047606
L15 1.140386 1.148321 0.45701  1.595625 1.972917 2.7784  25 1.70982  3.418915 4.27041
```

### Elemental Skill — Sanctifying Strains
Columns: Skill DMG, realm duration (s), Cleansing on-field NA/CA/plunge DMG increase (×ATK), Cleansing off-field
skill/burst DMG increase (×ATK), CD (s), Enigma ("Transfixing Truth") creation interval (s), ATK cap used by Cleansing
```
L1  0.984  20 0.7296  0.324  15 3.2 2500
L2  1.0578 20 0.78432 0.3483 15 3.2 2500
L3  1.1316 20 0.83904 0.3726 15 3.2 2500
L4  1.23   20 0.912   0.405  15 3.2 2500
L5  1.3038 20 0.96672 0.4293 15 3.2 2500
L6  1.3776 20 1.02144 0.4536 15 3.2 2500
L7  1.476  20 1.0944  0.486  15 3.2 2500
L8  1.5744 20 1.16736 0.5184 15 3.2 2500
L9  1.6728 20 1.24032 0.5508 15 3.2 2500
L10 1.7712 20 1.31328 0.5832 15 3.2 2500
L11 1.8696 20 1.38624 0.6156 15 3.2 2500
L12 1.968  20 1.4592  0.648  15 3.2 2500
L13 2.091  20 1.5504  0.6885 15 3.2 2500
L14 2.214  20 1.6416  0.729  15 3.2 2500
L15 2.337  20 1.7328  0.7695 15 3.2 2500
```

### Elemental Burst — Threefold Heart-Strings
Columns: Burst DMG, Type 1 On-Field Vista DMG, Type 2 Off-Field Vista DMG, Type 3 Pingmo Vista DMG, CD (s), energy,
Arbored Zithersong interval (s)
```
L1  2.12  1.26   1.26   1.54   18 55 3.4
L2  2.279 1.3545 1.3545 1.6555 18 55 3.4
L3  2.438 1.449  1.449  1.771  18 55 3.4
L4  2.65  1.575  1.575  1.925  18 55 3.4
L5  2.809 1.6695 1.6695 2.0405 18 55 3.4
L6  2.968 1.764  1.764  2.156  18 55 3.4
L7  3.18  1.89   1.89   2.31   18 55 3.4
L8  3.392 2.016  2.016  2.464  18 55 3.4
L9  3.604 2.142  2.142  2.618  18 55 3.4
L10 3.816 2.268  2.268  2.772  18 55 3.4
L11 4.028 2.394  2.394  2.926  18 55 3.4
L12 4.24  2.52   2.52   3.08   18 55 3.4
L13 4.505 2.6775 2.6775 3.2725 18 55 3.4
L14 4.77  2.835  2.835  3.465  18 55 3.4
L15 5.035 2.9925 2.9925 3.6575 18 55 3.4
```

## Attack data (table from the user, 2026-12-14)

Element gauge, ICD, hitboxes and particles per hit, as the user's table gives them. The burst's talent table names
its first row "Skill DMG", so the second "Skill DMG" row (DMG type Elemental_Burst) is the **burst's hit**. The
"CD" column belongs to the particles (particle cooldown), not to the ability: the skill's cooldown is 15 s on the
beta page (still v7.3.50 on 2026-12-14).

| Name | DMG type | Element | GU | ICD group | ICD | AoE | Particles | Particle CD |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1-Hit | NormalAttack_01 | Physical | 0 | default | | Box X=3 Y=3 Z=4 | | |
| 2-Hit | NormalAttack_02 | Physical | 0 | default | | Box X=2 Y=3 Z=4 | | |
| 3-Hit (two rows) | NormalAttack_03 | Physical | 0 | default | | Cylinder R=2.5 H=2 / R=2.5 H=3 | | |
| 4-Hit | NormalAttack_04 | Physical | 0 | default | | Box X=2 Y=4 Z=4 | | |
| 5-Hit | NormalAttack_05 | Physical | 0 | default | | Cylinder R=3 H=2.6 | | |
| Charged Attack (two rows) | ExtraAttack | Physical | 0 | Avatar_Pole_ExtraAttack | | — / Ball R=0.8 | | |
| Plunge | FallingAttack | Physical | 0 | default | | Ball R=1 | | |
| Low Plunge | FallingAttack | Physical | 0 | default | | Cylinder R=3 H=2 | | |
| High Plunge | FallingAttack | Physical | 0 | default | | Cylinder R=5 H=2 | | |
| Skill DMG | Elemental_Art | Hydro | 1 | default | No ICD | Cylinder R=8.5 H=3.5 132° | 5 | 12 s |
| Skill DMG (= burst hit) | Elemental_Burst | Hydro | 1 | default | No ICD | Cylinder R=6.7 H=6 | 5 | 12 s |
| Type 1 On-Field Vista | Elemental_Burst | Hydro | 1 | Pingmo_GadgetAttack | 1.5 s (1 app) | Cylinder R=4.5 H=6 | | |
| Type 2 Off-Field Vista | Elemental_Burst | Hydro | 1 | Pingmo_GadgetAttack | 1.5 s (1 app) | Cylinder R=4.5 H=6 | | |
| Type 3 Pingmo Vista | Elemental_Burst | Hydro | 1 | Pingmo_GadgetAttack | 1.5 s (1 app) | Cylinder R=4.5 H=6 | | |
| Enigma Manifest (no DMG) | — | Hydro | 1 | Pingmo_GadgetAttack | 1.5 s (1 app) | Cylinder R=4.5 H=6 | | |

In the engine: Normal Attack boxes {width X, length Z}, the 3rd hit stays three strikes (the talent reads 33.8%×3),
the Charged Attack one hit; the four Pingmo_GadgetAttack rows share one ICD tag and group (the first hit of a 1.5 s
window applies Hydro, the rest of the window does not); the skill's and the burst's particle cooldowns are separate
(one per row; each cast generates 5).

## Kit text (paraphrased from the beta page)

**Skill.** AoE Hydro DMG; creates a *Sub-Space Creation* realm (20 s) that follows the active character. During it,
Pingmo creates *Enigmas* near opponents at intervals (3.2 s). Enigmas manifest as sceneries:
- *Lake Lotus*: when the active character hits an opponent with a Normal, Charged or Plunging Attack; once every 3 s.
- *Mountain Pavilion*: when a party member hits an opponent with their Elemental Skill or Burst; once every 4 s.
- When an Enigma manifests: applies Hydro to nearby opponents and grants Pingmo 1 *Cleansing* stack.

**Cleansing** (tooltip): when an active character with Cleansing stacks hits an opponent with NA/CA/plunge, or an
off-field character hits with their skill/burst, they consume 1 stack and their DMG is increased based on Pingmo's
current ATK (skill table: on-field NA/CA/plunge ×ATK, off-field skill/burst ×ATK, ATK counted up to 2500). Lasts 20 s,
max 5 stacks. One DMG instance hitting several opponents consumes one stack per opponent hit. Counted independently for
each party member with stacks.

**Burst.** AoE Hydro DMG, grants Pingmo 3 Cleansing stacks; creates a *Sub-Space Epiphany* realm (or upgrades an existing
Creation realm and refreshes its duration). Epiphany has all Creation traits plus: 1 additional Enigma near opponents that
manifests as *Arbored Zithersong* (interval 3.4 s, created at intervals after the burst); when Enigmas manifest they deal
AoE Hydro DMG instead (Type 1 on-field vista = Lake Lotus, Type 2 off-field vista = Mountain Pavilion, Type 3 Pingmo vista
= Arbored Zithersong) and grant Pingmo 1 Cleansing stack.

**A1 Cloudborne Grandeur.** For each party member from Liyue apart from Pingmo, all Enigmas' creation interval −0.4 s and
manifestation trigger CD −0.4 s. Max 2 stacks.

**A4 The Grand View Shines Upon All** (params 0.016, 10, 0.4). When an Enigma manifests, if all 3 manifestation types
have been triggered within the last 6 s (including this one), Pingmo gains *Preserved Panorama* for 10 s: all nearby
party members gain 1.6% All Elemental DMG Bonus per 100 ATK of Pingmo, max 40%. Using the burst counts as having
manifested all 3 sceneries (grants Preserved Panorama for 10 s).

**Utility passive.** Furnishing refund (no combat effect).

**Enlightenment: Baneward.** After the quest, Pingmo counts as both *Radiant Yang* and *Profound Yin*.
- *Accord* (tooltip): Enlightened characters in the party gain Accord when the party has at least one Radiant Yang and at
  least one Profound Yin character. Pingmo's Accord: when Pingmo gains Cleansing, other Enlightened party members gain the
  same number of Cleansing stacks.
- *Grand Accord* (tooltip): all party members gain Grand Accord for 30 s when a Radiant Yang character and a Profound Yin
  character each use an Elemental Skill or Burst within X s of each other (X not given); once every 18 s. Pingmo's Grand
  Accord: Pingmo and all Enlightened party members gain 30% ATK.

**C1** (3000, 0.1, 0.2): Cleansing ATK cap 3000. Enigma manifestation: Pingmo ATK +10% for 6 s, max 3 stacks, each
scenery type gives at most 1 stack. With A4, Preserved Panorama also gives Pingmo +20% ATK.
**C2** (1.5): Cleansing DMG increase ×1.5. Accord: Pingmo's Cleansing stacks go to all other party members (not only
Enlightened ones).
**C3**: Skill +3. **C4** (0.3, 6): Enigma manifestation decreases nearby opponents' DEF by 30% for 6 s.
**C5**: Burst +3.
**C6** (1, 3, 3.6, 8): within 3 s after a party member gains Cleansing, their CRIT DMG +100%. Within 8 s after the burst,
Pingmo gets Hydro infusion and her Normal Attacks deal additional DMG equal to 360% of her ATK; ends after her Normal
Attacks hit 7 times.
