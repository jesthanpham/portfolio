import type { AuditResult, Balances, Bank, CheatResult, Name, SqlResult, PayRequest, PayResult } from './types'
import { ApiException, CrashSignal, Session, hash, integrity, runIdempotent, transfer } from './ledger'
import { readTables, recorder } from './record'
import { runVisitorSql } from './store'
import type { Ids, Store } from './store'

const NAMES: Name[] = ['sam', 'mia']
const MAX_AMOUNT = 100000

export const CHEAT_SQL = "UPDATE accounts SET balance_minor = 999999 WHERE name = 'Sam'"
/** Puts Sam's balance back to what his payment history adds up to: the same sum the audit checks. */
export const REPAIR_SQL = `UPDATE accounts SET balance_minor =
  (SELECT sum(amount_minor) FROM entries
   WHERE account_id = accounts.id)
WHERE name = 'Sam'`

const dollars = (c: number) => `$${(c / 100).toFixed(2)}`
const cap = (n: Name) => n[0].toUpperCase() + n.slice(1)

async function readBalances(s: Session, ids: Ids): Promise<Balances> {
  const rows = await s.q<{ id: string; balance_minor: unknown }>(
    'SELECT id, balance_minor FROM accounts WHERE id IN ($1, $2)', [ids.sam, ids.mia])
  const by = new Map(rows.map((r) => [r.id, Number(r.balance_minor)]))
  if (!by.has(ids.sam) || !by.has(ids.mia)) throw new Error('An account row is missing from this database')
  if ([...by.values()].some((v) => !Number.isSafeInteger(v))) throw new Error('a balance is too big to show')
  return { sam: by.get(ids.sam)!, mia: by.get(ids.mia)! }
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

/** The terminal's bank, on the shared database. */
export function bankOn(store: Store): Bank {
  /** The audit without a note for the Database tab. Tables too broken to check count as not intact. */
  const intact = () => integrity(new Session(store.db, [])).then((a) => a.ok, () => false)

  async function sqlNow(text: string): Promise<SqlResult> {
    const before = await readTables(store.db)
    const result = await runVisitorSql(store.db, text)
    store.note({ kind: 'sql', label: 'your SQL', sql: text, result, before })
    return result
  }

  /** Fakes Sam's balance, lets the audit catch it, and puts it back. One queued job, so nothing can spend the money in between. */
  async function cheatNow(): Promise<CheatResult | null> {
    if (!(await intact())) return null
    const read = () => readBalances(new Session(store.db, []), store.ids)
    const out: CheatResult = { fakeSql: CHEAT_SQL, repairSql: REPAIR_SQL, fake: await sqlNow(CHEAT_SQL), intact: false }
    if (out.fake.ok && out.fake.rowCount > 0) {
      try {
        out.faked = await read()
        out.audit = await auditNow()
      } catch (e) {
        out.error = (e as Error).message
      }
      out.repair = await sqlNow(REPAIR_SQL) // even when the audit could not run
      out.after = await read().catch(() => undefined)
    }
    out.intact = await intact()
    return out
  }

  async function payNow(req: PayRequest): Promise<PayResult> {
    const trace: string[] = []
    const plain = new Session(store.db, trace) // for the page's own reads, which the Database tab doesn't show
    const invalid = validate(req)
    if (invalid) {
      const balances = await readBalances(new Session(store.db, []), store.ids)
      return { outcome: 'refused', code: 'VALIDATION_FAILED', message: invalid, balances, trace, intact: await intact() }
    }

    const fromId = store.ids[req.from], toId = store.ids[req.to]
    const amount = req.amountMinor
    const rec = recorder(store.db, false)
    const s = new Session(store.db, trace, rec.observer)
    const label = `${cap(req.from)} pays ${cap(req.to)} ${amount} cents${req.crash ? ', and the app crashes halfway' : ''}`
    let mid: Balances | undefined
    const hooks = req.crash ? {
      afterDebit: async () => {
        mid = await readBalances(plain, store.ids) // read inside the transaction: debit written, credit not
        throw new CrashSignal()
      },
    } : {}
    let result: Omit<PayResult, 'balances' | 'trace' | 'intact'>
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
    await rec.outcome(1, amount, cap(req.from), result.outcome, result.code)
    store.note({ kind: 'payment', label, events: rec.events })
    const balances = await readBalances(plain, store.ids)
    return { ...result, balances, trace, intact: await intact() }
  }

  async function auditNow(): Promise<AuditResult> {
    const rec = recorder(store.db, false)
    const result = await integrity(new Session(store.db, [], rec.observer))
    store.note({ kind: 'audit', label: 'check that every cent adds up', events: rec.events })
    return result
  }

  return {
    balances: () => store.serial(() => readBalances(new Session(store.db, []), store.ids)),
    pay: (req) => store.serial(() => payNow(req)),
    audit: () => store.serial(auditNow),
    sql: (text) => store.serial(async () => ({ ...(await sqlNow(text)), intact: await intact() })),
    cheat: () => store.serial(cheatNow),
    intact: () => store.serial(intact),
    reset: () => store.serial(async () => {
      await store.fresh()
      store.note({ kind: 'reset', label: 'reset the database to its starting data' })
      return readBalances(new Session(store.db, []), store.ids)
    }),
  }
}
