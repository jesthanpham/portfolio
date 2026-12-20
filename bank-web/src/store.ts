// The one database both tabs of the page use: the terminal's bank (bank.ts) and the Database tab (lab.ts).
import { PGlite } from '@electric-sql/pglite'
import V1 from '../vendor/migrations/V1__ledger.sql?raw'
import V2 from '../vendor/migrations/V2__reconciliation.sql?raw'
import type { SqlResult } from './types'
import type { TerminalActivity } from './record'
import { Session, createAccount, deposit, hash, runIdempotent } from './ledger'

export const MAX_SQL_CHARS = 2000
export const MAX_ROWS = 50
const MAX_CELL = 1000
const clip = (s: string) => (s.length > MAX_CELL ? s.slice(0, MAX_CELL) + '\u2026' : s)
const MAX_ACTIVITY = 20

export interface Ids { sam: string; mia: string }

export async function start(): Promise<{ db: PGlite; ids: Ids }> {
  const db = new PGlite() // in memory
  // The ledger's own migrations, unmodified. If a statement fails this throws Postgres's own error.
  await db.exec(V1)
  await db.exec(V2)
  const s = new Session(db, [])
  const ids: Ids = { sam: await createAccount(s, 'Sam', 'CAD'), mia: await createAccount(s, 'Mia', 'CAD') }
  // Seed through the ported deposit path, with an idempotency key like any other money request.
  await runIdempotent(s, 'seed-deposit-sam', hash('deposit', ids.sam, 2000, 'CAD'), async () => ({
    status: 201, body: await deposit(s, ids.sam, 2000, 'CAD'),
  }))
  return { db, ids }
}

export function cell(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x))
  return String(v)
}

/** Runs one statement typed by the visitor, with the terminal's limits. Never leaves a transaction open. */
export async function runVisitorSql(db: PGlite, text: string): Promise<SqlResult> {
  const fail = (error: string): SqlResult => ({ ok: false, columns: [], rows: [], rowCount: 0, error })
  if (typeof text !== 'string' || text.trim() === '') return fail('Type one SQL statement.')
  if (text.length > MAX_SQL_CHARS) return fail(`That statement is too long (${MAX_SQL_CHARS} characters at most).`)
  // Postgres runs on the page itself here, so sleeping would freeze the whole page.
  if (/\bpg_sleep/i.test(text)) return fail('pg_sleep is turned off here, because it would freeze this page.')
  try {
    const r = await db.query<unknown[]>(text, [], { rowMode: 'array' })
    const columns = r.fields.map((f) => f.name)
    const rows = r.rows.slice(0, MAX_ROWS).map((row) => row.map((v) => clip(cell(v))))
    const rowCount = columns.length > 0 ? r.rows.length : (r.affectedRows ?? 0)
    return { ok: true, columns, rows, rowCount }
  } catch (e) {
    const msg = (e as Error).message
    if (/multiple commands/i.test(msg)) return fail('Only one statement at a time, please.')
    return fail(msg)
  } finally {
    // Never leave a transaction open (a lone BEGIN, or a failure inside one).
    await db.query('ROLLBACK').catch(() => {})
  }
}

export class Store {
  private queue: Promise<unknown> = Promise.resolve()
  private activity: TerminalActivity[] = []
  private listener: (() => void) | null = null
  private constructor(public db: PGlite, public ids: Ids) {}

  static async open(): Promise<Store> {
    const { db, ids } = await start()
    return new Store(db, ids)
  }

  /** One queue: every call waits for the previous one, so statements never interleave on the connection. */
  serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn)
    this.queue = next.catch(() => {})
    return next
  }

  async fresh(): Promise<void> {
    const old = this.db
    const { db, ids } = await start()
    this.db = db
    this.ids = ids
    await old.close().catch(() => {})
  }

  /** Remembers something the terminal did, for the Database tab to show. Only the newest few are kept. */
  note(a: TerminalActivity): void {
    this.activity.push(a)
    if (this.activity.length > MAX_ACTIVITY) this.activity.shift()
    this.listener?.()
  }
  takeActivity(): TerminalActivity[] {
    const a = this.activity
    this.activity = []
    return a
  }
  onActivity(fn: () => void): void { this.listener = fn }
}
