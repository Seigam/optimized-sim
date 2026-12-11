# Design

The design language is **H ("Jade")**. The UI is English-only for now; Turkish will be added later. Every number on the screens is sample data.

## Folders

| Folder | Contents | How to open |
| --- | --- | --- |
| [`screens/`](screens/) | Full-length PNG of every screen (1440 px wide) | Viewable directly on GitHub |
| [`html/`](html/) | Static HTML versions of the screens, linked to each other | Open the file in a browser (fonts need an internet connection) |
| [`source/`](source/) | Design canvas source files (`.dc.html`) | Open with the Claude design canvas runtime; edits are made on the canvas |

The main design canvas (including the exploration rounds and the early Turkish drafts) lives in the project owner's Claude account and is **visible only to them** for now. If it needs to be shared, the owner shares the canvas; the images in this repository are an export of the latest English version on the canvas.

To regenerate the images: [`tools/design-export`](../../tools/design-export/README.md).

## Screens

| # | Screen | Image |
| --- | --- | --- |
| 1 | Teams | [EN-Teams.png](screens/EN-Teams.png) |
| 2 | Team › Overview | [EN-Team.png](screens/EN-Team.png) |
| 3 | Team › Script | [EN-Script.png](screens/EN-Script.png) |
| 4 | Team › Optimize | [EN-Optimize.png](screens/EN-Optimize.png) |
| 5 | Team › Results | [EN-Results.png](screens/EN-Results.png) |
| 6 | Characters | [EN-Characters.png](screens/EN-Characters.png) |
| 7 | Character | [EN-Character.png](screens/EN-Character.png) |
| 8 | Artifacts | [EN-Artifacts.png](screens/EN-Artifacts.png) |
| 9 | Edit artifact | [EN-Artifact-Edit.png](screens/EN-Artifact-Edit.png) |
| 10 | Weapons | [EN-Weapons.png](screens/EN-Weapons.png) |
| 11 | Workshop › Character | [EN-Workshop-Character.png](screens/EN-Workshop-Character.png) |
| 12 | Workshop › Buff | [EN-Workshop-Buff.png](screens/EN-Workshop-Buff.png) |
| 13 | Workshop › Enemy | [EN-Workshop-Enemy.png](screens/EN-Workshop-Enemy.png) |
| 14 | Workshop › Target formula | [EN-Workshop-Target.png](screens/EN-Workshop-Target.png) |
| 15 | Settings | [EN-Settings.png](screens/EN-Settings.png) |
| 16 | Import | [EN-Import.png](screens/EN-Import.png) |

What each screen is for, its components and the phase it belongs to: [../analysis/07-screens.md](../analysis/07-screens.md).

## Preview

![Team › Results](screens/EN-Results.png)

![Team › Optimize](screens/EN-Optimize.png)

## Design tokens (summary)

| Token | Value |
| --- | --- |
| Background / rail / card / raised | `#111317` / `#0C0E11` / `#181B21` / `#20242C` |
| Line | `#2C313B` |
| Text / secondary / muted | `#ECEEF2` / `#C4C9D2` / `#9AA1AE` |
| Accent (jade) / jade tint | `#3CCF9E` / `#17342B` |
| Warning / danger | `#F2B84B` / `#F2706A` |
| Rarity 5★ / 4★ / 3★ | `#E8B04B` / `#A982E0` / `#5FA8D3` |
| Elements | Pyro `#FF6B4A`, Hydro `#4C9BFF`, Electro `#A77BF3`, Cryo `#8FD6F0`, Anemo `#5ED8B4`, Geo `#F2C04D`, Dendro `#9BD14B` |
| Typeface | Manrope (UI), JetBrains Mono (code) |
| Corner radius | card 14, inner tile 10–12, chip 7–8, pill 20 |
