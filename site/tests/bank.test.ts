import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBankCommand } from '../src/commands/bank';
import { createBank as createStub } from './bank-stub';
import type { Bank, PayRequest, PayResult } from '../src/adapters/bank-types';
import { Registry } from '../src/terminal/registry';
import { Terminal } from '../src/terminal/terminal';

function setup(load: () => Promise<Bank>) {
  const lines: [string, string][] = [];
  const t = new Terminal({
    registry: new Registry().register(createBankCommand(load)),
    prompt: () => '',
    wait: async () => {},
    sink: { add: (c, x) => void lines.push([c, x]), clear: () => {} },
  });
  const run = async (c: string) => { lines.length = 0; await t.run(c); return lines.filter((l) => l[0] !== 'ps' && !l[1].startsWith('Opening the Postgres')); };
  return { run, lines };
}
/** A stub bank that records pay requests and can be overridden. */
async function spy(over: Partial<Bank> = {}) {
  const real = await createStub();
  const reqs: PayRequest[] = [];
  const bank: Bank = { ...real, pay: (r) => { reqs.push(r); return real.pay(r); }, ...over };
  return { bank, reqs, load: async () => bank };
}

describe('bank command', () => {
  it('shows balances and prints the loading line first', async () => {
    const { load } = await spy();
    const { run, lines } = setup(load);
    await run('bank');
    expect(lines[1]).toEqual(['dim', 'Opening the Postgres database in your browser...']);
    expect(lines.slice(2)).toEqual([['', 'Sam $20.00   Mia $0.00'], ['dim', 'Try: bank pay sam mia 5']]);
  });

  it('loads the bank only once', async () => {
    let n = 0;
    const { bank } = await spy();
    const { run } = setup(async () => { n++; return bank; });
    await run('bank'); await run('bank');
    expect(n).toBe(1);
  });

  it('paid: sends cents and a uuid key', async () => {
    const { load, reqs } = await spy();
    expect(await setup(load).run('bank pay sam mia 5')).toEqual([
      ['good', 'Paid $5.00 from Sam to Mia.'], ['', 'Sam $15.00   Mia $5.00'], ['dim', 'Next: bank retry. Its SQL is in the Database tab (type db).'],
    ]);
    expect(reqs[0]).toMatchObject({ from: 'sam', to: 'mia', amountMinor: 500 });
    expect(reqs[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(reqs[0].crash).toBeUndefined();
  });

  it('retry reuses the same key without crash, and gets "replayed" after a paid payment', async () => {
    const { load, reqs } = await spy();
    const { run } = setup(load);
    await run('bank pay sam mia 5');
    const out = await run('bank retry');
    expect(reqs[1].idempotencyKey).toBe(reqs[0].idempotencyKey);
    expect(out[0]).toEqual(['good', 'Same receipt as before. Mia was paid once.']);
  });

  it('retry after a crash pays once with the same key', async () => {
    const { load, reqs } = await spy();
    const { run } = setup(load);
    await run('bank pay sam mia 5 --crash');
    const out = await run('bank retry');
    expect(reqs[0].crash).toBe(true);
    expect(reqs[1].crash).toBeUndefined();
    expect(reqs[1].idempotencyKey).toBe(reqs[0].idempotencyKey);
    expect(out[0]).toEqual(['good', 'Paid $5.00 from Sam to Mia.']);
  });

  it('retry with nothing to retry does not start the bank', async () => {
    let n = 0;
    const out = await setup(async () => { n++; return (await spy()).bank; }).run('bank retry');
    expect(out).toEqual([['bad', 'Nothing to retry yet. Try: bank pay sam mia 5']]);
    expect(n).toBe(0);
  });

  it('refused shows the bank message in red', async () => {
    const { load } = await spy();
    const out = await setup(load).run('bank pay sam mia 50');
    expect(out[0][0]).toBe('bad');
    expect(out[1]).toEqual(['', 'Sam $20.00   Mia $0.00']);
  });

  it('crashed with unchanged balances: shows mid state, then the undo line', async () => {
    const { load } = await spy();
    expect(await setup(load).run('bank pay sam mia 5 --crash')).toEqual([
      ['bad', 'The connection was cut before the payment was saved.'],
      ['dim', 'At that moment: Sam $15.00   Mia $5.00'],
      ['good', 'The database undid the half-finished payment. Nothing is missing.'],
      ['dim', 'This crash is simulated. The Java version was tested by killing the real programs 200 times.'],
      ['', 'Sam $20.00   Mia $0.00'],
      ['dim', 'Next: bank retry. Its SQL is in the Database tab (type db).'],
    ]);
  });

  it('crashed with changed balances: no undo claim', async () => {
    const { load } = await spy({
      pay: async (): Promise<PayResult> => ({ outcome: 'crashed', message: 'Cut.', balances: { sam: 1500, mia: 500 }, trace: [] }),
    });
    const out = await setup(load).run('bank pay sam mia 5 --crash');
    expect(out.some((l) => l[1].includes('undid'))).toBe(false);
    expect(out).toContainEqual(['', 'Sam $15.00   Mia $5.00']);
  });

  it('--show prints the SQL in the dim pre style', async () => {
    const { load } = await spy();
    const out = await setup(load).run('bank pay sam mia 5 --show');
    expect(out[0][0]).toBe('dim pre');
    expect(out[0][1]).toContain('UPDATE accounts');
  });

  it('audit ok and failing', async () => {
    const ok = await spy();
    expect((await setup(ok.load).run('bank audit'))[0]).toEqual(['good', 'Every cent adds up.']);
    const bad = await spy({ audit: async () => ({ ok: false, checks: [{ name: 'sums', violations: 2 }] }) });
    const out = await setup(bad.load).run('bank audit');
    expect(out).toEqual([['bad', 'The books do not add up.'], ['dim', '  sums: 2 violations']]);
  });

  it('reset starts over', async () => {
    const { load } = await spy();
    const { run } = setup(load);
    await run('bank pay sam mia 5');
    expect(await run('bank reset')).toEqual([['', 'Sam $20.00   Mia $0.00']]);
    expect((await run('bank retry'))[0][1]).toBe('Nothing to retry yet. Try: bank pay sam mia 5');
  });

  it('sql prints an aligned table and a row count', async () => {
    const { load } = await spy({ sql: async () => ({ ok: true, columns: ['name', 'balance'], rows: [['sam', '2000'], ['mia', '0']], rowCount: 2 }) });
    const out = await setup(load).run(`bank sql "SELECT name, balance FROM accounts"`);
    expect(out).toEqual([['pre', 'name | balance\n-----+--------\nsam  | 2000\nmia  | 0'], ['dim', '(2 rows)']]);
  });

  it('sql passes the whole quoted statement and shows (1 row)', async () => {
    let got = '';
    const { load } = await spy({ sql: async (t) => { got = t; return { ok: true, columns: [], rows: [], rowCount: 1 }; } });
    const out = await setup(load).run(`bank sql "UPDATE entries SET amount_minor = 1"`);
    expect(got).toBe('UPDATE entries SET amount_minor = 1');
    expect(out).toEqual([['dim', '(1 row)']]);
  });

  it('a refusal by the append-only trigger also prints the Blocked line', async () => {
    const error = 'UPDATE on entries is not allowed: ledger rows are append-only';
    const { load } = await spy({ sql: async () => ({ ok: false, columns: [], rows: [], rowCount: 0, error }) });
    expect(await setup(load).run('bank sql "UPDATE entries SET amount_minor = 1"')).toEqual([
      ['bad', error],
      ['good', 'Blocked. The ledger never lets past payments be changed.'],
    ]);
  });
  it('sql error is printed in red', async () => {
    const { load } = await spy({ sql: async () => ({ ok: false, columns: [], rows: [], rowCount: 0, error: 'ERROR: relation "x" does not exist' }) });
    expect(await setup(load).run('bank sql "SELECT * FROM x"')).toEqual([['bad', 'ERROR: relation "x" does not exist']]);
  });

  it('prints a red line when the bank fails to load, and tries again next time', async () => {
    let n = 0;
    const { bank } = await spy();
    const { run } = setup(async () => { if (n++ === 0) throw new Error('no wasm'); return bank; });
    expect(await run('bank')).toEqual([['bad', 'The bank could not start. Check your connection, then try again.']]);
    expect((await run('bank'))[0][1]).toBe('Sam $20.00   Mia $0.00');
  });

  it.each(['bank pay sam mia 0', 'bank pay sam mia -5', 'bank pay sam mia 1.234', 'bank pay sam mia x', 'bank pay sam sam 5', 'bank pay sam bob 5', 'bank pay sam mia', 'bank pay sam mia 1001'])(
    'rejects %s', async (c) => {
      const { load, reqs } = await spy();
      const out = await setup(load).run(c);
      expect(out[0][0]).toBe('bad');
      expect(reqs).toEqual([]);
    });
});

describe('bank cheat', () => {
  const UPDATE = "UPDATE accounts SET balance_minor = 999999 WHERE name = 'Sam'";
  async function cheater(over: Partial<Bank> = {}) {
    const sqls: string[] = [];
    let cheated = false;
    const real = await createStub();
    const bank: Bank = {
      ...real,
      balances: async () => (cheated ? { sam: 999999, mia: 0 } : real.balances()),
      sql: async (t) => { sqls.push(t); cheated = true; return { ok: true, columns: [], rows: [], rowCount: 1 }; },
      audit: async () => ({ ok: false, checks: [{ name: 'money in equals money out', violations: 1 }, { name: 'no negative balances', violations: 0 }] }),
      reset: async () => { cheated = false; return real.reset(); },
      ...over,
    };
    return { sqls, load: async () => bank };
  }

  it('really updates Sam with bank.sql, shows the SQL, runs the audit and names the check that caught it', async () => {
    const { load, sqls } = await cheater();
    const out = await setup(load).run('bank cheat');
    expect(sqls).toEqual([UPDATE]);
    expect(out).toContainEqual(['pre', UPDATE]);
    expect(out).toContainEqual(['dim', 'UPDATE 1']);
    expect(out).toContainEqual(['', 'Sam $9999.99   Mia $0.00']);
    expect(out).toContainEqual(['bad', 'The books do not add up.']);
    expect(out).toContainEqual(['bad', 'Caught by the check "money in equals money out": 1 violation.']);
    expect(out.some((l) => l[1].includes('no negative balances'))).toBe(false); // that check passed
    expect(out.at(-1)).toEqual(['dim', 'Type bank reset to start over.']);
  });

  it('says so when the audit finds nothing, instead of claiming a catch', async () => {
    const { load } = await cheater({ audit: async () => ({ ok: true, checks: [] }) });
    const out = await setup(load).run('bank cheat');
    expect(out).toContainEqual(['good', 'Every cent adds up. The audit did not catch the edit.']);
    expect(out.some((l) => l[1].includes('Caught by'))).toBe(false);
  });

  it('stops when the update fails, and does not run the audit', async () => {
    let audited = false;
    const { load } = await cheater({
      sql: async () => ({ ok: false, columns: [], rows: [], rowCount: 0, error: 'permission denied' }),
      audit: async () => { audited = true; return { ok: true, checks: [] }; },
    });
    const out = await setup(load).run('bank cheat');
    expect(out).toContainEqual(['bad', 'The update failed: permission denied']);
    expect(audited).toBe(false);
  });

  it('stops when no row was changed', async () => {
    const { load } = await cheater({ sql: async () => ({ ok: true, columns: [], rows: [], rowCount: 0 }) });
    const out = await setup(load).run('bank cheat');
    expect(out.at(-1)![1]).toContain('No account named Sam was changed');
  });

  it('prints the failure when the audit throws', async () => {
    const { load } = await cheater({ audit: async () => { throw new Error('connection lost'); } });
    const out = await setup(load).run('bank cheat');
    expect(out).toContainEqual(['bad', 'The cheat could not finish: connection lost']);
    expect(out.at(-1)).toEqual(['dim', 'Type bank reset to start over.']);
  });

  it('can run twice, and says Sam already had the money the second time', async () => {
    const { load, sqls } = await cheater();
    const { run } = setup(load);
    const first = await run('bank cheat');
    expect(first).toContainEqual(['bad', 'The books do not add up.']);
    const second = await run('bank cheat');
    expect(sqls).toEqual([UPDATE, UPDATE]);
    expect(second).toContainEqual(['bad', 'The books do not add up.']);
  });

  it('bank reset after a cheat starts over', async () => {
    const { load } = await cheater();
    const { run } = setup(load);
    await run('bank cheat');
    expect(await run('bank reset')).toEqual([['', 'Sam $20.00   Mia $0.00']]);
  });

  it('the Payments Ledger card has a Try to cheat button for it', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toMatch(/<button[^>]*data-cmd="bank cheat"[^>]*>Try to cheat<\/button>/);
  });
});
