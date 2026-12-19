// The database demo engine: runs real payments through the ported ledger and records one event per real statement,
// with all four tables and the row locks right after it. Nothing is scripted: tags, rows and values come from the run.
// Separate database from the terminal's bank.
import type { PGlite } from '@electric-sql/pglite'
import type { SqlResult } from './types'
import { cell, runVisitorSql, start } from './bank'
import { ApiException, Session, hash, runIdempotent, transfer } from './ledger'
import type { StatementEvent } from './ledger'

export type TableName = 'accounts' | 'entries' | 'transfers' | 'idempotency_keys'
export interface Grid { columns: string[]; rows: string[][] }
export type Tables = Record<TableName, Grid>
export type Locks = Record<string, 1 | 2>
export interface LabStatement {
  kind: 'statement'
  payment: 1 | 2
  sql: string
  tag: string
  result: Grid
  tables: Tables
  locks: Locks
}
export interface LabWait { kind: 'wait'; payment: 2; tables: Tables; locks: Locks }
export interface LabOutcome {
  kind: 'outcome'; payment: 1 | 2; amountMinor: number; outcome: 'paid' | 'refused'; code?: string; tables: Tables; locks: Locks
}
export type LabEvent = LabStatement | LabWait | LabOutcome
export interface Lab {
  tables(): Promise<Tables>
  payOnce(): Promise<LabEvent[]>
  payTwice(): Promise<LabEvent[]>
  sql(text: string): Promise<SqlResult & { tables: Tables }>
  reset(): Promise<Tables>
}

const ONCE = 500
const TWICE = 1500

const TABLES: { name: TableName; order: string[] }[] = [
  { name: 'accounts', order: ['type', 'name', 'id'] },
  { name: 'entries', order: ['id'] },
  { name: 'transfers', order: ['created_at', 'id'] },
  { name: 'idempotency_keys', order: ['created_at', 'key'] },
]
const emptyGrid = (): Grid => ({ columns: [], rows: [] })

/** Reads all four tables straight from the database (never through a Session, so never an event). Missing table or
 * column: an empty grid, and never a failing statement (that would abort a transaction the run has open). */
