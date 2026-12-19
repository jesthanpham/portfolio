import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const bankWeb = fileURLToPath(new URL('../bank-web/src/index.ts', import.meta.url));

export default defineConfig(({ command }) => ({
  // GitHub Pages serves the site from https://jesthanpham.github.io/portfolio/
  base: command === 'build' ? '/portfolio/' : '/',
  resolve: { alias: { 'bank-web': bankWeb } },
  server: { port: 5199, strictPort: true, fs: { allow: ['..'] } },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2022' },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
}));
