import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountLab, FIRST_HINT, MAX_LINES, SLOW_MS, STARTING, STEP_MS, WAIT_MS } from '../src/lab/lab';
import { beatMs, columnOrder, commentsFor, diffGrids, doneComment, highlightSql, metaCommand, playbackMs, psqlLines, psqlTable, shorten, sqlLines, tagFor } from '../src/lab/pure';
import type { Grid, Lab, LabEvent, LabOutcome, LabStatement, Tables, TerminalActivity } from '../src/adapters/lab-types';

// ---------- fixtures that follow the contract
const SAM = '11111111-1111-4111-8111-111111111111';
const MIA = '22222222-2222-4222-8222-222222222222';
type L = Record<string, 1 | 2>;
const g = (columns: string[], rows: string[][]): Grid => ({ columns, rows });
const NONE = g([], []);

interface World { sam: number; mia: number; keys?: number; transfers?: number; entries?: [string, string][] }
const world = (w: World): Tables => ({
  accounts: g(['id', 'name', 'type', 'balance_minor'], [[SAM, 'Sam', 'CUSTOMER', String(w.sam)], [MIA, 'Mia', 'CUSTOMER', String(w.mia)]]),
  entries: g(['id', 'account_id', 'amount_minor'], (w.entries ?? []).map((e, i) => [String(i + 1), e[0], e[1]])),
  transfers: g(['id', 'amount_minor'], Array.from({ length: w.transfers ?? 0 }, (_, i) => [`t${i + 1}`, '500'])),
  idempotency_keys: g(['key', 'status'], Array.from({ length: w.keys ?? 0 }, (_, i) => [`k${i + 1}`, 'DONE'])),
});
const st = (payment: 1 | 2, sql: string, tag: string, tables: Tables, locks: L = {}, result: Grid = NONE): LabStatement =>
  ({ kind: 'statement', payment, sql, tag, result, tables, locks });
const both: L = { [SAM]: 1, [MIA]: 1 };
const FU = `SELECT id, balance_minor FROM accounts WHERE id = '${SAM}' FOR UPDATE`;
const FU2 = `SELECT id, balance_minor FROM accounts WHERE id = '${MIA}' FOR UPDATE`;
const ent = (a: string, v: string): [string, string] => [a, v];

const t0 = world({ sam: 2000, mia: 0 });
const ONE: LabEvent[] = [
  st(1, 'BEGIN', 'BEGIN', t0),
  st(1, "INSERT INTO idempotency_keys (key, request_hash) VALUES ('lab-1', 'abc')", 'INSERT 0 1', world({ sam: 2000, mia: 0, keys: 1 })),
  st(1, FU, 'SELECT 1', world({ sam: 2000, mia: 0, keys: 1 }), { [SAM]: 1 }, g(['id', 'balance_minor'], [[SAM, '2000']])),
  st(1, FU2, 'SELECT 1', world({ sam: 2000, mia: 0, keys: 1 }), both, g(['id', 'balance_minor'], [[MIA, '0']])),
  st(1, 'INSERT INTO transfers (id, amount_minor) VALUES (1, 500)', 'INSERT 0 1', world({ sam: 2000, mia: 0, keys: 1, transfers: 1 }), both),
  st(1, 'UPDATE accounts SET balance_minor = balance_minor - 500 WHERE id = 1', 'UPDATE 1', world({ sam: 1500, mia: 0, keys: 1, transfers: 1 }), both),
  st(1, 'UPDATE accounts SET balance_minor = balance_minor + 500 WHERE id = 2', 'UPDATE 1', world({ sam: 1500, mia: 500, keys: 1, transfers: 1 }), both),
  st(1, 'INSERT INTO entries (account_id, amount_minor) VALUES (1, -500)', 'INSERT 0 1', world({ sam: 1500, mia: 500, keys: 1, transfers: 1, entries: [ent(SAM, '-500')] }), both),
  st(1, 'INSERT INTO entries (account_id, amount_minor) VALUES (2, 500)', 'INSERT 0 1', world({ sam: 1500, mia: 500, keys: 1, transfers: 1, entries: [ent(SAM, '-500'), ent(MIA, '500')] }), both),
  st(1, "UPDATE idempotency_keys SET status = 'DONE'", 'UPDATE 1', world({ sam: 1500, mia: 500, keys: 1, transfers: 1, entries: [ent(SAM, '-500'), ent(MIA, '500')] }), both),
  st(1, 'COMMIT', 'COMMIT', world({ sam: 1500, mia: 500, keys: 1, transfers: 1, entries: [ent(SAM, '-500'), ent(MIA, '500')] })),
  { kind: 'outcome', payment: 1, amountMinor: 500, from: 'Sam', outcome: 'paid', tables: world({ sam: 1500, mia: 500, keys: 1, transfers: 1, entries: [ent(SAM, '-500'), ent(MIA, '500')] }), locks: {} },
];
const after1 = world({ sam: 500, mia: 1500, keys: 1, transfers: 1, entries: [ent(SAM, '-1500'), ent(MIA, '1500')] });
const TWO: LabEvent[] = [
  st(1, 'BEGIN', 'BEGIN', t0),
  st(1, FU, 'SELECT 1', t0, { [SAM]: 1 }, g(['id', 'balance_minor'], [[SAM, '2000']])),
  st(1, FU2, 'SELECT 1', t0, both),
  { kind: 'wait', payment: 2, tables: t0, locks: both },
  st(1, 'UPDATE accounts SET balance_minor = balance_minor - 1500 WHERE id = 1', 'UPDATE 1', world({ sam: 500, mia: 0 }), both),
  st(1, 'COMMIT', 'COMMIT', after1),
  { kind: 'outcome', payment: 1, amountMinor: 1500, from: 'Sam', outcome: 'paid', tables: after1, locks: {} },
  st(2, 'BEGIN', 'BEGIN', after1),
  st(2, FU, 'SELECT 1', after1, { [SAM]: 2 }),
  st(2, FU2, 'SELECT 1', after1, { [SAM]: 2, [MIA]: 2 }),
  st(2, 'ROLLBACK', 'ROLLBACK', after1),
  { kind: 'outcome', payment: 2, amountMinor: 1500, from: 'Sam', outcome: 'refused', code: 'INSUFFICIENT_FUNDS', tables: after1, locks: {} },
];

// ---------- the pure parts
describe('psqlTable', () => {
  it('draws a centred header, a rule, aligned rows and a count', () => {
    expect(psqlTable(g(['id', 'name', 'balance_minor'], [['1', 'Sam', '2000'], ['10', 'Mia', '0']]))).toBe(
      [' id | name | balance_minor', '----+------+---------------', '  1 | Sam  |          2000', ' 10 | Mia  |             0', '(2 rows)'].join('\n'),
    );
  });
  it('says (1 row) and (0 rows), and draws nothing without columns', () => {
    expect(psqlTable(g(['n'], [['7']]))).toBe(' n\n---\n 7\n(1 row)');
    expect(psqlTable(g(['n'], []))).toBe(' n\n---\n(0 rows)');
    expect(psqlTable(NONE)).toBe('');
  });
  it('keeps NULL and multi-line values on one line', () => {
    expect(psqlTable(g(['a'], [['NULL'], ['x\ny']]))).toContain(' x y');
  });
});

