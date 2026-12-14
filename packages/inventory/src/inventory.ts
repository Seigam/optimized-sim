// Inventory: a thin wrapper over GO's ArtCharDatabase (characters, weapons,
// artifacts) with stable snapshots + subscriptions for React, GO's own
// equip/lock/edit semantics, GOOD import/export and the formula bridge.
import type { DBStorage } from '@genshin-optimizer/common/database'
import {
  type ArtifactSlotKey,
  allArtifactSlotKeys,
  type CharacterKey,
  charKeyToLocCharKey,
  type GenderKey,
  type LocationCharacterKey,
} from '@genshin-optimizer/gi/consts'
import { ArtCharDatabase, type ICachedArtifact, type ICachedCharacter, type ICachedWeapon } from '@genshin-optimizer/gi/db'
import type { IArtifact, ICharacter, IWeapon } from '@genshin-optimizer/gi/good'
import { type ArtifactCheck, type ArtifactFilter, checkArtifact, filterArtifacts } from './artifacts'
import { setDisplayGender } from './display'
import { FormulaBridge } from './formula/bridge'
import { type ApplyGoodOptions, type ApplyGoodResult, applyGood, diffGood, exportGood, type GoodDiffOptions, type GoodDiffResult } from './good'
import { isGameCharacterKey, isGameWeaponKey } from './nonGame'

export type Listener = () => void

export interface CharacterEquipment {
  character: ICachedCharacter
  weapon: ICachedWeapon | undefined
  artifacts: Record<ArtifactSlotKey, ICachedArtifact | undefined>
}

/** Equipment override: `null` empties a slot, a missing key keeps the equipped item. */
export interface EquipmentOverride {
  weaponId?: string
  artifactIds?: Partial<Record<ArtifactSlotKey, string | null>>
}

export interface InventoryOptions {
  /** persists pending writes (IndexedDB adapter); no-op when absent */
  flush?: () => Promise<void>
}

export class Inventory {
  /** GO's database. Prefer the methods below; this is the escape hatch. */
  readonly db: ArtCharDatabase
  readonly formula: FormulaBridge
  private readonly flushFn: (() => Promise<void>) | undefined
  private _version = 0
  private readonly anyListeners = new Set<Listener>()
  private readonly equipmentCache = new Map<CharacterKey, { deps: unknown[]; value: CharacterEquipment }>()
  private readonly unfollow: (() => void)[]
  private gameCharacters: { src: readonly ICachedCharacter[]; value: readonly ICachedCharacter[] } | undefined
  private gameWeapons: { src: readonly ICachedWeapon[]; value: readonly ICachedWeapon[] } | undefined

  constructor(db: ArtCharDatabase, opts: InventoryOptions = {}) {
    this.db = db
    this.flushFn = opts.flush
    setDisplayGender(db.gender)
    const bump = () => this.bump()
    this.unfollow = [
      db.chars.followAny(bump),
      db.weapons.followAny(bump),
      db.arts.followAny(bump),
      db.dbMeta.follow(() => setDisplayGender(db.gender)),
    ]
    this.formula = new FormulaBridge(this)
  }

  /** Increments on every character/weapon/artifact change (and when formula inputs change, see formulaChanged). */
  get version(): number {
    return this._version
  }

  private bump(): void {
    this._version++
    for (const l of this.anyListeners) l()
  }

  /**
   * Something the formulas read outside the inventory changed (Workshop character corrections): bumps `version`
   * and notifies `subscribe` listeners, so cached calculators and formula hooks recompute.
   */
  formulaChanged(): void {
    this.bump()
  }

  /** GO's traveler gender for display ('F' Lumine / 'M' Aether). */
  get gender(): GenderKey {
    return this.db.gender
  }
  setGender(gender: GenderKey): void {
    this.db.dbMeta.set({ gender })
  }

  get isEmpty(): boolean {
    return this.db.chars.keys.length === 0 && this.db.arts.keys.length === 0 && this.db.weapons.keys.length === 0
  }

  // ---------- reads (stable references until something changes) ----------

