# design-export

Turns the design canvas source files (`docs/design/source/*.dc.html`) into static HTML and full-length PNGs. It measures the content height of every screen and reports missing data bindings (`{{hole}}`) and horizontal overflow.

## Requirements

- Node 20+
- Google Chrome installed on the machine (the script launches it with `channel: 'chrome'`)
- `playwright-core` (it will become a dev dependency once the workspace exists; for now):

```sh
npm i --no-save playwright-core
```

## Usage

```sh
node tools/design-export/render.cjs out/ docs/design/source/EN-*.dc.html
```

For every screen, `<name>.html` and `<name>.png` are written under `out/`, and a per-screen measurement report (`rootH`, column heights, `missing`, `over`) is printed to the console. Then copy:

- the PNGs → `docs/design/screens/`
- the HTML files → `docs/design/html/` (replace `.dc.html` with `.html` so the links between screens work)

Note: this script is not the canvas's real runtime; it only expands the subset the design files use (`sc-for`, `sc-if`, dotted `{{...}}` paths).
