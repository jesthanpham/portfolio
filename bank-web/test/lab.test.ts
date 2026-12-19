import { describe, it, expect, beforeAll } from 'vitest'
import { createDatabase, createLab } from '../src'
import { onceNotTwice } from '../src/lab'
import type { Lab, LabEvent, LabStatement, Tables } from '../src'

const stmts = (ev: LabEvent[]) => ev.filter((e): e is LabStatement => e.kind === 'statement')
const tags = (ev: LabEvent[]) => ev.map((e) => (e.kind === 'statement' ? `${e.payment}:${e.tag}` : e.kind === 'wait' ? 'wait' : `outcome:${e.payment}:${e.outcome}`))
const col = (t: Tables, table: keyof Tables, name: string) => {
  const i = t[table].columns.indexOf(name)
  return t[table].rows.map((r) => r[i])
}
/** balance_minor by account name */
const balances = (t: Tables) => {
  const names = col(t, 'accounts', 'name'), b = col(t, 'accounts', 'balance_minor')
  return Object.fromEntries(names.map((n, i) => [n, Number(b[i])]))
}
const idOf = (t: Tables, name: string) => col(t, 'accounts', 'id')[col(t, 'accounts', 'name').indexOf(name)]

const ONCE_TAGS = [
  '1:BEGIN', '1:INSERT 0 1', '1:SELECT 1', '1:SELECT 1', '1:INSERT 0 1', '1:UPDATE 1', '1:UPDATE 1',
  '1:INSERT 0 1', '1:INSERT 0 1', '1:UPDATE 1', '1:COMMIT', 'outcome:1:paid',
]
const TWICE_TAGS = [
  '1:BEGIN', '1:INSERT 0 1', '1:SELECT 1', '1:SELECT 1', 'wait', '1:INSERT 0 1', '1:UPDATE 1', '1:UPDATE 1',
  '1:INSERT 0 1', '1:INSERT 0 1', '1:UPDATE 1', '1:COMMIT', 'outcome:1:paid',
  '2:BEGIN', '2:INSERT 0 1', '2:SELECT 1', '2:SELECT 1', '2:ROLLBACK', 'outcome:2:refused',
]

