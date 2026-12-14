// English labels for formula listing names. GO's sheet-authored titles live
// in React UI sheets (formula-ui), which packages cannot import; these are
// the same fallbacks GO uses (formula-ui tagLabel.ts `formulaListingLabel`,
// `humanizeListingName`), slightly extended for talent prefixes.

const chargedLabels: Record<string, string> = {
  charged: 'Charged Attack DMG',
  charged_cyclic: 'Cyclic Charged Attack DMG',
  charged_final: 'Final Charged Attack DMG',
  charged_spin: 'Spinning Charged Attack DMG',
  charged_spinning: 'Spinning Charged Attack DMG',
  charged_aimed: 'Aimed Shot',
  charged_aimedCharged: 'Fully-Charged Aimed Shot',
  charged_fullyAimed: 'Fully-Charged Aimed Shot',
}
const plungingLabels: Record<string, string> = {
  plunging_dmg: 'Plunging Attack DMG',
  plunging_low: 'Low Plunge DMG',
  plunging_high: 'High Plunge DMG',
}
const statLabels: Record<string, string> = {
  hp: 'Max HP',
  atk: 'ATK',
  def: 'DEF',
  eleMas: 'Elemental Mastery',
  enerRech_: 'Energy Recharge',
  cappedCritRate_: 'CRIT Rate',
  critDMG_: 'CRIT DMG',
  heal_: 'Healing Bonus',
}
const prefixLabels: Record<string, string> = {
  normal: 'Normal',
  charged: 'Charged',
  plunging: 'Plunging',
  skill: 'Skill',
  burst: 'Burst',
  a1: 'A1',
  a4: 'A4',
  p1: 'Passive 1',
  p2: 'Passive 2',
  p3: 'Passive 3',
  c1: 'C1',
  c2: 'C2',
  c3: 'C3',
  c4: 'C4',
  c5: 'C5',
  c6: 'C6',
}

/** "plungeHigh" → "Plunge High", "hit41" → "Hit 41" */
function humanizePart(part: string): string {
  return part
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Label for a catalog/listing formula name. */
export function formulaLabel(name: string, sheet?: string): string {
  if (sheet === 'stat') {
    const s = statLabels[name]
    if (s) return s
    const ele = /^([a-z]+)_dmg_$/.exec(name)?.[1]
    if (ele) return `${ele[0]!.toUpperCase()}${ele.slice(1)} DMG Bonus`
  }
  const normal = /^normal_(\d+)$/.exec(name)
  if (normal) return `Hit ${Number(normal[1]) + 1}`
  const chargedNum = /^charged_(\d+)$/.exec(name)
  if (chargedNum) return `Charged Attack Hit ${Number(chargedNum[1])}`
  const known = chargedLabels[name] ?? plungingLabels[name]
  if (known) return known
  if (name === 'skill') return 'Elemental Skill'
  if (name === 'burst') return 'Elemental Burst'
  const [head, ...rest] = name.split('_')
  const prefix = head ? prefixLabels[head] : undefined
  if (prefix && rest.length) return `${prefix} · ${rest.map(humanizePart).join(' ')}`
  return name.split('_').map(humanizePart).join(' ')
}
