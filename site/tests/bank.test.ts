import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBankCommand } from '../src/commands/bank';
import { createBank as createStub } from './bank-stub';
import type { Bank, CheatResult, PayRequest, PayResult } from '../src/adapters/bank-types';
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
      pay: async (): Promise<PayResult> => ({ outcome: 'crashed', message: 'Cut.', balances: { sam: 1500, mia: 500 }, trace: [], intact: true }),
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
    expect(out).toEqual([['bad', 'The books do not add up.'], ['bad', '  sums: 2 violations'], ['dim', 'Type bank reset to start over.']]);
  });

  it('reset starts over', async () => {
    const { load } = await spy();
    const { run } = setup(load);
    await run('bank pay sam mia 5');
    expect(await run('bank reset')).toEqual([['', 'Sam $20.00   Mia $0.00']]);
    expect((await run('bank retry'))[0][1]).toBe('Nothing to retry yet. Try: bank pay sam mia 5');
  });

  it('sql prints an aligned table and a row count', async () => {
    const { load } = await spy({ sql: async () => ({ intact: true, ok: true, columns: ['name', 'balance'], rows: [['sam', '2000'], ['mia', '0']], rowCount: 2 }) });
    const out = await setup(load).run(`bank sql "SELECT name, balance FROM accounts"`);
    expect(out).toEqual([['pre', 'name | balance\n-----+--------\nsam  | 2000\nmia  | 0'], ['dim', '(2 rows)']]);
  });

  it('sql passes the whole quoted statement and shows (1 row)', async () => {
    let got = '';
    const { load } = await spy({ sql: async (t) => { got = t; return { intact: true, ok: true, columns: [], rows: [], rowCount: 1 }; } });
    const out = await setup(load).run(`bank sql "UPDATE entries SET amount_minor = 1"`);
    expect(got).toBe('UPDATE entries SET amount_minor = 1');
    expect(out).toEqual([['dim', '(1 row)']]);
  });

  it('a refusal by the append-only trigger also prints the Blocked line', async () => {
    const error = 'UPDATE on entries is not allowed: ledger rows are append-only';
    const { load } = await spy({ sql: async () => ({ intact: true, ok: false, columns: [], rows: [], rowCount: 0, error }) });
    expect(await setup(load).run('bank sql "UPDATE entries SET amount_minor = 1"')).toEqual([
      ['bad', error],
      ['good', 'Blocked. The ledger never lets past payments be changed.'],
    ]);
  });
  it('sql error is printed in red', async () => {
    const { load } = await spy({ sql: async () => ({ intact: true, ok: false, columns: [], rows: [], rowCount: 0, error: 'ERROR: relation "x" does not exist' }) });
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
  const done = { ok: true, columns: [], rows: [], rowCount: 1 };
  const caught = { ok: false, checks: [{ name: 'sums', violations: 1 }, { name: 'no negative balances', violations: 0 }] };
  const good: CheatResult = {
    fakeSql: 'FAKE', fake: done, faked: { sam: 999999, mia: 0 }, audit: caught, repairSql: 'REPAIR', repair: done, after: { sam: 2000, mia: 0 }, intact: true,
  };
  const cheat = async (over: Partial<CheatResult> = {}) => {
    const { load } = await spy({ cheat: async () => ({ ...good, ...over }) });
    return setup(load).run('bank cheat');
  };

  it('shows the fake balance, the check that caught it, and the real balance at the end', async () => {
    expect(await cheat()).toEqual([
      ['dim', 'Editing a balance directly, skipping the payment code:'],
      ['pre', 'FAKE'],
      ['dim', 'UPDATE 1'],
      ['', 'Sam $9999.99   Mia $0.00'],
      ['dim', 'Now the audit:'],
      ['bad', 'Caught by the check "sums": 1 violation.'],
      ['dim', 'Putting back what Sam\u2019s payment history adds up to:'],
      ['pre', 'REPAIR'],
      ['', 'Sam $20.00   Mia $0.00'],
      ['good', 'The cheat failed. Sam has $20.00 again and every cent adds up.'],
    ]);
  });

  it('never claims the cheat failed when it did not', async () => {
    const broken: Partial<CheatResult>[] = [
      { intact: false },
      { repair: { ...done, ok: false, error: 'no' }, after: { sam: 999999, mia: 0 }, intact: false },
      { audit: undefined, error: 'relation "holds" does not exist', intact: false },
      { audit: { ok: true, checks: [] } },
      { after: undefined, intact: false },
    ];
    for (const b of broken) expect((await cheat(b)).some((l) => l[1].includes('The cheat failed')), JSON.stringify(b)).toBe(false);
    expect((await cheat({ intact: false })).at(-1)![1]).toContain('Do not trust these balances');
  });

  it('refuses to start on books that are already broken, and bank warns about them', async () => {
    const { load } = await spy({ cheat: async () => null, intact: async () => false });
    const { run } = setup(load);
    expect(await run('bank cheat')).toEqual([['bad', 'The database was already edited by hand, so this demo needs a fresh start. Type bank reset, then bank cheat.']]);
    expect((await run('bank')).at(-1)![1]).toContain('Do not trust these balances');
  });

  it('says nothing changed when the update failed or touched no row', async () => {
    for (const fake of [{ ...done, rowCount: 0 }, { ...done, ok: false, rowCount: 0, error: 'permission denied' }]) {
      const out = await cheat({ fake, faked: undefined, audit: undefined, repair: undefined, after: undefined });
      expect(out.at(-1)![1]).toContain('No balance changed');
    }
  });

  it('the Payments Ledger card has a Try to cheat button for it', () => {
    const html = readFileSync('classic.html', 'utf8');
    expect(html).toMatch(/<button[^>]*data-cmd="bank cheat"[^>]*>Try to cheat<\/button>/);
  });
});

