# Database demo, tech tags and project info windows

Asked for on 2026-12-19: a live, very readable demo of the SQL database and its locking for people who don't code; the
technologies as tags under each project; an explanation of each project that only shows when you click its name, like macOS.

**Changed later the same day:** the demo is now the Database tab of the Mac window, next to the Terminal tab, not its own section.
It uses the window's dark look and fixed height. Part 2's heading and layout below describe the first version.

## Rules
- Plain words. No invented claims or numbers. Never fake a result: every table value and SQL line comes from the real run.
- No new dependencies. Vanilla TypeScript. Match the "Paper" look in `site/src/style.css`. The terminal must keep working as is.
- Nothing downloads Postgres until the visitor presses a demo button.
- Keyboard, screen reader, 360px wide phones and `prefers-reduced-motion` all work.
- Do not commit, push or deploy. Touch only the files listed for your part.

## Approach
PGlite (Postgres in the browser) has one connection, so two sessions can't block each other in it. Considered: a scripted
animation (rejected: fake), a server (rejected: the site has none). Chosen: run the payment for real, record the tables after
each step, then let the visitor play the recording forwards and backwards. Payment 2 is queued by the page, and the caption says so.

## Part 1: bank-web (`bank-web/src/lab.ts`, small hooks in `ledger.ts`, export from `index.ts`, `bank-web/test/lab.test.ts`)
```ts
export type LabStepId = 'arrive' | 'claim' | 'lock' | 'wait' | 'check' | 'debit' | 'credit' | 'history' | 'save'
  | 'lock2' | 'refused'
export type LabPaymentStatus = 'arrived' | 'working' | 'waiting' | 'paid' | 'refused'
export interface LabAccount { name: 'Sam' | 'Mia'; balanceMinor: number; lockedBy: 1 | 2 | null }
export interface LabEntry { id: number; name: 'Sam' | 'Mia'; amountMinor: number; balanceAfterMinor: number }
export interface LabPayment { n: 1 | 2; amountMinor: number; status: LabPaymentStatus }
export interface LabStep {
  id: LabStepId
  payment: 1 | 2               // which payment this step is about
  sql: string[]                // the statements this step really ran, from the trace; [] if none
  accounts: LabAccount[]       // Sam then Mia, read inside the transaction at this moment
  entries: LabEntry[]          // Sam's and Mia's ledger lines, oldest first, read at this moment
  payments: LabPayment[]
}
export interface Lab {
  payOnce(): Promise<LabStep[]>   // Sam -> Mia 500 on the current state
  payTwice(): Promise<LabStep[]>  // fresh database, then two Sam -> Mia payments of 1500 each
}
export function createLab(): Promise<Lab>   // its own database: Sam 2000, Mia 0. Separate from the terminal's bank.
```
- `payOnce`: arrive, claim, lock, check, debit, credit, history, save. If Sam is short: arrive, claim, lock, refused.
- `payTwice`: arrive (both `arrived`), lock (1), wait (2 is `waiting`), check, debit, credit, history, save, lock2, refused.
  Payment 2 runs for real after payment 1 commits and is refused by the real check with INSUFFICIENT_FUNDS.
- Step SQL: arrive BEGIN; claim the INSERT on idempotency_keys; lock the two `SELECT ... FOR UPDATE`; check []; debit the
  transfers INSERT and the first balance UPDATE; credit the second UPDATE; history the two entries INSERTs; save the
  idempotency_keys UPDATE and COMMIT; refused ROLLBACK. In `payTwice` the `claim` statement goes with `lock` / `lock2`,
  along with payment 2's BEGIN for `lock2`. `wait` is [] because nothing ran.
- `lockedBy` is set from the moment the lock is taken until COMMIT or ROLLBACK. At `save` and `refused` the locks are open.
- Snapshot reads must not appear in `sql`. The order of statements and the behaviour of `ledger.ts` must not change.
- Calls are queued so they never interleave.

