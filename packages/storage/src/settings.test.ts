import 'fake-indexeddb/auto'
import { defaultSettings } from '@osim/core'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { configureAppDb, getAppDb, getSettings, normalizeSettings, updateSettings } from './settings'

let n = 0
beforeEach(() => configureAppDb(`test-app-${n++}-${Date.now()}`))
afterAll(() => configureAppDb(undefined))

describe('settings', () => {
  test('defaults when nothing is stored', async () => {
    expect(await getSettings()).toEqual(defaultSettings)
  })

  test('update deep-merges and persists', async () => {
    const next = await updateSettings({ engine: { workers: 12 }, databaseSlot: 3 })
    expect(next.engine).toEqual({ ...defaultSettings.engine, workers: 12 })
    expect(next.databaseSlot).toBe(3)
    expect(await getSettings()).toEqual(next)
    const stored = await getAppDb().settings.get('settings')
    expect(stored?.value).toEqual(next)
  })

  test('stored values are checked: unknown keys dropped, ranges clamped, bad types ignored', () => {
    const s = normalizeSettings({
      databaseSlot: 9,
      engine: { workers: 99, mode: 'cloud', serverUrl: 'http://x' },
      runRetentionPerTeam: 'many',
      extra: true,
      ui: { numberFormat: 'full', reduceMotion: 'yes' },
    })
    expect(s.databaseSlot).toBe(1)
    expect(s.engine).toEqual({ mode: 'wasm', workers: 30, serverUrl: 'http://x' })
    expect(s.runRetentionPerTeam).toBe(20)
    expect(s.ui).toEqual({ numberFormat: 'full', reduceMotion: false })
    expect('extra' in s).toBe(false)
  })
})