describe('bank under bad input', () => {
  it('bad payments are refused before the database is downloaded', async () => {
    let loads = 0;
    const { run } = setup(async () => { loads++; return createStub(); });
    for (const c of ['bank pay sam mia -5', 'bank pay sam', 'bank pay sam sam 5', 'bank pay sam mia 99999', 'bank retry', 'bank nope', 'bank sql'])
      expect((await run(c))[0][0], c).toBe('bad');
    expect(loads).toBe(0);
  });

  it('gives up on a database that never loads, and can try again', async () => {
    let n = 0;
    const lines: string[] = [];
    const cmd = createBankCommand(() => (n++ ? createStub() : new Promise<Bank>(() => {})), undefined, 20);
    const t = new Terminal({ registry: new Registry().register(cmd), prompt: () => '', wait: async () => {}, sink: { add: (_c, x) => void lines.push(x), clear: () => {} } });
    await t.run('bank');
    expect(lines.at(-1)).toContain('The bank could not start');
    await t.run('bank');
    expect(lines).toContain('Sam $20.00   Mia $0.00');
  });

  it('sends SQL as typed: single quotes and double spaces survive, outer double quotes go', async () => {
    const sqls: string[] = [];
    const { load } = await spy({ sql: async (t) => { sqls.push(t); return { ok: true, columns: ['x'], rows: [['1']], rowCount: 1, intact: true }; } });
    const { run } = setup(load);
    await run(`bank sql SELECT 'a  b' AS x`);
    await run(`bank sql "SELECT 'a  b' AS x"`);
    await run(`BANK SQL SELECT 1`);
    expect(sqls).toEqual([`SELECT 'a  b' AS x`, `SELECT 'a  b' AS x`, 'SELECT 1']);
  });

  it('says when only the first rows are shown', async () => {
    const { load } = await spy({ sql: async () => ({ intact: true, ok: true, columns: ['x'], rows: [['1'], ['2']], rowCount: 80 }) });
    expect((await setup(load).run('bank sql "SELECT 1"')).at(-1)).toEqual(['dim', '(80 rows, first 2 shown)']);
  });

  it('SQL that breaks the books is caught at once, whatever word it starts with', async () => {
    const { load } = await spy({ sql: async () => ({ ok: true, columns: [], rows: [], rowCount: 1, intact: false }) });
    const { run } = setup(load);
    for (const c of ['bank sql UPDATE accounts SET x = 1', 'bank sql SELECT f()', 'bank sql EXPLAIN ANALYZE UPDATE accounts SET x = 1'])
      expect((await run(c)).at(-1)![1], c).toContain('no longer passes the audit');
  });

  it('a payment on broken books never looks fine, whatever its outcome', async () => {
    for (const outcome of ['paid', 'replayed', 'refused', 'crashed'] as const) {
      const { load } = await spy({ pay: async () => ({ outcome, message: 'm', balances: { sam: 2000, mia: 0 }, trace: [], intact: false }) });
      const out = await setup(load).run('bank pay sam mia 5');
      expect(out.at(-1)![1], outcome).toContain('Do not trust these balances');
      expect(out.some((l) => /Nothing is missing|Next:/.test(l[1])), outcome).toBe(false);
    }
  });

  it('a reset that was cancelled does not wipe a later payment', async () => {
    const real = await createStub();
    let finish = () => {};
    const { load } = await spy({ reset: async () => { await new Promise<void>((d) => { finish = d; }); return real.balances(); } });
    const lines: string[] = [];
    const t = new Terminal({ registry: new Registry().register(createBankCommand(load)), prompt: () => '', wait: async () => {}, sink: { add: (_c, x) => void lines.push(x), clear: () => {} } });
    void t.run('bank reset');
    await new Promise((d) => setTimeout(d, 5));
    t.cancel();
    await t.run('bank pay sam mia 5');
    finish();
    await new Promise((d) => setTimeout(d, 5));
    await t.run('bank retry');
    expect(lines.some((l) => l.startsWith('Same receipt'))).toBe(true);
  });

  it('points to bank reset when the tables are gone', async () => {
    const { load } = await spy({ balances: async () => { throw new Error('relation "accounts" does not exist'); } });
    expect((await setup(load).run('bank')).at(-1)).toEqual(['dim', 'Type bank reset to start over.']);
  });
});