  /** Owned characters, without GO's made-up ones (see nonGame.ts). */
  characters(): readonly ICachedCharacter[] {
    const src = this.db.chars.values
    if (this.gameCharacters?.src !== src)
      this.gameCharacters = { src, value: src.filter((c) => isGameCharacterKey(c.key)) }
    return this.gameCharacters.value
  }
  /** Every character in GO's database, including the made-up ones (for clearing a slot). */
  allCharacters(): readonly ICachedCharacter[] {
    return this.db.chars.values
  }
  character(key: CharacterKey | '' | undefined): ICachedCharacter | undefined {
    return this.db.chars.get(key)
  }
  /** Owned weapons, without GO's made-up ones (see nonGame.ts). */
  weapons(): readonly ICachedWeapon[] {
    const src = this.db.weapons.values
    if (this.gameWeapons?.src !== src) this.gameWeapons = { src, value: src.filter((w) => isGameWeaponKey(w.key)) }
    return this.gameWeapons.value
  }
  /** Every weapon in GO's database, including the made-up ones (for clearing a slot). */
  allWeapons(): readonly ICachedWeapon[] {
    return this.db.weapons.values
  }
  weapon(id: string | '' | undefined): ICachedWeapon | undefined {
    return this.db.weapons.get(id)
  }
  artifacts(): readonly ICachedArtifact[] {
    return this.db.arts.values
  }
  artifact(id: string | '' | undefined): ICachedArtifact | undefined {
    return this.db.arts.get(id)
  }
  /** Filtered/sorted artifact list (new array on every call). */
  filterArtifacts(filter: ArtifactFilter = {}): ICachedArtifact[] {
    return filterArtifacts(this.artifacts(), filter)
  }

  /** Which character keys a GO location stands for (`Traveler` → every owned traveler). */
  locationToCharacterKey(location: LocationCharacterKey): CharacterKey {
    return this.db.chars.LocationToCharacterKey(location)
  }

  /**
   * A character's weapon and 5 artifacts. Same object while nothing in it
   * changed (safe as a useSyncExternalStore snapshot).
   */
  equipment(key: CharacterKey): CharacterEquipment | undefined {
    const character = this.db.chars.get(key)
    if (!character) {
      this.equipmentCache.delete(key)
      return undefined
    }
    const weapon = this.db.weapons.get(character.equippedWeapon)
    const arts = allArtifactSlotKeys.map((s) => this.db.arts.get(character.equippedArtifacts[s]))
    const deps: unknown[] = [character, weapon, ...arts]
    const cached = this.equipmentCache.get(key)
    if (cached && cached.deps.every((d, i) => d === deps[i])) return cached.value
    const artifacts = {} as Record<ArtifactSlotKey, ICachedArtifact | undefined>
    allArtifactSlotKeys.forEach((s, i) => {
      artifacts[s] = arts[i]
    })
    const value: CharacterEquipment = { character, weapon, artifacts }
    this.equipmentCache.set(key, { deps, value })
    return value
  }

  /**
   * Equipment with overrides applied (for formulas / previews; the inventory
   * is not changed). Unknown ids fall back to empty.
   */
  equipmentWith(key: CharacterKey, override: EquipmentOverride | undefined): CharacterEquipment | undefined {
    const base = this.equipment(key)
    if (!base || !override) return base
    const weapon = override.weaponId !== undefined ? this.db.weapons.get(override.weaponId) : base.weapon
    const artifacts = { ...base.artifacts }
    for (const slot of allArtifactSlotKeys) {
      const id = override.artifactIds?.[slot]
      if (id === undefined) continue
      const art = id === null ? undefined : this.db.arts.get(id)
      artifacts[slot] = art && art.slotKey === slot ? art : undefined
    }
    return { character: base.character, weapon, artifacts }
  }

  // ---------- subscriptions (return an unsubscribe function) ----------

