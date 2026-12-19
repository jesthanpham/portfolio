import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// FLIP THIS: false = small in-memory stand-in bank, true = the real bank-web package (PGlite) in ../bank-web.
const USE_REAL_BANK = true;

const real = fileURLToPath(new URL('../bank-web/src/index.ts', import.meta.url));
const stub = fileURLToPath(new URL('./src/adapters/bank-stub.ts', import.meta.url));

// Where this build will be served. index.html is written for the Cloudflare address; other hosts set SITE_URL.
const CLOUDFLARE_URL = 'https://portfolio.benzpham.workers.dev/';
const siteUrl = new URL(process.env.SITE_URL ?? CLOUDFLARE_URL);
if (!siteUrl.pathname.endsWith('/')) siteUrl.pathname += '/';

export default defineConfig({
  base: siteUrl.pathname,
  plugins: [{ name: 'site-url', transformIndexHtml: (html) => html.replaceAll(CLOUDFLARE_URL, siteUrl.href) }],
  resolve: { alias: { 'bank-web': USE_REAL_BANK && existsSync(real) ? real : stub } },
  server: { port: 5199, strictPort: true, fs: { allow: ['..'] } },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2022' },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
});
