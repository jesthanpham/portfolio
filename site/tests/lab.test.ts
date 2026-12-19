import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markSql, mountLab, sentence, STEP_MS } from '../src/lab/lab';
import type { Lab, LabAccount, LabEntry, LabPayment, LabStep, LabStepId } from '../src/adapters/lab-types';

const accs = (sam: number, mia: number, samLock: 1 | 2 | null = null, miaLock: 1 | 2 | null = null): LabAccount[] => [
  { name: 'Sam', balanceMinor: sam, lockedBy: samLock }, { name: 'Mia', balanceMinor: mia, lockedBy: miaLock },
];
const pays = (...s: LabPayment['status'][]): LabPayment[] => s.map((status, i) => ({ n: (i + 1) as 1 | 2, amountMinor: s.length === 2 ? 1500 : 500, status }));
const step = (id: LabStepId, payment: 1 | 2, sql: string[], a: LabAccount[], entries: LabEntry[], p: LabPayment[]): LabStep => ({ id, payment, sql, accounts: a, entries, payments: p });

const e1: LabEntry = { id: 1, name: 'Sam', amountMinor: -500, balanceAfterMinor: 1500 };
const e2: LabEntry = { id: 2, name: 'Mia', amountMinor: 500, balanceAfterMinor: 500 };