  /** Any character, weapon or artifact change. */
  subscribe(listener: Listener): () => void {
    this.anyListeners.add(listener)
    return () => this.anyListeners.delete(listener)
  }
  subscribeCharacters(listener: Listener): () => void {
    return this.db.chars.followAny(() => listener())
  }
  subscribeCharacter(key: CharacterKey, listener: Listener): () => void {
    return this.db.chars.follow(key, () => listener())
  }
  subscribeWeapons(listener: Listener): () => void {
    return this.db.weapons.followAny(() => listener())
  }
  subscribeWeapon(id: string, listener: Listener): () => void {
    return this.db.weapons.follow(id, () => listener())
  }
  subscribeArtifacts(listener: Listener): () => void {
    return this.db.arts.followAny(() => listener())
  }
  subscribeArtifact(id: string, listener: Listener): () => void {
    return this.db.arts.follow(id, () => listener())
  }
  /**
   * Changes to a character or anything that could be in its equipment.
   * (GO notifies the character before an edited artifact is stored, so we
   * also listen to every weapon/artifact change; `equipment()` stays stable.)
   */
  subscribeEquipment(key: CharacterKey, listener: Listener): () => void {
    const offs = [
      this.db.chars.follow(key, () => listener()),
      this.db.weapons.followAny(() => listener()),
      this.db.arts.followAny(() => listener()),
    ]
    return () => {
      for (const off of offs) off()
    }
  }

  // ---------- characters ----------

  /** Adds a character with GO's defaults (and GO's default weapon), or returns the existing one. */
  addCharacter(key: CharacterKey): ICachedCharacter {
    return this.db.chars.getWithInitWeapon(key)
  }
  /** Level / ascension / constellation / talents (validated by GO). */
  updateCharacter(key: CharacterKey, patch: Partial<Omit<ICharacter, 'key'>>): boolean {
    if (!this.db.chars.get(key)) return false
    return this.db.chars.set(key, patch)
  }
  /** Removes a character; its weapon and artifacts become unequipped. */
  removeCharacter(key: CharacterKey): boolean {
    return !!this.db.chars.remove(key)
  }

  // ---------- equip (GO semantics: equipping swaps with the previous owner) ----------

  /**
   * Equips a weapon. If the character had a weapon it goes to the weapon's
   * previous owner (or the inventory). Fails on a weapon type mismatch.
   */
  equipWeapon(charKey: CharacterKey, weaponId: string): boolean {
    if (!this.db.chars.get(charKey) || !this.db.weapons.get(weaponId)) return false
    return this.db.weapons.set(weaponId, { location: charKeyToLocCharKey(charKey) })
  }
  /** Equips an artifact; the one in that slot goes to the artifact's previous owner (or the inventory). */
  equipArtifact(charKey: CharacterKey, artifactId: string): boolean {
    if (!this.db.chars.get(charKey) || !this.db.arts.get(artifactId)) return false
    return this.db.arts.set(artifactId, { location: charKeyToLocCharKey(charKey) })
  }
  unequipArtifact(artifactId: string): boolean {
    if (!this.db.arts.get(artifactId)) return false
    return this.db.arts.set(artifactId, { location: '' })
  }
  unequipAllArtifacts(charKey: CharacterKey): void {
    const char = this.db.chars.get(charKey)
    if (!char) return
    for (const slot of allArtifactSlotKeys) {
      const id = char.equippedArtifacts[slot]
      if (id) this.unequipArtifact(id)
    }
  }
  /**
   * Equips a set of items (e.g. a saved build or an optimizer candidate).
   * `null` empties a slot. Returns false if any step failed.
   */
  equipBuild(charKey: CharacterKey, build: EquipmentOverride): boolean {
    if (!this.db.chars.get(charKey)) return false
    let ok = true
    if (build.weaponId) ok = this.equipWeapon(charKey, build.weaponId) && ok
    for (const slot of allArtifactSlotKeys) {
      const id = build.artifactIds?.[slot]
      if (id === undefined) continue
      if (id === null) {
        const cur = this.db.chars.get(charKey)?.equippedArtifacts[slot]
        if (cur) ok = this.unequipArtifact(cur) && ok
      } else {
        const art = this.db.arts.get(id)
        ok = (!!art && art.slotKey === slot && this.equipArtifact(charKey, id)) && ok
      }
    }
    return ok
  }

