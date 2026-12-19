# bank-web

The payments ledger's database rules and transfer logic, running in the browser (no server).

- Real Postgres via PGlite (WebAssembly), loaded with the ledger's own migrations in `vendor/migrations/` (unmodified copies).
- `src/ledger.ts` is a step-for-step TypeScript port of the Java `LedgerService`, `Idempotency` and `IntegrityController`.
- `src/index.ts` exports `createBank()` (see Contract B in `../docs/spec.md`).
- `npm test` runs the tests in Node; `npx tsc --noEmit` type-checks.
- `npm run harness:build` builds a small Vite page (`harness/`) into `harness-dist/` to prove it works in a browser build.
- State is in memory and is lost on reload; `reset()` builds a fresh database.
