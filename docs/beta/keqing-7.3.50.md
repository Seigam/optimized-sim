# Keqing — GI 7.4 beta changes (v7.3.50, gachabase D49994921)

Source: https://gi.gachabase.net/characters/10000042/keqing/beta?lang=en (read 2026-12-13) and the user's screenshots
(live text left, beta text right). Beta data: may change.

Keqing becomes an **Enlightened** character (the 7.x Liyue mechanic; see `docs/beta/pingmo-7.3.50.md` and
`engine/internal/template/enlightenment`). The page gives the upgraded texts as "buffed" descriptions: they apply once
her Enlightenment is unlocked (assumed done in the simulation, like Pingmo's quest). Her aspect is not stated on her
page; from the user (2026-12-13):

| Aspect | Characters |
| --- | --- |
| Radiant Yang | Chongyun, Xiao, Ganyu, Yanfei, **Keqing**, Hu Tao |
| Profound Yin | Yelan, Shenhe, Xianyun, Qingping (new, not in the engine) |
| Both | Zhongli, Pingmo |

Accord needs at least one Yang and one Yin in the party (a "both" character counts as each). Grand Accord: a Yang and a
Yin character use a skill or burst within **30 s** of each other (lasts 30 s, once every 18 s).

## Multipliers: unchanged
Normal Attack, Stellar Restoration and Starward Sword tables are identical to the live game at every level
(e.g. L10: N1 81.09%, N2 81.09%, N3 107.61%, N4 62.22%+68%, N5 132.43%, CA 151.81%+170%; skill 90.72% / 302.4% /
151.2%×2, CD 7.5 s; burst 158.4% / 43.2%×8 / 339.84%, CD 12 s, 40 energy). New Normal Attack parameter: a second
"Charged Attack Stamina Cost" of **20** (the Seal of Accord charged attack). Not modelled: the engine simulates
stamina (240 max, regen 25/s after 1.5 s without use, dash 18) but Keqing's Charged Attack stays at the live 25.

## Changes

**Normal Attack — Seal of Accord** (an *Accord* effect): Charged Attack: if an opponent affected by **Stormscar** is
nearby, Keqing dispels the Stormscar on her target and unleashes 1 **Sublime Starslash** against that opponent, dealing
Electro DMG. ("Stormscar" appears only here; everywhere else the mark is called **Thunderbrand** — most likely the same
mark under an inconsistent beta translation, like "Grand Accord"/"Greater Accord" and "Contract"/"Accord".)

**A4 Aristocratic Dignity**: when casting Starward Sword, CRIT Rate +15%, **Elemental Mastery +80** (new), Energy Recharge
+15% for 8 s. Params 0.15, 0.15, 8, 80.

**New passive — Enlightenment: Jademorn**
- *Accord*: the Lightning Stiletto from Stellar Restoration also applies **Thunderbrand** for 10 s to opponents it hits.
  When the final strike of Starward Sword hits an opponent affected by Thunderbrand, she unleashes a **Sublime
  Starslash** against them: Electro DMG equal to **280% of her ATK**, considered **Elemental Skill DMG**. If the
  opponent is not affected by Thunderbrand, the final strike applies Thunderbrand to them instead.
- *Greater Accord* (= Grand Accord in the tooltip): Keqing's Normal and Charged Attacks deal **115%** of their original
  DMG; her Elemental Skill and Elemental Burst deal **125%** of their original DMG.

Tooltips (same as Pingmo's): *Accord* — Enlightened party members gain Accord when the party has at least one Radiant
Yang and at least one Profound Yin character. *Grand Accord* — all party members gain it for 30 s when a Radiant Yang
and a Profound Yin character each use a skill or burst within X s; once every 18 s.

**C1 Thundering Might** (params 0.5, 0.15, 10): as live (50% ATK AoE Electro at the blink start and end) **plus**: after
Keqing applies Thunderbrand to an opponent, she gains 15% Electro DMG Bonus for 10 s.

**C2 Keen Extraction** (params 0.5, 5 — the text now says 100%): when her Normal/Charged Attacks hit an opponent affected
by Electro, **100%** chance to generate an Elemental Particle, once every 5 s. **Plus**: when the **first** strike of
Starward Sword hits an opponent affected by Thunderbrand, Keqing uses 1 Sublime Starslash on it; if not affected, she
applies Thunderbrand to it instead. (No "Accord:" label on this part.)

**C3**: Starward Sword +3. **C5**: Stellar Restoration +3. (unchanged)

**C4 Attunement** (params 10, 0.25, 10, 0.2, 0.2): ATK +25% for 10 s after an Electro-related reaction (live) **plus**:
after an off-field character's attacks hit an opponent affected by Thunderbrand, Keqing's Normal and Charged Attack DMG
+20% for 10 s. *Accord*: all Enlightened party members' Elemental Skill and Elemental Burst DMG +20%.

**C6 Tenacious Star** (params 0.06, 8, 0.06): each of Normal Attack / Charged Attack / Skill / Burst gives 6% Electro DMG
Bonus **and 6% CRIT DMG** for 8 s (independent entities).
