// The pure parts of the Database tab: no DOM, no timers.
import type { Grid, LabEvent, Tables, TableName } from '../adapters/lab-types';

export const TABLE_NAMES: TableName[] = ['accounts', 'entries', 'transfers', 'idempotency_keys'];

const NUMERIC = /^-?\d+(\.\d+)?$/;
export const isNumeric = (v: string) => NUMERIC.test(v);

/** A psql-style text table: centred header, a rule, aligned rows and a row count. Empty when the grid has no columns. */
export function psqlTable(g: Grid): string {
  if (!g.columns.length) return '';
  const flat = (v: string | undefined) => (v ?? '').replace(/\s*\n\s*/g, ' ');
  const rows = g.rows.map((r) => g.columns.map((_, i) => flat(r[i])));
  const w = g.columns.map((c, i) => Math.max(c.length, ...rows.map((r) => r[i].length)));
  const num = g.columns.map((_, i) => rows.length > 0 && rows.every((r) => isNumeric(r[i])));
  const centre = (s: string, n: number) => {
    const left = Math.floor((n - s.length) / 2);
    return ' '.repeat(left) + s + ' '.repeat(n - s.length - left);
  };
  const line = (cells: string[]) => (' ' + cells.join(' | ')).trimEnd();
  const out = [
    line(g.columns.map((c, i) => centre(c, w[i]))),
    w.map((n) => '-'.repeat(n + 2)).join('+'),
    ...rows.map((r) => line(r.map((v, i) => (num[i] ? v.padStart(w[i]) : v.padEnd(w[i]))))),
    `(${rows.length} ${rows.length === 1 ? 'row' : 'rows'})`,
  ];
  return out.join('\n');
}

/** The command tag for a statement the visitor typed, built from the statement and the row count it reported. */
export function tagFor(sql: string, rowCount: number): string {
  const word = (sql.replace(/^(\s|--[^\n]*\n)+/, '').match(/^[A-Za-z]+/)?.[0] ?? '').toUpperCase();
  if (word === 'SELECT' || word === 'VALUES' || word === 'WITH' || word === 'SHOW') return `SELECT ${rowCount}`;
  if (word === 'INSERT') return `INSERT 0 ${rowCount}`;
  if (word === 'UPDATE' || word === 'DELETE') return `${word} ${rowCount}`;
  return word;
}

export type TokClass = '' | 'kw' | 'strong' | 'str' | 'num' | 'cmt';
export interface Tok { text: string; cls: TokClass }

const KEYWORDS = new Set(('SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE BEGIN COMMIT ROLLBACK AND OR NOT NULL ORDER BY GROUP LIMIT ' +
  'OFFSET JOIN LEFT RIGHT INNER OUTER ON AS IN IS RETURNING CREATE TABLE DROP ALTER FOR DISTINCT ASC DESC HAVING DO NOTHING CONFLICT DEFAULT ' +
  'LIKE ILIKE BETWEEN CASE WHEN THEN ELSE END UNION ALL EXISTS WITH').split(' '));
const STRONG = new Set(['COMMIT', 'ROLLBACK']);
const TOKEN = /--[^\n]*|'(?:[^']|'')*'?|"(?:[^"]|"")*"?|\$\d+|\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z_0-9]*|\s+|[\s\S]/y;
const FOR_UPDATE = /^FOR(\s+)UPDATE\b/i;

/** Splits SQL into coloured pieces. Words inside quoted strings or identifiers are never keywords. */
export function highlightSql(sql: string): Tok[] {
  const out: Tok[] = [];
  const push = (text: string, cls: TokClass) => {
    const last = out[out.length - 1];
    if (last && last.cls === cls) last.text += text;
    else out.push({ text, cls });
  };
  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while (TOKEN.lastIndex < sql.length && (m = TOKEN.exec(sql))) {
    const t = m[0];
    const c = t[0];
    if (t.startsWith('--')) push(t, 'cmt');
    else if (c === "'" || c === '"') push(t, c === "'" ? 'str' : '');
    else if (/^\d/.test(c) || (c === '$' && t.length > 1)) push(t, 'num');
    else if (/^[A-Za-z_]/.test(c)) {
      const fu = FOR_UPDATE.exec(sql.slice(m.index));
      if (fu && t.toUpperCase() === 'FOR') {
        push('FOR', 'strong');
        push(fu[1], '');
        push('UPDATE', 'strong');
        TOKEN.lastIndex = m.index + fu[0].length;
      } else {
        const up = t.toUpperCase();
        push(t, STRONG.has(up) ? 'strong' : KEYWORDS.has(up) ? 'kw' : '');
      }
    } else push(t, '');
  }
  return out;
}

export interface GridDiff { newRows: Set<number>; cells: Set<string> }
export const cellKey = (r: number, c: number) => `${r},${c}`;

/** What changed between two grids of one table: new rows, and changed cells in rows that were already there. Rows match on the first column. */
export function diffGrids(before: Grid | undefined, after: Grid): GridDiff {
  const d: GridDiff = { newRows: new Set(), cells: new Set() };
  if (!before || !before.columns.length || !after.columns.length) return d;
  const old = new Map<string, string[]>();
  for (const r of before.rows) old.set(r[0], r);
  const oldCol = after.columns.map((c) => before.columns.indexOf(c));
  after.rows.forEach((row, r) => {
    const prev = old.get(row[0]);
    if (!prev) return void d.newRows.add(r);
    row.forEach((v, c) => {
      if (oldCol[c] >= 0 && prev[oldCol[c]] !== v) d.cells.add(cellKey(r, c));
    });
  });
  return d;
}

