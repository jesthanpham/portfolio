import { describe, it, expect, beforeAll, beforeEach } from 'vitest'
import { createBank } from '../src'
import type { Bank } from '../src'

const NAMES = ['entries_sum_to_zero_per_currency', 'entries_sum_to_zero_per_transfer', 'balance_equals_sum_of_entries',
  'customer_available_not_negative', 'held_equals_sum_of_active_holds']
let bank: Bank
beforeAll(async () => { bank = await createBank() })
beforeEach(async () => { await bank.reset() })
const rows = async (q: string) => (await bank.sql(q)).rows
const count = async (t: string, where = 'true') => Number((await rows(`SELECT count(*) FROM ${t} WHERE ${where}`))[0][0])
const auditOk = async () => { const a = await bank.audit(); expect(a.checks.map((c) => c.name)).toEqual(NAMES); return a }

describe('setup', () => {
  it('starts with Sam 2000 and Mia 0, audit ok', async () => {
    expect(await bank.balances()).toEqual({ sam: 2000, mia: 0 })
    expect((await auditOk()).ok).toBe(true)
  })
  it('seed deposit went through the idempotency path', async () => {
    expect(await count('idempotency_keys', "key = 'seed-deposit-sam' AND response_status = 201")).toBe(1)
  })
})

describe('pay', () => {
  it('pays, replays, refuses a reused key', async () => {
    const req = { from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'k1' } as const
    const a = await bank.pay(req)
    expect(a.outcome).toBe('paid'); expect(a.balances).toEqual({ sam: 1500, mia: 500 })
    expect(a.trace[0]).toBe('BEGIN'); expect(a.trace.at(-2)).toBe('COMMIT')
    expect(a.trace.join('\n')).toContain('FOR UPDATE')
    const b = await bank.pay(req)
    expect(b.outcome).toBe('replayed'); expect(b.balances).toEqual({ sam: 1500, mia: 500 })
    const c = await bank.pay({ ...req, amountMinor: 600 })
    expect(c.outcome).toBe('refused'); expect(c.code).toBe('IDEMPOTENCY_KEY_REUSED')
    expect(c.message).toBe('This Idempotency-Key was already used for a different request')
    expect(c.balances).toEqual({ sam: 1500, mia: 500 })
    expect((await auditOk()).ok).toBe(true)
  })
  it('refuses overdrafts', async () => {
    for (const [from, to, amountMinor] of [['mia', 'sam', 99999], ['sam', 'mia', 2001]] as const) {
      const r = await bank.pay({ from, to, amountMinor, idempotencyKey: `o-${from}` })
      expect(r.outcome).toBe('refused'); expect(r.code).toBe('INSUFFICIENT_FUNDS')
      expect(r.balances).toEqual({ sam: 2000, mia: 0 })
    }
    expect(await count('idempotency_keys')).toBe(1) // only the seed: refusals are not remembered
    expect((await auditOk()).ok).toBe(true)
  })
  it('refuses bad input without throwing', async () => {
    const base = { from: 'sam', to: 'mia', amountMinor: 5, idempotencyKey: 'x' } as const
    for (const bad of [{ to: 'sam' }, { from: 'bob' }, { amountMinor: 0 }, { amountMinor: 100001 }, { amountMinor: 1.5 },
      { idempotencyKey: '' }, { idempotencyKey: 7 }] as object[]) {
      const r = await bank.pay({ ...base, ...bad } as never)
      expect(r.outcome).toBe('refused'); expect(r.message.length).toBeGreaterThan(5)
    }
    expect(await bank.balances()).toEqual({ sam: 2000, mia: 0 })
  })
})

describe('crash', () => {
  it('abandons half-done work, then pays once, then replays', async () => {
    const req = { from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'c1' } as const
    const c = await bank.pay({ ...req, crash: true })
    expect(c.outcome).toBe('crashed')
    expect(c.midBalances).toEqual({ sam: 1500, mia: 0 })
    expect(c.balances).toEqual({ sam: 2000, mia: 0 })
    expect(c.message).toBe('The payment was cut off halfway: $5.00 had left Sam and had not reached Mia yet.')
    expect(c.trace).toContain('ROLLBACK')
    expect(await count('transfers')).toBe(1); expect(await count('entries')).toBe(2)
    expect(await count('idempotency_keys', "key = 'c1'")).toBe(0)
    expect((await bank.pay(req)).outcome).toBe('paid')
    expect(await bank.balances()).toEqual({ sam: 1500, mia: 500 })
    expect((await bank.pay(req)).outcome).toBe('replayed')
    expect(await bank.balances()).toEqual({ sam: 1500, mia: 500 })
    expect((await auditOk()).ok).toBe(true)
  })
  it('returns the true outcome when the crash request would be refused or replayed', async () => {
    const r = await bank.pay({ from: 'sam', to: 'mia', amountMinor: 5000, idempotencyKey: 'c2', crash: true })
    expect(r.outcome).toBe('refused'); expect(r.code).toBe('INSUFFICIENT_FUNDS')
    await bank.pay({ from: 'sam', to: 'mia', amountMinor: 100, idempotencyKey: 'c3' })
    const p = await bank.pay({ from: 'sam', to: 'mia', amountMinor: 100, idempotencyKey: 'c3', crash: true })
    expect(p.outcome).toBe('replayed'); expect(p.midBalances).toBeUndefined()
    expect(await bank.balances()).toEqual({ sam: 1900, mia: 100 })
  })
})

