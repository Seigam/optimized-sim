export interface ScriptOptions {
  iterations: number // default 1000
  swapDelay: number // frames, default 12
  /** Extra text appended to the generated `options` line, e.g. "duration=90". */
  extraOptions?: string
  /**
   * Energy every character starts the simulation with. Absent = `'full'` (gcsim's default). `'empty'`: every
   * generated `char` line (inventory members, Workshop characters) gets `+params=[start_energy=0]`; a `char` line the
   * script writes itself runs as written (add the param there). Storage drops `'full'` when it saves a version.
   */
  startEnergy?: 'full' | 'empty'
}

export interface ScriptVersion {
  n: number // 1, 2, 3 …
  /** gcsl written by the user, EXCLUDING the generated setup lines. */
  rotation: string
  options: ScriptOptions
  note?: string
  createdAt: number
}

export interface Script {
  id: string
  teamId: string
  /** Oldest first; the last entry is the current version. */
  versions: ScriptVersion[]
}

export const defaultScriptOptions: ScriptOptions = { iterations: 1000, swapDelay: 12 }
