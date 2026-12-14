#!/usr/bin/env node
// Checks that engine/ (the fork) simulates exactly like gcsim-main/ (upstream) when no custom
// content is used: same seeds, same mean DPS, same hash over every per-iteration summary.
//
//   node tools/wasm-build/parity/parity.mjs [config ...] [--iterations N]
//
// Default configs: fixtures/sample-config.txt and gcsim-main/scripts/wasmbench/configs/*.txt.
// Go binary: $GO, else ~/sdk/go1.27.5/bin/go(.exe) if it exists, else `go`.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..', '..')
const DEFAULT_GO = path.join(os.homedir(), 'sdk', 'go1.27.5', 'bin', process.platform === 'win32' ? 'go.exe' : 'go')
const goBin = process.env.GO || (fs.existsSync(DEFAULT_GO) ? DEFAULT_GO : 'go')

const args = process.argv.slice(2)
let iterations = 300
const configs = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--iterations') iterations = Number(args[++i])
  else configs.push(path.resolve(args[i]))
}
if (configs.length === 0) {
  configs.push(path.join(root, 'fixtures', 'sample-config.txt'))
  const bench = path.join(root, 'gcsim-main', 'scripts', 'wasmbench', 'configs')
  if (fs.existsSync(bench)) {
    for (const f of fs.readdirSync(bench).filter((f) => f.endsWith('.txt')).sort()) configs.push(path.join(bench, f))
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osim-parity-'))
const ext = process.platform === 'win32' ? '.exe' : ''
const bins = { upstream: path.join(tmp, `upstream${ext}`), engine: path.join(tmp, `engine${ext}`) }
execFileSync(goBin, ['build', '-modfile=go.upstream.mod', '-o', bins.upstream, '.'], { cwd: here, stdio: 'inherit' })
execFileSync(goBin, ['build', '-o', bins.engine, '.'], { cwd: here, stdio: 'inherit' })

let failed = 0
for (const cfg of configs) {
  const run = (bin) => execFileSync(bin, [cfg, String(iterations)], { encoding: 'utf8' }).trim()
  const u = run(bins.upstream)
  const e = run(bins.engine)
  const same = u === e
  if (!same) failed++
  console.log(`${same ? 'same' : 'DIFF'}  ${path.relative(root, cfg)}\n      upstream ${u}\n      engine   ${e}`)
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(failed === 0 ? 'parity ok' : `parity FAILED for ${failed} config(s)`)
process.exit(failed === 0 ? 0 : 1)