describe('payTwice', () => {
  let lab: Lab, ev: LabEvent[], sam: string, mia: string
  beforeAll(async () => {
    lab = await createLab()
    ev = await lab.payTwice()
    const t = await lab.tables()
    sam = idOf(t, 'Sam'); mia = idOf(t, 'Mia')
  })

  it('has the exact tags in order', () => { expect(tags(ev)).toEqual(TWICE_TAGS) })

  it('runs real SQL, values filled in', () => {
    const s = stmts(ev)
    expect(s[0].sql).toBe('BEGIN')
    expect(s[1].sql).toMatch(/^INSERT INTO idempotency_keys \(key, request_hash\) VALUES \('lab-\d+', '[0-9a-f]{64}'\) ON CONFLICT \(key\) DO NOTHING$/)
    expect(s[2].sql).toMatch(/^SELECT id, currency, type, balance_minor, held_minor FROM accounts WHERE id = '[^']+' FOR UPDATE$/)
    expect(s[4].sql).toMatch(/^INSERT INTO transfers /)
    expect(s[5].sql).toMatch(/^UPDATE accounts SET balance_minor = balance_minor - 1500, held_minor = held_minor - 0 WHERE id = /)
    expect(s[6].sql).toMatch(/^UPDATE accounts SET balance_minor = balance_minor \+ 1500 WHERE id = /)
    expect(s[7].sql).toMatch(/^INSERT INTO entries /)
    expect(s[9].sql).toMatch(/^UPDATE idempotency_keys SET response_status = 201/)
    expect(s[10].sql).toBe('COMMIT')
    expect(s.some((q) => /^SELECT .*(FROM entries|IN \()/.test(q.sql))).toBe(false) // snapshot reads never appear
    expect(s.map((q) => q.payment)).toEqual([...Array(11).fill(1), ...Array(5).fill(2)])
  })

  it('returns the real row of each FOR UPDATE', () => {
    const locksOf = stmts(ev).filter((s) => s.sql.endsWith('FOR UPDATE'))
    expect(locksOf).toHaveLength(4)
    for (const s of locksOf) {
      expect(s.result.columns).toEqual(['id', 'currency', 'type', 'balance_minor', 'held_minor'])
      expect(s.result.rows).toHaveLength(1)
    }
    const [a, b, c, d] = locksOf.map((s) => s.result.rows[0])
    expect([a[0], b[0]].sort()).toEqual([sam, mia].sort())
    const rowOf = (r: string[]) => (r[0] === sam ? ['CAD', 'CUSTOMER', '2000', '0'] : ['CAD', 'CUSTOMER', '0', '0'])
    expect(a.slice(1)).toEqual(rowOf(a))
    expect(b.slice(1)).toEqual(rowOf(b))
    // payment 2 sees what payment 1 committed
    const after = (r: string[]) => (r[0] === sam ? ['CAD', 'CUSTOMER', '500', '0'] : ['CAD', 'CUSTOMER', '1500', '0'])
    expect(c.slice(1)).toEqual(after(c))
    expect(d.slice(1)).toEqual(after(d))
    expect(stmts(ev)[0].result).toEqual({ columns: [], rows: [] })
  })

  it('shows all four tables after each statement', () => {
    const s = stmts(ev)
    expect(s[0].tables.accounts.columns).toEqual(['id', 'name', 'currency', 'type', 'balance_minor', 'held_minor', 'created_at'])
    expect(s[0].tables.accounts.rows).toHaveLength(4) // two external accounts, Sam, Mia
    expect(s[0].tables.accounts.rows.map((r) => r[3])).toEqual(['CUSTOMER', 'CUSTOMER', 'EXTERNAL', 'EXTERNAL']) // customers first
    expect(balances(s[0].tables).Sam).toBe(2000)
    expect(s[0].tables.entries.rows).toHaveLength(2) // the seed deposit
    expect(s[0].tables.transfers.rows).toHaveLength(1)
    expect(s[0].tables.idempotency_keys.rows).toHaveLength(1)
    // the key insert is visible to its own transaction
    expect(s[1].tables.idempotency_keys.rows).toHaveLength(2)
    expect(s[4].tables.transfers.rows).toHaveLength(2)
    // debit then credit
    expect([balances(s[5].tables).Sam, balances(s[5].tables).Mia]).toEqual([500, 0])
    expect([balances(s[6].tables).Sam, balances(s[6].tables).Mia]).toEqual([500, 1500])
    expect(s[7].tables.entries.rows).toHaveLength(3)
    expect(s[8].tables.entries.rows).toHaveLength(4)
    const amounts = col(s[8].tables, 'entries', 'amount_minor')
    expect(amounts.slice(-2)).toEqual(['-1500', '1500'])
    expect(col(s[8].tables, 'entries', 'balance_after_minor').slice(-2)).toEqual(['500', '1500'])
    expect(s[9].tables.idempotency_keys.rows.at(-1)![col(s[9].tables, 'idempotency_keys', 'response_status').length ? s[9].tables.idempotency_keys.columns.indexOf('response_status') : 0]).toBe('201')
    // payment 2 changed nothing
    const last = s.at(-1)!
    expect(balances(last.tables)).toMatchObject({ Sam: 500, Mia: 1500 })
    expect(last.tables.transfers.rows).toHaveLength(2)
    expect(last.tables.entries.rows).toHaveLength(4)
    expect(last.tables.idempotency_keys.rows).toHaveLength(2) // the seed key and payment 1's; payment 2's was rolled back
  })

  it('derives locks from the FOR UPDATE statements that ran', () => {
    const s = stmts(ev)
    const lockedAt = s.map((x) => Object.keys(x.locks).length)
    expect(lockedAt).toEqual([0, 0, 1, 2, 2, 2, 2, 2, 2, 2, 0, 0, 0, 1, 2, 0])
    expect(s[2].locks).toEqual({ [s[2].result.rows[0][0]]: 1 })
    expect(s[3].locks).toEqual({ [sam]: 1, [mia]: 1 })
    expect(s[9].locks).toEqual({ [sam]: 1, [mia]: 1 })
    expect(s[10].locks).toEqual({})
    expect(s[13].locks).toEqual({ [s[13].result.rows[0][0]]: 2 })
    expect(s[14].locks).toEqual({ [sam]: 2, [mia]: 2 })
    expect(s[15].locks).toEqual({}) // ROLLBACK
  })

  it('puts the wait right after payment 1 locked both, with the same tables and locks', () => {
    const i = ev.findIndex((e) => e.kind === 'wait')
    const w = ev[i], prev = ev[i - 1] as LabStatement
    expect(prev.sql).toMatch(/FOR UPDATE$/)
    expect(w).toEqual({ kind: 'wait', payment: 2, tables: prev.tables, locks: { [sam]: 1, [mia]: 1 } })
    expect(ev.filter((e) => e.kind === 'wait')).toHaveLength(1)
  })

  it('refuses payment 2 for real, with its code and the final state', () => {
    const [o1, o2] = ev.filter((e) => e.kind === 'outcome')
    expect(o1).toMatchObject({ payment: 1, outcome: 'paid' })
    expect('code' in o1).toBe(false)
    expect(o1.kind === 'outcome' && o1.locks).toEqual({})
    expect(o2).toMatchObject({ kind: 'outcome', payment: 2, outcome: 'refused', code: 'INSUFFICIENT_FUNDS', locks: {} })
    if (o2.kind === 'outcome') expect(balances(o2.tables)).toMatchObject({ Sam: 500, Mia: 1500 })
  })

  it('leaves the database in the same state when read afterwards', async () => {
    const t = await lab.tables()
    expect(balances(t)).toMatchObject({ Sam: 500, Mia: 1500 })
    expect(t.transfers.rows).toHaveLength(2)
    expect(t.entries.rows).toHaveLength(4)
  })
})

describe('payOnce', () => {
  it('has the exact tags and the single FOR UPDATE rows', async () => {
    const lab = await createLab()
    const ev = await lab.payOnce()
    expect(tags(ev)).toEqual(ONCE_TAGS)
    expect(ev.some((e) => e.kind === 'wait')).toBe(false)
    const s = stmts(ev)
    expect(s[5].sql).toMatch(/- 500, held_minor = held_minor - 0/)
    const fu = s.filter((x) => x.sql.endsWith('FOR UPDATE'))
    expect(fu.map((x) => x.result.rows[0].slice(3))).toHaveLength(2)
    const t = await lab.tables()
    expect(balances(t)).toMatchObject({ Sam: 1500, Mia: 500 })
    expect(s.map((x) => Object.keys(x.locks).length)).toEqual([0, 0, 1, 2, 2, 2, 2, 2, 2, 2, 0])
    expect(ev.at(-1)).toMatchObject({ outcome: 'paid', locks: {} })
  })

  it('repeated until refused: four payments, then the short refused run', async () => {
    const lab = await createLab()
    for (let i = 0; i < 4; i++) expect(tags(await lab.payOnce()).at(-1)).toBe('outcome:1:paid')
    const t = await lab.tables()
    expect(balances(t)).toMatchObject({ Sam: 0, Mia: 2000 })
    const ev = await lab.payOnce()
    expect(tags(ev)).toEqual(['1:BEGIN', '1:INSERT 0 1', '1:SELECT 1', '1:SELECT 1', '1:ROLLBACK', 'outcome:1:refused'])
    expect(ev.at(-1)).toMatchObject({ code: 'INSUFFICIENT_FUNDS', locks: {} })
    expect(stmts(ev).map((x) => Object.keys(x.locks).length)).toEqual([0, 0, 1, 2, 0])
    expect(balances((await lab.tables()))).toMatchObject({ Sam: 0, Mia: 2000 })
  })

  it('payTwice runs on the data as it is, with an amount that fits once', async () => {
    const lab = await createLab()
    for (let i = 0; i < 3; i++) await lab.payOnce() // Sam 500, Mia 1500
    const ev = await lab.payTwice()
    expect(tags(ev)).toEqual(TWICE_TAGS)
    expect(ev.at(-1)).toMatchObject({ from: 'Mia', amountMinor: 1100, code: 'INSUFFICIENT_FUNDS' })
    expect(balances(ev.at(-1)!.tables)).toMatchObject({ Sam: 1600, Mia: 400 })
    for (let i = 0; i < 4; i++) expect(tags(await lab.payTwice())).toEqual(TWICE_TAGS)
  })
  it('picks an amount that can be paid once but never twice', () => {
    for (let n = 1; n < 3000; n++) {
      const a = onceNotTwice(n)
      expect(a >= 1 && a <= n && a * 2 > n).toBe(true)
    }
  })
})

describe('sql', () => {
  it('returns rows and fresh tables', async () => {
    const lab = await createLab()
    const r = await lab.sql("SELECT name, balance_minor FROM accounts WHERE type = 'CUSTOMER' ORDER BY name")
    expect(r).toMatchObject({ ok: true, columns: ['name', 'balance_minor'], rows: [['Mia', '0'], ['Sam', '2000']], rowCount: 2 })
    expect(r.tables.accounts.rows).toHaveLength(4)
    const u = await lab.sql("UPDATE accounts SET balance_minor = 7 WHERE name = 'Mia'")
    expect(u).toMatchObject({ ok: true, columns: [], rowCount: 1 })
    expect(balances(u.tables).Mia).toBe(7)
  })
  it('reports Postgres errors and still returns the tables', async () => {
    const lab = await createLab()
    const r = await lab.sql('SELECT * FROM nope')
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/nope/)
    expect(r.tables.accounts.rows).toHaveLength(4)
  })
  it('refuses several statements, empty and over-long text', async () => {
    const lab = await createLab()
    expect((await lab.sql('SELECT 1; SELECT 2')).error).toBe('Only one statement at a time, please.')
    expect((await lab.sql('  ')).ok).toBe(false)
    expect((await lab.sql('SELECT ' + '1'.repeat(2000))).error).toMatch(/too long/)
  })
  it('caps rows like the terminal', async () => {
    const lab = await createLab()
    const r = await lab.sql('SELECT generate_series(1, 80)')
    expect(r.rows).toHaveLength(50)
    expect(r.rowCount).toBe(80)
  })
  it('a lone BEGIN does not leave a transaction open', async () => {
    const lab = await createLab()
    expect((await lab.sql('BEGIN')).ok).toBe(true)
    await lab.sql("UPDATE accounts SET balance_minor = 9 WHERE name = 'Mia'") // would join the open transaction
    const ev = await lab.payOnce()
    expect(tags(ev)).toEqual(ONCE_TAGS)
    expect(balances((await lab.tables()))).toMatchObject({ Sam: 1500, Mia: 509 })
  })
})

