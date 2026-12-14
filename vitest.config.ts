import { defineConfig } from 'vitest/config'
import { repoRoot, tsconfigAliases } from './tools/vite/aliases.ts'

export default defineConfig({
  root: repoRoot,
  resolve: { alias: tsconfigAliases() },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'packages/*/src/**/*.test.tsx', 'apps/web/src/**/*.test.ts', 'apps/web/src/**/*.test.tsx'],
    environment: 'node',
    testTimeout: 60_000,
  },
})
