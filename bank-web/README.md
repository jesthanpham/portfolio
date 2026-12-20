# bank-web

The payments ledger's database rules and transfer logic, running in the browser with no server.

- Real Postgres via PGlite (WebAssembly), loaded with the ledger's own migrations in `vendor/migrations/` (unmodified copies).
- `src/ledger.ts` is a step-for-step TypeScript port of the Java `LedgerService`, `Idempotency` and `IntegrityController`.
- `src/index.ts` exports `createBank()` for the terminal, `createLab()` for the Database tab and `createDatabase()` for both on one database.
- `npm test` runs the tests in Node; `npx tsc --noEmit` type-checks.
- `npm run harness:build` builds a small Vite page (`harness/`) into `harness-dist/` to prove it works in a browser build.
- What differs from the Java service: the payment code is a port, a crash is an exception thrown halfway (so it shows rollback, not recovery from a killed process), and there is one connection, so the wait in "Run two at once" is staged by the page. The Java repository tests real crashes and real lock waits.
- State is in memory and is lost on reload; `reset()` builds a fresh database.
