import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const bankWeb = fileURLToPath(new URL('../bank-web/src/index.ts', import.meta.url));

export default defineConfig({
  resolve: { alias: { 'bank-web': bankWeb } },
  server: { port: 5199, strictPort: true, fs: { allow: ['..'] } },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  // Two pages: the Mac desktop is the home page; the earlier plain page stays at /classic.html.
  build: { target: 'es2022', rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), classic: fileURLToPath(new URL('classic.html', import.meta.url)) } } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
});
