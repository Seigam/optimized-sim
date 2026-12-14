// DEV ONLY: stores fixtures/sample-result.json as a run, so the Results screen can be checked before
// the simulation pipeline exists. Loaded with a dynamic import behind import.meta.env.DEV.
import type { MemberKey } from '@osim/core'
import { hashString } from '@osim/core'
import { summarizeResult } from '@osim/results'
import type { StoredRun } from '@osim/storage'
import sampleConfig from '../../../../../../fixtures/sample-config.txt?raw'
import sampleResult from '../../../../../../fixtures/sample-result.json'
import { createTeam, saveRun } from '../../../data'

const MEMBERS: MemberKey[] = ['RaidenShogun', 'Xingqiu', 'Xiangling', 'Bennett']

/** Rotation part of the fixture config (after "# Rotation"). */
function fixtureRotation(): string {
  const i = sampleConfig.indexOf('# Rotation')
  return i >= 0 ? sampleConfig.slice(i + '# Rotation'.length).trimStart() : ''
}

/**
 * Saves the fixture result as a manual run of `teamId`; with no team id (or an unknown one) a
 * "Raiden National" team with the fixture's members is created first. Returns the team and run ids.
 */
export async function seedSampleRun(teamId: string | undefined): Promise<{ teamId: string; run: StoredRun }> {
  let id = teamId
  if (!id) {
    const { team } = await createTeam({
      name: 'Raiden National',
      members: MEMBERS,
      rotation: fixtureRotation(),
      options: { extraOptions: 'duration=90' },
    })
    id = team.id
  }
  const gcsimKeys = { RaidenShogun: 'raidenshogun', Xingqiu: 'xingqiu', Xiangling: 'xiangling', Bennett: 'bennett' }
  const run = await saveRun({
    run: {
      teamId: id,
      scriptVersion: 1,
      fingerprint: { characters: {}, scriptHash: hashString(sampleConfig), workshop: {}, engineVersion: 'fixture' },
      engine: { version: 'fixture' },
      config: sampleConfig,
      summary: summarizeResult(sampleResult, { gcsimKeys }),
      seed: sampleResult.sample_seed,
      iterations: sampleResult.statistics.iterations,
      createdAt: Date.now(),
      origin: 'manual',
    },
    result: sampleResult,
  })
  return { teamId: id, run }
}