describe('sql', () => {
  const stillWorks = async () => {
    expect((await bank.pay({ from: 'sam', to: 'mia', amountMinor: 1, idempotencyKey: `w${Math.random()}` })).outcome).toBe('paid')
    expect((await auditOk()).ok).toBe(true)
  }
  beforeEach(async () => { await bank.pay({ from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'seed' }) })

  it.each([
    ['UPDATE entries SET amount_minor = 1'], ['DELETE FROM entries'],
    ['UPDATE transfers SET amount_minor = 1'], ['DELETE FROM transfers'],
  ])('%s fails with the trigger message', async (q) => {
    const r = await bank.sql(q)
    expect(r.ok).toBe(false); expect(r.error).toMatch(/ledger rows are append-only/)
    await stillWorks()
  })
  it('TRUNCATE fails', async () => {
    for (const q of ['TRUNCATE entries', 'TRUNCATE transfers, entries']) {
      const r = await bank.sql(q)
      expect(r.ok).toBe(false); expect(r.error).toMatch(/TRUNCATE on .* is not allowed: ledger rows are append-only/)
    }
    // Alone, transfers is protected by Postgres's foreign-key rule before the trigger is reached.
    const r = await bank.sql('TRUNCATE transfers')
    expect(r.ok).toBe(false); expect(r.error).toMatch(/cannot truncate a table referenced in a foreign key/)
    await stillWorks()
  })
  it('a lone unbalanced entry fails at commit', async () => {
    const r = await bank.sql(`WITH t AS (
      INSERT INTO transfers (id, kind, from_account_id, to_account_id, amount_minor, currency)
      VALUES (gen_random_uuid(), 'TRANSFER', (SELECT id FROM accounts WHERE name = 'Sam'), (SELECT id FROM accounts WHERE name = 'Mia'), 5, 'CAD')
      RETURNING id)
      INSERT INTO entries (transfer_id, account_id, amount_minor, balance_after_minor)
      SELECT id, (SELECT id FROM accounts WHERE name = 'Sam'), -5, 0 FROM t`)
    expect(r.ok).toBe(false); expect(r.error).toMatch(/must have exactly two entries summing to zero/)
    await stillWorks()
  })
  it('negative balance fails on the CHECK', async () => {
    const r = await bank.sql("UPDATE accounts SET balance_minor = -1 WHERE name = 'Sam'")
    expect(r.ok).toBe(false); expect(r.error).toMatch(/available_not_negative/)
    await stillWorks()
  })
  it('SELECT returns rows; limits and multi-statement rejected; no transaction left open', async () => {
    const r = await bank.sql('SELECT name, balance_minor FROM accounts ORDER BY name')
    expect(r.ok).toBe(true); expect(r.columns).toEqual(['name', 'balance_minor'])
    expect(r.rows).toContainEqual(['Sam', '1500'])
    expect((await bank.sql('SELECT generate_series(1, 80)')).rows.length).toBe(50)
    expect((await bank.sql('SELECT generate_series(1, 80)')).rowCount).toBe(80)
    expect((await bank.sql('SELECT 1; SELECT 2')).ok).toBe(false)
    expect((await bank.sql('SELECT ' + '1+'.repeat(1500) + '1')).error).toMatch(/too long/)
    expect((await bank.sql('BEGIN')).ok).toBe(true)
    await stillWorks()
  })
  it('a direct balance edit is caught by audit', async () => {
    expect((await bank.sql("UPDATE accounts SET balance_minor = 1900 WHERE name = 'Sam'")).ok).toBe(true)
    const a = await bank.audit()
    expect(a.ok).toBe(false)
    expect(a.checks.find((c) => c.name === 'balance_equals_sum_of_entries')!.violations).toBeGreaterThan(0)
  })
})

