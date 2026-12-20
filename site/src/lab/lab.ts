import './lab.css';
import type { Grid, Lab, LabEvent, TableName, Tables, TerminalActivity } from '../adapters/lab-types';
import type { SqlResult } from '../adapters/bank-types';
import { History } from '../terminal/history';
import { tabTarget } from '../tabs';
import { beatMs, cellKey, changed, columnOrder, commentsFor, diffTables, HELP_LINES, isNumeric, metaCommand, psqlLines, shorten, sqlLines, STEP_MS, SLOW_MS, TABLE_NAMES, tagFor, WAIT_MS } from './pure';
import type { GridDiff, Piece, Seg } from './pure';

export { STEP_MS, SLOW_MS, WAIT_MS, shorten };
export const MAX_LINES = 400;
export const STARTING = 'Opening the Postgres database in your browser...';
const HINT = 'SELECT * FROM accounts;';
export const FIRST_HINT = '-- press "Run two at once" to watch one payment wait for another';
const PROMPT = 'ledger=#';
const PADLOCK = '\u{1F512}';

const el = <K extends keyof HTMLElementTagNameMap>(t: K, c?: string, x?: string) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x != null) e.textContent = x;
  return e;
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const empty = (): Tables => ({
  accounts: { columns: [], rows: [] }, entries: { columns: [], rows: [] },
  transfers: { columns: [], rows: [] }, idempotency_keys: { columns: [], rows: [] },
});
const noDiff = (): Record<TableName, GridDiff> => diffTables(undefined, empty());

