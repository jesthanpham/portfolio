// The Database tab's engine: runs real payments through the ported ledger on the database it shares with the terminal.
// Nothing is scripted: tags, rows and values come from the run.
import type { SqlResult } from './types'
import { ApiException, Session, hash, runIdempotent, transfer } from './ledger'
import { readTables, recorder } from './record'
import type { LabEvent, Tables, TerminalActivity } from './record'
import { runVisitorSql } from './store'
import type { Store } from './store'

export interface Lab {
  tables(): Promise<Tables>
  payOnce(): Promise<LabEvent[]>
  payTwice(): Promise<LabEvent[]>
  sql(text: string): Promise<SqlResult & { tables: Tables }>
  reset(): Promise<Tables>
  /** What the terminal did since the last call, oldest first, and the tables now. */
  terminal(): Promise<{ activity: TerminalActivity[]; tables: Tables }>
  /** Called whenever the terminal does something new. */
  onTerminal(fn: () => void): void
}

const ONCE = 500
interface Who { id: string; name: string }

/** An amount the sender can pay once but not twice: three quarters, in whole dollars where that works. */
export function onceNotTwice(available: number): number {
  const a = Math.floor((available * 0.75) / 100) * 100
  return a * 2 > available ? a : available
}

export function labOn(store: Store): Lab {
  let runs = 0
  const keyFor = () => `lab-${++runs}`

  /** Runs one payment; returns the refusal code, or null when it was paid. Any other failure throws. */
  async function runPayment(
    rec: ReturnType<typeof recorder>, n: 1 | 2, from: Who, to: Who, amount: number,
  ): Promise<string | null> {
    const { db } = store
    const s = new Session(db, [], rec.observer)
    rec.begin(n)
    try {
      const reply = await runIdempotent(s, keyFor(), hash('transfer', from.id, to.id, amount, 'CAD'),
        async () => ({ status: 201, body: await transfer(s, from.id, to.id, amount, 'CAD') }))
      if (reply.replayed) throw new Error('This payment key had already been used in the database, so nothing ran.')
      await rec.outcome(n, amount, from.name, 'paid')
      return null
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {}) // never leave a transaction open
      if (e instanceof ApiException && e.code === 'INSUFFICIENT_FUNDS') {
        await rec.outcome(n, amount, from.name, 'refused', e.code)
        return e.code
      }
      if (e instanceof ApiException) {
        throw new Error(`The payment could not run on this data (${e.code}: ${e.message}). Press Reset to restore the database.`)
      }
      throw new Error(`The payment could not run: ${(e as Error).message}. Press Reset to restore the database.`)
    }
  }

  const sam = (): Who => ({ id: store.ids.sam, name: 'Sam' })
  const mia = (): Who => ({ id: store.ids.mia, name: 'Mia' })

  async function onceNow(): Promise<LabEvent[]> {
    const rec = recorder(store.db, false)
    await runPayment(rec, 1, sam(), mia(), ONCE)
    return rec.events
  }

  async function available(w: Who): Promise<number> {
    const r = await store.db.query<{ n: unknown }>('SELECT balance_minor - held_minor AS n FROM accounts WHERE id = $1', [w.id])
      .catch(() => ({ rows: [] as { n: unknown }[] }))
    return Number(r.rows[0]?.n ?? 0)
  }

  /** Two payments from whoever has more money, on the data as it is: enough for one, not for both. */
  async function twiceNow(): Promise<LabEvent[]> {
    const s = await available(sam()), m = await available(mia())
    const [from, to, has] = s >= m ? [sam(), mia(), s] : [mia(), sam(), m]
    if (has < 1) throw new Error('Nobody has money to send. Press Reset to restore the database.')
    const amount = onceNotTwice(has)
    const rec = recorder(store.db, true)
    if (await runPayment(rec, 1, from, to, amount) !== null) throw new Error('Payment 1 was expected to be paid but it was refused')
    if (await runPayment(rec, 2, from, to, amount) === null) throw new Error('Payment 2 was expected to be refused but it went through')
    return rec.events
  }

  return {
    tables: () => store.serial(() => readTables(store.db)),
    payOnce: () => store.serial(onceNow),
    payTwice: () => store.serial(twiceNow),
    sql: (text) => store.serial(async () => {
      const r = await runVisitorSql(store.db, text)
      return { ...r, tables: await readTables(store.db) }
    }),
    reset: () => store.serial(async () => {
      store.takeActivity() // it happened to data that is gone
      await store.fresh()
      return readTables(store.db)
    }),
    terminal: () => store.serial(async () => ({ activity: store.takeActivity(), tables: await readTables(store.db) })),
    onTerminal: (fn) => store.onActivity(fn),
  }
}
