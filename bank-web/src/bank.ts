import { PGlite } from '@electric-sql/pglite'
import V1 from '../vendor/migrations/V1__ledger.sql?raw'
import V2 from '../vendor/migrations/V2__reconciliation.sql?raw'
import type { AuditResult, Balances, Bank, Name, PayRequest, PayResult, SqlResult } from './types'
import {
  ApiException, CrashSignal, Session, createAccount, deposit, hash, integrity, runIdempotent, transfer,
} from './ledger'

const NAMES: Name[] = ['sam', 'mia']
const MAX_AMOUNT = 100000
export const MAX_SQL_CHARS = 2000
export const MAX_ROWS = 50

interface Ids { sam: string; mia: string }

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

const dollars = (c: number) => `$${(c / 100).toFixed(2)}`
const cap = (n: Name) => n[0].toUpperCase() + n.slice(1)

async function readBalances(s: Session, ids: Ids): Promise<Balances> {
  const rows = await s.q<{ id: string; balance_minor: unknown }>(
    'SELECT id, balance_minor FROM accounts WHERE id IN ($1, $2)', [ids.sam, ids.mia])
  const by = new Map(rows.map((r) => [r.id, Number(r.balance_minor)]))
  if (!by.has(ids.sam) || !by.has(ids.mia)) throw new Error('An account row is missing from this database. Try: bank reset')
  return { sam: by.get(ids.sam)!, mia: by.get(ids.mia)! }
}

export function cell(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x))
  return String(v)
}

function validate(req: PayRequest): string | null {
  if (!req || !NAMES.includes(req.from) || !NAMES.includes(req.to)) return 'Pick Sam or Mia for both "from" and "to".'
  if (req.from === req.to) return 'Cannot move money to the same account.'
  if (!Number.isInteger(req.amountMinor) || req.amountMinor < 1 || req.amountMinor > MAX_AMOUNT)
    return `The amount must be a whole number of cents from 1 to ${MAX_AMOUNT} (${dollars(MAX_AMOUNT)}).`
  if (typeof req.idempotencyKey !== 'string' || req.idempotencyKey.length < 1)
    return 'An idempotency key is required (1 to 128 characters).'
  if (req.idempotencyKey.length > 128) return 'The idempotency key is too long (128 characters at most).'
  return null
}

/** Runs one statement typed by the visitor, with the terminal's limits. Never leaves a transaction open. */
export async function runVisitorSql(db: PGlite, text: string): Promise<SqlResult> {
  const fail = (error: string): SqlResult => ({ ok: false, columns: [], rows: [], rowCount: 0, error })
  if (typeof text !== 'string' || text.trim() === '') return fail('Type one SQL statement.')
  if (text.length > MAX_SQL_CHARS) return fail(`That statement is too long (${MAX_SQL_CHARS} characters at most).`)
  try {
    const r = await db.query<unknown[]>(text, [], { rowMode: 'array' })
    const columns = r.fields.map((f) => f.name)
    const rows = r.rows.slice(0, MAX_ROWS).map((row) => row.map(cell))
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

export async function createBank(): Promise<Bank> {
  let state = await start()
  let queue: Promise<unknown> = Promise.resolve()
  // One queue: every call waits for the previous one, so statements never interleave on the connection.
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.catch(() => {})
    return next
  }

  async function payNow(req: PayRequest): Promise<PayResult> {
    const trace: string[] = []
    const s = new Session(state.db, trace)
    const invalid = validate(req)
    if (invalid) {
      const balances = await readBalances(new Session(state.db, []), state.ids)
      return { outcome: 'refused', code: 'VALIDATION_FAILED', message: invalid, balances, trace }
    }

    const fromId = state.ids[req.from], toId = state.ids[req.to]
    const amount = req.amountMinor
    let mid: Balances | undefined
    const hooks = req.crash ? {
      afterDebit: async () => {
        mid = await readBalances(s, state.ids) // read inside the transaction: debit written, credit not
        throw new CrashSignal()
      },
    } : {}
    let result: Omit<PayResult, 'balances' | 'trace'>
    try {
      const reply = await runIdempotent(s, req.idempotencyKey, hash('transfer', fromId, toId, amount, 'CAD'),
        async () => ({ status: 201, body: await transfer(s, fromId, toId, amount, 'CAD', hooks) }))
      result = reply.replayed
        ? { outcome: 'replayed', message: 'That payment was already completed with this key, so nothing moved again.' }
        : { outcome: 'paid', message: `${dollars(amount)} moved from ${cap(req.from)} to ${cap(req.to)}.` }
    } catch (e) {
      if (e instanceof CrashSignal) {
        result = {
          outcome: 'crashed', midBalances: mid,
          message: `The payment was cut off halfway: ${dollars(amount)} had left ${cap(req.from)} and had not reached ${cap(req.to)} yet.`,
        }
      } else if (e instanceof ApiException) {
        result = { outcome: 'refused', code: e.code, message: e.message }
      } else {
        result = { outcome: 'refused', code: 'INTERNAL_ERROR', message: `Unexpected error: ${(e as Error).message}` }
      }
    }
    const balances = await readBalances(s, state.ids)
    return { ...result, balances, trace }
  }

  const sqlNow = (text: string) => runVisitorSql(state.db, text)

  return {
    balances: () => serial(() => readBalances(new Session(state.db, []), state.ids)),
    pay: (req) => serial(() => payNow(req)),
    audit: (): Promise<AuditResult> => serial(() => integrity(new Session(state.db, []))),
    sql: (text) => serial(() => sqlNow(text)),
    reset: () => serial(async () => {
      const old = state.db
      state = await start()
      await old.close().catch(() => {})
      return readBalances(new Session(state.db, []), state.ids)
    }),
  }
}
