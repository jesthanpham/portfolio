import { describe, it, expect, beforeAll } from 'vitest'
import { createLab } from '../src'
import type { Lab, LabStep } from '../src'

let lab: Lab
beforeAll(async () => { lab = await createLab() })

const ids = (s: LabStep[]) => s.map((x) => x.id)
const bal = (s: LabStep) => s.accounts.map((a) => a.balanceMinor)
const locks = (s: LabStep) => s.accounts.map((a) => a.lockedBy)
const status = (s: LabStep) => s.payments.map((p) => p.status)
const flat = (s: LabStep[]) => s.flatMap((x) => x.sql)
const has = (re: RegExp, sql: string[]) => sql.map((q) => re.test(q))

describe('payTwice', () => {
  let steps: LabStep[]
  beforeAll(async () => { steps = await lab.payTwice() })
  const at = (id: string) => steps.find((s) => s.id === id)!

  it('has the exact step ids in order', () => {
    expect(ids(steps)).toEqual(['arrive', 'lock', 'wait', 'check', 'debit', 'credit', 'history', 'save', 'lock2', 'refused'])
    expect(steps.map((s) => s.payment)).toEqual([1, 1, 2, 1, 1, 1, 1, 1, 2, 2])
  })
  it('shows balances and ledger lines at every step', () => {
    expect(steps.map(bal)).toEqual([
      [2000, 0], [2000, 0], [2000, 0], [2000, 0], [500, 0], [500, 1500], [500, 1500], [500, 1500], [500, 1500], [500, 1500],
    ])
    expect(steps.map((s) => s.accounts.map((a) => a.name))[0]).toEqual(['Sam', 'Mia'])
    expect(steps.map((s) => s.entries.length)).toEqual([1, 1, 1, 1, 1, 1, 3, 3, 3, 3])
    expect(at('history').entries.slice(1).map((e) => [e.name, e.amountMinor, e.balanceAfterMinor]))
      .toEqual([['Sam', -1500, 500], ['Mia', 1500, 1500]])
  })
  it('shows lockedBy from the lock until commit or rollback', () => {
    expect(steps.map(locks)).toEqual([
      [null, null], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [null, null], [2, 2], [null, null],
    ])
  })
  it('shows payment statuses', () => {
    expect(steps.map(status)).toEqual([
      ['arrived', 'arrived'], ['working', 'arrived'], ['working', 'waiting'], ['working', 'waiting'],
      ['working', 'waiting'], ['working', 'waiting'], ['working', 'waiting'], ['paid', 'waiting'],
      ['paid', 'working'], ['paid', 'refused'],
    ])
    expect(at('arrive').payments.map((p) => p.amountMinor)).toEqual([1500, 1500])
  })
  it('attaches the right SQL to each step', () => {
    expect(at('arrive').sql).toEqual(['BEGIN'])
    expect(at('wait').sql).toEqual([])
    expect(at('check').sql).toEqual([])
    expect(at('lock').sql.length).toBe(3)
    expect(at('lock').sql[0]).toMatch(/^INSERT INTO idempotency_keys/)
    expect(has(/FOR UPDATE$/, at('lock').sql)).toEqual([false, true, true])
    expect(at('debit').sql.length).toBe(2)
    expect(at('debit').sql[0]).toMatch(/^INSERT INTO transfers/)
    expect(at('debit').sql[1]).toMatch(/^UPDATE accounts SET balance_minor = balance_minor - 1500/)
    expect(at('credit').sql.length).toBe(1)
    expect(at('credit').sql[0]).toMatch(/^UPDATE accounts SET balance_minor = balance_minor \+ 1500/)
    expect(at('history').sql.length).toBe(2)
    expect(at('history').sql.every((q) => q.startsWith('INSERT INTO entries'))).toBe(true)
    expect(at('save').sql.length).toBe(2)
    expect(at('save').sql[0]).toMatch(/^UPDATE idempotency_keys/)
    expect(at('save').sql[1]).toBe('COMMIT')
    expect(at('lock2').sql.length).toBe(4)
    expect(at('lock2').sql.slice(0, 2).map((q) => q.split(' ')[0])).toEqual(['BEGIN', 'INSERT'])
    expect(has(/FOR UPDATE$/, at('lock2').sql)).toEqual([false, false, true, true])
    expect(at('refused').sql).toEqual(['ROLLBACK'])
  })
  it('lists every statement once, in order, with no snapshot reads', () => {
    const all = flat(steps)
    const kinds = all.map((q) => q.startsWith('SELECT') ? (q.includes('FOR UPDATE') ? 'lock' : 'READ') : q.split(' ').slice(0, 3).join(' '))
    expect(kinds).toEqual([
      'BEGIN', 'INSERT INTO idempotency_keys', 'lock', 'lock', 'INSERT INTO transfers', 'UPDATE accounts SET',
      'UPDATE accounts SET', 'INSERT INTO entries', 'INSERT INTO entries', 'UPDATE idempotency_keys SET', 'COMMIT',
      'BEGIN', 'INSERT INTO idempotency_keys', 'lock', 'lock', 'ROLLBACK',
    ])
    expect(all.some((q) => /FROM entries|IN \(/.test(q))).toBe(false)
  })
  it('refuses payment 2 for real: Sam 500, Mia 1500, one payment stored', async () => {
    expect(at('refused').accounts.map((a) => a.balanceMinor)).toEqual([500, 1500])
    // ledger lines: the seed deposit plus exactly one payment (two lines), so one payment row in the database
    expect(at('refused').entries.length).toBe(3)
    expect(at('refused').entries.filter((e) => e.amountMinor === -1500).length).toBe(1)
  })
})

describe('payOnce', () => {
  it('runs the eight steps with real data', async () => {
    await lab.payTwice() // fresh, leaves Sam 500 and Mia 1500
    const once = await lab.payOnce() // Sam has exactly 500, so it pays
    expect(ids(once)).toEqual(['arrive', 'claim', 'lock', 'check', 'debit', 'credit', 'history', 'save'])
    expect(once.map(bal)).toEqual([[500, 1500], [500, 1500], [500, 1500], [500, 1500], [0, 1500], [0, 2000], [0, 2000], [0, 2000]])
    expect(once.map(locks)).toEqual([[null, null], [null, null], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [null, null]])
    expect(once.map(status)).toEqual([['arrived'], ['working'], ['working'], ['working'], ['working'], ['working'], ['working'], ['paid']])
    expect(once.map((s) => s.sql.length)).toEqual([1, 1, 2, 0, 2, 1, 2, 2])
    expect(once[1].sql[0]).toMatch(/^INSERT INTO idempotency_keys/)
    expect(once.at(-1)!.sql.at(-1)).toBe('COMMIT')
  })
  it('repeated until Sam is empty gives the short refused run', async () => {
    await lab.payTwice() // fresh: Sam 500
    expect(ids(await lab.payOnce())).toContain('save') // Sam now 0
    const refused = await lab.payOnce()
    expect(ids(refused)).toEqual(['arrive', 'claim', 'lock', 'refused'])
    expect(refused.at(-1)!.sql).toEqual(['ROLLBACK'])
    expect(refused.at(-1)!.payments[0].status).toBe('refused')
    expect(refused.map(bal).at(-1)).toEqual([0, 2000])
    expect(locks(refused.at(-1)!)).toEqual([null, null])
  })
  it('on a fresh database pays four times then refuses', async () => {
    const fresh = await createLab()
    for (let i = 0; i < 4; i++) expect(ids(await fresh.payOnce()).at(-1)).toBe('save')
    const last = await fresh.payOnce()
    expect(ids(last)).toEqual(['arrive', 'claim', 'lock', 'refused'])
    expect(bal(last.at(-1)!)).toEqual([0, 2000])
  })
})

describe('payTwice after payOnce', () => {
  it('starts fresh', async () => {
    const l = await createLab()
    await l.payOnce()
    const steps = await l.payTwice()
    expect(bal(steps[0])).toEqual([2000, 0])
    expect(steps[0].entries.length).toBe(1)
    expect(bal(steps.at(-1)!)).toEqual([500, 1500])
    expect(steps.at(-1)!.entries.length).toBe(3)
  })
})

describe('concurrency', () => {
  it('queued calls do not interleave', async () => {
    const l = await createLab()
    const [a, b, c] = await Promise.all([l.payTwice(), l.payOnce(), l.payTwice()])
    expect(ids(a).length).toBe(10)
    expect(ids(b)).toEqual(['arrive', 'claim', 'lock', 'check', 'debit', 'credit', 'history', 'save'])
    expect(bal(b[0])).toEqual([500, 1500]) // runs on the state the first payTwice left
    expect(ids(c).length).toBe(10)
    for (const run of [a, b, c]) {
      const all = flat(run)
      expect(all.filter((q) => q === 'BEGIN').length).toBe(run === b ? 1 : 2)
      expect(all.filter((q) => q === 'COMMIT').length).toBe(1)
    }
  })
})
