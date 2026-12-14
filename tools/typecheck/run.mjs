// Runs tsc over our code. GO sources (genshin-optimizer-master/) are compiled by
// GO under its own settings; their type errors under ours are reported as a count
// only and never fail the check. Errors in apps/ and packages/ fail it.
import { spawnSync } from 'node:child_process'

const res = spawnSync('npx', ['tsc', '-p', 'tsconfig.json', '--pretty', 'false'], { encoding: 'utf8', shell: true })
const lines = (res.stdout + res.stderr).split(/\r?\n/)
const own = []
let vendor = 0
let current = null
for (const line of lines) {
  const m = /^(.+?)\(\d+,\d+\): error TS\d+/.exec(line)
  if (m) {
    current = m[1].replace(/\\/g, '/').startsWith('genshin-optimizer-master/') ? 'vendor' : 'own'
    if (current === 'vendor') vendor++
    else own.push(line)
  } else if (current === 'own' && line.startsWith(' ')) {
    own.push(line)
  }
}
if (vendor) console.log(`(ignored ${vendor} type errors inside genshin-optimizer-master/)`)
if (own.length) {
  console.log(own.join('\n'))
  process.exit(1)
}
console.log('typecheck ok')
