import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import { type Build, newId } from '@osim/core'
import type { SlotDB } from '../schema'
import { monotonicNow } from '../util'

export type BuildInput = Omit<Build, 'id' | 'createdAt'> & { id?: string; createdAt?: number }

export class BuildsRepo {
  constructor(private readonly db: SlotDB) {}

  /** All builds, newest first. */
  list(): Promise<Build[]> {
    return this.db.builds.orderBy('createdAt').reverse().toArray()
  }

  async byCharacter(characterKey: CharacterKey): Promise<Build[]> {
    const list = await this.db.builds.where('characterKey').equals(characterKey).toArray()
    return list.sort((a, b) => b.createdAt - a.createdAt)
  }

  get(id: string): Promise<Build | undefined> {
    return this.db.builds.get(id)
  }

  /** Creates (no id) or replaces (with id) a build. */
  async save(input: BuildInput): Promise<Build> {
    const build: Build = { ...input, id: input.id ?? newId('build'), createdAt: input.createdAt ?? monotonicNow() }
    await this.db.builds.put(build)
    return build
  }

  async delete(id: string): Promise<void> {
    await this.db.builds.delete(id)
  }
}
