#!/usr/bin/env node
// Smoke test of the built engine (apps/web/public/engine/main.wasm) in Node.
//
//   node tools/wasm-build/smoke.mjs [--iterations N] [--bench N]
//
// 1. loads wasm_exec.js + main.wasm and checks the exports
// 2. registerCustomContent with engine/pkg/osim/testdata/content.json (buffs, an enemy debuff
//    and a custom character in slot 1), plus the error paths
// 3. validateConfig, initializeWorker, initializeAggregator, simulate / simulateSeeded,
//    aggregate, flush on engine/pkg/osim/testdata/team.txt (custom character + osim_buff)
// 4. checks that simulateSeeded is reproducible
// 5. character corrections (talents.json, a talent table, a constellation switch, errors)
// 6. beta weapons (osimInfo fields, a beta sword = Dull Blade with the same base ATK, errors, strict mode)
// 7. beta kits (Keqing: talents.json / osimInfo, betaKit correction = +params=[beta=1], errors) and the
//    0.6.0 buff extras (energy, elemental_dmg_, move arrays)
// 8. energy run (osim 0.7.0): osimEnergySeeded on fixtures/sample-config.txt (shape, values,
//    includeFirstBurst, reproducible, simulateSeeded unchanged, errors)
// 9. times --bench iterations (default 1000) of fixtures/sample-config.txt with seeds 1..N
//    (the mean DPS can be compared with a native run of the same seeds)
//
// Exits 1 on the first failed check.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const engineOut = path.join(root, 'apps', 'web', 'public', 'engine')

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : def
}
const ITER = arg('iterations', 20)
const BENCH = arg('bench', 1000)

let failures = 0
function check(ok, msg, extra) {
  if (ok) {
    console.log(`  ok   ${msg}`)
  } else {
    failures++
    console.log(`  FAIL ${msg}${extra === undefined ? '' : `: ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`}`)
  }
  return ok
}
function isError(v) {
  if (typeof v !== 'string' || !v.startsWith('{')) return false
  try {
    return 'error' in JSON.parse(v)
  } catch {
    return false
  }
}

async function loadEngine() {
  vm.runInThisContext(fs.readFileSync(path.join(engineOut, 'wasm_exec.js'), 'utf8'), { filename: 'wasm_exec.js' })
  const go = new globalThis.Go()
  const bytes = fs.readFileSync(path.join(engineOut, 'main.wasm'))
  const t0 = performance.now()
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject)
  go.run(instance) // main() never returns; the exports are set before it blocks
  await new Promise((r) => setTimeout(r, 0))
  return { ms: performance.now() - t0, size: bytes.length }
}

/** Runs n iterations the way a worker + aggregator pair does; returns the parsed result. */
function runConfig(cfg, n, seeded) {
  const initErr = globalThis.initializeWorker(cfg)
  if (initErr) throw new Error(`initializeWorker: ${initErr}`)
  const aggInit = globalThis.initializeAggregator(cfg)
  if (isError(aggInit)) throw new Error(`initializeAggregator: ${aggInit}`)
  const t0 = performance.now()
  for (let i = 0; i < n; i++) {
    const buf = seeded ? globalThis.simulateSeeded(String(i + 1)) : globalThis.simulate()
    if (typeof buf === 'string') throw new Error(`simulate: ${buf}`)
    const aggErr = globalThis.aggregate(buf)
    if (aggErr) throw new Error(`aggregate: ${aggErr}`)
  }
  const ms = performance.now() - t0
  const out = globalThis.flush()
  if (typeof out === 'string') throw new Error(`flush: ${out}`)
  return { result: JSON.parse(out.result), ms }
}