export const changed = (d: GridDiff) => d.newRows.size > 0 || d.cells.size > 0;

export function diffTables(before: Tables | undefined, after: Tables): Record<TableName, GridDiff> {
  const out = {} as Record<TableName, GridDiff>;
  for (const n of TABLE_NAMES) out[n] = diffGrids(before?.[n], after[n]);
  return out;
}

interface Debit { name: string; delta: number; balance: number; index: number }
const col = (g: Grid, name: string) => g.columns.indexOf(name);

/** For an UPDATE of accounts: which account's balance moved, by how much, and what it holds now. */
function balanceMove(before: Grid | undefined, after: Grid): Debit | null {
  const b = col(after, 'balance_minor');
  if (!before || b < 0) return null;
  const nm = col(after, 'name') >= 0 ? col(after, 'name') : 0;
  const old = new Map(before.rows.map((r) => [r[0], r]));
  const ob = col(before, 'balance_minor');
  for (const [i, row] of after.rows.entries()) {
    const was = old.get(row[0]);
    if (!was || ob < 0) continue;
    const delta = Number(row[b]) - Number(was[ob]);
    if (delta) return { name: row[nm], delta, balance: Number(row[b]), index: i };
  }
  return null;
}

export const COMMENTS = {
  begin: '-- start a transaction: all of it is saved, or none of it',
  key: "-- save a unique key, so a retry can't pay twice",
  used: '-- this key was already used, so nobody is charged again',
  crash: '-- the app crashed halfway, so Postgres undoes everything',
  lock: '-- lock both accounts, so no other payment can use them',
  transfer: '-- record the transfer',
  history: '-- write the history: one minus, one plus',
  reply: '-- keep the reply with the key',
  commit: '-- save everything at once and release the locks',
  hold: "-- (this browser database has one connection, so the page holds payment 2 back; in the real ledger, Postgres does)",
};

/**
 * The short comment lines printed before each event, built from the statement and the run's own data.
 * One array per event, in the same order. `before` is the tables as they were when the run began.
 */
export function commentsFor(events: LabEvent[], before: Tables | undefined): string[][] {
  // First pass: the balance moves, so the comments can name the sender and the amount.
  const moves = new Map<number, Debit | null>();
  let prev = before;
  events.forEach((e, i) => {
    if (e.kind === 'statement' && /^\s*UPDATE\s+accounts\b/i.test(e.sql)) moves.set(i, balanceMove(prev?.accounts, e.tables.accounts));
    prev = e.tables;
  });
  const debits = [...moves.entries()].filter(([, m]) => m && m.delta < 0) as [number, Debit][];
  const sender = debits[0]?.[1].name ?? 'Sam';
  const seen = { 1: { lock: false, entries: false }, 2: { lock: false, entries: false } };
  return events.map((e, i) => {
    if (e.kind === 'wait') return [`-- payment 2 needs ${sender}'s row, but payment 1 has locked it, so it waits`, COMMENTS.hold];
    if (e.kind !== 'statement') return [];
    const q = e.sql.replace(/\s+/g, ' ').trim();
    const s = seen[e.payment];
    if (/^BEGIN\b/i.test(q)) return [COMMENTS.begin];
    if (/^INSERT INTO idempotency_keys\b/i.test(q)) return [e.tag === 'INSERT 0 0' ? COMMENTS.used : COMMENTS.key];
    if (/FOR UPDATE/i.test(q)) {
      if (s.lock) return [];
      s.lock = true;
      return [COMMENTS.lock];
    }
    if (/^INSERT INTO transfers\b/i.test(q)) return [COMMENTS.transfer];
    if (/^UPDATE accounts\b/i.test(q)) {
      const m = moves.get(i);
      if (!m) return [];
      return [m.delta < 0 ? `-- take ${-m.delta} cents from ${m.name}` : `-- give ${m.delta} cents to ${m.name}`];
    }
    if (/^INSERT INTO entries\b/i.test(q)) {
      if (s.entries) return [];
      s.entries = true;
      return [COMMENTS.history];
    }
    if (/^UPDATE idempotency_keys\b/i.test(q)) return [COMMENTS.reply];
    if (/^COMMIT\b/i.test(q)) return events.some((x) => x.kind === 'outcome' && x.payment === e.payment && x.outcome === 'replayed') ? [] : [COMMENTS.commit];
    if (/^ROLLBACK\b/i.test(q)) {
      const out = events.slice(i + 1).find((x) => x.kind === 'outcome' && x.payment === e.payment);
      if (!out || out.kind !== 'outcome') return [];
      if (out.outcome === 'crashed') return [COMMENTS.crash];
      if (out.outcome !== 'refused') return [];
      const payer = out.from;
      if (out.code !== 'INSUFFICIENT_FUNDS') return [`-- refused: ${out.code ?? 'the payment is not allowed'}`];
      const acc = e.tables.accounts;
      const nm = col(acc, 'name'), b = col(acc, 'balance_minor');
      const row = acc.rows.find((r) => r[nm] === payer);
      const have = row && b >= 0 ? row[b] : null;
      const code = out.code ?? 'refused';
      if (have === null) return [`-- ${payer} cannot pay: refused, ${code}`];
      return [`-- ${payer} has ${have} cents and needs ${out.amountMinor}: refused, ${code}`];
    }
    return [];
  });
}