## Part 2: demo UI (`site/src/lab/lab.ts`, `site/src/lab/lab.css`, `site/tests/lab.test.ts`, adapter `site/src/adapters/lab.ts`)
`export function mountLab(root: HTMLElement, load?: () => Promise<Lab>): void`. Builds its own markup inside `<section id="lab">`.
Heading "See inside the bank’s database", text "Watch real database tables change while money moves, one step at a time."
Buttons: "Send one payment", "Send two at the same time". Panel (hidden until a run starts), top to bottom:
1. "Step 3 of 8" and the plain sentence for the step, large. A hidden copy outside the panel is the polite live region.
2. One card per payment: "Payment 1", "$15.00 from Sam to Mia", status word (Arrived, In progress, Waiting, Paid, Refused).
3. Table "Accounts": Person, Money, Lock. A locked row is tinted amber with a padlock drawing and "Locked by payment 1"; else "Unlocked".
   A money cell that changed since the previous step is highlighted, green for up, red for down, with the old value struck through.
4. Table "History": Person, Change (+$5.00 / -$5.00), Money after. New lines are highlighted.
5. "The SQL that just ran": the real statements, monospace on the terminal's dark colour, with `FOR UPDATE`, `COMMIT`,
   `ROLLBACK`, `BEGIN` marked. If none: "No SQL in this step."
6. Back, Pause/Play, Next. It plays by itself, about 3 seconds a step, stops at the end. Back or Next pauses it. With reduced
   motion it starts paused. A new run cancels the old one. The panel's height must not jump between steps.
Colour is never the only signal: words and symbols carry it too. Loading says "Starting a Postgres database in your browser...";
failure says "The database could not start in this browser." and the buttons work again.
Caption: "Slowed down so you can follow it. This browser database takes one connection, so the page makes payment 2 wait.
In the real ledger, Postgres does."

Sentences ($ amounts come from the step's data):
| id | sentence |
|---|---|
| arrive, one | Sam sends Mia $5.00. |
| arrive, two | Two payments of $15.00 from Sam arrive at the same moment. Sam only has $20.00. |
| claim | The payment gets a receipt number, so sending it again can’t pay twice. |
| lock | Both accounts are locked for payment 1. No other payment can touch them. |
| wait | Payment 2 needs Sam’s account too. It’s locked, so payment 2 has to wait. |
| check | Sam has $20.00. That’s enough, so the payment can go ahead. |
| debit | $5.00 leaves Sam’s account. Nothing is final yet. |
| credit | $5.00 arrives in Mia’s account. |
| history | Both moves go in the history: one minus, one plus. Together they make zero. |
| save | Everything is saved in one go, and the accounts unlock. |
| lock2 | Now it’s payment 2’s turn. It locks the accounts and sees the new balance: $5.00. |
| refused, two | $5.00 isn’t enough for $15.00, so payment 2 is refused. The same money was never spent twice. |
| refused, one | Sam has only $0.00 left, so the payment is refused and nothing changes. |

## Part 3: tags and info windows (`site/index.html`, `site/src/style.css`, `site/src/projects/*`, `site/tests/projects.test.ts`)
- All five projects show tags for their technologies under the name. Existing taglines, links and demo buttons stay.
- Each project name becomes a button (inside its heading where it has one) with a small drawn info symbol so it looks clickable.
- Clicking opens a native `<dialog>` styled as a light macOS window: title bar with the red/yellow/green dots, name as title.
  It grows from the clicked name. The red dot is the real close button (label "Close"); Esc and clicking outside also close;
  focus returns to the name. On phones it fits the screen and scrolls inside. The yellow and green dots are decoration.
- Window content: What it is; How it works (3 or 4 short points); Built with (each technology and what it does here); links.
- Content lives in one typed file, `site/src/projects/content.ts`, and the tags on the page come from that same list.
  The page's tags must be in the HTML at build time or drawn at load without a layout jump.