/** The toolbar, the open table, and a console with a real prompt. `load` starts the database; it runs on the first `opened()` only. */
export function mountLab(root: HTMLElement, load: () => Promise<Lab>): { opened(): void; pause(): void } {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.classList.add('lab');
  root.replaceChildren();

  // --- markup
  const bar = el('div', 'bar2');
  const tabs = el('div', 'ttabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Tables');
  const tabEls = new Map<TableName, HTMLButtonElement>();
  const counts = new Map<TableName, HTMLElement>();
  for (const n of TABLE_NAMES) {
    const b = el('button');
    b.type = 'button';
    b.id = `lab-tab-${n}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'lab-table');
    const c = el('span', 'n', '0');
    b.append(n + ' ', c);
    tabs.append(b);
    tabEls.set(n, b);
    counts.set(n, c);
  }
  const btns = el('div', 'acts');
  const mk = (t: string) => { const b = el('button', undefined, t); b.type = 'button'; return b; };
  const one = mk('Run a payment'), two = mk('Run two at once'), reset = mk('Reset'), pauseBtn = mk('Pause');
  pauseBtn.hidden = true;
  btns.append(one, two, reset, pauseBtn);
  bar.append(tabs, btns);

  const area = el('div', 'area');
  area.id = 'lab-table';
  area.tabIndex = 0;
  area.setAttribute('role', 'tabpanel');
  const grid = el('table');
  area.append(grid);

  const log = el('div', 'clog');
  log.tabIndex = 0;
  log.setAttribute('role', 'region');
  log.setAttribute('aria-label', 'Console output');
  const form = el('form', 'cprompt');
  const ps = el('span', undefined, PROMPT);
  const field = el('span', 'cfield');
  const mirror = el('span', 'mirror');
  mirror.setAttribute('aria-hidden', 'true');
  const inp = el('input');
  inp.setAttribute('aria-label', 'Type a SQL statement');
  inp.placeholder = HINT;
  inp.autocomplete = 'off';
  inp.autocapitalize = 'off';
  inp.spellcheck = false;
  field.append(mirror, inp);
  const fullBtn = el('button', 'full', 'full SQL');
  fullBtn.type = 'button';
  fullBtn.setAttribute('aria-pressed', 'false');
  fullBtn.title = 'Show whole ids, hashes and JSON in the console';
  form.append(ps, field, fullBtn);
  const consoleEl = el('div', 'console');
  consoleEl.append(log, form);

  const live = el('div', 'sr');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  root.append(bar, area, consoleEl, live);

  // --- state
  let lab: Lab | null = null;
  let started = false;
  let tables: Tables = empty();
  let locks: Record<string, 1 | 2> = {};
  let hi = noDiff();
  let shown: TableName = 'accounts';
  let picked = false; // the visitor chose a table during this run
  let busy = false;
  let work: Promise<void> = Promise.resolve();
  let queue: { ev: LabEvent; comments: string[] }[] = [];
  let twoPayments = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let runBefore: Tables | undefined; // the tables as they were when the current run began
  let sawActivity = false; // the terminal has done something, or the visitor has: no first hint
  let hinted = false;
  let full = false; // the console shows whole ids, hashes and JSON
  const blocks: { els: HTMLElement[]; render(full: boolean): (Node | string)[][] }[] = [];
  let paused = false;
  let away = false; // the visitor is on the other tab
  let stick = true;
  let lastTop = 0;
  const history = new History();

  // --- table area
  const phone = matchMedia('(max-width: 700px)');
  phone.addEventListener?.('change', () => renderTable());
  function renderTable() {
    for (const n of TABLE_NAMES) {
      const b = tabEls.get(n)!;
      const on = n === shown;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      counts.get(n)!.textContent = String(tables[n].rows.length);
    }
    area.setAttribute('aria-labelledby', `lab-tab-${shown}`);
    const g: Grid = tables[shown], d = hi[shown];
    const cap = el('caption', 'sr', shown);
    const order = columnOrder(shown, g.columns, phone.matches);
    const idCol = Math.max(0, g.columns.indexOf('id'));
    const head = el('tr');
    for (const c of order) {
      const th = el('th', undefined, g.columns[c]);
      th.scope = 'col';
      head.append(th);
    }
    const body = g.rows.map((row, r) => {
      const tr = el('tr');
      const lock = shown === 'accounts' ? locks[row[idCol]] : undefined;
      if (d.newRows.has(r)) tr.className = 'new';
      if (lock) tr.classList.add('lk');
      order.forEach((c, p) => {
        const v = row[c];
        const td = el('td');
        const short = shorten(v);
        td.textContent = short;
        if (short !== v) td.title = v;
        if (isNumeric(v)) td.classList.add('num');
        if (v === 'NULL') td.classList.add('null');
        if (d.cells.has(cellKey(r, c))) td.classList.add('hi');
        if (p === 0 && lock) {
          const pad = el('span', 'pad', PADLOCK);
          pad.setAttribute('aria-hidden', 'true');
          td.classList.add('lkc');
          td.prepend(pad, ' ');
          td.append(el('span', 'who', ` payment ${lock}`));
        }
        tr.append(td);
      });
      return tr;
    });
    const thead = el('thead');
    thead.append(head);
    const tbody = el('tbody');
    tbody.append(...body);
    grid.replaceChildren(cap, thead, tbody);
  }

  function show(n: TableName, byVisitor: boolean) {
    if (byVisitor) picked = true;
    if (n !== shown) { shown = n; }
    renderTable();
  }

  tabEls.forEach((b, n) => {
    b.type = 'button';
    b.addEventListener('click', () => show(n, true));
    b.addEventListener('keydown', (e) => {
      const to = tabTarget(e.key, TABLE_NAMES.indexOf(n), TABLE_NAMES.length);
      if (to === null) return;
      e.preventDefault();
      tabEls.get(TABLE_NAMES[to])!.focus();
      show(TABLE_NAMES[to], true);
    });
  });

  /** Takes new tables and locks: highlights what changed and opens the table that changed or got locked. */
  function apply(next: Tables, nextLocks: Record<string, 1 | 2>, baseline: Tables | undefined = tables) {
    hi = diffTables(baseline, next);
    const lockChanged = Object.keys(nextLocks).length > 0 && JSON.stringify(nextLocks) !== JSON.stringify(locks);
    tables = next;
    locks = nextLocks;
    if (!picked) {
      const target = TABLE_NAMES.find((n) => changed(hi[n])) ?? (lockChanged ? 'accounts' : undefined);
      if (target) shown = target;
    }
    renderTable();
  }

  // --- console
  log.addEventListener('scroll', () => {
    if (root.hidden) return;
    // Only scrolling up lets go of the bottom; the console getting shorter or its text wrapping does not.
    if (log.scrollTop + log.clientHeight >= log.scrollHeight - 4) stick = true;
    else if (log.scrollTop < lastTop) stick = false;
    lastTop = log.scrollTop;
  });
  const toEnd = () => { if (stick) log.scrollTop = log.scrollHeight; };
  // The toolbar can wrap on a narrow screen, which makes the console shorter.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(toEnd).observe(log);

  function add(parts: (string | Node)[], cls = ''): HTMLElement {
    const d = el('div', 'ln ' + cls);
    d.append(...parts);
    log.append(d);
    while (log.childElementCount > MAX_LINES) log.firstElementChild!.remove();
    toEnd();
    return d;
  }
  const say = (t: string) => { live.textContent = t; };

  const span = (t: string, c: string) => el('span', c, t);
  const cut = (text: string, whole: string, cls = '') => {
    const e = el('span', 'cut' + (cls ? ' ' + cls : ''), text);
    e.title = whole;
    e.dataset.full = whole;
    return e;
  };
  const piece = (p: Piece): Node | string => {
    const cls = p.cls ? 'k-' + p.cls : '';
    return p.full ? cut(p.text, p.full, cls) : cls ? span(p.text, cls) : p.text;
  };
  const segment = (s: Seg): Node | string => (s.full ? cut(s.text, s.full) : s.text);

  /** Prints a block of lines that can be drawn again, short or in full, when the "full SQL" toggle changes. */
  function addBlock(render: (full: boolean) => (Node | string)[][], cls: string) {
    const els = render(full).map((parts) => add(parts, cls));
    blocks.push({ els, render });
    while (blocks.length && !blocks[0].els.some((e) => e.isConnected)) blocks.shift();
  }

  /** Prints SQL with coloured keywords, one console line per line of SQL. `lead` makes what goes before the first line. */
  function printSql(sql: string, lead: () => Node | string, pad: number) {
    addBlock((f) => sqlLines(sql, f).map((pieces, i) => [i === 0 ? lead() : ' '.repeat(pad), ...pieces.map(piece)]), 'sql');
  }
  const printText = (text: string, cls = '') => { for (const l of text.split('\n')) add([l], cls); };

  function printGrid(g: Grid) {
    if (g.columns.length) addBlock((f) => psqlLines(g, f).map((segs) => segs.map(segment)), 'tbl');
  }

  const prompt = () => span(PROMPT + ' ', 'dim');
  function lead(payment: 1 | 2 | null): { node: () => Node | string; pad: number } {
    if (payment !== null && twoPayments) {
      const s = `payment ${payment} `;
      return { node: () => span(s, 'p' + payment), pad: s.length };
    }
    return { node: prompt, pad: PROMPT.length + 1 };
  }

  fullBtn.addEventListener('click', () => {
    full = !full;
    fullBtn.setAttribute('aria-pressed', String(full));
    for (const b of blocks) {
      const lines = b.render(full);
      lines.forEach((parts, i) => { if (b.els[i]?.isConnected) b.els[i].replaceChildren(...parts); });
    }
    say(full ? 'Console shows full values' : 'Console shows shortened values');
  });
  // Copying out of the console gives the whole value, not the shortened one.
  log.addEventListener('copy', (e) => {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !e.clipboardData) return;
    const range = sel.getRangeAt(0);
    const at = range.commonAncestorContainer;
    const cut = (at instanceof Element ? at : at.parentElement)?.closest<HTMLElement>('[data-full]');
    if (cut) { // only a shortened value is selected, for example by a double-click
      e.clipboardData.setData('text/plain', cut.dataset.full!);
      return e.preventDefault();
    }
    const box = document.createElement('div');
    box.append(range.cloneContents());
    box.querySelectorAll<HTMLElement>('[data-full]').forEach((c) => c.replaceWith(c.dataset.full!));
    const rows = box.querySelectorAll('.ln');
    e.clipboardData.setData('text/plain', rows.length ? [...rows].map((r) => r.textContent).join('\n') : box.textContent ?? '');
    e.preventDefault();
  });

  // --- playback
  function printItem(it: { ev: LabEvent; comments: string[] }) {
    const { ev, comments } = it;
    for (const c of comments) add([c], 'cmt');
    if (ev.kind === 'statement') {
      const l = lead(ev.payment);
      printSql(ev.sql, l.node, l.pad);
      printGrid(ev.result);
      add([ev.tag], 'tag');
      say(comments[0]?.replace(/^--\s*/, '') ?? ev.tag);
    } else if (ev.kind === 'wait') {
      say(comments[0].replace(/^--\s*/, ''));
    } else {
      say(comments[0]?.replace(/^--\s*/, '') ?? `payment ${ev.payment}: ${ev.outcome}${ev.code ? ', ' + ev.code : ''}`);
    }
    // At the end of a payment both changed balances stay lit, compared with the tables from before the run.
    apply(ev.tables, ev.locks, ev.kind === 'outcome' ? (runBefore ?? tables) : tables);
    if (ev.kind === 'outcome' && !picked && shown !== 'accounts') show('accounts', false); // end on the money
  }

  function controls() {
    const playing = queue.length > 0;
    if (!playing && document.activeElement === pauseBtn) inp.focus({ preventScroll: true }); // it is about to disappear
    pauseBtn.hidden = !playing;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  }

  function step() {
    timer = undefined;
    const it = queue.shift();
    if (!it) return controls();
    printItem(it);
    if (queue.length) timer = setTimeout(step, beatMs(it.ev));
    controls();
  }

  /** Prints whatever is still waiting to be played, at once. */
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    paused = false;
    const rest = queue;
    queue = [];
    for (const it of rest) printItem(it);
    controls();
  }

  function play(events: LabEvent[], before: Tables | undefined) {
    const comments = commentsFor(events, before);
    twoPayments = events.some((e) => e.payment === 2);
    runBefore = before;
    queue = events.map((ev, i) => ({ ev, comments: comments[i] }));
    paused = false;
    if (calm) return flush();
    if (away) {
      paused = true; // wait for the visitor to come back and press Resume
      return controls();
    }
    step();
  }

  function pause() {
    if (!queue.length || paused) return;
    paused = true;
    clearTimeout(timer);
    timer = undefined;
    controls();
  }
  pauseBtn.addEventListener('click', () => {
    if (paused) {
      paused = false;
      step();
    } else pause();
  });

  // --- actions
  const setBusy = (b: boolean) => {
    busy = b;
    for (const x of [one, two, reset]) x.disabled = b || !lab;
  };
  [one, two, reset].forEach((b) => (b.disabled = true));

  /** One at a time. Anything still playing is printed first. */
  function act(fn: () => Promise<void>) {
    if (!lab || busy) return;
    flush();
    picked = false;
    sawActivity = true;
    const from = document.activeElement as HTMLElement | null;
    setBusy(true);
    work = work.then(fn).catch((e) => void add([`Something went wrong: ${errText(e)}`], 'bad')).finally(() => {
      setBusy(false);
      // Some browsers drop focus from a disabled button.
      if (!away && from && btns.contains(from) && document.activeElement === document.body) from.focus({ preventScroll: true });
    });
  }

  one.addEventListener('click', () => act(async () => {
    const before = tables;
    play(await lab!.payOnce(), before);
  }));
  two.addEventListener('click', () => act(async () => {
    const before = tables;
    const evs = await lab!.payTwice();
    play(evs, before);
  }));
  reset.addEventListener('click', () => act(async () => {
    const t = await lab!.reset();
    add(['-- reset the database to its starting data'], 'cmt');
    runBefore = undefined;
    apply(t, {}, undefined);
    say('Database reset');
  }));

  /** Prints what a typed statement returned; gives back a short summary for screen readers. */
  function printResult(text: string, r: SqlResult): string {
    if (!r.ok) {
      const error = r.error ?? 'the statement failed';
      printText(`ERROR:  ${error}`, 'bad');
      return `Error: ${error}`;
    }
    printGrid({ columns: r.columns, rows: r.rows });
    const tag = tagFor(text, r.rowCount);
    add([tag], 'tag');
    return tag;
  }

  function printActivity(a: TerminalActivity) {
    add([`-- from the terminal: ${a.label}`], 'cmt from');
    if (a.kind === 'reset') {
      tables = empty(); // the rows before it are gone, so nothing to compare with
    } else if (a.kind === 'sql') {
      printSql(a.sql, prompt, PROMPT.length + 1);
      printResult(a.sql, a.result);
    } else {
      const comments = a.kind === 'payment' ? commentsFor(a.events, tables) : [];
      runBefore = a.events[0]?.tables ?? tables;
      a.events.forEach((ev, i) => printItem({ ev, comments: comments[i] ?? [] }));
    }
  }

  /** Shows what the terminal did since the visitor last looked, at once, and highlights everything it changed. */
  async function catchUp() {
    if (!lab || away) return;
    const { activity, tables: now } = await lab.terminal();
    if (!activity.length) {
      if (!hinted && !sawActivity) {
        hinted = true;
        add([FIRST_HINT], 'cmt');
      }
      return;
    }
    sawActivity = true;
    flush();
    twoPayments = false;
    picked = false;
    stick = true;
    // On the first look the tables already hold the changes, so compare with the first statement the terminal ran.
    const first = activity[0];
    const start = first.kind === 'sql' ? first.before : 'events' in first && first.events.length ? first.events[0].tables : tables;
    const before = activity.some((a) => a.kind === 'reset') ? undefined : start;
    activity.forEach(printActivity);
    picked = false;
    apply(now, {}, before);
    if (changed(hi.accounts)) show('accounts', false);
    say(activity.length === 1 ? `From the terminal: ${activity[0].label}` : `${activity.length} things from the terminal`);
  }
  const queueCatchUp = () => {
    work = work.then(catchUp).catch((e) => void add([`Something went wrong: ${errText(e)}`], 'bad'));
  };

  /** Runs one statement and prints it with its result. `echo` is what the visitor typed when it was a psql-style command. */
  async function runSql(text: string, echo?: string) {
    flush();
    picked = false;
    stick = true;
    if (echo !== undefined) {
      add([prompt(), echo], 'sql');
      add(['-- the query behind it:'], 'cmt');
    }
    printSql(text, prompt, PROMPT.length + 1);
    try {
      const r = await lab!.sql(text);
      if (!r.ok) {
        hi = noDiff();
        renderTable();
        say(printResult(text, r));
        return;
      }
      say(printResult(text, r));
      if (echo?.startsWith('\\d ') && r.rowCount === 0) add([`-- no table named ${echo.slice(3).trim().replace(/;$/, '')}. Type \\dt to list the tables`], 'cmt');
      apply(r.tables, locks);
    } catch (e) {
      printText(`ERROR:  ${errText(e)}`, 'bad');
      say(`Error: ${errText(e)}`);
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = inp.value.trim();
    inp.value = '';
    draw();
    if (!text) return;
    history.push(text);
    if (!lab) return void add(['The database is not ready yet.'], 'dim');
    flush();
    picked = false;
    sawActivity = true;
    const meta = metaCommand(text);
    if (meta?.kind === 'help') {
      stick = true;
      add([prompt(), text], 'sql');
      for (const l of HELP_LINES) add([l], 'cmt');
      say('Help is printed in the console');
    } else if (meta?.kind === 'note') {
      stick = true;
      add([prompt(), text], 'sql');
      add([meta.text], 'cmt');
    } else work = work.then(() => (meta ? runSql(meta.query, text) : runSql(text)));
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const v = e.key === 'ArrowUp' ? history.prev(inp.value) : history.next();
    if (v === null) return;
    e.preventDefault();
    inp.value = v;
    draw();
  });

  // The prompt: text, a block cursor and a placeholder, drawn like the terminal's.
  function draw() {
    const v = inp.value, i = Math.min(inp.selectionStart ?? v.length, v.length);
    mirror.replaceChildren(v.slice(0, i), el('span', 'cur', v[i] || '\u00a0'), v.slice(i + 1));
    if (!v) mirror.append(el('span', 'hint', HINT));
  }
  for (const e of ['input', 'keyup', 'click', 'select', 'focus']) inp.addEventListener(e, draw);
  inp.addEventListener('focus', () => form.classList.add('on'));
  inp.addEventListener('blur', () => form.classList.remove('on'));
  consoleEl.addEventListener('click', (e) => {
    if (fullBtn.contains(e.target as Node)) return;
    if (!getSelection()?.toString()) inp.focus({ preventScroll: true });
  });

  // --- start
  async function start() {
    add([STARTING], 'dim');
    try {
      const l = await load();
      const t = await l.tables();
      lab = l;
      apply(t, {}, undefined);
      setBusy(false);
      l.onTerminal(queueCatchUp);
      queueCatchUp(); // the terminal may have been used first
    } catch (e) {
      const retry = el('button', 'retry', 'Retry');
      retry.type = 'button';
      const line = add([`Could not start the database: ${errText(e)} `, retry], 'bad');
      retry.addEventListener('click', () => {
        line.remove();
        void start();
      });
      say('Could not start the database');
    }
  }

  draw();
  renderTable();
  return {
    opened() {
      away = false;
      if (!started) {
        started = true;
        void start();
      }
      else queueCatchUp();
      if (stick) log.scrollTop = log.scrollHeight;
    },
    pause() {
      away = true;
      pause();
    },
  };
}
