# Beta content (GI 7.4 beta, v7.3.50)

The beta content lives in two places:

| What | Where | How to get it back |
| --- | --- | --- |
| Pingmo's kit (talents, constellations, passives, Cleansing, Enigma, attack data) | engine: `engine/internal/characters/pingmo/` | it is code: part of every engine build (`npm run build:wasm`) |
| Keqing's beta kit (switchable next to the live kit) | engine: `engine/internal/characters/keqing/beta.go` | code, as above |
| Pingmo (engine-bound Workshop character), Keqing fixes (beta kit on), Empyrean Sojourn, Pingmo's polearm | the browser database (Workshop) | the clean Workshop pack below (or the full pack) |
| Teams "Keqing · Pingmo (beta)" and "Keqing · Xilonen · Pingmo (beta)" with every script version | the browser database (teams, scripts) | the full pack below |

The three "Keqing +25%" test buffs (a comparison of three ways to model a friend's "25% extra" note, 2026-12-12) and their
four test teams were deleted from the database on 2026-12-14; the Keqing beta kit in the engine replaces that test.

## The full pack

`gi-7-4-beta-v7-3-50-2026-12-14.osim-pack.json` (personal data: kept locally, git-ignored like every `*.osim-pack.json`) — made on 2026-12-14 with Settings › Import & export › "Export a pack"
from database 1: all Workshop items of that moment (with their version history, **including the three deleted test
buffs**) and the two Pingmo teams (Durin team: 8 script versions, v8 is the one with the optimized Pingmo rolls; Xilonen
team: 4 versions). No inventory, runs or settings. Use it to get the two teams back; for the Workshop items alone prefer
the clean pack (importing the full pack brings the test buffs back).

To get it back: Settings › Import & export › "Import a pack" → choose this file → review → Import. The import only adds
records and never changes what is there: items that are already there show as "Same", an item whose id is taken by a
different item is added as a copy "<name> (imported)" (references in the imported items and teams point to the copy), a
team that differs is added as "<name> (from pack)". Into a database without teams everything comes back as it was
(fixes and stand-ins active); into a database that already has teams the Keqing fix (and any set / weapon stand-in) arrives switched
off — switch it on in its Workshop page. Importing it again changes nothing.

## The clean Workshop pack (to keep and share)

`gi-7-4-beta-v7-3-50-workshop-2026-12-14.osim-pack.json` (also local and git-ignored) holds only the beta content, without
version history, teams or the Keqing +25% test buffs: **Pingmo** (Workshop character bound to the engine's Pingmo),
**Keqing fixes** (switches on the engine's Keqing beta kit), **Empyrean Sojourn** (beta artifact set) and **Pingmo's
polearm** (beta weapon). Import it with Workshop › "Import…": in a database that has none of them you get the four items
(the Keqing fix switched off — turn it on in its Workshop page); in a database that already has them nothing changes.
The kits themselves are engine code (table above), so the pack only works with an engine of this repository (osim ≥ 0.6.0).

## Someone else's beta pack

A pack prepared by someone else (Workshop › "Export…" on their side) is imported with Workshop › "Import…" (only its
Workshop items) or Settings › Import & export › "Import a pack" (its teams too). Your own items, teams and fixes are never
changed: clashing items come in as "(imported)" copies, and character fixes / set and weapon stand-ins arrive switched off,
so your teams simulate exactly as before until you switch one on (its Workshop page: Status → Active, Save). When you
already have a fix for the same character, the review says which one applies once both are on (the most recently saved).

The teams use the inventory characters Keqing, Durin, Nicole and Xilonen (from the GO import); a database without them
shows a warning for each missing one.

`apps/web/src/data/pack.test.ts` checks that both pack files still parse and import into an empty database (skipped
where the files are not present).

Kit notes: [pingmo-7.3.50.md](pingmo-7.3.50.md), [pingmo-polearm-7.3.50.md](pingmo-polearm-7.3.50.md),
[keqing-7.3.50.md](keqing-7.3.50.md).