async function readTables(db: PGlite): Promise<Tables> {
  const out = {} as Tables
  for (const { name, order } of TABLES) {
    try {
      const cols = (await db.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1
         ORDER BY ordinal_position`, [name])).rows.map((r) => r.column_name)
      if (cols.length === 0) { out[name] = emptyGrid(); continue }
      const by = order.filter((c) => cols.includes(c)).map((c) => `"${c}"`)
      const r = await db.query<unknown[]>(
        `SELECT * FROM "${name}"${by.length ? ` ORDER BY ${by.join(', ')}` : ''}`, [], { rowMode: 'array' })
      out[name] = { columns: r.fields.map((f) => f.name), rows: r.rows.map((row) => row.map(cell)) }
    } catch {
      out[name] = emptyGrid()
    }
  }
  return out
}

function toGrid(fields: { name: string }[], rows: Record<string, unknown>[]): Grid {
  if (fields.length === 0) return emptyGrid()
  const columns = fields.map((f) => f.name)
  return { columns, rows: rows.map((r) => columns.map((c) => cell(r[c]))) }
}

function tagOf(e: StatementEvent): string {
  const verb = e.sql.trimStart().split(/\s+/)[0].toUpperCase()
  if (verb === 'SELECT') return `SELECT ${e.rows.length}`
  if (verb === 'INSERT') return `INSERT 0 ${e.affectedRows ?? 0}`
  if (verb === 'UPDATE' || verb === 'DELETE') return `${verb} ${e.affectedRows ?? 0}`
  return verb // BEGIN, COMMIT, ROLLBACK
}

/** The account id a `SELECT ... WHERE id = '<id>' FOR UPDATE` statement locked, if it is one. */
function lockedId(sql: string): string | null {
  const m = /^SELECT .* WHERE id = '([^']*)' FOR UPDATE$/.exec(sql)
  return m ? m[1] : null
}

export async function createLab(): Promise<Lab> {
  let state = await start()
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.catch(() => {})
    return next
  }
  let runs = 0
  const keyFor = () => `lab-${++runs}`

  /** Records the events of one or two payments on one database. */
  function recorder(db: PGlite, twice: boolean) {
    const events: LabEvent[] = []
    let locks: Locks = {}
    let holder: 1 | 2 = 1
    let forUpdates = 0
    const observer = async (e: StatementEvent) => {
      const verb = e.sql.trimStart().split(/\s+/)[0].toUpperCase()
      const id = lockedId(e.sql)
      if (id !== null && e.rows.length > 0) locks = { ...locks, [id]: holder }
      if (verb === 'COMMIT' || verb === 'ROLLBACK') {
        locks = Object.fromEntries(Object.entries(locks).filter(([, p]) => p !== holder)) as Locks
      }
      const tables = await readTables(db)
      events.push({
        kind: 'statement', payment: holder, sql: e.sql, tag: tagOf(e),
        result: toGrid(e.fields, e.rows), tables, locks: { ...locks },
      })
      if (id !== null) forUpdates++
      if (twice && holder === 1 && id !== null && forUpdates === 2) {
        events.push({ kind: 'wait', payment: 2, tables, locks: { ...locks } })
      }
    }
    return {
      events, observer,
      begin(n: 1 | 2) { holder = n; forUpdates = 0 },
      async outcome(payment: 1 | 2, amountMinor: number, outcome: 'paid' | 'refused', code?: string) {
        const o: LabOutcome = { kind: 'outcome', payment, amountMinor, outcome, tables: await readTables(db), locks: { ...locks } }
        if (code) o.code = code
        events.push(o)
      },
    }
  }

  /** Runs one payment Sam -> Mia; returns the refusal code, or null when it was paid. Any other failure throws. */
  async function runPayment(
    rec: ReturnType<typeof recorder>, n: 1 | 2, ids: { sam: string; mia: string }, amount: number,
  ): Promise<string | null> {
    const { db } = state
    const s = new Session(db, [], rec.observer)
    rec.begin(n)
    try {
      const reply = await runIdempotent(s, keyFor(), hash('transfer', ids.sam, ids.mia, amount, 'CAD'),
        async () => ({ status: 201, body: await transfer(s, ids.sam, ids.mia, amount, 'CAD') }))
      if (reply.replayed) throw new Error('This payment key had already been used in the database, so nothing ran.')
      await rec.outcome(n, amount, 'paid')
      return null
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {}) // never leave a transaction open
      if (e instanceof ApiException && e.code === 'INSUFFICIENT_FUNDS') {
        await rec.outcome(n, amount, 'refused', e.code)
        return e.code
      }
      if (e instanceof ApiException) {
        throw new Error(`The payment could not run on this data (${e.code}: ${e.message}). Press Reset to restore the database.`)
      }
      throw new Error(`The payment could not run: ${(e as Error).message}. Press Reset to restore the database.`)
    }
  }

  async function onceNow(): Promise<LabEvent[]> {
    const rec = recorder(state.db, false)
    await runPayment(rec, 1, state.ids, ONCE)
    return rec.events
  }

  async function freshState() {
    const old = state.db
    state = await start()
    await old.close().catch(() => {})
  }

  async function twiceNow(): Promise<LabEvent[]> {
    await freshState()
    const rec = recorder(state.db, true)
    const first = await runPayment(rec, 1, state.ids, TWICE)
    if (first !== null) throw new Error('Payment 1 was expected to be paid but it was refused')
    const second = await runPayment(rec, 2, state.ids, TWICE)
    if (second !== 'INSUFFICIENT_FUNDS') throw new Error('Payment 2 was expected to be refused but it went through')
    return rec.events
  }

  return {
    tables: () => serial(() => readTables(state.db)),
    payOnce: () => serial(onceNow),
    payTwice: () => serial(twiceNow),
    sql: (text) => serial(async () => {
      const r = await runVisitorSql(state.db, text)
      return { ...r, tables: await readTables(state.db) }
    }),
    reset: () => serial(async () => { await freshState(); return readTables(state.db) }),
  }
}
