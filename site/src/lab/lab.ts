import './lab.css';
import { getLab } from '../adapters/lab';
import type { Lab, LabAccount, LabEntry, LabPayment, LabPaymentStatus, LabStep } from '../adapters/lab-types';
import { formatCents } from '../terminal/money';

export const STEP_MS = 3000;
const LOADING = 'Starting a Postgres database in your browser...';
const FAILED = 'The database could not start in this browser.';
const CAPTION = 'This browser database takes one connection, so the page makes payment 2 wait. In the real ledger, Postgres does.';
const STATUS: Record<LabPaymentStatus, string> = { arrived: 'Arrived', working: 'In progress', waiting: 'Waiting', paid: 'Paid', refused: 'Refused' };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const sam = (s: LabStep) => s.accounts.find((a) => a.name === 'Sam')?.balanceMinor ?? 0;
const payment = (s: LabStep, n: number) => s.payments.find((p) => p.n === n);

/** The plain sentence for a step. Every amount comes from the step's own data. */
export function sentence(s: LabStep): string {
  const two = s.payments.length > 1;
  const mine = formatCents(payment(s, s.payment)?.amountMinor ?? s.payments[0]?.amountMinor ?? 0);
  switch (s.id) {
    case 'arrive':
      return two
        ? `Two payments of ${formatCents(s.payments[0].amountMinor)} from Sam arrive at the same moment. Sam only has ${formatCents(sam(s))}.`
        : `Sam sends Mia ${mine}.`;
    case 'claim': return 'The payment gets a receipt number, so sending it again can’t pay twice.';
    case 'lock': return 'Both accounts are locked for payment 1. No other payment can touch them.';
    case 'wait': return 'Payment 2 needs Sam’s account too. It’s locked, so payment 2 has to wait.';
    case 'check': return `Sam has ${formatCents(sam(s))}. That’s enough, so the payment can go ahead.`;
    case 'debit': return `${mine} leaves Sam’s account. Nothing is final yet.`;
    case 'credit': return `${mine} arrives in Mia’s account.`;
    case 'history': return 'Both moves go in the history: one minus, one plus. Together they make zero.';
    case 'save': return 'Everything is saved in one go, and the accounts unlock.';
    case 'lock2': return `Now it’s payment 2’s turn. It locks the accounts and sees the new balance: ${formatCents(sam(s))}.`;
    case 'refused':
      return two
        ? `${formatCents(sam(s))} isn’t enough for ${mine}, so payment 2 is refused. The same money was never spent twice.`
        : `Sam has only ${formatCents(sam(s))} left, so the payment is refused and nothing changes.`;
  }
}

