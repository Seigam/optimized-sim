// Test helpers: fixtures/sample-config.txt as config-gen would describe it.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { EditorCharacter, LockedConfig } from './types'

export const sample = readFileSync(resolve(__dirname, '../../../fixtures/sample-config.txt'), 'utf8')

export const sampleLocked: LockedConfig = {
  text: sample,
  regions: {
    setup: { from: 1, to: 25 },
    experiment: { from: 26, to: 28 },
    options: { from: 29, to: 29 },
    rotation: { from: 32, to: 41 },
  },
  lineSources: { 27: 'Enemy: Abyss 12-3 twins' },
}

export const sampleRotation = sample.replace(/\r\n?/g, '\n').split('\n').slice(31).join('\n').replace(/\n$/, '')

export const sampleCharacters: EditorCharacter[] = [
  { key: 'raiden', name: 'Raiden Shogun', element: 'electro', aliases: ['raidenshogun'] },
  { key: 'xingqiu', name: 'Xingqiu', element: 'hydro' },
  { key: 'xiangling', name: 'Xiangling', element: 'pyro' },
  { key: 'bennett', name: 'Bennett', element: 'pyro' },
]