  // ---------- locks ----------

  setArtifactLock(id: string, lock: boolean): boolean {
    if (!this.db.arts.get(id)) return false
    return this.db.arts.set(id, { lock })
  }
  setWeaponLock(id: string, lock: boolean): boolean {
    if (!this.db.weapons.get(id)) return false
    return this.db.weapons.set(id, { lock })
  }

  // ---------- artifacts ----------

  /** Checks editor input with GO's validation (see checkArtifact). */
  checkArtifact(raw: unknown): ArtifactCheck {
    return checkArtifact(raw)
  }
  /** Adds a new artifact; returns its id, or the validation errors. */
  addArtifact(raw: unknown): { ok: true; id: string; warnings: string[] } | { ok: false; errors: string[] } {
    const check = checkArtifact(raw)
    if (!check.ok) return check
    const id = this.db.arts.new(check.artifact)
    if (!this.db.arts.get(id)) return { ok: false, errors: ['GO rejected the artifact'] }
    return { ok: true, id, warnings: check.warnings }
  }
  /** Merges `patch` into an artifact (validated by GO). */
  updateArtifact(id: string, patch: Partial<IArtifact>): boolean {
    if (!this.db.arts.get(id)) return false
    return this.db.arts.set(id, patch)
  }
  /** Deletes an artifact (it is unequipped first). */
  deleteArtifact(id: string): boolean {
    return !!this.db.arts.remove(id)
  }
  /**
   * GO's duplicate detection: `duplicated` = same artifact (same set, slot,
   * main stat, level and substats), `upgraded` = an existing artifact that
   * `art` is a leveled-up version of. `excludeId` skips the artifact itself.
   */
  findDuplicates(art: IArtifact, excludeId?: string): { duplicated: ICachedArtifact[]; upgraded: ICachedArtifact[] } {
    const ids = excludeId ? this.db.arts.keys.filter((k) => k !== excludeId) : this.db.arts.keys
    return this.db.arts.findDups(art, ids)
  }

  // ---------- weapons ----------

  addWeapon(weapon: Omit<IWeapon, 'location' | 'lock'> & Partial<Pick<IWeapon, 'lock'>>): string | undefined {
    const id = this.db.weapons.new({ ...weapon, location: '', lock: weapon.lock ?? false })
    return this.db.weapons.get(id) ? id : undefined
  }
  /** Level / ascension / refinement / lock (location: use equipWeapon). */
  updateWeapon(id: string, patch: Partial<Omit<IWeapon, 'location' | 'key'>>): boolean {
    if (!this.db.weapons.get(id)) return false
    return this.db.weapons.set(id, patch)
  }
  /** Deletes an unequipped weapon (GO does not delete equipped weapons). */
  deleteWeapon(id: string): boolean {
    return !!this.db.weapons.remove(id)
  }

  // ---------- GOOD ----------

  /** Preview of importing `good` (nothing is changed). */
  diffGood(good: unknown, opts: GoodDiffOptions = {}): GoodDiffResult {
    return diffGood(this.db, good, opts)
  }
  /** Imports `good` with GO's import and the given options, then persists. */
  async applyGood(good: unknown, opts: ApplyGoodOptions = {}): Promise<ApplyGoodResult> {
    const res = applyGood(this.db, good, opts)
    await this.flush()
    return res
  }
  /** GOOD v3 with characters, weapons and artifacts (GO ids kept). */
  exportGood(): ReturnType<typeof exportGood> {
    return exportGood(this.db)
  }

  /** Writes pending changes to IndexedDB. */
  flush(): Promise<void> {
    return this.flushFn ? this.flushFn() : Promise.resolve()
  }

  /** Stops listening to GO (tests / slot switch). */
  dispose(): void {
    for (const off of this.unfollow) off()
    this.anyListeners.clear()
  }

  /** Builds an Inventory over an in-memory or adapter storage. */
  static fromStorage(slot: 1 | 2 | 3 | 4, storage: DBStorage, opts: InventoryOptions = {}): Inventory {
    return new Inventory(new ArtCharDatabase(slot, storage), opts)
  }
}