const ONE: LabStep[] = [
  step('arrive', 1, ['BEGIN'], accs(2000, 0), [], pays('arrived')),
  step('claim', 1, ['INSERT INTO idempotency_keys (key) VALUES ($1)'], accs(2000, 0), [], pays('working')),
  step('lock', 1, ['SELECT * FROM accounts WHERE name = $1 FOR UPDATE', 'SELECT * FROM accounts WHERE name = $2 FOR UPDATE'], accs(2000, 0, 1, 1), [], pays('working')),
  step('check', 1, [], accs(2000, 0, 1, 1), [], pays('working')),
  step('debit', 1, ['INSERT INTO transfers ...', 'UPDATE accounts SET balance = 1500'], accs(1500, 0, 1, 1), [], pays('working')),
  step('credit', 1, ['UPDATE accounts SET balance = 500'], accs(1500, 500, 1, 1), [], pays('working')),
  step('history', 1, ['INSERT INTO entries 1', 'INSERT INTO entries 2'], accs(1500, 500, 1, 1), [e1, e2], pays('working')),
  step('save', 1, ['UPDATE idempotency_keys SET done', 'COMMIT'], accs(1500, 500), [e1, e2], pays('paid')),
];
const TWO: LabStep[] = [
  step('arrive', 1, ['BEGIN'], accs(2000, 0), [], pays('arrived', 'arrived')),
  step('lock', 1, ['SELECT 1 FOR UPDATE'], accs(2000, 0, 1, 1), [], pays('working', 'arrived')),
  step('wait', 2, [], accs(2000, 0, 1, 1), [], pays('working', 'waiting')),
  step('save', 1, ['COMMIT'], accs(500, 1500), [], pays('paid', 'waiting')),
  step('lock2', 2, ['BEGIN', 'SELECT 2 FOR UPDATE'], accs(500, 1500, 2, 2), [], pays('paid', 'working')),
  step('refused', 2, ['ROLLBACK'], accs(500, 1500), [], pays('paid', 'refused')),
];
const REFUSED_ONE: LabStep = step('refused', 1, ['ROLLBACK'], accs(0, 2000), [], pays('refused'));

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const sandbox = (over: Partial<Lab> = {}, loadFn?: () => Promise<Lab>) => {
  document.body.innerHTML = '<section id="lab"></section>';
  const lab: Lab = { payOnce: vi.fn(async () => ONE), payTwice: vi.fn(async () => TWO), ...over };
  const load = vi.fn(loadFn ?? (async () => lab));
  mountLab(document.getElementById('lab')!, load);
  const btn = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)!;
  const click = async (name: string) => { btn(name).click(); await flush(); };
  const said = () => document.querySelector('.said')!.textContent;
  const stepNo = () => document.querySelector('.stepno')!.textContent;
  return { lab, load, btn, click, said, stepNo };
};
const hiddenOf = (sel: string) => (document.querySelector(sel) as HTMLElement).hidden;
const asRows = (sel: string) => [...document.querySelectorAll(sel + ' tbody tr')] as HTMLElement[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('lab demo', () => {
  it('shows the intro and buttons, and loads nothing before a press', () => {
    const { load, lab } = sandbox();
    expect(document.querySelector('h2')).toBeNull();
    expect(document.querySelectorAll('button').length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector('.intro')).not.toBeNull();
    expect(document.body.textContent).toContain('Watch real database tables change while money moves, one step at a time.');
    expect((document.querySelector('.panel') as HTMLElement).hidden).toBe(true);
    expect(load).not.toHaveBeenCalled();
    expect(lab.payOnce).not.toHaveBeenCalled();
  });

  it('says every sentence from the spec', () => {
    const at = (list: LabStep[], id: LabStepId) => sentence(list.find((s) => s.id === id)!);
    expect(at(ONE, 'arrive')).toBe('Sam sends Mia $5.00.');
    expect(at(TWO, 'arrive')).toBe('Two payments of $15.00 from Sam arrive at the same moment. Sam only has $20.00.');
    expect(at(ONE, 'claim')).toBe('The payment gets a receipt number, so sending it again can’t pay twice.');
    expect(at(ONE, 'lock')).toBe('Both accounts are locked for payment 1. No other payment can touch them.');
    expect(at(TWO, 'wait')).toBe('Payment 2 needs Sam’s account too. It’s locked, so payment 2 has to wait.');
    expect(at(ONE, 'check')).toBe('Sam has $20.00. That’s enough, so the payment can go ahead.');
    expect(at(ONE, 'debit')).toBe('$5.00 leaves Sam’s account. Nothing is final yet.');
    expect(at(ONE, 'credit')).toBe('$5.00 arrives in Mia’s account.');
    expect(at(ONE, 'history')).toBe('Both moves go in the history: one minus, one plus. Together they make zero.');
    expect(at(ONE, 'save')).toBe('Everything is saved in one go, and the accounts unlock.');
    expect(at(TWO, 'lock2')).toBe('Now it’s payment 2’s turn. It locks the accounts and sees the new balance: $5.00.');
    expect(at(TWO, 'refused')).toBe('$5.00 isn’t enough for $15.00, so payment 2 is refused. The same money was never spent twice.');
    expect(sentence(REFUSED_ONE)).toBe('Sam has only $0.00 left, so the payment is refused and nothing changes.');
  });

  it('shows loading, then the panel with step 1 of 8', async () => {
    let done!: (l: Lab) => void;
    const lab: Lab = { payOnce: async () => ONE, payTwice: async () => TWO };
    const { click, said, stepNo } = sandbox({}, () => new Promise<Lab>((r) => { done = r; }));
    await click('Send one payment');
    expect(document.body.textContent).toContain('Starting a Postgres database in your browser...');
    expect((document.querySelector('.panel') as HTMLElement).hidden).toBe(true);
    done(lab);
    await flush();
    expect(stepNo()).toBe('Step 1 of 8');
    expect(said()).toBe('Sam sends Mia $5.00.');
    expect((document.querySelector('.panel') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('.note')!.textContent).toBe('');
  });

  it('draws cards, with the status word', async () => {
    const { click } = sandbox();
    await click('Send two at once');
    const cards = [...document.querySelectorAll('.card')].map((c) => c.textContent);
    expect(cards).toEqual(['Payment 1 $15.00 Arrived', 'Payment 2 $15.00 Arrived']);
  });

  it('highlights locked rows with a padlock and words, and other rows say Unlocked', async () => {
    const { click, btn } = sandbox();
    await click('Send one payment');
    expect(asRows('.acc').map((r) => r.classList.contains('locked'))).toEqual([false, false]);
    expect(asRows('.acc')[0].textContent).toContain('Unlocked');
    btn('Next').click(); btn('Next').click();
    const [sam, mia] = asRows('.acc');
    expect(sam.classList.contains('locked') && mia.classList.contains('locked')).toBe(true);
    expect(sam.textContent).toContain('Locked by payment 1');
    expect(sam.querySelector('svg.padlock')).not.toBeNull();
    expect(sam.textContent).not.toContain('Unlocked');
    for (let i = 0; i < 5; i++) btn('Next').click();
    expect(asRows('.acc').some((r) => r.classList.contains('locked'))).toBe(false);
  });

  it('highlights money that changed, with the old value struck through', async () => {
    const { click, btn } = sandbox();
    await click('Send one payment');
    for (let i = 0; i < 4; i++) btn('Next').click(); // debit
    const [sam, mia] = asRows('.acc');
    expect(sam.querySelector('.money')!.className).toContain('down');
    expect(sam.querySelector('s')!.textContent).toBe('$20.00');
    expect(sam.textContent).toContain('$15.00');
    expect(mia.querySelector('.money')!.className).toBe('money');
    expect(mia.querySelector('s')).toBeNull();
    btn('Next').click(); // credit
    const mia2 = asRows('.acc')[1];
    expect(mia2.querySelector('.money')!.className).toContain('up');
    expect(mia2.querySelector('s')!.textContent).toBe('$0.00');
    expect(asRows('.acc')[0].querySelector('s')).toBeNull(); // Sam did not change this step
  });

  it('highlights new history lines only on the step they appear, with signed amounts', async () => {
    const { click, btn } = sandbox();
    await click('Send one payment');
    expect(asRows('.his')[0].textContent).toContain('Nothing in the history yet.');
    for (let i = 0; i < 6; i++) btn('Next').click(); // history
    let rows = asRows('.his');
    expect(rows.map((r) => r.classList.contains('fresh'))).toEqual([true, true]);
    expect(rows[0].textContent).toContain('-$5.00');
    expect(rows[0].textContent).toContain('$15.00');
    expect(rows[1].textContent).toContain('+$5.00');
    btn('Next').click(); // save: lines are old now
    rows = asRows('.his');
    expect(rows.map((r) => r.classList.contains('fresh'))).toEqual([false, false]);
  });

  it('marks FOR UPDATE, COMMIT, ROLLBACK and BEGIN in the SQL, and says when there is none', async () => {
    expect(markSql('SELECT 1 FOR UPDATE').map((p) => (typeof p === 'string' ? p : `[${p.textContent}]`))).toEqual(['SELECT 1 ', '[FOR UPDATE]']);
    expect(markSql('COMMIT').length).toBe(1);
    expect(markSql('select begin_date').length).toBe(1); // no marking inside other words
    const { click, btn } = sandbox();
    await click('Send one payment');
    expect([...document.querySelectorAll('.sql mark')].map((m) => m.textContent)).toEqual(['BEGIN']);
    btn('Next').click(); btn('Next').click();
    expect([...document.querySelectorAll('.sql mark')].map((m) => m.textContent)).toEqual(['FOR UPDATE', 'FOR UPDATE']);
    btn('Next').click(); // check, no sql
    expect(document.querySelector('.sql')!.textContent).toBe('No SQL in this step.');
    for (let i = 0; i < 4; i++) btn('Next').click(); // save
    expect([...document.querySelectorAll('.sql mark')].map((m) => m.textContent)).toEqual(['COMMIT']);
  });

  it('Next and Back move one step, update the label and sentence, and disable at the ends', async () => {
    const { click, btn, said, stepNo } = sandbox();
    await click('Send one payment');
    expect(btn('Back').getAttribute('aria-disabled')).toBe('true');
    btn('Back').click();
    expect(stepNo()).toBe('Step 1 of 8');
    btn('Next').click();
    expect(stepNo()).toBe('Step 2 of 8');
    expect(said()).toContain('receipt number');
    btn('Back').click();
    expect(stepNo()).toBe('Step 1 of 8');
    for (let i = 0; i < 9; i++) btn('Next').click();
    expect(stepNo()).toBe('Step 8 of 8');
    expect(btn('Next').getAttribute('aria-disabled')).toBe('true');
  });

  it('plays by itself every 3 seconds, stops at the end, and Play starts again from the top', async () => {
    const { click, btn, stepNo } = sandbox();
    await click('Send one payment');
    expect(btn('Pause')).toBeDefined();
    vi.advanceTimersByTime(STEP_MS - 1);
    expect(stepNo()).toBe('Step 1 of 8');
    vi.advanceTimersByTime(1);
    expect(stepNo()).toBe('Step 2 of 8');
    vi.advanceTimersByTime(STEP_MS * 20);
    expect(stepNo()).toBe('Step 8 of 8');
    expect(btn('Play')).toBeDefined();
    expect(vi.getTimerCount()).toBe(0);
    btn('Play').click();
    expect(stepNo()).toBe('Step 1 of 8');
    expect(btn('Pause')).toBeDefined();
  });

  it('Pause stops the timer, Play resumes, and Next and Back pause', async () => {
    const { click, btn, stepNo } = sandbox();
    await click('Send one payment');
    btn('Pause').click();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(STEP_MS * 3);
    expect(stepNo()).toBe('Step 1 of 8');
    btn('Play').click();
    vi.advanceTimersByTime(STEP_MS);
    expect(stepNo()).toBe('Step 2 of 8');
    btn('Next').click();
    expect(stepNo()).toBe('Step 3 of 8');
    expect(btn('Play')).toBeDefined();
    expect(vi.getTimerCount()).toBe(0);
    btn('Play').click();
    btn('Back').click();
    expect(btn('Play')).toBeDefined();
    vi.advanceTimersByTime(STEP_MS * 3);
    expect(stepNo()).toBe('Step 2 of 8');
  });

  it('starts paused with reduced motion', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    const { click, btn, stepNo } = sandbox();
    await click('Send one payment');
    expect(btn('Play')).toBeDefined();
    vi.advanceTimersByTime(STEP_MS * 5);
    expect(stepNo()).toBe('Step 1 of 8');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a new run cancels the old timer and starts at step 1 of the new run', async () => {
    const { click, btn, stepNo } = sandbox();
    await click('Send one payment');
    vi.advanceTimersByTime(STEP_MS * 2);
    expect(stepNo()).toBe('Step 3 of 8');
    await click('Send two at once');
    expect(stepNo()).toBe('Step 1 of 6');
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(STEP_MS);
    expect(stepNo()).toBe('Step 2 of 6');
    expect(btn('Pause')).toBeDefined();
  });

  it('the two-payment run shows the wait and the refusal', async () => {
    const { click, btn, said } = sandbox();
    await click('Send two at once');
    btn('Next').click(); btn('Next').click();
    expect(said()).toContain('payment 2 has to wait');
    expect([...document.querySelectorAll('.card .state')].map((s) => s.textContent)).toEqual(['In progress', 'Waiting']);
    for (let i = 0; i < 3; i++) btn('Next').click();
    expect(said()).toContain('payment 2 is refused');
    expect([...document.querySelectorAll('.card .state')].map((s) => s.textContent)).toEqual(['Paid', 'Refused']);
  });

  it('a press during loading cannot start two runs', async () => {
    let done!: (l: Lab) => void;
    const lab: Lab = { payOnce: vi.fn(async () => ONE), payTwice: vi.fn(async () => TWO) };
    const { click, load } = sandbox({}, () => new Promise<Lab>((r) => { done = r; }));
    await click('Send one payment');
    await click('Send one payment');
    await click('Send two at once');
    expect(load).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('button[aria-disabled="true"]').length).toBeGreaterThanOrEqual(2);
    done(lab);
    await flush();
    expect(lab.payOnce).toHaveBeenCalledTimes(1);
    expect(lab.payTwice).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
  });

  it('waits at step 1 when the visitor left the tab while it was loading', async () => {
    let done!: (l: Lab) => void;
    const { click, stepNo } = sandbox({}, () => new Promise<Lab>((r) => { done = r; }));
    await click('Send one payment');
    const root = document.querySelector('.panel')!.parentElement!;
    root.hidden = true;
    done({ payOnce: async () => ONE, payTwice: async () => TWO });
    await flush();
    expect(vi.getTimerCount()).toBe(0);
    expect(stepNo()).toBe('Step 1 of 8');
  });

  it('loads the database once across runs', async () => {
    const { click, load } = sandbox();
    await click('Send one payment');
    await click('Send two at once');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows the failure message, re-enables the buttons, and can be retried', async () => {
    let fail = true;
    const lab: Lab = { payOnce: async () => ONE, payTwice: async () => TWO };
    const { click, btn, load, stepNo } = sandbox({}, async () => { if (fail) throw new Error('no wasm'); return lab; });
    await click('Send one payment');
    const note = document.querySelector('.note')!;
    expect(note.textContent).toBe('The database could not start in this browser.');
    expect(note.getAttribute('role')).toBe('alert');
    expect((document.querySelector('.panel') as HTMLElement).hidden).toBe(true);
    expect(btn('Send one payment').getAttribute('aria-disabled')).toBeNull();
    expect(btn('Send two at once').getAttribute('aria-disabled')).toBeNull();
    fail = false;
    await click('Send one payment');
    expect(load).toHaveBeenCalledTimes(2);
    expect(stepNo()).toBe('Step 1 of 8');
    expect(note.textContent).toBe('');
    expect(note.getAttribute('role')).toBeNull();
  });

  it('starts a new database after a run fails', async () => {
    let broken = true;
    const { click, load, stepNo } = sandbox({ payOnce: async () => { if (broken) throw new Error('wasm died'); return ONE; } });
    await click('Send one payment');
    broken = false;
    await click('Send one payment');
    expect(load).toHaveBeenCalledTimes(2);
    expect(stepNo()).toBe('Step 1 of 8');
  });

  it('keeps a spoken copy of each step outside the hidden panel', async () => {
    const { click, btn, said } = sandbox();
    const spoken = document.querySelector('[aria-live="polite"]')!;
    expect(spoken.closest('.panel')).toBeNull();
    await click('Send one payment');
    expect(spoken.textContent).toBe(`Step 1 of 8. ${said()}`);
    btn('Next').click();
    expect(spoken.textContent).toBe(`Step 2 of 8. ${said()}`);
  });

  it('also treats a failing run as a failure', async () => {
    const { click } = sandbox({ payOnce: async () => { throw new Error('boom'); } });
    await click('Send one payment');
    expect(document.querySelector('.note')!.textContent).toBe('The database could not start in this browser.');
  });

  it('reserves history space for the whole run, so it does not change between steps', async () => {
    const { click, btn } = sandbox();
    await click('Send one payment');
    const rows = asRows('.his').length;
    for (let i = 0; i < 7; i++) btn('Next').click();
    expect(asRows('.his').length).toBe(rows);
  });

  it('does not mark lines that were there before the run as new', async () => {
    const opening = { id: 1, name: 'Sam' as const, amountMinor: 2000, balanceAfterMinor: 2000 };
    const { click } = sandbox({ payOnce: async () => [{ ...ONE[0], entries: [opening] }] });
    await click('Send one payment');
    expect(asRows('.his')[0].textContent).toContain('+$20.00');
    expect(document.querySelectorAll('.fresh').length).toBe(0);
  });

  it('uses real tables with captions and header cells, and puts text in with textContent', async () => {
    const lab: Lab = { payOnce: async () => [{ ...ONE[0], sql: ['<img src=x onerror=alert(1)>'] }, ...ONE.slice(1)], payTwice: async () => TWO };
    const { click } = sandbox({}, async () => lab);
    await click('Send one payment');
    expect([...document.querySelectorAll('table caption')].map((c) => c.textContent)).toEqual(['Accounts', 'History']);
    expect([...document.querySelectorAll('.acc thead th')].map((c) => c.textContent)).toEqual(['Person', 'Money', 'Lock']);
    expect([...document.querySelectorAll('.his thead th')].map((c) => c.textContent)).toEqual(['Person', 'Change', 'Money after']);
    expect(document.querySelector('.sql img')).toBeNull();
    expect(document.querySelector('.sql')!.textContent).toContain('<img');
    expect(document.querySelector('[aria-live="polite"]')).not.toBeNull();
    expect(document.querySelectorAll('[aria-live]').length).toBe(1);
  });

  it('hides the controls and keeps the intro until a run starts, then swaps them', async () => {
    const { click } = sandbox();
    expect(hiddenOf('.ctl')).toBe(true);
    expect(hiddenOf('.intro')).toBe(false);
    await click('Send one payment');
    expect(hiddenOf('.ctl')).toBe(false);
    expect(hiddenOf('.intro')).toBe(true);
  });

  it('keeps the controls hidden and the intro showing when the run fails', async () => {
    const { click } = sandbox({}, async () => { throw new Error('no wasm'); });
    await click('Send one payment');
    expect(hiddenOf('.ctl')).toBe(true);
    expect(hiddenOf('.intro')).toBe(false);
  });

  it('pause() stops the timer, keeps the step, and shows Play', async () => {
    document.body.innerHTML = '<section id="lab"></section>';
    const lab: Lab = { payOnce: async () => ONE, payTwice: async () => TWO };
    const { pause } = mountLab(document.getElementById('lab')!, async () => lab);
    const btns = () => [...document.querySelectorAll('button')].map((b) => b.textContent);
    document.querySelectorAll('button')[0].click();
    await flush();
    vi.advanceTimersByTime(STEP_MS * 2);
    const stepNo = () => document.querySelector('.stepno')!.textContent;
    expect(stepNo()).toBe('Step 3 of 8');
    expect(btns()).toContain('Pause');
    pause();
    expect(vi.getTimerCount()).toBe(0);
    expect(stepNo()).toBe('Step 3 of 8');
    expect(btns()).toContain('Play');
    expect(btns()).not.toContain('Pause');
    vi.advanceTimersByTime(STEP_MS * 5);
    expect(stepNo()).toBe('Step 3 of 8');
  });

  it('pause() before any run is harmless', () => {
    document.body.innerHTML = '<section id="lab"></section>';
    const { pause } = mountLab(document.getElementById('lab')!, async () => ({ payOnce: async () => ONE, payTwice: async () => TWO }));
    expect(() => pause()).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
    expect(hiddenOf('.panel')).toBe(true);
    expect(hiddenOf('.ctl')).toBe(true);
  });
});
