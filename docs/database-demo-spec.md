# The Database tab

The Mac window has two tabs: Terminal and Database. The Database tab shows the ledger's real database with nothing hidden: the
tables as stored, every query a payment runs, and what Postgres answered. An earlier version with cards and big sentences was
rejected by the owner: "the point was for the database to be transparent with sql queries and values".

## One database, two tabs
The terminal's `bank` commands and the Database tab use the same database (`createDatabase()` in `bank-web/src/index.ts`, `store.ts`).
What the terminal runs is recorded the same way and printed in the Database tab the next time it is open, at once, under
`-- from the terminal: Sam pays Mia 500 cents`, with every changed value highlighted. `bank` shows what the Database tab did.
Reset in either tab resets both. "Run two at once" uses the data as it is: whoever has more pays an amount that fits once, not twice.
The types in `bank-web/src/record.ts` and `lab.ts` are the current contract; the block below is the first version.

## Rules
- Show real names and raw values: `balance_minor` 2000, not "$20.00". No cards, captions, slogans or invented text in the results.
- Never fake a result. Every statement, command tag, row and table value comes from the run.
- No new dependencies. Vanilla TypeScript. The terminal and the info windows keep working as they are.
- Postgres downloads only when the visitor first opens the Database tab.
- Keyboard, screen reader, 360px phones and `prefers-reduced-motion` all work. Text goes in with textContent.

PGlite has one connection, so two sessions can't block each other in it. Payments are run for real and recorded statement by
statement, then played into the console. The page holds payment 2 back until payment 1 commits, and the console says so.

## Engine (`bank-web/src/lab.ts`)
```ts
export type TableName = 'accounts' | 'entries' | 'transfers' | 'idempotency_keys'
export interface Grid { columns: string[]; rows: string[][] }          // every column, in the table's own order, as text; NULL for null
export type Tables = Record<TableName, Grid>
export interface LabStatement {
  kind: 'statement'
  payment: 1 | 2
  sql: string                  // as run, values filled in
  tag: string                  // Postgres's command tag: BEGIN, INSERT 0 1, SELECT 1, UPDATE 1, COMMIT, ROLLBACK
  result: Grid                 // the rows it returned; columns [] when it returns none
  tables: Tables               // all four tables right after this statement, read inside the same transaction
  locks: Record<string, 1 | 2> // account id -> the payment holding its row lock right after this statement
}
export interface LabWait { kind: 'wait'; payment: 2; tables: Tables; locks: Record<string, 1 | 2> }
export interface LabOutcome { kind: 'outcome'; payment: 1 | 2; amountMinor: number; outcome: 'paid' | 'refused'; code?: string; tables: Tables; locks: Record<string, 1 | 2> }
export type LabEvent = LabStatement | LabWait | LabOutcome
export interface Lab {
  tables(): Promise<Tables>
  payOnce(): Promise<LabEvent[]>    // Sam -> Mia 500 on the current data
  payTwice(): Promise<LabEvent[]>   // two payments on the current data, see above
  sql(text: string): Promise<SqlResult & { tables: Tables }>  // one statement typed by the visitor, same limits as the terminal's `bank sql`
  reset(): Promise<Tables>
}
export function createLab(): Promise<Lab>
```
Row order: accounts by type then name (customers first), entries by id, transfers and idempotency_keys by created_at then key/id.
payTwice order: payment 1 up to and including its second `FOR UPDATE`, then one `wait`, the rest of payment 1, its outcome, then
all of payment 2 and its outcome (refused, INSUFFICIENT_FUNDS, by the real check).
A row is locked from its own `SELECT ... FOR UPDATE` until that payment's COMMIT or ROLLBACK.

## Screen (`site/src/lab/lab.ts`, `lab.css`), inside the 430px dark pane, monospace like the terminal
1. Toolbar: the four table names as small tabs on the left (accounts open first, each with its row count); on the right the buttons
   "Run a payment", "Run two at once", "Reset", and "Pause"/"Resume" while a recording plays.
2. Table area, about 150px high, scrolls both ways inside itself: the open table with its real column names in a sticky header and raw
   values. UUIDs, hashes and JSON are cut with an ellipsis, with the full value in `title`. Numbers align right. A locked account row
   is amber with a padlock and "payment 1" beside the id. A cell that the last statement changed is highlighted, and so is a new row.
   During a run the area opens the table the statement changed or locked, unless the visitor picked a table during that run.
3. Console, the rest of the height, scrolls like the terminal: prompt `ledger=#`. Each statement prints as it ran, with SQL keywords
   coloured and `FOR UPDATE`, `COMMIT`, `ROLLBACK` strongest, then its rows as a psql-style text table and its tag, like `UPDATE 1`.
   In a two-payment run each statement is prefixed `payment 1` or `payment 2` in two colours.
   Short dim SQL comments, so people who don't code can follow, before the statement they explain:
   `-- start a transaction: all of it is saved, or none of it` (BEGIN)
   `-- save a unique key, so a retry can't pay twice` (INSERT idempotency_keys)
   `-- lock both accounts, so no other payment can use them` (first FOR UPDATE)
   `-- record the transfer` (INSERT transfers)
   `-- take 500 cents from Sam` / `-- give 500 cents to Mia` (the two balance UPDATEs; amount from the run)
   `-- write the history: one minus, one plus` (first INSERT entries)
   `-- keep the reply with the key` (UPDATE idempotency_keys)
   `-- save everything at once and release the locks` (COMMIT)
   wait: `-- payment 2 needs Sam's row, but payment 1 has locked it, so it waits` then
   `-- (this browser database has one connection, so the page holds payment 2 back; in the real ledger, Postgres does)`
   refused: before ROLLBACK, `-- Sam has 500 cents and needs 1500: refused, INSUFFICIENT_FUNDS` (numbers from the run)
4. The last line is a real input after `ledger=#`. Enter runs the visitor's SQL on this database, prints it and the result or Postgres's
   error, and refreshes the tables. Up and Down recall earlier statements. Placeholder: `SELECT * FROM accounts;`
Playback: one statement about every 900ms, a longer pause (2.5s) at `wait`. Reduced motion prints everything at once. Typing SQL, Reset or
a new run during playback first prints the rest at once. Leaving the tab pauses; coming back shows "Resume".