async function main() {
  const version = JSON.parse(fs.readFileSync(path.join(engineOut, 'version.json'), 'utf8'))
  console.log(`engine ${version.hash} (go ${version.go}, osim ${version.osim})`)

  const { ms: loadMs, size } = await loadEngine()
  console.log(`loaded ${(size / 1024 / 1024).toFixed(1)} MB in ${loadMs.toFixed(0)} ms`)

  console.log('exports')
  for (const fn of ['validateConfig', 'sample', 'initializeWorker', 'simulate', 'initializeAggregator', 'aggregate', 'flush', 'registerCustomContent', 'osimInfo', 'simulateSeeded', 'osimEnergySeeded']) {
    check(typeof globalThis[fn] === 'function', fn)
  }
  const info = JSON.parse(globalThis.osimInfo())
  check(info.version === version.osim, `osimInfo version ${info.version}`)
  check(info.builtins.includes('osim_buff'), 'osim_buff built-in listed')

  console.log('registerCustomContent')
  const contentText = fs.readFileSync(path.join(root, 'engine', 'pkg', 'osim', 'testdata', 'content.json'), 'utf8')
  const teamCfg = fs.readFileSync(path.join(root, 'engine', 'pkg', 'osim', 'testdata', 'team.txt'), 'utf8')

  // strict mode: the custom character slot is an error until registered
  check(globalThis.registerCustomContent('') === '', 'empty content clears everything')
  globalThis.initializeWorker(teamCfg.replaceAll('osim_buff(', '# osim_buff('))
  const unreg = globalThis.simulate()
  check(isError(unreg) && unreg.includes('no custom character registered'), 'unregistered slot fails the run', unreg)

  const bad = globalThis.registerCustomContent(JSON.stringify({ buffs: [{ id: 'x', scope: 'team', appliesTo: 'all', effects: [{ stat: 'atk%', value: 1 }], timing: { kind: 'permanent' } }] }))
  check(isError(bad) && JSON.parse(bad).items?.[0]?.id === 'x', 'invalid content returns {error, items}', bad)
  check(isError(globalThis.registerCustomContent('{oops')), 'invalid JSON returns an error')

  const t0 = performance.now()
  const reg = globalThis.registerCustomContent(contentText)
  const regMs = performance.now() - t0
  check(reg === '', `content registered in ${regMs.toFixed(0)} ms`, reg)
  const info2 = JSON.parse(globalThis.osimInfo())
  check(info2.buffs.length === 3, `buffs ${info2.buffs.join(', ')}`)
  check(info2.slots[0].registered && info2.slots[0].templateFrames === 'ok', `slot 1: ${info2.slots[0].name} (template ${info2.slots[0].template}: ${info2.slots[0].templateFrames})`)

  console.log('validateConfig')
  const parsed = globalThis.validateConfig(teamCfg)
  check(!isError(parsed), 'team config with osimcustom1 + osim_buff is valid', parsed)
  if (!isError(parsed)) {
    const p = JSON.parse(parsed)
    const c1 = p.characters?.[0]
    check(c1?.base?.key === 'osimcustom1' && c1?.base?.element === 'electro', 'osimcustom1 parsed as electro', c1?.base)
  }
  const syntax = globalThis.validateConfig('xingqiu char lvl=90/90 cons=6 talent=9,9,9\nwhile {')
  check(isError(syntax), 'syntax error reported', syntax)

  console.log(`simulate ${ITER} iterations of the custom team`)
  const { result, ms } = runConfig(teamCfg, ITER, false)
  const st = result.statistics
  check(st.iterations === ITER, `iterations ${st.iterations}`)
  check(st.dps.mean > 0, `team dps ${Math.round(st.dps.mean)} (${(ms / ITER).toFixed(1)} ms/iteration)`)
  const c1dps = st.character_dps[0].mean
  check(c1dps > 0, `osimcustom1 dps ${Math.round(c1dps)}`)
  const c1Energy = st.total_source_energy[0].sources?.osimcustom1?.mean ?? 0
  check(c1Energy > 0, `osimcustom1 particle energy to itself ${c1Energy.toFixed(1)}`)
  check(result.character_details[0].name === 'osimcustom1', 'character_details[0] is osimcustom1')

  console.log('simulateSeeded')
  const a = runConfig(teamCfg, 5, true).result.statistics.dps.mean
  const b = runConfig(teamCfg, 5, true).result.statistics.dps.mean
  check(a === b, `same seeds, same dps (${a.toFixed(3)})`, [a, b])

  console.log('sample')
  const smp = globalThis.sample(teamCfg, '12345')
  check(!isError(smp) && JSON.parse(smp).logs.some((l) => String(l.msg).startsWith('osim_buff')), 'sample log has osim_buff events')

  console.log('character corrections')
  const talentsFile = path.join(engineOut, 'talents.json')
  const talents = fs.existsSync(talentsFile) ? JSON.parse(fs.readFileSync(talentsFile, 'utf8')) : null
  check(talents?.engine === version.hash, `talents.json for engine ${talents?.engine}`)
  const pinion = talents?.characters?.vesna?.tables?.find((t) => t.name === 'pinion')
  check(pinion?.shape?.[0] === 15 && pinion.labels[0] === 'Wind Pinion DMG', 'talents.json: vesna pinion', pinion)
  check(info.corrections === true && info.correctable.includes('raidenshogun'), `osimInfo: corrections, ${info.correctable?.length} correctable`)
  const vesnaCfg = [
    'vesna char lvl=90/90 cons=0 talent=9,9,9;',
    'vesna add weapon="dullblade" refine=1 lvl=90/90;',
    'vesna add stats atk=300 cr=0.5 cd=1;',
    'target lvl=100 resist=0.1 pos=0,2.4 radius=1;',
    'options iteration=1 duration=15 swap_delay=12;',
    'active vesna;',
    'vesna skill;',
    'while 1 { vesna attack:3; }',
  ].join('\n')
  const dps = (cfg) => runConfig(cfg, 3, true).result.statistics.dps.mean
  globalThis.registerCustomContent('')
  const base = dps(vesnaCfg)
  const doubled = pinion ? pinion.values.map((v) => v * 2) : []
  const corr = globalThis.registerCustomContent(JSON.stringify({ corrections: [{ character: 'Vesna', tables: { pinion: doubled } }] }))
  check(corr === '', 'correction registered', corr)
  check(JSON.parse(globalThis.osimInfo()).corrected.includes('vesna'), 'osimInfo: vesna corrected')
  const more = dps(vesnaCfg)
  check(more > base, `pinion table ×2: dps ${base.toFixed(0)} → ${more.toFixed(0)}`)
  const raiden = (cons) => [
    `raiden char lvl=90/90 cons=${cons} talent=9,9,9;`,
    'raiden add weapon="beginnersprotector" refine=1 lvl=90/90;',
    'raiden add stats atk=300 cr=0.5 cd=1;',
    'target lvl=100 resist=0.1 pos=0,2.4 radius=1;',
    'options iteration=1 duration=20 swap_delay=12;',
    'active raiden;',
    'raiden skill, burst;',
    'while 1 { raiden attack; }',
  ].join('\n')
  globalThis.registerCustomContent('')
  const r1 = dps(raiden(1))
  const r2 = dps(raiden(2))
  globalThis.registerCustomContent(JSON.stringify({ corrections: [{ character: 'RaidenShogun', disabledCons: [2] }] }))
  const r2off = dps(raiden(2))
  check(r2 !== r1 && r2off === r1, `Raiden C2 off = C1 (${r1.toFixed(3)} / C2 ${r2.toFixed(3)} / C2 off ${r2off.toFixed(3)})`)
  const badCorr = globalThis.registerCustomContent(JSON.stringify({ corrections: [{ character: 'vesna', tables: { pinion: [1, 2] } }] }))
  check(isError(badCorr) && JSON.parse(badCorr).items?.[0]?.kind === 'correction', 'invalid correction returns {error, items}', badCorr)
  globalThis.registerCustomContent('')
  check(dps(vesnaCfg) === base, 'empty content restores the built-in tables')

  console.log('beta weapons')
  check(info.weapons === true, 'osimInfo: weapons supported')
  check(
    JSON.stringify(info.weaponKeys) === JSON.stringify(['osimweaponsword', 'osimweaponclaymore', 'osimweaponpolearm', 'osimweaponbow', 'osimweaponcatalyst']),
    `osimInfo: weaponKeys ${info.weaponKeys?.join(', ')}`,
  )
  check(Array.isArray(info.betaWeapons) && info.betaWeapons.length === 0, 'osimInfo: no beta weapons without content', info.betaWeapons)
  const swordTeam = (weapon) => [
    'keqing char lvl=90/90 cons=0 talent=9,9,9;',
    `keqing add weapon="${weapon}" refine=1 lvl=90/90;`,
    'keqing add stats atk=311 atk%=0.466 electro%=0.466 cr=0.311 cd=0.5;',
    'xingqiu char lvl=90/90 cons=6 talent=9,9,9;',
    'xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;',
    'xingqiu add stats atk=311 atk%=0.466 hydro%=0.466 cr=0.311;',
    'target lvl=100 resist=0.1 pos=0,2.4 radius=1;',
    'options iteration=1 duration=20 swap_delay=12;',
    'active xingqiu;',
    'xingqiu skill, burst;',
    'while 1 { keqing skill, attack:4, charge; }',
  ].join('\n')
  // Dull Blade's base ATK at 90/90 (gcsim catalog, as character.WeaponBaseStat computes it)
  const dullBlade90 = 217.45777000000004
  const betaSword = { character: 'Keqing', id: 'beta-sword', name: 'Beta Sword', weaponType: 'sword', baseAtk: dullBlade90, substat: null }
  const betaReg = globalThis.registerCustomContent(JSON.stringify({ weapons: [betaSword] }))
  check(betaReg === '', 'beta sword registered for keqing', betaReg)
  check(JSON.stringify(JSON.parse(globalThis.osimInfo()).betaWeapons) === '["keqing"]', 'osimInfo: betaWeapons [keqing]')
  const betaParsed = globalThis.validateConfig(swordTeam('osimweaponsword'))
  check(!isError(betaParsed) && JSON.parse(betaParsed).characters?.[0]?.weapon?.name === 'osimweaponsword', 'config with osimweaponsword is valid', betaParsed.slice(0, 200))
  const betaRun = runConfig(swordTeam('osimweaponsword'), 5, true).result
  check(betaRun.character_details[0].weapon.name === 'osimweaponsword', 'character_details[0].weapon is osimweaponsword')
  const betaDps = betaRun.statistics.dps.mean
  globalThis.registerCustomContent('')
  const dullDps = dps(swordTeam('dullblade'))
  const dullDps5 = runConfig(swordTeam('dullblade'), 5, true).result.statistics.dps.mean
  check(betaDps > 0 && betaDps === dullDps5, `beta sword (base ATK ${dullBlade90}) = Dull Blade 90/90: dps ${betaDps.toFixed(3)} / ${dullDps5.toFixed(3)}`, [betaDps, dullDps5, dullDps])
  globalThis.registerCustomContent(JSON.stringify({ weapons: [{ ...betaSword, baseAtk: 674, substat: { key: 'critDMG_', value: 44.1 } }] }))
  const strongDps = dps(swordTeam('osimweaponsword'))
  check(strongDps > dullDps, `beta sword 674 ATK + 44.1% CRIT DMG: dps ${dullDps.toFixed(0)} → ${strongDps.toFixed(0)}`)
  const badWeapon = globalThis.registerCustomContent(JSON.stringify({ weapons: [{ character: 'keqing', weaponType: 'dagger', baseAtk: -1 }] }))
  check(isError(badWeapon) && JSON.parse(badWeapon).items?.[0]?.kind === 'weapon', 'invalid weapon returns {error, items} with kind weapon', badWeapon)
  globalThis.registerCustomContent(JSON.stringify({ weapons: [{ ...betaSword, weaponType: 'claymore' }] }))
  globalThis.initializeWorker(swordTeam('osimweaponsword'))
  const mismatch = globalThis.simulateSeeded('1')
  check(isError(mismatch) && mismatch.includes('is a claymore (osimweaponclaymore)'), 'weapon type mismatch fails the run', mismatch)
  globalThis.registerCustomContent('')
  globalThis.initializeWorker(swordTeam('osimweaponsword'))
  const unregWeapon = globalThis.simulateSeeded('1')
  check(
    isError(unregWeapon) && unregWeapon.includes('osimweaponsword: no beta weapon registered for keqing'),
    'osimweaponsword without a registered beta weapon fails the run (strict)',
    unregWeapon,
  )
  globalThis.registerCustomContent('')

  console.log('beta kits (osim 0.6.0)')
  const kitLabel = talents?.characters?.keqing?.betaKit?.label
  check(kitLabel === 'GI 7.4 beta (v7.3.50)', `talents.json: keqing betaKit "${kitLabel}"`)
  const info3 = JSON.parse(globalThis.osimInfo())
  check(info3.betaKits?.keqing?.label === kitLabel && Object.keys(info3.betaKits).length === 1, 'osimInfo: betaKits = talents.json', info3.betaKits)
  check(Array.isArray(info3.betaKitsOn) && info3.betaKitsOn.length === 0, 'osimInfo: betaKitsOn [] without content', info3.betaKitsOn)
  const kitTeam = (params) => [
    `keqing char lvl=90/90 cons=0 talent=9,9,9${params};`,
    'keqing add weapon="dullblade" refine=1 lvl=90/90;',
    'keqing add stats atk=311 atk%=0.466 electro%=0.466 cr=0.311 cd=0.5;',
    'pingmo char lvl=90/90 cons=0 talent=9,9,9;',
    'pingmo add weapon="favoniuslance" refine=3 lvl=90/90;',
    'pingmo add stats atk=311 atk%=0.466 hydro%=0.466 cr=0.311;',
    'target lvl=100 resist=0.1 pos=0,2.4 radius=1;',
    'options iteration=1 duration=30 swap_delay=12;',
    'active pingmo;',
    'while 1 { pingmo skill; keqing skill, attack, charge, skill, burst, attack, charge, attack, charge; }',
  ].join('\n')
  globalThis.registerCustomContent('')
  const liveKit = runConfig(kitTeam(''), 5, true).result.statistics.dps.mean
  const paramKit = runConfig(kitTeam(' +params=[beta=1]'), 5, true).result.statistics.dps.mean
  check(paramKit !== liveKit, `+params=[beta=1]: dps ${liveKit.toFixed(0)} → ${paramKit.toFixed(0)}`)
  const kitReg = globalThis.registerCustomContent(JSON.stringify({ corrections: [{ character: 'Keqing', betaKit: true }] }))
  check(kitReg === '' && JSON.stringify(JSON.parse(globalThis.osimInfo()).betaKitsOn) === '["keqing"]', 'betaKit correction registered, betaKitsOn [keqing]', kitReg)
  const corrKit = runConfig(kitTeam(''), 5, true).result.statistics.dps.mean
  check(corrKit === paramKit, `betaKit correction = +params=[beta=1] (${corrKit.toFixed(3)})`, [corrKit, paramKit])
  const badKit = globalThis.registerCustomContent(JSON.stringify({ corrections: [{ character: 'Bennett', betaKit: true }] }))
  check(
    isError(badKit) && JSON.parse(badKit).items?.[0]?.message === 'betaKit: bennett has no beta kit (beta kits: keqing)',
    'betaKit for a character without one returns {error, items}',
    badKit,
  )
  globalThis.registerCustomContent('')
  check(runConfig(kitTeam(''), 5, true).result.statistics.dps.mean === liveKit, 'empty content: live kit again')

  console.log('buff effect extras (osim 0.6.0)')
  const extras = {
    buffs: [
      { id: 'x.energy', scope: 'character', appliesTo: { character: 'pingmo' }, effects: [{ stat: 'energy', value: 2 }],
        timing: { kind: 'triggered', trigger: { event: 'damage', by: 'any', move: ['normal', 'charged', 'plunging'] }, durationS: 4, cooldownS: 2, maxStacks: 1, refresh: 'reset' } },
      { id: 'x.ele', scope: 'team', appliesTo: 'all', effects: [{ stat: 'elemental_dmg_', value: 20 }],
        timing: { kind: 'triggered', trigger: { event: 'damage', by: 'any', move: ['normal', 'charged'] }, durationS: 4, cooldownS: 2, maxStacks: 1, refresh: 'reset' } },
    ],
  }
  check(globalThis.registerCustomContent(JSON.stringify(extras)) === '', 'energy / elemental_dmg_ / move array registered')
  const extraDps = runConfig(kitTeam('').replace('active pingmo;', 'active pingmo;\nosim_buff("x.energy"); osim_buff("x.ele");'), 5, true).result.statistics.dps.mean
  check(extraDps > liveKit, `with the extras: dps ${liveKit.toFixed(0)} → ${extraDps.toFixed(0)}`)
  const badExtra = globalThis.registerCustomContent(JSON.stringify({ buffs: [{ ...extras.buffs[0], timing: { kind: 'permanent' } }] }))
  check(isError(badExtra) && badExtra.includes('energy only works in triggered buffs'), 'permanent energy buff is refused', badExtra)
  globalThis.registerCustomContent('')

  console.log('energy run (osim 0.7.0)')
  check(JSON.parse(globalThis.osimInfo()).energyRun === true, 'osimInfo: energyRun')
  const sampleCfg = fs.readFileSync(path.join(root, 'fixtures', 'sample-config.txt'), 'utf8')
  globalThis.registerCustomContent('')
  const dpsBefore = runConfig(sampleCfg, 5, true).result.statistics.dps.mean
  check(globalThis.initializeWorker(sampleCfg) == null, 'initializeWorker(sample config)')
  const energyKeys = ['raidenshogun', 'xingqiu', 'xiangling', 'bennett']
  const energyCosts = [90, 80, 80, 60]
  const energySeeds = [1, 2, 3, 4, 5]
  const energyOf = (seed, first) => {
    const out = globalThis.osimEnergySeeded(String(seed), first)
    if (typeof out !== 'string' || isError(out)) throw new Error(`osimEnergySeeded(${seed}, ${first}): ${out}`)
    return out
  }
  const skippedJson = energySeeds.map((s) => energyOf(s, false))
  const skipped = skippedJson.map((j) => JSON.parse(j).characters)
  const counted = energySeeds.map((s) => JSON.parse(energyOf(s, true)).characters)
  const okNum = (v, min = Number.NEGATIVE_INFINITY) => typeof v === 'number' && Number.isFinite(v) && v >= min
  check(
    skipped.every((cs) =>
      cs.length === 4 &&
      cs.every((c, i) =>
        c.key === energyKeys[i] && c.energyMax === energyCosts[i] && okNum(c.er, 1) &&
        (c.erNeeded === null ? c.additional === null : okNum(c.erNeeded, 1) && okNum(c.additional)) &&
        Number.isInteger(c.bursts) && c.bursts >= 0,
      ),
    ),
    `shape: ${energyKeys.join(', ')} with energyMax, er ≥ 1, erNeeded ≥ 1 | null, additional, bursts`,
    skipped[0],
  )
  check(
    skipped.every((cs) => cs.every((c, i) => c.er === skipped[0][i].er)),
    `er at the start is the build's: ${skipped[0].map((c) => `${c.key} ${c.er.toFixed(4)}`).join(', ')}`,
  )
  check(energyOf(3, false) === skippedJson[2], 'osimEnergySeeded is reproducible (seed 3 again, byte-identical JSON)')
  check(
    counted.every((cs, s) => cs.every((c, i) => c.bursts === skipped[s][i].bursts + 1)),
    'includeFirstBurst counts one burst more for every character',
    counted.map((cs, s) => cs.map((c, i) => [c.bursts, skipped[s][i].bursts])),
  )
  check(
    counted.every((cs, s) =>
      cs.every((c, i) => c.erNeeded === null || skipped[s][i].erNeeded === null || c.erNeeded >= skipped[s][i].erNeeded),
    ),
    'includeFirstBurst: ER needed never lower',
  )
  const meanOf = (rows, i) => {
    const v = rows.map((cs) => cs[i].erNeeded).filter((x) => x !== null)
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(3) : 'null'
  }
  console.log(`       ER needed, mean of seeds 1..5: ${energyKeys.map((k, i) => `${k} ${meanOf(skipped, i)}`).join(', ')}`)
  console.log(`       with the first burst:          ${energyKeys.map((k, i) => `${k} ${meanOf(counted, i)}`).join(', ')}`)
  const dpsAfter = runConfig(sampleCfg, 5, true).result.statistics.dps.mean
  check(dpsAfter === dpsBefore, `simulateSeeded unchanged by energy runs (dps ${dpsBefore.toFixed(3)})`, [dpsBefore, dpsAfter])
  const badSeed = globalThis.osimEnergySeeded('abc', false)
  check(isError(badSeed) && badSeed.includes('seed must be a decimal uint64'), 'a bad seed returns an error', badSeed)
  globalThis.initializeWorker(sampleCfg.replace('active raiden;', 'active raiden;\nosim_buff("nope");'))
  const badBuff = globalThis.osimEnergySeeded('1', false)
  check(isError(badBuff) && /^\{"error":"ln33:\d+: osim_buff: unknown buff id \\"nope\\"/.test(badBuff), 'a run error names its config line', badBuff)

  if (BENCH > 0) {
    console.log(`bench: ${BENCH} iterations of fixtures/sample-config.txt (one instance, one thread)`)
    globalThis.registerCustomContent('')
    const cfg = fs.readFileSync(path.join(root, 'fixtures', 'sample-config.txt'), 'utf8')
    const { result: r, ms: benchMs } = runConfig(cfg, BENCH, true)
    check(r.statistics.iterations === BENCH, `${BENCH} iterations in ${(benchMs / 1000).toFixed(2)} s (${(benchMs / BENCH).toFixed(2)} ms/iteration), seeds 1..${BENCH}: mean dps ${r.statistics.dps.mean.toFixed(6)}`)
  }

  console.log(failures === 0 ? 'smoke test passed' : `smoke test FAILED (${failures})`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
