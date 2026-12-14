// Public types of @osim/gcsl-editor.

/** The generated, read-only part of the config (from @osim/config-gen buildTeamConfig). */
export interface LockedConfig {
  /** full generated config (GeneratedConfig.text) */
  text: string
  /** 1-based, inclusive line ranges of the regions in `text` */
  regions: Record<'setup' | 'experiment' | 'options' | 'rotation', { from: number; to: number }>
  /** line → where it comes from, e.g. "Enemy: Abyss 12-3 twins" */
  lineSources?: Record<number, string>
}

export type IssueSeverity = 'error' | 'warning' | 'info'

export interface EditorIssue {
  /** doc line (full-config numbering); 0 = no position (not drawn in the editor) */
  line: number
  column?: number
  message: string
  severity: IssueSeverity
  source?: string
}

export interface EditorCharacter {
  /** gcsim key used in the config, e.g. "raiden", "osimcustom1" */
  key: string
  /** display name, e.g. "Raiden Shogun" */
  name: string
  /** GO element key ("electro") */
  element?: string
  /** other keys that refer to the same character (e.g. "raidenshogun") */
  aliases?: string[]
}

export interface CursorContext {
  /** doc line of the cursor */
  line: number
  /** character of the statement at the cursor */
  character: EditorCharacter | null
  inRotation: boolean
}

export interface ActionDetail {
  detail?: string
  tone?: 'muted' | 'warn'
}