describe('damaged data', () => {
  it('a dropped table gives an empty grid, other tables still read', async () => {
    const lab = await createLab()
    const r = await lab.sql('DROP TABLE idempotency_keys CASCADE')
    expect(r.ok).toBe(true)
    expect(r.tables.idempotency_keys).toEqual({ columns: [], rows: [] })
    expect(r.tables.accounts.rows).toHaveLength(4)
  })
  it('a renamed column or emptied table still reads', async () => {
    const lab = await createLab()
    await lab.sql('ALTER TABLE transfers RENAME COLUMN created_at TO made_at')
    await lab.sql('DELETE FROM idempotency_keys')
    const t = await lab.tables()
    expect(t.transfers.columns).toContain('made_at')
    expect(t.transfers.rows).toHaveLength(1)
    expect(t.idempotency_keys.rows).toEqual([])
    expect(t.idempotency_keys.columns.length).toBeGreaterThan(0)
  })
  it('payOnce rejects when an account was deleted, and leaves no transaction open', async () => {
    const lab = await createLab()
    await lab.sql('ALTER TABLE accounts DISABLE TRIGGER ALL') // let the visitor delete a referenced row
    expect((await lab.sql("DELETE FROM accounts WHERE name = 'Sam'")).ok).toBe(true)
    await expect(lab.payOnce()).rejects.toThrow(/could not run/)
    // no transaction left open: a following statement autocommits and a second run fails the same clear way
    await lab.sql("UPDATE accounts SET balance_minor = 3 WHERE name = 'Mia'")
    await expect(lab.payOnce()).rejects.toThrow(/could not run/)
    const r = await lab.sql('ROLLBACK')
    expect(balances(r.tables).Mia).toBe(3)
  })
  it('payOnce rejects when a table was dropped', async () => {
    const lab = await createLab()
    await lab.sql('DROP TABLE idempotency_keys CASCADE')
    await expect(lab.payOnce()).rejects.toThrow(/could not run/)
    await expect(lab.tables()).resolves.toBeTruthy()
    await lab.sql('DROP TABLE entries CASCADE')
    await expect(lab.payOnce()).rejects.toThrow(/could not run/)
  })
  it('both runs reject when the data cannot be paid, and work again after a reset', async () => {
    const lab = await createLab()
    await lab.sql('DROP TABLE accounts CASCADE')
    await expect(lab.payOnce()).rejects.toThrow(/could not run/)
    await expect(lab.payTwice()).rejects.toThrow(/Press Reset/)
    await lab.reset()
    expect(tags(await lab.payTwice())).toEqual(TWICE_TAGS)
  })
})