describe('tagFor', () => {
  it('builds Postgres-style tags', () => {
    expect(tagFor('select * from accounts;', 3)).toBe('SELECT 3');
    expect(tagFor('INSERT INTO t VALUES (1)', 1)).toBe('INSERT 0 1');
    expect(tagFor('  update accounts set x = 1', 2)).toBe('UPDATE 2');
    expect(tagFor('DELETE FROM t', 0)).toBe('DELETE 0');
    expect(tagFor('commit', 0)).toBe('COMMIT');
  });
});

describe('highlightSql', () => {
  const show = (s: string) => highlightSql(s).filter((t) => t.cls).map((t) => `${t.cls}:${t.text}`);
  it('colours keywords and makes FOR UPDATE, COMMIT, ROLLBACK strongest', () => {
    expect(show('SELECT * FROM accounts WHERE id = 5 FOR   UPDATE')).toEqual(['kw:SELECT', 'kw:FROM', 'kw:WHERE', 'num:5', 'strong:FOR', 'strong:UPDATE']);
    expect(show('commit')).toEqual(['strong:commit']);
    expect(show('ROLLBACK;')).toEqual(['strong:ROLLBACK']);
  });
  it('ignores words inside quoted strings and identifiers, and handles escaped quotes', () => {
    expect(show("INSERT INTO t VALUES ('select from commit ''for update''')")).toEqual(['kw:INSERT', 'kw:INTO', 'kw:VALUES', "str:'select from commit ''for update'''"]);
    expect(show('SELECT "from" FROM t')).toEqual(['kw:SELECT', 'kw:FROM']);
  });
  it('keeps every character', () => {
    const sql = "SELECT 'a\nb' -- note\nFROM t FOR\nUPDATE";
    expect(highlightSql(sql).map((t) => t.text).join('')).toBe(sql);
  });
  it('colours comments', () => {
    expect(show('SELECT 1 -- from nowhere')).toEqual(['kw:SELECT', 'num:1', 'cmt:-- from nowhere']);
  });
});

describe('diffGrids', () => {
  const a = g(['id', 'v'], [['1', 'x'], ['2', 'y']]);
  it('finds changed cells and new rows, matching on the first column', () => {
    const d = diffGrids(a, g(['id', 'v'], [['2', 'z'], ['1', 'x'], ['3', 'n']]));
    expect([...d.cells]).toEqual(['0,1']);
    expect([...d.newRows]).toEqual([2]);
  });
  it('finds nothing without a before grid or when nothing changed', () => {
    expect(diffGrids(undefined, a).cells.size + diffGrids(undefined, a).newRows.size).toBe(0);
    expect(diffGrids(a, a).cells.size).toBe(0);
  });
  it('does not crash when the columns changed', () => {
    const d = diffGrids(a, g(['id', 'w', 'v'], [['1', 'new', 'x'], ['2', 'new', 'q'], ['9', 'a', 'b']]));
    expect([...d.cells]).toEqual(['1,2']);
    expect([...d.newRows]).toEqual([2]);
    expect(() => diffGrids(a, g(['other'], [['1']]))).not.toThrow();
    expect(() => diffGrids(a, NONE)).not.toThrow();
    expect(() => diffGrids(a, g(['id', 'v'], [['1']]))).not.toThrow();
  });
});

describe('commentsFor', () => {
  const c1 = commentsFor(ONE, t0);
  const c2 = commentsFor(TWO, t0);
  it('says every comment from the spec for one payment', () => {
    expect(c1.map((c) => c.join('|'))).toEqual([
      '-- start a transaction: all of it is saved, or none of it',
      "-- save a unique key, so a retry can't pay twice",
      '-- lock both accounts, so no other payment can use them',
      '', // the second FOR UPDATE
      '-- record the transfer',
      '-- take 500 cents from Sam',
      '-- give 500 cents to Mia',
      '-- write the history: one minus, one plus',
      '', // the second entry
      '-- keep the reply with the key',
      '-- save everything at once and release the locks',
      '-- done: Sam 2000 -> 1500, Mia 0 -> 500',
    ]);
  });
  it('says the wait and the refusal with numbers from the run', () => {
    expect(c2[3]).toEqual([
      "-- payment 2 needs Sam's row, but payment 1 has locked it, so it waits",
      '-- this wait is staged: the browser database allows one connection. In the Java ledger, Postgres itself makes payment 2 wait',
    ]);
    expect(c2[4]).toEqual(['-- take 1500 cents from Sam']);
    expect(c2[7]).toEqual(['-- start a transaction: all of it is saved, or none of it']);
    expect(c2[8]).toEqual(['-- lock both accounts, so no other payment can use them']);
    expect(c2[10]).toEqual(['-- Sam has 500 cents and needs 1500: refused, INSUFFICIENT_FUNDS']);
  });
  it('gives no comment to a refusal that is not refused', () => {
    expect(commentsFor([st(1, 'ROLLBACK', 'ROLLBACK', t0)], t0)).toEqual([[]]);
  });
});

// ---------- the screen
let calm = false;
let narrow = false;
const flush = () => vi.advanceTimersByTimeAsync(0);
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const lines = () => [...document.querySelectorAll('.clog .ln')].map((l) => l.textContent!);
const text = () => lines().join('\n');
const btn = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.lab button')].find((b) => b.textContent === name)!;
const tabBtn = (n: string) => document.getElementById(`lab-tab-${n}`) as HTMLButtonElement;
const selected = () => document.querySelector('.ttabs [aria-selected=true]')!.id.replace('lab-tab-', '');
const cells = (sel = 'tbody tr') => [...document.querySelectorAll(`.area ${sel}`)].map((r) => r.textContent);
const typeSql = (v: string) => {
  const inp = document.querySelector<HTMLInputElement>('.cfield input')!;
  inp.value = v;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('.cprompt')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
};
const key = (k: string) => {
  const inp = document.querySelector<HTMLInputElement>('.cfield input')!;
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  inp.dispatchEvent(ev);
  return inp.value;
};

function setup(over: Partial<Lab> = {}, loadFn?: () => Promise<Lab>) {
  document.body.innerHTML = '<section id="lab" hidden></section>';
  const lab: Lab = {
    tables: vi.fn(async () => t0),
    payOnce: vi.fn(async () => ONE),
    payTwice: vi.fn(async () => TWO),
    sql: vi.fn(async () => ({ ok: true, columns: ['n'], rows: [['1']], rowCount: 1, tables: t0 })),
    reset: vi.fn(async () => t0),
    terminal: vi.fn(async () => ({ activity: [], tables: t0 })),
    onTerminal: vi.fn(),
    ...over,
  };
  const load = vi.fn(loadFn ?? (async () => lab));
  const root = document.getElementById('lab')!;
  const api = mountLab(root, load);
  const open = async () => { root.hidden = false; api.opened(); await flush(); };
  return { lab, load, api, root, open };
}

