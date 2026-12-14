import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { repoRoot, tsconfigAliases } from '../../tools/vite/aliases.ts'

export default defineConfig(({ mode }) => ({
  // GO sources read process.env['NODE_ENV'] at module load (common/util isDev, gi/uidata).
  // GO's own Vite config defines it; this covers the main thread and workers alike.
  define: { 'process.env': JSON.stringify({ NODE_ENV: mode === 'production' ? 'production' : 'development' }) },
  root: resolve(repoRoot, 'apps/web'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: tsconfigAliases() },
  server: {
    port: 5317,
    strictPort: true,
    // GO sources live outside apps/web; allow the whole project folder.
    fs: { allow: [repoRoot] },
  },
  worker: { format: 'es' },
  build: {
    outDir: resolve(repoRoot, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
}))
