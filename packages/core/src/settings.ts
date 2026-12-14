export interface Settings {
  databaseSlot: 1 | 2 | 3 | 4
  engine: {
    mode: 'wasm' | 'server'
    workers: number // 1–30, default 8
    serverUrl: string // default http://localhost:54321
  }
  optimizer: {
    prefilterSize: number // default 200
    itersPerCandidate: number // default 300
    successiveHalving: boolean
  }
  workshop: {
    showUnverified: boolean
    hideBetaInShares: boolean
  }
  ui: {
    numberFormat: 'compact' | 'full'
    reduceMotion: boolean
  }
  runRetentionPerTeam: number // default 20
}

export const defaultSettings: Settings = {
  databaseSlot: 1,
  engine: { mode: 'wasm', workers: 8, serverUrl: 'http://localhost:54321' },
  optimizer: { prefilterSize: 200, itersPerCandidate: 300, successiveHalving: true },
  workshop: { showUnverified: true, hideBetaInShares: true },
  ui: { numberFormat: 'compact', reduceMotion: false },
  runRetentionPerTeam: 20,
}