describe('random operations', () => {
  it('50 random pay/crash/retry operations keep the books', async () => {
    let seed = 12345
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
    const keys: { from: 'sam' | 'mia'; to: 'sam' | 'mia'; amountMinor: number; idempotencyKey: string }[] = []
    for (let i = 0; i < 50; i++) {
      const pick = rnd(3)
      if (pick === 0 && keys.length) {
        await bank.pay(keys[rnd(keys.length)])
      } else {
        const from = rnd(2) ? 'sam' : 'mia'
        const req = { from, to: from === 'sam' ? 'mia' : 'sam', amountMinor: 1 + rnd(900), idempotencyKey: `r${i}` } as const
        keys.push({ ...req })
        await bank.pay({ ...req, crash: pick === 1 })
      }
      const b = await bank.balances()
      expect(b.sam + b.mia).toBe(2000)
      expect(b.sam).toBeGreaterThanOrEqual(0); expect(b.mia).toBeGreaterThanOrEqual(0)
    }
    expect((await auditOk()).ok).toBe(true)
  })
  it('overlapping calls are serialised', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      bank.pay({ from: 'sam', to: 'mia', amountMinor: 100, idempotencyKey: `p${i}` })))
    expect(rs.every((r) => r.outcome === 'paid')).toBe(true)
    expect(await bank.balances()).toEqual({ sam: 1400, mia: 600 })
  })
})

describe('the terminal cheat demo', () => {
  it('is caught by the audit and ends on the true balance', async () => {
    await bank.pay({ from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'before-cheat' })
    const r = (await bank.cheat())!
    expect(r.faked).toEqual({ sam: 999999, mia: 500 })
    expect(r.audit!.ok).toBe(false)
    expect(r.after).toEqual({ sam: 1500, mia: 500 })
    expect(r.intact).toBe(true)
    expect((await auditOk()).ok).toBe(true)
  })
  it('never lets anything spend the fake money, however the calls are timed', async () => {
    const jobs: Promise<unknown>[] = []
    const pays: Promise<{ outcome: string }>[] = []
    for (let i = 0; i < 15; i++) {
      jobs.push(bank.cheat())
      pays.push(bank.pay({ from: 'sam', to: 'mia', amountMinor: 90000, idempotencyKey: `steal-${i}` }))
      if (i % 3 === 0) await new Promise((d) => setTimeout(d, i))
    }
    await Promise.all(jobs)
    expect((await Promise.all(pays)).every((p) => p.outcome === 'refused')).toBe(true)
    expect(await bank.balances()).toEqual({ sam: 2000, mia: 0 })
    expect((await auditOk()).ok).toBe(true)
  })
  it('is honest when the repair is blocked or the audit cannot run', async () => {
    await bank.sql("CREATE FUNCTION no() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.balance_minor <> 999999 THEN RAISE EXCEPTION 'norepair'; END IF; RETURN NEW; END $$")
    await bank.sql('CREATE TRIGGER t BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION no()')
    const blocked = (await bank.cheat())!
    expect(blocked.repair!.ok).toBe(false)
    expect(blocked.intact).toBe(false)
    await bank.reset()
    await bank.sql('DROP TABLE holds CASCADE')
    expect(await bank.cheat()).toBeNull() // the audit cannot run, so nothing is faked
    expect((await bank.balances()).sam).toBe(2000)
  })
  it('adds no fake money to books that an edit and a payment already broke', async () => {
    await bank.sql("UPDATE accounts SET balance_minor = balance_minor + 5000 WHERE name = 'Sam'")
    await bank.pay({ from: 'sam', to: 'mia', amountMinor: 4000, idempotencyKey: 'spend-edit' })
    expect(await bank.cheat()).toBeNull()
    expect(await bank.balances()).toEqual({ sam: 3000, mia: 4000 })
    expect(await bank.intact()).toBe(false)
    await bank.reset()
    expect((await bank.cheat())!.intact).toBe(true)
  })
  it('a write hidden behind SELECT or EXPLAIN is still noticed', async () => {
    expect((await bank.sql('SELECT 1')).intact).toBe(true)
    expect((await bank.sql("EXPLAIN ANALYZE UPDATE accounts SET balance_minor = 999999 WHERE name = 'Sam'")).intact).toBe(false)
    expect((await bank.pay({ from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'late' })).intact).toBe(false)
  })
  it('refuses pg_sleep, clips huge cells, and will not print a balance it cannot show exactly', async () => {
    expect((await bank.sql('SELECT pg_sleep(60)')).ok).toBe(false)
    expect((await bank.sql("SELECT repeat('x', 5000000)")).rows[0][0].length).toBe(1001)
    await bank.sql("UPDATE accounts SET balance_minor = 123456789012345678 WHERE name = 'Mia'")
    await expect(bank.balances()).rejects.toThrow('too big')
  })
})
