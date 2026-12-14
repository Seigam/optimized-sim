// @vitest-environment jsdom
// The pack import review in its Workshop scope (the Workshop sidebar's "Import…"): title, what it does, rows by kind
// with the "arrives off" badge, the teams it leaves out, "Import N items" → importPack(pack, 'workshop'); a file that is
// not a pack lists its errors.
import type { CharacterCorrection, OsimPack, WorkshopItem } from '@osim/core'
import { newCorrection, type PackImportSummary, planPackImport } from '@osim/workshop'
import { empyreanSojourn, pingmoCharacter } from '@osim/workshop/testing'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ImportPackDialog } from './PackDialogs'

const importPack = vi.fn<(pack: OsimPack, scope?: string) => Promise<PackImportSummary>>()
vi.mock('../../data', () => ({
  importPack: (pack: OsimPack, scope?: string) => importPack(pack, scope),
  createPackFile: vi.fn(),
  useAllWorkshopItems: () => [],
  useTeams: () => [],
}))

afterEach(() => {
  cleanup()
  importPack.mockReset()
})

const fix = {
  ...newCorrection('Keqing'),
  id: 'wsx_keqing',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
} as CharacterCorrection
const pack: OsimPack = {
  format: 'osim-pack',
  version: 1,
  app: 'optimized-sim',
  createdAt: Date.UTC(2026, 11, 14),
  name: 'GI 7.4 beta',
  workshop: [pingmoCharacter(), fix, empyreanSojourn()],
  teams: [
    {
      id: 'team_beta',
      name: 'Keqing Pingmo',
      members: ['Keqing'],
      loadouts: {},
      scriptId: 'script_beta',
      workshop: { buffIds: [], customCharacterIds: [] },
      tags: [],
      createdAt: 1,
      updatedAt: 1,
    },
  ],
  scripts: [{ id: 'script_beta', teamId: 'team_beta', versions: [] }],
  builds: [],
}
const current = (workshop: WorkshopItem[] = [empyreanSojourn({ rarity: 4 })]) => ({
  workshop,
  teams: [],
  scripts: [],
  builds: [],
  inventoryCharacters: new Set(['Keqing']),
})

describe('ImportPackDialog, Workshop scope', () => {
  test('says what it does, shows the rows and the teams left out; "Import 3 items" imports the Workshop items', async () => {
    const plan = planPackImport(pack, current(), { now: 1, newId: (p) => `${p}_x`, scope: 'workshop' })
    const summary = plan.summary
    importPack.mockResolvedValue(summary)
    const onDone = vi.fn()
    const onClose = vi.fn()
    render(
      <ImportPackDialog
        review={{ fileName: 'beta.osim-pack.json', pack, plan }}
        label="Database 1"
        scope="workshop"
        onClose={onClose}
        onDone={onDone}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Import Workshop items' })).toBeTruthy()
    expect(screen.getByText(/Nothing you already have is changed/).textContent).toContain('Database 1')
    expect(screen.getByText('This pack also has 1 team; import it in Settings › Import & export.')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Character fixes' })).toBeTruthy()
    expect(screen.getByText('arrives off')).toBeTruthy()
    expect(screen.getByText('Arrives switched off: when on, it changes every team with Keqing.')).toBeTruthy()
    expect(screen.getByText('Copy')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Import 3 items' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(importPack).toHaveBeenCalledWith(pack, 'workshop')
    expect(onDone.mock.calls[0]?.[0]).toMatchObject({ tone: 'info' })
    expect(onDone.mock.calls[0]?.[0].text).toMatch(
      /^Workshop items imported into Database 1: 2 new, 1 copy\. 1 item arrived/,
    )
    expect(onClose).toHaveBeenCalled()
  })

  test('nothing to write: the button is off', () => {
    const all = [pingmoCharacter(), fix, empyreanSojourn()]
    const plan = planPackImport(pack, current(all), { now: 1, newId: (p) => `${p}_x`, scope: 'workshop' })
    render(
      <ImportPackDialog
        review={{ fileName: 'beta.osim-pack.json', pack, plan }}
        label="Database 1"
        scope="workshop"
        onClose={() => {}}
        onDone={() => {}}
      />,
    )
    expect((screen.getByRole('button', { name: 'Import 0 items' }) as HTMLButtonElement).disabled).toBe(true)
  })

  test('a file that is not a pack: its errors in the dialog', () => {
    render(
      <ImportPackDialog
        review={null}
        error={{ fileName: 'notes.json', errors: ['Not an optimized-sim pack (format is not "osim-pack")'] }}
        label="Database 1"
        scope="workshop"
        onClose={() => {}}
        onDone={() => {}}
      />,
    )
    expect(screen.getByRole('heading', { name: 'This file cannot be imported' })).toBeTruthy()
    expect(screen.getByText('notes.json')).toBeTruthy()
    expect(screen.getByText('Not an optimized-sim pack (format is not "osim-pack")')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Import/ })).toBeNull()
  })
})