describe('reset', () => {
  it('restores the seeded database and returns its tables', async () => {
    const lab = await createLab()
    await lab.payOnce()
    await lab.sql('DROP TABLE entries CASCADE')
    const t = await lab.reset()
    expect(balances(t)).toMatchObject({ Sam: 2000, Mia: 0 })
    expect(t.entries.rows).toHaveLength(2)
    expect(tags(await lab.payOnce())).toEqual(ONCE_TAGS)
  })
})

describe('concurrency', () => {
  it('queued calls do not interleave', async () => {
    const lab = await createLab()
    const [a, b, c, d] = await Promise.all([lab.payTwice(), lab.payOnce(), lab.sql('SELECT 1'), lab.payTwice()])
    expect(tags(a)).toEqual(TWICE_TAGS)
    expect(tags(b)).toEqual(ONCE_TAGS)
    expect(balances(stmts(b)[0].tables)).toMatchObject({ Sam: 500, Mia: 1500 }) // on what the first payTwice left
    expect(balances((b.at(-1) as any).tables)).toMatchObject({ Sam: 0, Mia: 2000 })
    expect(c.ok).toBe(true)
    expect(balances(c.tables)).toMatchObject({ Sam: 0, Mia: 2000 })
    expect(tags(d)).toEqual(TWICE_TAGS)
  })
  it('a rejected call does not block the queue', async () => {
    const lab = await createLab()
    await lab.sql('DROP TABLE accounts CASCADE')
    const [x, y] = await Promise.allSettled([lab.payOnce(), lab.reset()])
    expect(x.status).toBe('rejected')
    expect(y.status).toBe('fulfilled')
    expect(tags(await lab.payOnce())).toEqual(ONCE_TAGS)
  })
})