/** Splits a statement around the words worth marking. */
export function markSql(text: string): (string | HTMLElement)[] {
  const out: (string | HTMLElement)[] = [];
  let last = 0;
  for (const m of text.matchAll(/\b(FOR UPDATE|COMMIT|ROLLBACK|BEGIN)\b/g)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(el('mark', undefined, m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function padlock(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'padlock');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shackle = document.createElementNS(ns, 'path');
  shackle.setAttribute('d', 'M5 7V5a3 3 0 0 1 6 0v2');
  shackle.setAttribute('fill', 'none');
  shackle.setAttribute('stroke', 'currentColor');
  shackle.setAttribute('stroke-width', '1.8');
  shackle.setAttribute('stroke-linecap', 'round');
  const body = document.createElementNS(ns, 'rect');
  for (const [k, v] of Object.entries({ x: '2.5', y: '7', width: '11', height: '7.5', rx: '1.5', fill: 'currentColor' })) body.setAttribute(k, v);
  svg.append(shackle, body);
  return svg;
}

const calmMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const signed = (n: number) => (n < 0 ? '-' : '+') + formatCents(Math.abs(n));

function cell(tag: 'td' | 'th', ...kids: (string | Node)[]) {
  const c = el(tag);
  c.append(...kids);
  return c;
}
function table(caption: string, cls: string, heads: string[]) {
  const t = el('table', cls);
  t.append(el('caption', undefined, caption));
  const hr = el('tr');
  for (const h of heads) {
    const th = el('th', undefined, h);
    th.scope = 'col';
    hr.append(th);
  }
  const head = el('thead');
  head.append(hr);
  t.append(head);
  const body = el('tbody');
  t.append(body);
  return { t, body };
}

/** Builds the Database tab. The returned `pause` stops the playback, for when the visitor leaves the tab. */
export function mountLab(root: HTMLElement, load: () => Promise<Lab> = getLab): { pause(): void } {
  root.replaceChildren();
  const intro = el('p', 'intro', 'Watch real database tables change while money moves, one step at a time.');
  const top = el('div', 'top');
  const runs = el('div', 'runs');
  const bOne = el('button', undefined, 'Send one payment');
  const bTwo = el('button', undefined, 'Send two at once');
  for (const b of [bOne, bTwo]) b.type = 'button';
  runs.append(bOne, bTwo);
  const note = el('p', 'note');

  const panel = el('div', 'panel');
  panel.hidden = true;
  const live = el('div', 'live');
  const stepNo = el('p', 'stepno');
  const said = el('p', 'said');
  live.append(stepNo, said);
  const cards = el('div', 'cards');
  const acc = table('Accounts', 'acc', ['Person', 'Money', 'Lock']);
  const his = table('History', 'his', ['Person', 'Change', 'Money after']);
  const sqlHead = el('p', 'sqlhead', 'The SQL that just ran');
  const sqlBox = el('pre', 'sql');
  sqlBox.tabIndex = 0;
  sqlBox.setAttribute('aria-label', 'SQL that just ran');
  const ctl = el('div', 'ctl');
  const bBack = el('button', undefined, 'Back');
  const bPlay = el('button', undefined, 'Pause');
  const bNext = el('button', undefined, 'Next');
  for (const b of [bBack, bPlay, bNext]) b.type = 'button';
  ctl.append(bBack, bPlay, bNext);
  ctl.hidden = true;
  top.append(runs, ctl);
  const hisBox = el('div', 'hisbox');
  hisBox.append(his.t);
  const tables = el('div', 'tables');
  tables.append(acc.t, hisBox);
  panel.append(live, cards, tables, sqlHead, sqlBox, el('p', 'cap', CAPTION));
  // Spoken copy of the step. It is always on the page, because text in a region that was just un-hidden may not be read out.
  const spoken = el('p', 'sr spoken');
  spoken.setAttribute('aria-live', 'polite');
  root.append(top, intro, note, spoken, panel);

  let lab: Lab | null = null;
  let loading = false;
  let run = 0; // bumped by every new run; late results from an older one are dropped
  let steps: LabStep[] = [];
  let idx = 0;
  let playing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hisRows = 2;

  const setDisabled = (b: HTMLElement, off: boolean) => (off ? b.setAttribute('aria-disabled', 'true') : b.removeAttribute('aria-disabled'));
  const disabled = (b: HTMLElement) => b.getAttribute('aria-disabled') === 'true';

  function render() {
    const s = steps[idx];
    const prev = idx > 0 ? steps[idx - 1] : undefined;
    stepNo.textContent = `Step ${idx + 1} of ${steps.length}`;
    said.textContent = sentence(s);
    spoken.textContent = `${stepNo.textContent}. ${said.textContent}`;

    cards.replaceChildren(...s.payments.map((p: LabPayment) => {
      const c = el('div', `card ${p.status}`);
      c.append(el('b', undefined, `Payment ${p.n}`), ' ', el('span', undefined, formatCents(p.amountMinor)), ' ', el('span', 'state', STATUS[p.status]));
      return c;
    }));

    acc.body.replaceChildren(...s.accounts.map((a: LabAccount) => {
      const was = prev?.accounts.find((x) => x.name === a.name)?.balanceMinor;
      const money = el('span', 'money');
      money.append(formatCents(a.balanceMinor));
      const tr = el('tr', a.lockedBy ? 'locked' : undefined);
      const m = cell('td', money);
      if (was != null && was !== a.balanceMinor) {
        const up = a.balanceMinor > was;
        money.className = 'money ' + (up ? 'up' : 'down');
        money.prepend(up ? '▲ ' : '▼ ');
        const old = el('s', undefined, formatCents(was));
        m.append(' ', el('span', 'sr', up ? 'up from ' : 'down from '), old);
      }
      const lock = cell('td');
      if (a.lockedBy) lock.append(padlock(), ' ', el('span', undefined, `Locked by payment ${a.lockedBy}`));
      else lock.append(el('span', 'open', 'Unlocked'));
      tr.append(cell('th', a.name), m, lock);
      (tr.firstElementChild as HTMLTableCellElement).scope = 'row';
      return tr;
    }));

    const seen = new Set((prev?.entries ?? []).map((e) => e.id));
    const rows: HTMLElement[] = s.entries.map((e: LabEntry) => {
      const fresh = prev !== undefined && !seen.has(e.id);
      const tr = el('tr', fresh ? 'fresh' : undefined);
      const who = cell('th');
      if (fresh) who.append(el('span', 'sr', 'New line: '));
      who.append(e.name);
      who.scope = 'row';
      tr.append(who, cell('td', signed(e.amountMinor)), cell('td', formatCents(e.balanceAfterMinor)));
      return tr;
    });
    if (!rows.length) {
      const tr = el('tr', 'none');
      const td = cell('td', 'Nothing in the history yet.');
      td.colSpan = 3;
      tr.append(td);
      rows.push(tr);
    }
    while (rows.length < hisRows) {
      const tr = el('tr', 'pad');
      tr.setAttribute('aria-hidden', 'true');
      const td = cell('td', '\u00a0');
      td.colSpan = 3;
      tr.append(td);
      rows.push(tr);
    }
    his.body.replaceChildren(...rows);
    hisBox.scrollTop = hisBox.scrollHeight; // the newest lines are at the bottom

    sqlBox.replaceChildren();
    sqlBox.scrollTop = 0;
    if (!s.sql.length) sqlBox.append(el('span', 'none', 'No SQL in this step.'));
    s.sql.forEach((q, i) => {
      if (i) sqlBox.append('\n\n');
      sqlBox.append(...markSql(q));
    });

    setDisabled(bBack, idx === 0);
    setDisabled(bNext, idx === steps.length - 1);
    bPlay.textContent = playing ? 'Pause' : 'Play';
  }

  function stop() {
    playing = false;
    clearTimeout(timer);
    timer = undefined;
  }
  function schedule() {
    clearTimeout(timer);
    timer = undefined;
    if (!playing) return;
    timer = setTimeout(() => {
      if (idx < steps.length - 1) idx++;
      if (idx >= steps.length - 1) playing = false;
      render();
      schedule();
    }, STEP_MS);
  }
  function play() {
    if (idx >= steps.length - 1) idx = 0;
    playing = true;
    render();
    schedule();
  }
  function go(to: number) {
    stop();
    idx = Math.max(0, Math.min(steps.length - 1, to));
    render();
  }

  bBack.addEventListener('click', () => { if (!disabled(bBack)) go(idx - 1); });
  bNext.addEventListener('click', () => { if (!disabled(bNext)) go(idx + 1); });
  bPlay.addEventListener('click', () => { if (playing) { stop(); render(); } else play(); });

  /** Sizes the panel for the whole run so nothing moves when the step changes. */
  function reserve(list: LabStep[]) {
    hisRows = Math.max(2, ...list.map((s) => s.entries.length));
  }

  async function start(kind: 'payOnce' | 'payTwice') {
    if (loading) return;
    const me = ++run;
    stop();
    loading = true;
    for (const b of [bOne, bTwo]) setDisabled(b, true);
    root.setAttribute('aria-busy', 'true');
    note.removeAttribute('role');
    note.textContent = panel.hidden ? LOADING : ''; // on a second run the note would squeeze the panel
    spoken.textContent = LOADING;
    try {
      lab ??= await load();
      const result = await lab[kind]();
      if (me !== run) return;
      if (!result.length) throw new Error('empty run');
      steps = result;
      idx = 0;
      reserve(steps);
      note.textContent = '';
      panel.hidden = false;
      ctl.hidden = false;
      intro.hidden = true;
      playing = !calmMotion() && !root.hidden; // wait for the visitor if they left the tab while it loaded
      render();
      schedule();
    } catch {
      if (me !== run) return;
      lab = null;
      note.setAttribute('role', 'alert');
      note.textContent = FAILED;
      spoken.textContent = '';
    } finally {
      if (me === run) {
        loading = false;
        root.removeAttribute('aria-busy');
        for (const b of [bOne, bTwo]) setDisabled(b, false);
      }
    }
  }
  bOne.addEventListener('click', () => { if (!disabled(bOne)) void start('payOnce'); });
  bTwo.addEventListener('click', () => { if (!disabled(bTwo)) void start('payTwice'); });

  return { pause() { if (playing) { stop(); render(); } } };
}