beforeEach(() => {
  vi.useFakeTimers();
  calm = false;
  narrow = false;
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced/.test(q) ? calm : narrow }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('loading', () => {
  it('starts nothing until the tab is first opened, then only once', async () => {
    const { load, open, api } = setup();
    await tick(5000);
    expect(load).not.toHaveBeenCalled();
    expect(text()).toBe('');
    await open();
    expect(load).toHaveBeenCalledTimes(1);
    api.pause();
    await open();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows the starting line, then the tables with row counts', async () => {
    let done!: (l: Lab) => void;
    const { lab, open } = setup({}, () => new Promise<Lab>((r) => { done = r; }));
    await open();
    expect(lines()).toEqual([STARTING]);
    expect(btn('Run a payment').disabled).toBe(true);
    done(lab);
    await flush();
    expect(btn('Run a payment').disabled).toBe(false);
    expect(tabBtn('accounts').textContent).toBe('accounts 2');
    expect(tabBtn('entries').textContent).toBe('entries 0');
    expect(selected()).toBe('accounts');
    expect([...document.querySelectorAll('.area th')].map((h) => h.textContent)).toEqual(['id', 'name', 'type', 'balance_minor']);
    expect(document.querySelectorAll('.area th[scope=col]').length).toBe(4);
  });

  it('prints the failure with a Retry that starts again', async () => {
    let fail = true;
    const { lab, open, load } = setup({}, async () => { if (fail) throw new Error('no wasm'); return lab2; });
    const lab2 = lab;
    await open();
    expect(text()).toContain('Could not start the database: no wasm');
    expect(btn('Run a payment').disabled).toBe(true);
    fail = false;
    btn('Retry').click();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(lines().filter((l) => l === STARTING).length).toBe(2);
    expect(text()).not.toContain('Could not start');
    expect(btn('Run a payment').disabled).toBe(false);
    expect(tabBtn('accounts').textContent).toBe('accounts 2');
  });
});

describe('playback', () => {
  it('prints one statement at once, then one every 900ms, in order, with comments first', async () => {
    const { open } = setup();
    await open();
    const before = lines().length;
    btn('Run a payment').click();
    await flush();
    expect(lines().slice(before)).toEqual(['-- start a transaction: all of it is saved, or none of it', 'ledger=# BEGIN', 'BEGIN']);
    await tick(STEP_MS - 1);
    expect(lines().length).toBe(before + 3);
    await tick(1);
    expect(lines().slice(before + 3, before + 5)).toEqual(["-- save a unique key, so a retry can't pay twice", expect.stringContaining('ledger=# INSERT INTO idempotency_keys')]);
    await tick(20000);
    expect(text()).toContain('-- take 500 cents from Sam');
    expect(lines().at(-2)).toBe('COMMIT');
    expect(lines().at(-1)).toBe('-- done: Sam 2000 -> 1500, Mia 0 -> 500');
    expect(btn('Run a payment')).toBeDefined();
    expect(document.querySelector<HTMLElement>('.acts button:last-child')!.hidden).toBe(true);
  });

  it('prints result rows as a psql table before the tag', async () => {
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await tick(STEP_MS + SLOW_MS * 2);
    const t = text();
    expect(t).toContain('| balance_minor');
    expect(t.indexOf('(1 row)')).toBeLessThan(t.indexOf('SELECT 1'));
    expect(t.indexOf('(1 row)')).toBeGreaterThan(t.indexOf('FOR UPDATE'));
  });

  it('prefixes each statement with its payment in a two-payment run, and waits 2.5s at the wait', async () => {
    const { open } = setup();
    await open();
    btn('Run two at once').click();
    await flush();
    await tick(STEP_MS + SLOW_MS); // BEGIN, FOR UPDATE, FOR UPDATE
    expect(document.querySelectorAll('.p1').length).toBe(3);
    const n = lines().length;
    await tick(SLOW_MS); // the wait
    expect(text()).toContain("-- payment 2 needs Sam's row, but payment 1 has locked it, so it waits");
    expect(text()).toContain('this wait is staged');
    const afterWait = lines().length;
    expect(afterWait).toBeGreaterThan(n);
    await tick(WAIT_MS - 1);
    expect(lines().length).toBe(afterWait);
    await tick(1);
    expect(lines().length).toBeGreaterThan(afterWait);
    await tick(20000);
    expect(document.querySelectorAll('.p2').length).toBe(4);
    expect(document.querySelector('.p2')!.textContent).toBe('payment 2 ');
    expect(text()).toContain('-- Sam has 500 cents and needs 1500: refused, INSUFFICIENT_FUNDS');
    expect(text().indexOf('-- Sam has 500')).toBeLessThan(text().lastIndexOf('ROLLBACK'));
  });

  it('Pause stops the run, Resume carries on, and leaving the tab pauses', async () => {
    const { open, api } = setup();
    await open();
    btn('Run a payment').click();
    await tick(STEP_MS);
    const pauseBtn = document.querySelector<HTMLButtonElement>('.acts button:last-child')!;
    expect(pauseBtn.hidden).toBe(false);
    expect(pauseBtn.textContent).toBe('Pause');
    pauseBtn.click();
    expect(pauseBtn.textContent).toBe('Resume');
    const n = lines().length;
    await tick(STEP_MS * 10);
    expect(lines().length).toBe(n);
    pauseBtn.click();
    expect(pauseBtn.textContent).toBe('Pause');
    expect(lines().length).toBeGreaterThan(n);
    const m = lines().length;
    api.pause();
    expect(pauseBtn.textContent).toBe('Resume');
    await tick(STEP_MS * 10);
    expect(lines().length).toBe(m);
    await open(); // coming back keeps it paused
    expect(pauseBtn.textContent).toBe('Resume');
    pauseBtn.click();
    await tick(30000);
    expect(lines().at(-2)).toBe('COMMIT');
    expect(pauseBtn.hidden).toBe(true);
  });

  it('pause() with nothing playing does nothing', async () => {
    const { open, api } = setup();
    await open();
    api.pause();
    expect(document.querySelector<HTMLElement>('.acts button:last-child')!.hidden).toBe(true);
  });

  it('prints everything at once for visitors who prefer reduced motion', async () => {
    calm = true;
    const { open } = setup();
    await open();
    btn('Run two at once').click();
    await flush();
    expect(text()).toContain('-- Sam has 500 cents and needs 1500');
    expect(lines().at(-2)).toBe('ROLLBACK');
    expect(lines().at(-1)).toBe('-- payment 2 done: refused, INSUFFICIENT_FUNDS. Balances did not change: Sam 500, Mia 1500');
    expect(document.querySelector<HTMLElement>('.acts button:last-child')!.hidden).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('typing, Reset or a new run mid-playback prints the rest first', async () => {
    for (const act of [() => typeSql('select 1;'), () => btn('Reset').click(), () => btn('Run two at once').click()]) {
      const { open } = setup();
      await open();
      btn('Run a payment').click();
      await tick(STEP_MS);
      expect(text()).not.toContain('\nCOMMIT');
      act();
      await flush();
      const t = text();
      expect(t).toContain('-- save everything at once and release the locks');
      expect(t.indexOf('COMMIT')).toBeLessThan(t.search(/select 1;|reset the database|payment 1 BEGIN/));
    }
  });

  it('prints the rest first even when paused', async () => {
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await tick(STEP_MS);
    document.querySelector<HTMLButtonElement>('.acts button:last-child')!.click();
    btn('Reset').click();
    await flush();
    expect(text()).toContain('-- save everything at once and release the locks');
    expect(document.querySelector<HTMLElement>('.acts button:last-child')!.hidden).toBe(true);
  });

  it('shows an engine failure and keeps working', async () => {
    const { open } = setup({ payOnce: vi.fn(async () => { throw new Error('boom'); }) });
    await open();
    btn('Run a payment').click();
    await flush();
    expect(text()).toContain('Something went wrong: boom');
    expect(btn('Run a payment').disabled).toBe(false);
  });
});

describe('the table area', () => {
  it('highlights the changed cell and the new row, for one statement only', async () => {
    const { open } = setup();
    await open();
    calm = false;
    btn('Run a payment').click();
    await tick(2750); // BEGIN .. UPDATE - 500
    expect(selected()).toBe('accounts');
    const hi = [...document.querySelectorAll('.area td.hi')].map((c) => c.textContent);
    expect(hi).toEqual(['1500']);
    await tick(SLOW_MS); // + 500
    expect([...document.querySelectorAll('.area td.hi')].map((c) => c.textContent)).toEqual(['500']);
    await tick(SLOW_MS); // first entry: a new row
    expect(selected()).toBe('entries');
    expect(document.querySelectorAll('.area tr.new').length).toBe(1);
    expect(document.querySelectorAll('.area td.hi').length).toBe(0);
    await tick(STEP_MS);
    expect(document.querySelectorAll('.area tr.new').length).toBe(1);
    expect(cells('tbody tr.new')[0]).toContain('500');
  });

  it('shows locked rows with a padlock and the payment, and clears them after the commit', async () => {
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await tick(STEP_MS * 2);
    const rows = document.querySelectorAll('.area tbody tr');
    expect(rows[0].classList.contains('lk')).toBe(true);
    expect(rows[1].classList.contains('lk')).toBe(false);
    expect(rows[0].textContent).toContain('payment 1');
    expect(rows[0].textContent).toContain('\u{1F512}');
    expect(rows[0].querySelector('.pad')!.getAttribute('aria-hidden')).toBe('true');
    await tick(SLOW_MS);
    expect(document.querySelectorAll('.area tr.lk').length).toBe(2);
    await tick(20000);
    expect(document.querySelectorAll('.area tr.lk').length).toBe(0);
  });

  it('opens the table that changed, but keeps the visitor choice for the rest of the run', async () => {
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await tick(STEP_MS); // the key: idempotency_keys changed
    expect(selected()).toBe('idempotency_keys');
    tabBtn('entries').click();
    await tick(STEP_MS * 3); // locks, transfer row...
    expect(selected()).toBe('entries');
    await tick(STEP_MS * 20);
    expect(selected()).toBe('entries');
    btn('Run a payment').click(); // a new run: auto-opening works again
    await tick(STEP_MS * 3);
    expect(selected()).not.toBe('entries');
  });

  it('opens accounts when a statement only locks rows', async () => {
    const { open } = setup();
    await open();
    tabBtn('transfers').click();
    btn('Run a payment').click(); // a new run lets it move again
    await tick(STEP_MS * 2);
    expect(selected()).toBe('accounts');
  });

  it('table tabs follow the ARIA tab pattern', async () => {
    const { open } = setup();
    await open();
    const tabs = [...document.querySelectorAll<HTMLElement>('.ttabs [role=tab]')];
    expect(document.querySelector('.ttabs')!.getAttribute('role')).toBe('tablist');
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
    const panel = document.querySelector('.area')!;
    expect(panel.getAttribute('role')).toBe('tabpanel');
    for (const t of tabs) expect(document.getElementById(t.getAttribute('aria-controls')!)).toBe(panel);
    expect(panel.getAttribute('aria-labelledby')).toBe('lab-tab-accounts');
    tabBtn('accounts').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(selected()).toBe('entries');
    expect(document.activeElement).toBe(tabBtn('entries'));
    expect(panel.getAttribute('aria-labelledby')).toBe('lab-tab-entries');
    tabBtn('entries').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(selected()).toBe('idempotency_keys');
    tabBtn('idempotency_keys').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(selected()).toBe('accounts');
    expect(tabs.filter((t) => t.tabIndex === 0).length).toBe(1);
  });

  it('cuts long ids with the full value in the title, and aligns numbers right', async () => {
    const { open } = setup();
    await open();
    const first = document.querySelector<HTMLElement>('.area tbody td')!;
    expect(first.textContent).toBe(SAM.slice(0, 8) + '\u2026');
    expect(first.title).toBe(SAM);
    expect(document.querySelector('.area tbody td:last-child')!.classList.contains('num')).toBe(true);
  });

  it('keeps HTML in values as text', async () => {
    const evil = '<img src=x onerror=alert(1)><b>hi</b>';
    const tables = world({ sam: 1, mia: 2 });
    tables.accounts.rows[0][1] = evil;
    const { open } = setup({ tables: vi.fn(async () => tables), sql: vi.fn(async () => ({ ok: true, columns: ['x'], rows: [[evil]], rowCount: 1, tables })) });
    await open();
    typeSql(`select '${evil}'`);
    await flush();
    expect(document.querySelectorAll('img, b').length).toBe(0);
    expect(document.querySelector('.area tbody')!.textContent).toContain(evil);
    expect(text()).toContain(evil);
  });
});

describe('the console prompt', () => {
  it('runs typed SQL, prints it with its result and tag, and refreshes the tables', async () => {
    const after = world({ sam: 1, mia: 2 });
    const sql = vi.fn(async () => ({ ok: true, columns: ['name', 'balance_minor'], rows: [['Sam', '1']], rowCount: 1, tables: after }));
    const { open } = setup({ sql });
    await open();
    typeSql('SELECT name, balance_minor FROM accounts;');
    await flush();
    expect(sql).toHaveBeenCalledWith('SELECT name, balance_minor FROM accounts;');
    expect(lines().slice(-6)).toEqual(['ledger=# SELECT name, balance_minor FROM accounts;', ' name | balance_minor', '------+---------------', ' Sam  |             1', '(1 row)', 'SELECT 1']);
    expect(lines().at(-1)).toBe('SELECT 1');
    expect(document.querySelector('.area tbody')!.textContent).toContain('1');
    expect(document.querySelector('.cfield input')).toHaveProperty('value', '');
  });

  it('shows Postgres errors and keeps going', async () => {
    const sql = vi.fn(async () => ({ ok: false, columns: [], rows: [], rowCount: 0, error: 'relation "x" does not exist', tables: t0 }));
    const { open, lab } = setup({ sql });
    await open();
    typeSql('select * from x');
    await flush();
    expect(lines().at(-1)).toBe('ERROR:  relation "x" does not exist');
    expect(document.querySelector('.ln.bad')).not.toBeNull();
    (lab.sql as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('connection lost'));
    typeSql('select 2');
    await flush();
    expect(lines().at(-1)).toBe('ERROR:  connection lost');
  });

  it('ignores empty input', async () => {
    const { open, lab } = setup();
    await open();
    const n = lines().length;
    typeSql('   ');
    await flush();
    expect(lab.sql).not.toHaveBeenCalled();
    expect(lines().length).toBe(n);
  });

  it('recalls earlier statements with Up and Down', async () => {
    const { open } = setup();
    await open();
    typeSql('select 1');
    await flush();
    typeSql('select 2');
    await flush();
    expect(key('ArrowUp')).toBe('select 2');
    expect(key('ArrowUp')).toBe('select 1');
    expect(key('ArrowUp')).toBe('select 1');
    expect(key('ArrowDown')).toBe('select 2');
    expect(key('ArrowDown')).toBe('');
  });

  it('draws a block cursor and the placeholder hint', async () => {
    const { open } = setup();
    await open();
    expect(document.querySelector('.mirror .hint')!.textContent).toBe('SELECT * FROM accounts;');
    expect(document.querySelector('.mirror .cur')).not.toBeNull();
    expect(document.querySelector('.cprompt span')!.textContent).toBe('ledger=#');
    const inp = document.querySelector<HTMLInputElement>('.cfield input')!;
    inp.value = 'ab';
    inp.dispatchEvent(new Event('input'));
    expect(document.querySelector('.mirror .hint')).toBeNull();
    expect(document.querySelector('.mirror')!.textContent).toBe('ab\u00a0');
  });
});

describe('console behaviour', () => {
  it('keeps only the newest 400 lines', async () => {
    calm = true;
    const many = Array.from({ length: 500 }, () => st(1, 'BEGIN', 'BEGIN', t0));
    const { open } = setup({ payOnce: vi.fn(async () => many) });
    await open();
    btn('Run a payment').click();
    await flush();
    expect(lines().length).toBe(MAX_LINES);
    expect(lines().at(-1)).toBe('BEGIN');
    expect(lines()[0]).not.toBe(STARTING);
  });

  it('sticks to the bottom unless the visitor scrolled up', async () => {
    const { open } = setup();
    await open();
    const log = document.querySelector<HTMLElement>('.clog')!;
    let top = 0;
    Object.defineProperty(log, 'scrollTop', { get: () => top, set: (v) => { top = v; }, configurable: true });
    Object.defineProperty(log, 'scrollHeight', { get: () => 1000, configurable: true });
    Object.defineProperty(log, 'clientHeight', { get: () => 100, configurable: true });
    top = 900;
    log.dispatchEvent(new Event('scroll'));
    typeSql('select 1');
    await flush();
    expect(top).toBe(1000);
    top = 100; // reading older output
    log.dispatchEvent(new Event('scroll'));
    btn('Run a payment').click();
    await tick(STEP_MS * 3);
    expect(top).toBe(100);
    top = 900;
    log.dispatchEvent(new Event('scroll'));
    await tick(STEP_MS);
    expect(top).toBe(1000);
  });
});

describe('live region', () => {
  it('is one polite region with a short summary, not every row', async () => {
    const { open } = setup();
    await open();
    const regions = document.querySelectorAll('[aria-live]');
    expect(regions.length).toBe(1);
    expect(regions[0].getAttribute('aria-live')).toBe('polite');
    btn('Run a payment').click();
    await flush();
    expect(regions[0].textContent).toBe('start a transaction: all of it is saved, or none of it');
    await tick(STEP_MS * 2); // lock
    expect(regions[0].textContent).toBe('lock both accounts, so no other payment can use them');
    await tick(SLOW_MS); // second FOR UPDATE: no comment, so the tag
    expect(regions[0].textContent).toBe('SELECT 1');
    expect(regions[0].textContent).not.toContain(SAM);
    await tick(20000);
    expect(regions[0].textContent).toBe('done: Sam 2000 -> 1500, Mia 0 -> 500');
    typeSql('select 1');
    await flush();
    expect(regions[0].textContent).toBe('SELECT 1');
  });

  it('announces a refusal', async () => {
    calm = true;
    const { open } = setup();
    await open();
    btn('Run two at once').click();
    await flush();
    expect(document.querySelector('[aria-live]')!.textContent).toBe('payment 2 done: refused, INSUFFICIENT_FUNDS. Balances did not change: Sam 500, Mia 1500');
  });
});

describe('Reset', () => {
  it('shows the starting data again with no highlights', async () => {
    const { open, lab } = setup();
    await open();
    btn('Reset').click();
    await flush();
    expect(lab.reset).toHaveBeenCalled();
    expect(document.querySelectorAll('.area td.hi, .area tr.lk, .area tr.new').length).toBe(0);
    expect(document.querySelector('[aria-live]')!.textContent).toBe('Database reset');
  });
});

describe('leaving the tab and keeping focus', () => {
  it('a run that arrives while the visitor is away waits for Resume', async () => {
    const { open, lab, api } = setup();
    let release!: (e: LabEvent[]) => void;
    vi.mocked(lab.payOnce).mockReturnValue(new Promise<LabEvent[]>((r) => { release = r; }));
    await open();
    btn('Run a payment').click();
    await flush();
    api.pause();
    release(ONE);
    await vi.advanceTimersByTimeAsync(20_000);
    const log = document.querySelector('.clog')!;
    expect(log.textContent).not.toContain('BEGIN');
    api.opened();
    btn('Resume').click();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(log.textContent).toContain('COMMIT');
  });
  it('moves focus to the prompt when the Pause button disappears', async () => {
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await flush();
    btn('Pause').focus();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(document.activeElement).toBe(document.querySelector('.cprompt input'));
  });
});

describe('what the terminal did', () => {
  const end = ONE.at(-1)!.tables;
  const paid = { kind: 'payment' as const, label: 'Sam pays Mia 500 cents', events: ONE };
  function linked() {
    let pending: TerminalActivity[] = [];
    let now = t0;
    let tell = () => {};
    const s = setup({
      terminal: vi.fn(async () => { const activity = pending; pending = []; return { activity, tables: now }; }),
      onTerminal: vi.fn((fn: () => void) => { tell = fn; }),
    });
    return { ...s, act(a: TerminalActivity, t: Tables) { pending.push(a); now = t; tell(); } };
  }
  it('shows payments made before the tab was first opened, at once', async () => {
    const { open, act, lab } = linked();
    vi.mocked(lab.tables).mockResolvedValue(end); // the payment is already in the tables
    act(paid, end);
    await open();
    expect(text()).toContain('-- from the terminal: Sam pays Mia 500 cents');
    expect([...document.querySelectorAll('.area td.hi')].map((e) => e.textContent)).toEqual(['1500', '500']);
    expect(text()).toContain('-- take 500 cents from Sam');
    expect(lines().at(-2)).toBe('COMMIT');
    expect(lines().at(-1)).toBe('-- done: Sam 2000 -> 1500, Mia 0 -> 500');
    expect(tabBtn('transfers').textContent).toBe('transfers 1');
  });
  it('waits while the visitor is in the terminal, then highlights everything that changed', async () => {
    const { open, api, act } = linked();
    await open();
    api.pause();
    act(paid, end);
    await flush();
    expect(text()).not.toContain('from the terminal');
    await open();
    expect(text().match(/from the terminal/g)).toHaveLength(1);
    expect(selected()).toBe('accounts');
    expect([...document.querySelectorAll('.area td.hi')].map((e) => e.textContent)).toEqual(['1500', '500']);
  });
  it('shows it straight away when the Database tab is already open, after finishing the run on screen', async () => {
    const { open, act } = linked();
    await open();
    btn('Run two at once').click();
    await flush();
    act({ kind: 'sql', label: 'your SQL', sql: 'SELECT 1 AS n', result: { ok: true, columns: ['n'], rows: [['1']], rowCount: 1 }, before: t0 }, after1);
    await flush();
    const t = text();
    expect(t.indexOf('ROLLBACK')).toBeGreaterThan(-1);
    expect(t.indexOf('from the terminal: your SQL')).toBeGreaterThan(t.indexOf('ROLLBACK'));
    expect(lines().at(-1)).toBe('SELECT 1');
  });
  it('shows terminal errors and a reset without highlights', async () => {
    const { open, act } = linked();
    await open();
    act({ kind: 'sql', label: 'your SQL', sql: 'nope', result: { ok: false, columns: [], rows: [], rowCount: 0, error: 'syntax error' }, before: t0 }, t0);
    await flush();
    expect(text()).toContain('ERROR:  syntax error');
    act({ kind: 'reset', label: 'reset the database to its starting data' }, t0);
    await flush();
    expect(document.querySelectorAll('.area .hi, .area .new').length).toBe(0);
  });
  it('explains a retry and a crash', () => {
    const out = (outcome: 'replayed' | 'crashed'): LabEvent => ({ kind: 'outcome', payment: 1, amountMinor: 500, from: 'Sam', outcome, tables: t0, locks: {} });
    expect(commentsFor([st(1, "INSERT INTO idempotency_keys (key) VALUES ('a') ON CONFLICT (key) DO NOTHING", 'INSERT 0 0', t0), st(1, 'COMMIT', 'COMMIT', t0), out('replayed')], t0))
      .toEqual([['-- this key was already used, so nobody is charged again'], [], ['-- done: same key again, nobody charged. Balances did not change: Sam 2000, Mia 0']]);
    const crashed = commentsFor([st(1, 'ROLLBACK', 'ROLLBACK', t0), out('crashed')], t0);
    expect(crashed[0]).toEqual(['-- the app stopped halfway (a simulated crash), so Postgres undoes everything']);
    expect(crashed[1]).toEqual(['-- done: crashed, rolled back. Balances did not change: Sam 2000, Mia 0']);
  });
});

// ---------- recruiter-readability additions
const SHA = 'a'.repeat(8) + 'b'.repeat(56);
const JSON_LONG = '{"status":201,"body":{"id":"abc"}}';
const hiTexts = () => [...document.querySelectorAll('.area td.hi')].map((c) => c.textContent);

describe('shorten and sqlLines', () => {
  it('cuts uuids, long hashes and long JSON, and leaves everything else', () => {
    expect(shorten(SAM)).toBe('11111111\u2026');
    expect(shorten(SHA)).toBe('aaaaaaaa\u2026');
    expect(shorten(JSON_LONG)).toBe('{"status\u2026');
    expect(shorten('Sam')).toBe('Sam');
    expect(shorten('{"a":1}')).toBe('{"a":1}');
    expect(shorten('lab-1')).toBe('lab-1');
  });
  it('cuts quoted values in SQL, keeps the whole token, and gives it all back with full', () => {
    const sql = `SELECT * FROM accounts WHERE id = '${SAM}' AND k = 'lab-1'`;
    const short = sqlLines(sql, false)[0];
    expect(short.map((p) => p.text).join('')).toBe("SELECT * FROM accounts WHERE id = '11111111\u2026' AND k = 'lab-1'");
    expect(short.find((p) => p.full)!.full).toBe(`'${SAM}'`);
    expect(sqlLines(sql, true)[0].map((p) => p.text).join('')).toBe(sql);
    expect(sqlLines(sql, true)[0].some((p) => p.full)).toBe(false);
  });
});

describe('psqlLines', () => {
  const grid = g(['id', 'hash', 'n'], [[SAM, SHA, '5'], ['2', 'x', '100']]);
  const flat = (full: boolean) => psqlLines(grid, full).map((l) => l.map((s) => s.text).join(''));
  it('stays aligned when values are cut, and the cut cells keep the whole value', () => {
    const lines = flat(false);
    expect(lines).toEqual([
      '    id     |   hash    |  n',
      '-----------+-----------+-----',
      ' 11111111\u2026 | aaaaaaaa\u2026 |   5',
      ' 2         | x         | 100',
      '(2 rows)',
    ]);
    expect(psqlLines(grid, false)[2].filter((s) => s.full).map((s) => s.full)).toEqual([SAM, SHA]);
    expect(psqlLines(grid, true).flat().some((s) => s.full)).toBe(false);
  });
  it('psqlTable still prints every value in full', () => {
    expect(psqlTable(grid)).toContain(SHA);
  });
});

describe('columnOrder', () => {
  it('leads with name and balance_minor on a phone, only for accounts', () => {
    const cols = ['id', 'name', 'type', 'balance_minor'];
    expect(columnOrder('accounts', cols, true)).toEqual([1, 3, 0, 2]);
    expect(columnOrder('accounts', cols, false)).toEqual([0, 1, 2, 3]);
    expect(columnOrder('entries', cols, true)).toEqual([0, 1, 2, 3]);
    expect(columnOrder('accounts', ['id'], true)).toEqual([0]);
  });
});

describe('doneComment', () => {
  const out = (outcome: LabOutcome['outcome'], code?: string): LabOutcome => ({ kind: 'outcome', payment: 1, amountMinor: 500, from: 'Sam', outcome, code, tables: t0, locks: {} });
  const a = (sam: number, mia: number) => world({ sam, mia }).accounts;
  it('lists each moved balance, sender first', () => {
    expect(doneComment(a(2000, 0), a(1500, 500), out('paid'), 'done')).toBe('-- done: Sam 2000 -> 1500, Mia 0 -> 500');
    expect(doneComment(a(0, 2000), a(500, 1500), out('paid'), 'done')).toBe('-- done: Mia 2000 -> 1500, Sam 0 -> 500');
  });
  it('says the balances did not change, with their values, for a refusal or a crash', () => {
    expect(doneComment(a(500, 1500), a(500, 1500), out('refused', 'INSUFFICIENT_FUNDS'), 'done')).toBe('-- done: refused, INSUFFICIENT_FUNDS. Balances did not change: Sam 500, Mia 1500');
    expect(doneComment(a(2000, 0), a(2000, 0), out('crashed'), 'done')).toBe('-- done: crashed, rolled back. Balances did not change: Sam 2000, Mia 0');
  });
  it('never claims "did not change" when a balance moved', () => {
    expect(doneComment(a(2000, 0), a(1500, 500), out('refused', 'X'), 'done')).toContain('yet balances moved: Sam 2000 -> 1500');
  });
});

describe('metaCommand', () => {
  it('recognises help, \\?, \\dt and \\d <table>', () => {
    expect(metaCommand('help')).toEqual({ kind: 'help' });
    expect(metaCommand(' \\? ')).toEqual({ kind: 'help' });
    expect(metaCommand('\\dt')).toMatchObject({ kind: 'sql', query: expect.stringContaining('information_schema.tables') });
    expect(metaCommand('\\d accounts;')).toMatchObject({ kind: 'sql', query: expect.stringContaining("table_name = 'accounts'") });
    expect(metaCommand('\\d')).toMatchObject({ kind: 'note' });
    expect(metaCommand('\\x')).toMatchObject({ kind: 'note' });
    expect(metaCommand('SELECT 1')).toBeNull();
    expect(metaCommand("\\d a'; DROP TABLE accounts")).toMatchObject({ kind: 'note' }); // never turned into SQL
  });
});

describe('playback speed', () => {
  // The real "Run two at once": 11 statements, the wait and the outcome for payment 1, then 5 statements and the outcome.
  const sq = (p: 1 | 2, sql: string) => st(p, sql, 'X', t0);
  const REAL: LabEvent[] = [
    sq(1, 'BEGIN'), sq(1, "INSERT INTO idempotency_keys (key) VALUES ('a')"), sq(1, FU), sq(1, FU2),
    { kind: 'wait', payment: 2, tables: t0, locks: both },
    sq(1, 'INSERT INTO transfers (id) VALUES (1)'), sq(1, 'UPDATE accounts SET balance_minor = balance_minor - 1500 WHERE id = 1'),
    sq(1, 'UPDATE accounts SET balance_minor = balance_minor + 1500 WHERE id = 2'), sq(1, 'INSERT INTO entries (id) VALUES (1)'),
    sq(1, 'INSERT INTO entries (id) VALUES (2)'), sq(1, 'UPDATE idempotency_keys SET response_status = 201'), sq(1, 'COMMIT'),
    { kind: 'outcome', payment: 1, amountMinor: 1500, from: 'Sam', outcome: 'paid', tables: after1, locks: {} },
    sq(2, 'BEGIN'), sq(2, "INSERT INTO idempotency_keys (key) VALUES ('b')"), sq(2, FU), sq(2, FU2), sq(2, 'ROLLBACK'),
    { kind: 'outcome', payment: 2, amountMinor: 1500, from: 'Sam', outcome: 'refused', code: 'INSUFFICIENT_FUNDS', tables: after1, locks: {} },
  ];
  it('is about 450ms for routine statements, longer for locks, balance updates, COMMIT and ROLLBACK, 2.5s for the wait', () => {
    expect(STEP_MS).toBe(450);
    expect(WAIT_MS).toBe(2500);
    expect(beatMs(REAL[0])).toBe(450);
    expect(beatMs(REAL[1])).toBe(450);
    for (const i of [2, 3, 6, 7, 11, 17]) expect(beatMs(REAL[i])).toBe(SLOW_MS);
    expect(beatMs(REAL[4])).toBe(WAIT_MS);
    expect(beatMs(REAL[12])).toBe(STEP_MS);
    expect(SLOW_MS).toBeGreaterThan(STEP_MS);
  });
  it('Run two at once takes 11 to 13 seconds', () => {
    expect(playbackMs(REAL)).toBeGreaterThanOrEqual(11000);
    expect(playbackMs(REAL)).toBeLessThanOrEqual(13000);
  });
  it('plays the same on screen: the last line is not there at 10.9s and is there by 13s', async () => {
    const { open } = setup({ payTwice: vi.fn(async () => REAL) });
    await open();
    btn('Run two at once').click();
    await flush();
    await tick(10900);
    expect(text()).not.toContain('payment 2 done');
    await tick(2100);
    expect(text()).toContain('payment 2 done');
  });
});

describe('phones', () => {
  const heads = () => [...document.querySelectorAll('.area th')].map((h) => h.textContent);
  const row0 = () => [...document.querySelectorAll('.area tbody tr')[0].querySelectorAll('td')].map((c) => c.textContent);

  it('puts name and balance_minor first in accounts, and the other columns after them', async () => {
    narrow = true;
    const { open } = setup();
    await open();
    expect(heads()).toEqual(['name', 'balance_minor', 'id', 'type']);
    expect(row0()).toEqual(['Sam', '2000', SAM.slice(0, 8) + '\u2026', 'CUSTOMER']);
    expect(document.querySelectorAll('.area th[scope=col]').length).toBe(4);
  });
  it('keeps the real column order on wider screens, and for other tables on phones', async () => {
    const { open } = setup();
    await open();
    expect(heads()).toEqual(['id', 'name', 'type', 'balance_minor']);
    narrow = true;
    tabBtn('entries').click();
    expect(heads()).toEqual(['id', 'account_id', 'amount_minor']);
  });
  it('highlights the matching cell and finds locks by account id while reordered', async () => {
    narrow = true;
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await tick(900); // BEGIN, key, first FOR UPDATE: only Sam is locked
    const first = document.querySelectorAll('.area tbody tr')[0];
    expect(first.classList.contains('lk')).toBe(true);
    expect(first.querySelector('td')!.textContent).toContain('Sam');
    expect(first.querySelector('td')!.textContent).toContain('payment 1');
    expect(document.querySelectorAll('.area tbody tr')[1].classList.contains('lk')).toBe(false);
    await tick(2750 - 900); // Sam - 500
    const cell = document.querySelector('.area td.hi')!;
    const col = [...cell.parentElement!.children].indexOf(cell);
    expect(heads()[col]).toBe('balance_minor');
    expect(cell.textContent).toBe('1500');
  });
  it('re-draws when the screen size changes', async () => {
    let change = () => {};
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() { return /reduced/.test(q) ? calm : narrow; },
      addEventListener: (_: string, fn: () => void) => { if (!/reduced/.test(q)) change = fn; },
    }));
    const { open } = setup();
    await open();
    expect(heads()[0]).toBe('id');
    narrow = true;
    change();
    expect(heads()[0]).toBe('name');
  });
  it('has css that keeps the cells small enough for 360px', () => {
    const css = readFileSync('src/lab/lab.css', 'utf8');
    expect(css).toMatch(/@media\(max-width:700px\)\{[\s\S]*\.lab td,\.lab th\{padding:0 6px\}/);
  });
});

describe('the end of a run', () => {
  it('keeps both changed balances lit after the run, until the next action', async () => {
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await tick(20000);
    expect(selected()).toBe('accounts');
    expect(hiTexts()).toEqual(['1500', '500']);
    await tick(60000);
    expect(hiTexts()).toEqual(['1500', '500']);
    typeSql('select 1'); // the stub answers with the starting tables, so the next action lights what that changed instead
    await flush();
    expect(hiTexts()).toEqual(['2000', '0']);
  });
  it('after two payments both balances are still lit, compared with before the run', async () => {
    const { open } = setup();
    await open();
    btn('Run two at once').click();
    await tick(20000);
    expect(hiTexts()).toEqual(['500', '1500']);
  });
  it('prints one closing comment per payment, from the run', async () => {
    const { open } = setup();
    await open();
    btn('Run two at once').click();
    await tick(20000);
    expect(lines().filter((l) => l.includes('done:'))).toEqual([
      '-- payment 1 done: Sam 2000 -> 500, Mia 0 -> 1500',
      '-- payment 2 done: refused, INSUFFICIENT_FUNDS. Balances did not change: Sam 500, Mia 1500',
    ]);
  });
  it('says the same for activity handed over from the terminal, with both balances lit', async () => {
    let pending: TerminalActivity[] = [];
    let tell = () => {};
    const { open } = setup({
      terminal: vi.fn(async () => { const a = pending; pending = []; return { activity: a, tables: ONE.at(-1)!.tables }; }),
      onTerminal: vi.fn((fn: () => void) => { tell = fn; }),
    });
    await open();
    pending = [{ kind: 'payment', label: 'Sam pays Mia 500 cents', events: ONE }];
    tell();
    await flush();
    expect(lines().at(-1)).toBe('-- done: Sam 2000 -> 1500, Mia 0 -> 500');
    expect(hiTexts()).toEqual(['1500', '500']);
  });
});

describe('shortened SQL in the console', () => {
  const sqlLine = () => [...document.querySelectorAll('.clog .ln.sql')].find((l) => l.textContent!.includes('FOR UPDATE'))!;
  async function run() {
    calm = true;
    const s = setup();
    await s.open();
    btn('Run a payment').click();
    await flush();
    return s;
  }
  it('cuts ids in printed SQL, with the whole value in title, and keeps result tables aligned', async () => {
    await run();
    const cut = sqlLine().querySelector<HTMLElement>('.cut')!;
    expect(cut.textContent).toBe("'11111111\u2026'");
    expect(cut.title).toBe(`'${SAM}'`);
    expect(text()).not.toContain(SAM);
    const table = [...document.querySelectorAll('.ln.tbl')].map((l) => l.textContent!);
    expect(table.slice(0, 3)).toEqual(['    id     | balance_minor', '-----------+---------------', ' 11111111\u2026 |          2000']);
    expect(document.querySelector('.ln.tbl .cut')!.getAttribute('title')).toBe(SAM);
  });
  it('has a keyboard-reachable "full SQL" toggle that shows whole values and turns back', async () => {
    await run();
    const toggle = btn('full SQL');
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(sqlLine().textContent).toContain(SAM);
    expect(sqlLine().querySelector('.cut')).toBeNull();
    expect(text()).toContain(SAM);
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(sqlLine().textContent).not.toContain(SAM);
    expect(document.querySelector('[aria-live]')!.textContent).toBe('Console shows shortened values');
  });
  it('new lines follow the toggle too, and clicking it does not steal focus into the prompt', async () => {
    await run();
    const toggle = btn('full SQL');
    toggle.focus();
    toggle.click();
    expect(document.activeElement).toBe(toggle);
    typeSql(`select '${SAM}'`);
    await flush();
    expect(lines().find((l) => l.startsWith('ledger=# select'))).toContain(SAM);
  });
  it('copying gives the whole value, not the cut one', async () => {
    await run();
    const log = document.querySelector<HTMLElement>('.clog')!;
    const range = document.createRange();
    range.selectNodeContents(sqlLine());
    const sel = getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    const data = new Map<string, string>();
    const ev = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    ev.clipboardData = { setData: (k: string, v: string) => data.set(k, v) };
    log.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(data.get('text/plain')).toContain(`id = '${SAM}' FOR UPDATE`);
  });
  it('cuts hashes and long JSON in typed results too', async () => {
    const sql = vi.fn(async () => ({ ok: true, columns: ['h', 'j'], rows: [[SHA, JSON_LONG]], rowCount: 1, tables: t0 }));
    const { open } = setup({ sql });
    await open();
    typeSql('select h, j from t');
    await flush();
    expect(text()).toContain('aaaaaaaa\u2026');
    expect(text()).toContain('{"status\u2026');
    expect(text()).not.toContain(SHA);
    expect([...document.querySelectorAll('.ln.tbl .cut')].map((c) => c.getAttribute('title'))).toEqual([SHA, JSON_LONG]);
  });
});

describe('the first hint', () => {
  it('prints once when the database is ready and the terminal has done nothing', async () => {
    const { open, api } = setup();
    await open();
    expect(lines().filter((l) => l === FIRST_HINT)).toHaveLength(1);
    expect(FIRST_HINT).toBe('-- press "Run two at once" to watch one payment wait for another');
    api.pause();
    await open();
    await open();
    expect(lines().filter((l) => l === FIRST_HINT)).toHaveLength(1);
  });
  it('is not printed when the terminal already did something', async () => {
    const act: TerminalActivity = { kind: 'reset', label: 'reset the database to its starting data' };
    const { open } = setup({ terminal: vi.fn(async () => ({ activity: [act], tables: t0 })) });
    await open();
    expect(text()).not.toContain('press "Run two at once"');
  });
  it('is not printed after the visitor has already acted', async () => {
    const { open, api } = setup({ terminal: vi.fn(async () => ({ activity: [], tables: t0 })) });
    await open();
    api.pause();
    btn('Reset').click();
    await flush();
    const n = lines().filter((l) => l === FIRST_HINT).length;
    await open();
    expect(lines().filter((l) => l === FIRST_HINT).length).toBe(n);
  });
});

describe('the prompt: help, \\dt and \\d', () => {
  const info = (q: string): Grid | null =>
    /information_schema\.tables/.test(q) ? g(['table_schema', 'table_name', 'table_type'], [['public', 'accounts', 'BASE TABLE'], ['public', 'entries', 'BASE TABLE']])
    : /information_schema\.columns/.test(q) && /'accounts'/.test(q) ? g(['column_name', 'data_type', 'is_nullable', 'column_default'], [['id', 'uuid', 'NO', 'NULL'], ['name', 'text', 'NO', 'NULL']])
    : /information_schema\.columns/.test(q) ? g(['column_name'], [])
    : null;
  const sql = () => vi.fn(async (q: string) => { const r = info(q) ?? g(['n'], [['1']]); return { ok: true, columns: r.columns, rows: r.rows, rowCount: r.rows.length, tables: t0 }; });

  it('help and \\? list what to try, without running SQL', async () => {
    const run = sql();
    const { open } = setup({ sql: run });
    await open();
    typeSql('help');
    await flush();
    expect(text()).toContain('-- try:');
    expect(text()).toContain('\\dt');
    expect(text()).toContain('\\d accounts');
    typeSql('\\?');
    await flush();
    expect(text().match(/-- try:/g)).toHaveLength(2);
    expect(run).not.toHaveBeenCalled();
  });
  it('\\dt asks information_schema through sql() and prints the real answer', async () => {
    const run = sql();
    const { open } = setup({ sql: run });
    await open();
    typeSql('\\dt');
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toContain('information_schema.tables');
    const t = text();
    expect(t).toContain('ledger=# \\dt');
    expect(t).toContain('FROM information_schema.tables');
    expect(t).toContain(' public       | accounts   | BASE TABLE');
    expect(t).toContain('(2 rows)');
    expect(lines().at(-1)).toBe('SELECT 2');
  });
  it('\\d accounts shows that table\'s columns', async () => {
    const run = sql();
    const { open } = setup({ sql: run });
    await open();
    typeSql('\\d accounts');
    await flush();
    expect(run.mock.calls[0][0]).toContain("table_name = 'accounts'");
    expect(text()).toContain('column_name');
    expect(text()).toContain('uuid');
    expect(lines().at(-1)).toBe('SELECT 2');
  });
  it('\\d for a table that is not there says so, and a bare \\d explains itself', async () => {
    const run = sql();
    const { open } = setup({ sql: run });
    await open();
    typeSql('\\d nope');
    await flush();
    expect(text()).toContain('(0 rows)');
    expect(text()).toContain('-- no table named nope. Type \\dt to list the tables');
    typeSql('\\d');
    await flush();
    expect(text()).toContain('-- \\d needs a table name');
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('shows a failing information_schema query as an error', async () => {
    const run = vi.fn(async () => ({ ok: false, columns: [], rows: [], rowCount: 0, error: 'boom', tables: t0 }));
    const { open } = setup({ sql: run });
    await open();
    typeSql('\\dt');
    await flush();
    expect(lines().at(-1)).toBe('ERROR:  boom');
  });
});

describe('fixes from review', () => {
  it('highlights SQL the terminal ran before the Database tab was first opened', async () => {
    const now = world({ sam: 999999, mia: 0 });
    const activity: TerminalActivity[] = [{ kind: 'sql', label: 'your SQL', sql: 'UPDATE accounts SET balance_minor = 999999', result: { ok: true, columns: [], rows: [], rowCount: 1 }, before: t0 }];
    const { open } = setup({ tables: vi.fn(async () => now), terminal: vi.fn(async () => ({ activity: activity.splice(0), tables: now })) });
    await open();
    expect([...document.querySelectorAll('.area td.hi')].map((e) => e.textContent)).toEqual(['999999']);
  });
  it('copies the whole value when only a shortened one is selected', async () => {
    const { open } = setup();
    await open();
    typeSql(`SELECT '${SAM}'`);
    await flush();
    const cut = document.querySelector<HTMLElement>('.clog [data-full]')!;
    const range = document.createRange();
    range.setStart(cut.firstChild!, 1);
    range.setEnd(cut.firstChild!, 5);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    const setData = vi.fn();
    const ev = Object.assign(new Event('copy', { bubbles: true, cancelable: true }), { clipboardData: { setData } });
    cut.dispatchEvent(ev);
    expect(setData.mock.calls[0][1]).toContain(SAM);
  });
  it('keeps long plain numbers whole', () => expect(shorten('99999999999999999')).toBe('99999999999999999'));
});
