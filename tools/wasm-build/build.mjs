#!/usr/bin/env node
// Builds the optimized-sim engine (engine/cmd/wasm) to WebAssembly for the web app.
//
//   npm run build:wasm
//
// Output (apps/web/public/engine/):
//   main.wasm     the gcsim fork with the optimized-sim extension
//   wasm_exec.js  Go's JS glue, copied from the same Go toolchain that built main.wasm
//   version.json  { hash, go, osim, builtAt }
//   talents.json  { version: 1, engine: <hash>, characters } — talent tables for character
//                 corrections and beta kits (engine/OSIM.md §5.5), from tools/engine-tables/generate.mjs
//
// Before building it checks that the engine patches are current (engine/OSIM-CHANGES.md): every
// constellation check goes through ConsOn (tools/engine-patches/cons-on.mjs --check) and the
// generated zz_osim_tables.go files match the sources (tools/engine-tables/generate.mjs --check).
//
// Go binary: $GO, else ~/sdk/go1.27.5/bin/go(.exe) if it exists, else `go` on PATH.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { generate } from '../engine-tables/generate.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const engineDir = path.join(root, 'engine')
const outDir = path.join(root, 'apps', 'web', 'public', 'engine')
const DEFAULT_GO = path.join(os.homedir(), 'sdk', 'go1.27.5', 'bin', process.platform === 'win32' ? 'go.exe' : 'go')

function findGo() {
  if (process.env.GO) return process.env.GO
  if (fs.existsSync(DEFAULT_GO)) return DEFAULT_GO
  return 'go'
}

function goEnv(goBin, key) {
  return execFileSync(goBin, ['env', key], { cwd: engineDir, encoding: 'utf8' }).trim()
}

/** Reads `const Version = "x.y.z"` from engine/pkg/osim/version.go. */
function osimVersion() {
  const file = path.join(engineDir, 'pkg', 'osim', 'version.go')
  if (!fs.existsSync(file)) return null
  const m = /const\s+Version\s*=\s*"([^"]+)"/.exec(fs.readFileSync(file, 'utf8'))
  return m ? m[1] : null
}

function findWasmExec(goroot) {
  const candidates = [
    path.join(goroot, 'lib', 'wasm', 'wasm_exec.js'),
    path.join(goroot, 'misc', 'wasm', 'wasm_exec.js'),
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error(`wasm_exec.js not found in ${candidates.join(' or ')}`)
  return found
}

function main() {
  const goBin = findGo()
  const goVersion = goEnv(goBin, 'GOVERSION')
  const goroot = goEnv(goBin, 'GOROOT')
  console.log(`[build:wasm] using ${goBin} (${goVersion})`)

  // engine patches must be current (re-run the tools after an upstream sync)
  try {
    execFileSync(process.execPath, [path.join(root, 'tools', 'engine-patches', 'cons-on.mjs'), '--check'], { stdio: 'pipe' })
  } catch (err) {
    process.stdout.write(err.stdout ?? '')
    throw new Error('constellation checks not rewritten: run node tools/engine-patches/cons-on.mjs')
  }
  const tables = generate({ root })
  if (tables.stale.length > 0 || tables.extra.length > 0) {
    throw new Error(
      `${tables.stale.length + tables.extra.length} generated talent table file(s) are stale: run node tools/engine-tables/generate.mjs`,
    )
  }

  fs.mkdirSync(outDir, { recursive: true })
  const wasmOut = path.join(outDir, 'main.wasm')
  const tmpOut = `${wasmOut}.tmp`

  const started = Date.now()
  // -trimpath: no local paths in the binary; -buildvcs=false: no git commit / "modified" stamp, so the same
  // engine/ source gives the same main.wasm (and hash) whatever the repository state.
  execFileSync(goBin, ['build', '-trimpath', '-buildvcs=false', '-o', tmpOut, '.'], {
    cwd: path.join(engineDir, 'cmd', 'wasm'),
    env: { ...process.env, GOOS: 'js', GOARCH: 'wasm' },
    stdio: 'inherit',
  })
  fs.renameSync(tmpOut, wasmOut)

  fs.copyFileSync(findWasmExec(goroot), path.join(outDir, 'wasm_exec.js'))

  const bytes = fs.readFileSync(wasmOut)
  const version = {
    hash: createHash('sha256').update(bytes).digest('hex').slice(0, 12),
    go: goVersion,
    osim: osimVersion(),
    builtAt: new Date().toISOString(),
  }
  fs.writeFileSync(path.join(outDir, 'version.json'), `${JSON.stringify(version, null, 2)}\n`)

  const talents = { version: 1, engine: version.hash, characters: tables.manifest.characters }
  const talentsText = `${JSON.stringify(talents)}\n`
  fs.writeFileSync(path.join(outDir, 'talents.json'), talentsText)

  const mb = (bytes.length / 1024 / 1024).toFixed(1)
  console.log(
    `[build:wasm] main.wasm ${mb} MB, hash ${version.hash}, osim ${version.osim ?? '(none)'} in ${((Date.now() - started) / 1000).toFixed(1)}s`,
  )
  console.log(
    `[build:wasm] talents.json ${(talentsText.length / 1024).toFixed(0)} KB: ${tables.stats.tables} tables, ${tables.stats.keys} characters, ${tables.stats.betaKits} beta kit(s)`,
  )
}

try {
  main()
} catch (err) {
  console.error(`[build:wasm] failed: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
}
