import type { MemberKey } from './team'

/** Everything a run depended on; when any part changes the run is "out of date". */
export interface InputFingerprint {
  /** member → digest of character + weapon + 5 artifact states */
  characters: Partial<Record<MemberKey, string>>
  scriptHash: string
  /** Workshop item id → version */
  workshop: Record<string, number>
  engineVersion: string
  /** member → digest of its set override (Team.setOverrides); missing = as equipped (older runs have none) */
  setOverrides?: Partial<Record<MemberKey, string>>
  /** member → digest of its weapon override (Team.weaponOverrides); missing = as equipped (older runs have none) */
  weaponOverrides?: Partial<Record<MemberKey, string>>
}

export interface StatSummary {
  mean: number
  sd: number
  min: number
  max: number
  q1?: number
  q2?: number
  q3?: number
}

export interface CharacterRunSummary {
  key: string // gcsim key as it appears in the result
  member?: MemberKey
  dps: StatSummary
  /** 0–1 share of team DPS */
  share: number
}

/** Small summary kept with every run; screens read this, not the full result. */
export interface RunSummary {
  teamDps: StatSummary
  characters: CharacterRunSummary[]
  /** element name → DPS */
  elements: Record<string, number>
  durationS: number
  iterations: number
  /** e.g. "Xingqiu burst waited for energy in 8 of 1000 iterations" */
  warnings: string[]
}

export interface Run {
  id: string
  teamId: string
  scriptVersion: number
  fingerprint: InputFingerprint
  engine: { version: string }
  /** Full gcsl text sent to the engine. */
  config: string
  summary: RunSummary
  /** Key into the run_results table (full SimulationResult JSON). */
  resultRef: string
  sampleRef?: string
  seed: string
  iterations: number
  createdAt: number
  /** 'manual' runs show in history; 'optimizer' runs are internal. */
  origin: 'manual' | 'optimizer' | 'compare'
}

/** Why a run no longer matches the current inputs. Empty = up to date. */
export type StaleReason =
  | { kind: 'character'; member: MemberKey; text: string } // also a changed set override
  | { kind: 'script'; text: string }
  | { kind: 'workshop'; itemId: string; text: string }
  | { kind: 'engine'; text: string }