describe('one database for the terminal and the Database tab', () => {
  it('each sees what the other did', async () => {
    const { bank, lab } = await createDatabase()
    await bank.pay({ from: 'sam', to: 'mia', amountMinor: 700, idempotencyKey: 'a' })
    expect(balances(await lab.tables())).toMatchObject({ Sam: 1300, Mia: 700 })
    await lab.payOnce()
    expect(await bank.balances()).toEqual({ sam: 800, mia: 1200 })
    await lab.reset()
    expect(await bank.balances()).toEqual({ sam: 2000, mia: 0 })
  })
  it('hands over what the terminal ran, once, in order', async () => {
    const { bank, lab } = await createDatabase()
    let calls = 0
    lab.onTerminal(() => { calls++ })
    await bank.balances()
    await bank.pay({ from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'a' })
    await bank.pay({ from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'a' })
    await bank.pay({ from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'b', crash: true })
    await bank.pay({ from: 'mia', to: 'sam', amountMinor: 900, idempotencyKey: 'c' })
    await bank.sql('SELECT 1 AS n')
    await bank.audit()
    await bank.reset()
    const { activity, tables } = await lab.terminal()
    expect(calls).toBe(7)
    expect(activity.map((a) => a.kind)).toEqual(['payment', 'payment', 'payment', 'payment', 'sql', 'audit', 'reset'])
    const ev = activity.map((a) => ('events' in a ? a.events : []))
    expect(tags(ev[0])).toEqual(ONCE_TAGS)
    expect(tags(ev[1])).toEqual(['1:BEGIN', '1:INSERT 0 0', '1:SELECT 1', '1:COMMIT', 'outcome:1:replayed'])
    expect(tags(ev[2])).toEqual(['1:BEGIN', '1:INSERT 0 1', '1:SELECT 1', '1:SELECT 1', '1:INSERT 0 1', '1:UPDATE 1', '1:ROLLBACK', 'outcome:1:crashed'])
    expect(balances(ev[2].at(-3)!.tables)).toMatchObject({ Sam: 1000, Mia: 500 }) // money gone halfway
    expect(balances(ev[2].at(-1)!.tables)).toMatchObject({ Sam: 1500, Mia: 500 }) // and back
    expect(ev[3].at(-1)).toMatchObject({ from: 'Mia', outcome: 'refused', code: 'INSUFFICIENT_FUNDS' })
    expect(balances(tables)).toMatchObject({ Sam: 2000, Mia: 0 })
    expect((await lab.terminal()).activity).toEqual([])
  })
})
