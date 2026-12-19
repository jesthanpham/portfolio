// TypeScript port of the Java ledger (payments-ledger, package dev.ledger): LedgerService, Idempotency,
// IntegrityController. SQL text is copied from the Java code; values always go in as parameters.
import type { PGlite } from '@electric-sql/pglite'
import { sha256Hex } from './sha256'

/** Mirrors ApiException: a business-rule refusal with a machine-readable code. */
export class ApiException extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

/** Test seam, not in the Java code: thrown from a hook to abandon the transaction on purpose. */
export class CrashSignal extends Error {}

/** One connection plus a log of every statement run, parameters inlined for display only. */
export class Session {
  constructor(readonly db: PGlite, readonly trace: string[]) {}
  async q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    this.trace.push(display(sql, params))
    const r = await this.db.query<T>(sql, params)
    return r.rows
  }
  async run(sql: string, params: unknown[] = []) {
    this.trace.push(display(sql, params))
    return this.db.query(sql, params)
  }
  async exec(sql: string): Promise<void> {
    this.trace.push(display(sql, []))
    await this.db.query(sql)
  }
}

function lit(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number' || typeof v === 'bigint') return String(v)
  return `'${String(v).replace(/'/g, "''")}'`
}
function display(sql: string, params: unknown[]): string {
  return sql.replace(/\s+/g, ' ').trim().replace(/\$(\d+)/g, (_, n) => lit(params[Number(n) - 1]))
}

export const EXTERNAL_ACCOUNT: Record<string, string> = {
  CAD: '00000000-0000-0000-0000-000000000001',
  USD: '00000000-0000-0000-0000-000000000002',
}

interface Account { id: string; currency: string; type: string; balance: number; held: number }
export interface TransferView {
  id: string; kind: string; fromAccountId: string; toAccountId: string; amountMinor: number; currency: string
  reversesTransferId: string | null; holdId: string | null; createdAt: string
}
export interface Outcome { status: number; body: unknown }
export interface Reply { status: number; body: string; replayed: boolean }
/** Test seams, not in the Java code. Each is called at a fixed point and changes nothing unless it throws. */
export interface Hooks {
  afterBegin?: () => Promise<void>   // after BEGIN
  afterClaim?: () => Promise<void>   // after the idempotency key insert (first use of the key only)
  afterLock?: () => Promise<void>    // after both accounts are locked
  afterCheck?: () => Promise<void>   // after the currency and funds checks pass
  afterDebit?: () => Promise<void>   // after the debit UPDATE: the debit is written, the credit is not
  afterCredit?: () => Promise<void>  // after the credit UPDATE
  afterHistory?: () => Promise<void> // after both entries rows
}

