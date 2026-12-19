# Portfolio site: build spec

One quiet page for Benz Pham. Its one showpiece is a Mac-style terminal where visitors run two
real projects with nothing to install: the Payments Ledger (`bank`) and the Query Cost Predictor (`qpc`).
The approved look and behaviour is `design/sample.html` (open it in a browser). Match it.

## Rules for everyone
- Work only inside your own folder (below). Never edit `/Users/jp/Dev/payments-ledger` or
  `/Users/jp/Dev/query-price-check`; read them freely.
- Do not `git commit`, do not push, do not deploy, do not create accounts.
- Never fake a result. If something real can't be done, stop and report it.
- Plain B2 English in all user-facing text. No invented claims or numbers.
- Node 24, npm, TypeScript, ES modules. Tests with vitest. Keep dependencies few.

## Layout
```
portfolio/
  design/        approved sample + fonts (read only)
  site/          Cook 1: the page and terminal (Vite, vanilla TypeScript, no framework)
  qpc-web/       Cook 2: the real qpc CLI bundled to run in a browser
  bank-web/      Cook 3: the ledger's database rules and transfer logic, running in the browser
```

## Terminal commands (final behaviour)
```
help                                   list commands
clear                                  empty the screen
ls                                     list the sample query files
cat <file>                             print a sample query
qpc <args...>                          the real qpc CLI (estimate, check, --max, --json, --query, --help)
bank                                   show Sam's and Mia's balances
bank pay <from> <to> <dollars>         move fake money (names: sam, mia). Flags: --crash, --show
bank retry                             send the last payment again with the same idempotency key
bank audit                             ask the ledger to re-check its books
bank reset                             start over with fresh accounts
bank sql "<statement>"                 run one SQL statement on your own copy of the ledger database
```
Unknown command: `zsh: command not found: <name>` then `Try: help`.
`--show` also prints the SQL statements the payment ran.
On page load the terminal types `help` by itself. Nothing on this site calls a server. Prompt: `visitor@benzpham ~ %`.

## Contract A: qpc-web (Cook 2 provides, site consumes)
`qpc-web/dist/qpc-web.js` is one ES module (no Node builtins left in it) with `qpc-web/dist/qpc-web.d.ts`:
```ts
export interface QpcResult { lines: { stream: 'out' | 'err'; text: string }[]; code: number }
/** Runs the real CLI. `files` is the in-memory disk: path -> contents. Never throws. */
export function runQpc(argv: string[], files: Record<string, string>): QpcResult
/** The four example queries from query-price-check/examples/queries, keyed by bare file name. */
export const SAMPLE_FILES: Record<string, string>
export const QPC_VERSION: string
```
`--schema` is not supported in the browser (the schema file is 6.9 MB): it must print one clear line saying so.

## Contract B: bank-web (Cook 3 provides, site consumes)
The bank runs entirely in the visitor's browser: no server. `bank-web/` is a TypeScript source package the
site imports through a Vite alias (`bank-web` -> `../bank-web/src/index.ts`). It runs real Postgres in the
browser (PGlite) loaded with the ledger's own, unmodified migration files, plus a TypeScript port of the Java
transfer logic. State lives in memory and resets on page reload.
```ts
export type Name = 'sam' | 'mia'
export interface Balances { sam: number; mia: number }            // cents
export interface PayRequest { from: Name; to: Name; amountMinor: number; idempotencyKey: string; crash?: boolean }
export interface PayResult {
  outcome: 'paid' | 'replayed' | 'refused' | 'crashed'
  message: string            // plain sentence; for 'refused' the reason, for 'crashed' what had happened when it stopped
  code?: string              // ledger error code for 'refused', e.g. INSUFFICIENT_FUNDS
  midBalances?: Balances     // 'crashed' only: balances read inside the transaction just before it was abandoned
  balances: Balances         // balances after everything settled
  trace: string[]            // the SQL statements that ran, in order, one per entry
}
export interface AuditResult { ok: boolean; checks: { name: string; violations: number }[] }
export interface SqlResult { ok: boolean; columns: string[]; rows: string[][]; rowCount: number; error?: string }
export interface Bank {
  balances(): Promise<Balances>
  pay(req: PayRequest): Promise<PayResult>
  audit(): Promise<AuditResult>
  sql(text: string): Promise<SqlResult>   // one raw statement against the visitor's own database
  reset(): Promise<Balances>              // fresh database, Sam 2000, Mia 0
}
/** Starts Postgres, runs the migrations, opens Sam (2000 cents) and Mia (0). Never rejects for bad input. */
export function createBank(): Promise<Bank>
```
`retry` is not a method: the site calls `pay` again with the same request and no `crash`.

## Site adapters (Cook 1 writes, head chef wires)
`site/src/adapters/qpc.ts` exports `runQpc`, `SAMPLE_FILES`, `QPC_VERSION` with Contract A's types, as a stub
returning scripted output for now. `site/src/adapters/bank.ts` exports `getBank(): Promise<Bank>` with Contract B's types: it lazily imports
`bank-web` the first time a bank command runs (so the Postgres download only happens then) and caches it.
