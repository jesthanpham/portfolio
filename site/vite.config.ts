import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const bankWeb = fileURLToPath(new URL('../bank-web/src/index.ts', import.meta.url));

export default defineConfig({
  resolve: { alias: { 'bank-web': bankWeb } },
  server: { port: 5199, strictPort: true, fs: { allow: ['..'] } },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  // Two pages: the normal site and the Mac desktop version at /mac.html.
  build: { target: 'es2022', rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), mac: fileURLToPath(new URL('mac.html', import.meta.url)) } } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
});
