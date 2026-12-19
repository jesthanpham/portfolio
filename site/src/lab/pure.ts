// The pure parts of the Database tab: no DOM, no timers.
import type { Grid, LabEvent, LabOutcome, Tables, TableName } from '../adapters/lab-types';

export const TABLE_NAMES: TableName[] = ['accounts', 'entries', 'transfers', 'idempotency_keys'];

const NUMERIC = /^-?\d+(\.\d+)?$/;
export const isNumeric = (v: string) => NUMERIC.test(v);

/** One piece of a printed line. `full` is set when `text` is a shortened value; it holds the whole value. */
export interface Seg { text: string; full?: string }

/** Long ids, hashes and JSON are cut short ('2f48044b\u2026'); the whole value is kept elsewhere. */
export function shorten(v: string): string {
  if (v.length > 12 && (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v) || /^(?=.*[a-f])[0-9a-f]{16,}$/i.test(v) || /^[{[]/.test(v))) return v.slice(0, 8).replace(/\s+/g, ' ') + '\u2026';
  return v;
}

/** A psql-style table as lines of pieces: centred header, a rule, aligned rows and a row count. Nothing when the grid has no columns.
 * With `full` false, long ids, hashes and JSON are cut, and the columns are sized for the cut text so they stay aligned. */
export function psqlLines(g: Grid, full: boolean): Seg[][] {
  if (!g.columns.length) return [];
  const flat = (v: string | undefined) => (v ?? '').replace(/\s*\n\s*/g, ' ');
  const raw = g.rows.map((r) => g.columns.map((_, i) => flat(r[i])));
  const shown = raw.map((r) => r.map((v) => (full ? v : shorten(v))));
  const w = g.columns.map((c, i) => Math.max(c.length, ...shown.map((r) => r[i].length)));
  const num = g.columns.map((_, i) => raw.length > 0 && raw.every((r) => isNumeric(r[i])));
  const centre = (s: string, n: number) => {
    const left = Math.floor((n - s.length) / 2);
    return ' '.repeat(left) + s + ' '.repeat(n - s.length - left);
  };
  const row = (cells: Seg[][]): Seg[] => {
    const out: Seg[] = [{ text: ' ' }];
    cells.forEach((c, i) => {
      if (i) out.push({ text: ' | ' });
      out.push(...c);
    });
    while (out.length && !out[out.length - 1].full && !out[out.length - 1].text.trim()) out.pop();
    const last = out[out.length - 1];
    if (last && !last.full) last.text = last.text.trimEnd();
    return out;
  };
  const cell = (shortV: string, rawV: string, i: number): Seg[] => {
    const pad = ' '.repeat(w[i] - shortV.length);
    const val: Seg = shortV === rawV ? { text: shortV } : { text: shortV, full: rawV };
    return num[i] ? [{ text: pad }, val] : [val, { text: pad }];
  };
  return [
    row(g.columns.map((c, i) => [{ text: centre(c, w[i]) }])),
    [{ text: w.map((n) => '-'.repeat(n + 2)).join('+') }],
    ...shown.map((r, k) => row(r.map((v, i) => cell(v, raw[k][i], i)))),
    [{ text: `(${raw.length} ${raw.length === 1 ? 'row' : 'rows'})` }],
  ];
}

/** A psql-style text table with every value in full, as one string. Empty when the grid has no columns. */
export function psqlTable(g: Grid): string {
  return psqlLines(g, true).map((l) => l.map((s) => s.text).join('')).join('\n');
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

export interface Piece { text: string; cls: TokClass; full?: string }

/** SQL as lines of coloured pieces. With `full` false, a quoted id, hash or JSON value is cut ('2f48044b\u2026'), with the whole token in `full`. */
export function sqlLines(sql: string, full: boolean): Piece[][] {
  const lines: Piece[][] = [[]];
  for (const t of highlightSql(sql)) {
    const closed = t.cls === 'str' && t.text.length >= 2 && t.text.endsWith("'");
    if (!full && closed) {
      const inner = t.text.slice(1, -1).replace(/''/g, "'");
      const short = shorten(inner);
      if (short !== inner) {
        lines[lines.length - 1].push({ text: `'${short}'`, cls: 'str', full: t.text });
        continue;
      }
    }
    t.text.split('\n').forEach((part, i) => {
      if (i) lines.push([]);
      if (part) lines[lines.length - 1].push({ text: part, cls: t.cls });
    });
  }
  return lines;
}

export const STEP_MS = 450; // a routine statement
export const SLOW_MS = 700; // a lock, a balance update, COMMIT or ROLLBACK
export const WAIT_MS = 2500; // payment 2 waiting for payment 1

/** How long to hold after printing an event, before the next one. */
export function beatMs(e: LabEvent): number {
  if (e.kind === 'wait') return WAIT_MS;
  if (e.kind === 'statement' && /FOR\s+UPDATE|^\s*UPDATE\s+accounts\b|^\s*(COMMIT|ROLLBACK)\b/i.test(e.sql)) return SLOW_MS;
  return STEP_MS;
}
/** How long a whole run takes to play: every beat but the last. */
export const playbackMs = (events: LabEvent[]) => events.slice(0, -1).reduce((n, e) => n + beatMs(e), 0);

export type Meta = { kind: 'help' } | { kind: 'sql'; query: string } | { kind: 'note'; text: string }
export const HELP_LINES = [
  '-- try:',
  '--   SELECT * FROM accounts;   run any one SQL statement',
  '--   \\dt                       list the tables',
  "--   \\d accounts               show a table's columns (also entries, transfers, idempotency_keys)",
  '--   Run a payment, Run two at once, Reset: the buttons above',
  "--   full SQL                  show whole ids and hashes instead of 2f48044b\u2026",
];
/** The psql-style commands the Database prompt understands, or null for ordinary SQL. */
export function metaCommand(text: string): Meta | null {
  const t = text.trim().replace(/;$/, '').trim();
  if (/^(help|\\\?)$/i.test(t)) return { kind: 'help' };
  if (/^\\dt$/.test(t)) {
    return { kind: 'sql', query: "SELECT table_schema, table_name, table_type FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name" };
  }
  if (/^\\d$/.test(t)) return { kind: 'note', text: '-- \\d needs a table name, for example: \\d accounts' };
  const d = /^\\d\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(t);
  if (d) {
    return {
      kind: 'sql',
      query: `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '${d[1]}' ORDER BY ordinal_position`,
    };
  }
  if (/^\\d\s/.test(t)) return { kind: 'note', text: '-- \\d needs a plain table name, for example: \\d accounts' };
  if (t.startsWith('\\')) return { kind: 'note', text: `-- ${t.split(/\s/)[0]} is not supported here. Type \\? to see what works` };
  return null;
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
  crash: '-- the app stopped halfway (a simulated crash), so Postgres undoes everything',
  lock: '-- lock both accounts, so no other payment can use them',
  transfer: '-- record the transfer',
  history: '-- write the history: one minus, one plus',
  reply: '-- keep the reply with the key',
  commit: '-- save everything at once and release the locks',
  hold: "-- this wait is staged: the browser database allows one connection. In the Java ledger, Postgres itself makes payment 2 wait",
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
  const twice = events.some((x) => x.payment === 2);
  const seen = { 1: { lock: false, entries: false }, 2: { lock: false, entries: false } };
  return events.map((e, i) => {
    if (e.kind === 'wait') return [`-- payment 2 needs ${sender}'s row, but payment 1 has locked it, so it waits`, COMMENTS.hold];
    if (e.kind === 'outcome') {
      const first = events.findIndex((x) => x.kind === 'statement' && x.payment === e.payment);
      const base = first < 0 ? before?.accounts : events[Math.max(0, first - 1)].tables.accounts; // BEGIN changes nothing, so the first statement's tables are the tables before
      return [doneComment(base, e.tables.accounts, e, twice ? `payment ${e.payment} done` : 'done')];
    }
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

/** Which column to show at each position. On a phone the accounts table leads with name and balance_minor; the rest keep their order. */
export function columnOrder(table: TableName, columns: string[], narrow: boolean): number[] {
  const all = columns.map((_, i) => i);
  if (!narrow || table !== 'accounts') return all;
  const lead = ['name', 'balance_minor'].map((c) => columns.indexOf(c)).filter((i) => i >= 0);
  return [...lead, ...all.filter((i) => !lead.includes(i))];
}

interface Move { name: string; before: number; after: number }
/** The closing comment for one payment, built from the accounts before it and after it. */
export function doneComment(before: Grid | undefined, after: Grid, out: LabOutcome, label: string): string {
  const nm = col(after, 'name'), b = col(after, 'balance_minor'), ty = col(after, 'type');
  if (!before || nm < 0 || b < 0 || col(before, 'balance_minor') < 0) return `-- ${label}: ${out.outcome}${out.code ? ', ' + out.code : ''}`;
  const ob = col(before, 'balance_minor');
  const was = new Map(before.rows.map((r) => [r[0], r]));
  const moves: Move[] = [];
  for (const r of after.rows) {
    const w = was.get(r[0]);
    if (w && w[ob] !== r[b]) moves.push({ name: r[nm], before: Number(w[ob]), after: Number(r[b]) });
  }
  if (moves.length) {
    const list = moves.sort((x, y) => x.after - x.before - (y.after - y.before)).map((m) => `${m.name} ${m.before} -> ${m.after}`).join(', ');
    if (out.outcome === 'paid') return `-- ${label}: ${list}`;
    return `-- ${label}: ${out.outcome}${out.code ? ', ' + out.code : ''}, yet balances moved: ${list}`;
  }
  const customers = ty >= 0 && after.rows.some((r) => r[ty] === 'CUSTOMER') ? after.rows.filter((r) => r[ty] === 'CUSTOMER') : after.rows;
  const now = customers.map((r) => `${r[nm]} ${r[b]}`).join(', ');
  const why = out.outcome === 'refused' ? `refused${out.code ? ', ' + out.code : ''}` : out.outcome === 'crashed' ? 'crashed, rolled back' : out.outcome === 'replayed' ? 'same key again, nobody charged' : out.outcome;
  return `-- ${label}: ${why}. Balances did not change: ${now}`;
}
