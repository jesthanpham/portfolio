// The database demo: runs a real payment (or two) through the ported ledger and records the tables after each step.
// Nothing here is scripted: every number and SQL line comes from the run. Separate database from the terminal's bank.
import type { PGlite } from '@electric-sql/pglite'
import { start } from './bank'
import { ApiException, Session, hash, runIdempotent, transfer } from './ledger'
import type { Hooks } from './ledger'

export type LabStepId = 'arrive' | 'claim' | 'lock' | 'wait' | 'check' | 'debit' | 'credit' | 'history' | 'save'
  | 'lock2' | 'refused'
export type LabPaymentStatus = 'arrived' | 'working' | 'waiting' | 'paid' | 'refused'
export interface LabAccount { name: 'Sam' | 'Mia'; balanceMinor: number; lockedBy: 1 | 2 | null }
export interface LabEntry { id: number; name: 'Sam' | 'Mia'; amountMinor: number; balanceAfterMinor: number }
export interface LabPayment { n: 1 | 2; amountMinor: number; status: LabPaymentStatus }
export interface LabStep {
  id: LabStepId
  payment: 1 | 2
  sql: string[]
  accounts: LabAccount[]
  entries: LabEntry[]
  payments: LabPayment[]
}
export interface Lab {
  payOnce(): Promise<LabStep[]>
  payTwice(): Promise<LabStep[]>
}

const ONCE = 500
const TWICE = 1500

export async function createLab(): Promise<Lab> {
  let state = await start()
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.catch(() => {})
    return next
  }
  let runs = 0

  /** Records steps. Snapshot reads use their own Session with a throwaway trace, so they never reach `sql`. */
  function recorder(db: PGlite, ids: { sam: string; mia: string }, trace: string[]) {
    const snap = new Session(db, [])
    const steps: LabStep[] = []
    let cursor = 0
    let locker: 1 | 2 | null = null
    const names = new Map<string, 'Sam' | 'Mia'>([[ids.sam, 'Sam'], [ids.mia, 'Mia']])
    return {
      steps,
      lock(n: 1 | 2 | null) { locker = n },
      /** Drop SQL up to now from the next step (used only when the step really has none to show). */
      async mark(id: LabStepId, payment: 1 | 2, payments: LabPayment[]) {
        const sql = trace.slice(cursor)
        cursor = trace.length
        const bal = await snap.q<{ id: string; balance_minor: unknown }>(
          'SELECT id, balance_minor FROM accounts WHERE id IN ($1, $2)', [ids.sam, ids.mia])
        const by = new Map(bal.map((r) => [r.id, Number(r.balance_minor)]))
        const accounts: LabAccount[] = (['sam', 'mia'] as const).map((k) => ({
          name: names.get(ids[k])!, balanceMinor: by.get(ids[k])!, lockedBy: locker,
        }))
        const ent = await snap.q<{ id: unknown; account_id: string; amount_minor: unknown; balance_after_minor: unknown }>(
          'SELECT id, account_id, amount_minor, balance_after_minor FROM entries WHERE account_id IN ($1, $2) ORDER BY id',
          [ids.sam, ids.mia])
        const entries: LabEntry[] = ent.map((e) => ({
          id: Number(e.id), name: names.get(e.account_id)!,
          amountMinor: Number(e.amount_minor), balanceAfterMinor: Number(e.balance_after_minor),
        }))
        steps.push({ id, payment, sql, accounts, entries, payments: payments.map((p) => ({ ...p })) })
      },
    }
  }

  const keyFor = () => `lab-${++runs}`
  const pay = (s: Session, ids: { sam: string; mia: string }, key: string, amount: number, hooks: Hooks) =>
    runIdempotent(s, key, hash('transfer', ids.sam, ids.mia, amount, 'CAD'),
      async () => ({ status: 201, body: await transfer(s, ids.sam, ids.mia, amount, 'CAD', hooks) }), hooks)

  async function onceNow(): Promise<LabStep[]> {
    const { db, ids } = state
    const trace: string[] = []
    const s = new Session(db, trace)
    const rec = recorder(db, ids, trace)
    const p: LabPayment = { n: 1, amountMinor: ONCE, status: 'arrived' }
    const step = (id: LabStepId, status?: LabPaymentStatus) => {
      if (status) p.status = status
      return rec.mark(id, 1, [p])
    }
    const hooks: Hooks = {
      afterBegin: () => step('arrive'),
      afterClaim: () => step('claim', 'working'),
      afterLock: async () => { rec.lock(1); await step('lock') },
      afterCheck: () => step('check'),
      afterDebit: () => step('debit'),
      afterCredit: () => step('credit'),
      afterHistory: () => step('history'),
    }
    try {
      await pay(s, ids, keyFor(), ONCE, hooks)
      rec.lock(null)
      await step('save', 'paid')
    } catch (e) {
      if (!(e instanceof ApiException)) throw e
      rec.lock(null)
      await step('refused', 'refused')
    }
    return rec.steps
  }

  async function twiceNow(): Promise<LabStep[]> {
    const old = state.db
    state = await start()
    await old.close().catch(() => {})
    const { db, ids } = state
    const trace: string[] = []
    const s = new Session(db, trace)
    const rec = recorder(db, ids, trace)
    const p1: LabPayment = { n: 1, amountMinor: TWICE, status: 'arrived' }
    const p2: LabPayment = { n: 2, amountMinor: TWICE, status: 'arrived' }
    const both = [p1, p2]
    const k1 = keyFor(), k2 = keyFor()

    await pay(s, ids, k1, TWICE, {
      afterBegin: () => rec.mark('arrive', 1, both),
      // no separate claim step here: the claim statement is shown with the lock
      afterLock: async () => {
        rec.lock(1); p1.status = 'working'
        await rec.mark('lock', 1, both)
        p2.status = 'waiting'
        await rec.mark('wait', 2, both)
      },
      afterCheck: () => rec.mark('check', 1, both),
      afterDebit: () => rec.mark('debit', 1, both),
      afterCredit: () => rec.mark('credit', 1, both),
      afterHistory: () => rec.mark('history', 1, both),
    })
    rec.lock(null); p1.status = 'paid'
    await rec.mark('save', 1, both)

    // Payment 2 now runs for real, after payment 1 has committed.
    p2.status = 'working'
    try {
      await pay(s, ids, k2, TWICE, {
        afterLock: async () => { rec.lock(2); await rec.mark('lock2', 2, both) },
      })
      throw new Error('Payment 2 was expected to be refused but it went through')
    } catch (e) {
      if (!(e instanceof ApiException) || e.code !== 'INSUFFICIENT_FUNDS') throw e
    }
    rec.lock(null); p2.status = 'refused'
    await rec.mark('refused', 2, both)
    return rec.steps
  }

  return {
    payOnce: () => serial(onceNow),
    payTwice: () => serial(twiceNow),
  }
}
