import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountLab, MAX_LINES, STARTING, STEP_MS, WAIT_MS } from '../src/lab/lab';
import { commentsFor, diffGrids, highlightSql, psqlTable, tagFor } from '../src/lab/pure';
import type { Grid, Lab, LabEvent, LabStatement, Tables, TerminalActivity } from '../src/adapters/lab-types';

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
      '',
    ]);
  });
  it('says the wait and the refusal with numbers from the run', () => {
    expect(c2[3]).toEqual([
      "-- payment 2 needs Sam's row, but payment 1 has locked it, so it waits",
      '-- (this browser database has one connection, so the page holds payment 2 back; in the real ledger, Postgres does)',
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
  vi.stubGlobal('matchMedia', () => ({ matches: calm }));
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
    await tick(STEP_MS * 20);
    expect(text()).toContain('-- take 500 cents from Sam');
    expect(lines().at(-1)).toBe('COMMIT');
    expect(btn('Run a payment')).toBeDefined();
    expect(document.querySelector<HTMLElement>('.acts button:last-child')!.hidden).toBe(true);
  });

  it('prints result rows as a psql table before the tag', async () => {
    const { open } = setup();
    await open();
    btn('Run a payment').click();
    await tick(STEP_MS * 3);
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
    await tick(STEP_MS * 2); // BEGIN, FOR UPDATE, FOR UPDATE
    expect(document.querySelectorAll('.p1').length).toBe(3);
    const n = lines().length;
    await tick(STEP_MS); // the wait
    expect(text()).toContain("-- payment 2 needs Sam's row, but payment 1 has locked it, so it waits");
    expect(text()).toContain('the page holds payment 2 back');
    const afterWait = lines().length;
    expect(afterWait).toBeGreaterThan(n);
    await tick(WAIT_MS - 1);
    expect(lines().length).toBe(afterWait);
    await tick(1);
    expect(lines().length).toBeGreaterThan(afterWait);
    await tick(STEP_MS * 20);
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
    await tick(STEP_MS * 30);
    expect(lines().at(-1)).toBe('COMMIT');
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
    expect(lines().at(-1)).toBe('ROLLBACK');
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
    await tick(STEP_MS * 5); // BEGIN .. UPDATE - 500
    expect(selected()).toBe('accounts');
    const hi = [...document.querySelectorAll('.area td.hi')].map((c) => c.textContent);
    expect(hi).toEqual(['1500']);
    await tick(STEP_MS); // + 500
    expect([...document.querySelectorAll('.area td.hi')].map((c) => c.textContent)).toEqual(['500']);
    await tick(STEP_MS); // first entry: a new row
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
    await tick(STEP_MS);
    expect(document.querySelectorAll('.area tr.lk').length).toBe(2);
    await tick(STEP_MS * 20);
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
    await tick(STEP_MS); // second FOR UPDATE: no comment, so the tag
    expect(regions[0].textContent).toBe('SELECT 1');
    expect(regions[0].textContent).not.toContain(SAM);
    await tick(STEP_MS * 20);
    expect(regions[0].textContent).toBe('payment 1: paid');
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
    expect(document.querySelector('[aria-live]')!.textContent).toBe('payment 2: refused, INSUFFICIENT_FUNDS');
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
    expect(lines().at(-1)).toBe('COMMIT');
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
    act({ kind: 'sql', label: 'your SQL', sql: 'SELECT 1 AS n', result: { ok: true, columns: ['n'], rows: [['1']], rowCount: 1 } }, after1);
    await flush();
    const t = text();
    expect(t.indexOf('ROLLBACK')).toBeGreaterThan(-1);
    expect(t.indexOf('from the terminal: your SQL')).toBeGreaterThan(t.indexOf('ROLLBACK'));
    expect(lines().at(-1)).toBe('SELECT 1');
  });
  it('shows terminal errors and a reset without highlights', async () => {
    const { open, act } = linked();
    await open();
    act({ kind: 'sql', label: 'your SQL', sql: 'nope', result: { ok: false, columns: [], rows: [], rowCount: 0, error: 'syntax error' } }, t0);
    await flush();
    expect(text()).toContain('ERROR:  syntax error');
    act({ kind: 'reset', label: 'reset the database to its starting data' }, t0);
    await flush();
    expect(document.querySelectorAll('.area .hi, .area .new').length).toBe(0);
  });
  it('explains a retry and a crash', () => {
    const out = (outcome: 'replayed' | 'crashed'): LabEvent => ({ kind: 'outcome', payment: 1, amountMinor: 500, from: 'Sam', outcome, tables: t0, locks: {} });
    expect(commentsFor([st(1, "INSERT INTO idempotency_keys (key) VALUES ('a') ON CONFLICT (key) DO NOTHING", 'INSERT 0 0', t0), st(1, 'COMMIT', 'COMMIT', t0), out('replayed')], t0))
      .toEqual([['-- this key was already used, so nobody is charged again'], [], []]);
    expect(commentsFor([st(1, 'ROLLBACK', 'ROLLBACK', t0), out('crashed')], t0)[0]).toEqual(['-- the app crashed halfway, so Postgres undoes everything']);
  });
});
