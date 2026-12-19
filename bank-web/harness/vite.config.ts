import { defineConfig } from 'vite'
export default defineConfig({
  root: 'harness',
  build: { outDir: '../harness-dist', emptyOutDir: true, target: 'es2022' },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
})