export function uuid(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// Mirrors Idempotency.hash(Object...): parts joined with '|' after each, SHA-256 hex.
export function hash(...parts: (string | number)[]): string {
  return sha256Hex(parts.map((p) => `${p}|`).join(''))
}

// Mirrors Idempotency.run + Idempotency.claimAndRun: one READ COMMITTED transaction that claims the key,
// does the work, saves the response on the key and commits. Any throw rolls everything back, key included.
export async function runIdempotent(
  s: Session, key: string, requestHash: string, work: () => Promise<Outcome>, hooks: Hooks = {},
): Promise<Reply> {
  if (typeof key !== 'string' || key.length < 1 || key.length > 128) {
    throw new ApiException(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required (1 to 128 characters)')
  }
  await s.exec('BEGIN')
  try {
    if (hooks.afterBegin) await hooks.afterBegin()
    const reply = await claimAndRun(s, key, requestHash, work, hooks)
    await s.exec('COMMIT') // deferred constraint triggers run here
    return reply
  } catch (e) {
    await s.exec('ROLLBACK').catch(() => {})
    throw e
  }
}

async function claimAndRun(
  s: Session, key: string, requestHash: string, work: () => Promise<Outcome>, hooks: Hooks,
): Promise<Reply> {
  const claimed = await s.run(
    `INSERT INTO idempotency_keys (key, request_hash) VALUES ($1, $2)
     ON CONFLICT (key) DO NOTHING`, [key, requestHash])
  if ((claimed.affectedRows ?? 0) === 0) {
    const [stored] = await s.q<{ request_hash: string; response_status: number; response_body: string }>(
      `SELECT request_hash, response_status, response_body::text AS response_body
       FROM idempotency_keys WHERE key = $1`, [key])
    if (stored.request_hash !== requestHash) {
      throw new ApiException(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request')
    }
    return { status: stored.response_status, body: stored.response_body, replayed: true }
  }
  if (hooks.afterClaim) await hooks.afterClaim()
  const outcome = await work()
  const body = JSON.stringify(outcome.body)
  await s.q('UPDATE idempotency_keys SET response_status = $1, response_body = $2::jsonb WHERE key = $3',
    [outcome.status, body, key])
  return { status: outcome.status, body, replayed: false }
}

// Mirrors LedgerService.createAccount (type is always CUSTOMER).
export async function createAccount(s: Session, name: string, currency: string): Promise<string> {
  const id = uuid()
  await s.q("INSERT INTO accounts (id, name, currency, type) VALUES ($1, $2, $3, 'CUSTOMER')", [id, name, currency])
  return id
}

// Mirrors LedgerService.deposit.
export async function deposit(s: Session, accountId: string, amount: number, currency: string): Promise<TransferView> {
  const external = EXTERNAL_ACCOUNT[currency]
  const locked = await lockInOrder(s, external, accountId)
  return move(s, 'DEPOSIT', locked.get(external)!, customer(locked.get(accountId)!), amount, currency)
}

// Mirrors LedgerService.transfer.
export async function transfer(
  s: Session, fromId: string, toId: string, amount: number, currency: string, hooks: Hooks = {},
): Promise<TransferView> {
  sameAccountCheck(fromId, toId)
  const locked = await lockInOrder(s, fromId, toId)
  if (hooks.afterLock) await hooks.afterLock()
  return move(s, 'TRANSFER', customer(locked.get(fromId)!), customer(locked.get(toId)!), amount, currency, hooks)
}

// Mirrors LedgerService.lockInOrder: ascending id order. (Java compares UUIDs as signed longs, Postgres
// compares them as unsigned bytes; any fixed order serves, this one matches Postgres's own uuid order.)
async function lockInOrder(s: Session, a: string, b: string): Promise<Map<string, Account>> {
  const locked = new Map<string, Account>()
  for (const id of a <= b ? [a, b] : [b, a]) {
    if (!locked.has(id)) locked.set(id, await lockAccount(s, id))
  }
  return locked
}

// Mirrors LedgerService.lockAccount.
async function lockAccount(s: Session, id: string): Promise<Account> {
  const [r] = await s.q<{ id: string; currency: string; type: string; balance_minor: unknown; held_minor: unknown }>(
    'SELECT id, currency, type, balance_minor, held_minor FROM accounts WHERE id = $1 FOR UPDATE', [id])
  if (!r) throw accountNotFound(id)
  return { id: r.id, currency: r.currency, type: r.type, balance: Number(r.balance_minor), held: Number(r.held_minor) }
}

// Mirrors LedgerService.move (fromHeld is always false for deposits and transfers).
async function move(
  s: Session, kind: string, from: Account, to: Account, amount: number, currency: string, hooks: Hooks = {},
): Promise<TransferView> {
  checkCurrency(from, to, currency)
  checkAvailable(from, amount)
  if (hooks.afterCheck) await hooks.afterCheck()

  const id = uuid()
  const [t] = await s.q<{ created_at: Date }>(
    `INSERT INTO transfers (id, kind, from_account_id, to_account_id, amount_minor, currency,
                            reverses_transfer_id, hold_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING created_at`,
    [id, kind, from.id, to.id, amount, currency, null, null])

  await s.q('UPDATE accounts SET balance_minor = balance_minor - $1, held_minor = held_minor - $2 WHERE id = $3',
    [amount, 0, from.id])
  if (hooks.afterDebit) await hooks.afterDebit() // test seam for crash mode: the debit is written, the credit is not
  await s.q('UPDATE accounts SET balance_minor = balance_minor + $1 WHERE id = $2', [amount, to.id])
  if (hooks.afterCredit) await hooks.afterCredit()

  await insertEntry(s, id, from.id, -amount, from.balance - amount)
  await insertEntry(s, id, to.id, amount, to.balance + amount)
  if (hooks.afterHistory) await hooks.afterHistory()
  return {
    id, kind, fromAccountId: from.id, toAccountId: to.id, amountMinor: amount, currency,
    reversesTransferId: null, holdId: null, createdAt: new Date(t.created_at).toISOString(),
  }
}

// Mirrors LedgerService.insertEntry.
async function insertEntry(s: Session, transferId: string, accountId: string, amount: number, balanceAfter: number) {
  await s.q('INSERT INTO entries (transfer_id, account_id, amount_minor, balance_after_minor) VALUES ($1, $2, $3, $4)',
    [transferId, accountId, amount, balanceAfter])
}

// Mirrors LedgerService.sameAccountCheck.
function sameAccountCheck(from: string, to: string) {
  if (from === to) throw new ApiException(422, 'SAME_ACCOUNT', 'Cannot move money to the same account')
}
// Mirrors LedgerService.checkCurrency.
function checkCurrency(from: Account, to: Account, currency: string) {
  if (from.currency !== currency || to.currency !== currency) {
    throw new ApiException(422, 'CURRENCY_MISMATCH', 'Both accounts and the request must use the same currency')
  }
}
// Mirrors LedgerService.checkAvailable.
function checkAvailable(from: Account, amount: number) {
  if (from.type === 'CUSTOMER' && from.balance - from.held < amount) {
    throw new ApiException(422, 'INSUFFICIENT_FUNDS', 'Not enough available money')
  }
}
// Mirrors LedgerService.customer.
function customer(a: Account): Account {
  if (a.type !== 'CUSTOMER') throw accountNotFound(a.id)
  return a
}
// Mirrors LedgerService.accountNotFound.
function accountNotFound(id: string) { return new ApiException(404, 'ACCOUNT_NOT_FOUND', `No account ${id}`) }

// Mirrors IntegrityController: the CHECKS map, verbatim, same names and order.
const CHECKS: [string, string][] = [
  ['entries_sum_to_zero_per_currency', `
                SELECT count(*) FROM (
                    SELECT a.currency FROM entries e JOIN accounts a ON a.id = e.account_id
                    GROUP BY a.currency HAVING sum(e.amount_minor) <> 0) v`],
  ['entries_sum_to_zero_per_transfer', `
                SELECT count(*) FROM (
                    SELECT t.id FROM transfers t LEFT JOIN entries e ON e.transfer_id = t.id
                    GROUP BY t.id HAVING count(e.id) <> 2 OR COALESCE(sum(e.amount_minor), 0) <> 0) v`],
  ['balance_equals_sum_of_entries', `
                SELECT count(*) FROM accounts a
                WHERE a.balance_minor <> COALESCE((SELECT sum(e.amount_minor) FROM entries e WHERE e.account_id = a.id), 0)`],
  ['customer_available_not_negative', `
                SELECT count(*) FROM accounts WHERE type = 'CUSTOMER' AND balance_minor - held_minor < 0`],
  ['held_equals_sum_of_active_holds', `
                SELECT count(*) FROM accounts a
                WHERE a.held_minor <> COALESCE((SELECT sum(h.amount_minor) FROM holds h
                                                WHERE h.from_account_id = a.id AND h.status = 'ACTIVE'), 0)`],
]

// Mirrors IntegrityController.integrity: one REPEATABLE READ, read-only transaction for all checks.
export async function integrity(s: Session): Promise<{ ok: boolean; checks: { name: string; violations: number }[] }> {
  await s.exec('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  try {
    const checks = []
    for (const [name, sql] of CHECKS) {
      const [r] = await s.q<{ count: unknown }>(sql)
      checks.push({ name, violations: Number(r.count) })
    }
    await s.exec('COMMIT')
    return { ok: checks.every((c) => c.violations === 0), checks }
  } catch (e) {
    await s.exec('ROLLBACK').catch(() => {})
    throw e
  }
}
