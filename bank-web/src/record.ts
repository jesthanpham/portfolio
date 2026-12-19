// Records what really ran: one event per statement, with all four tables and the row locks right after it.
import type { PGlite } from '@electric-sql/pglite'
import type { SqlResult } from './types'
import type { StatementEvent } from './ledger'
import { cell } from './store'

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
  kind: 'outcome'; payment: 1 | 2; amountMinor: number; from: string; outcome: 'paid' | 'refused' | 'replayed' | 'crashed'; code?: string; tables: Tables; locks: Locks
}
export type LabEvent = LabStatement | LabWait | LabOutcome
/** Something the visitor did in the terminal. `label` says what, in plain words. */
export type TerminalActivity =
  | { kind: 'payment'; label: string; events: LabEvent[] }
  | { kind: 'audit'; label: string; events: LabEvent[] }
  | { kind: 'sql'; label: string; sql: string; result: SqlResult; before: Tables }
  | { kind: 'reset'; label: string }

const TABLES: { name: TableName; order: string[] }[] = [
  { name: 'accounts', order: ['type', 'name', 'id'] },
  { name: 'entries', order: ['id'] },
  { name: 'transfers', order: ['created_at', 'id'] },
  { name: 'idempotency_keys', order: ['created_at', 'key'] },
]
const emptyGrid = (): Grid => ({ columns: [], rows: [] })

/** Reads all four tables straight from the database (never through a Session, so never an event). Missing table or
 * column: an empty grid, and never a failing statement (that would abort a transaction the run has open). */
export async function readTables(db: PGlite): Promise<Tables> {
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

/** Records the events of one or two payments on one database. */
export function recorder(db: PGlite, twice: boolean) {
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
    async outcome(payment: 1 | 2, amountMinor: number, from: string, outcome: LabOutcome['outcome'], code?: string) {
      const o: LabOutcome = { kind: 'outcome', payment, amountMinor, from, outcome, tables: await readTables(db), locks: { ...locks } }
      if (code) o.code = code
      events.push(o)
    },
  }
}
