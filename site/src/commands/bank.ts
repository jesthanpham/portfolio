import { getBank, type Balances, type Bank, type PayRequest, type PayResult, type Name } from '../adapters/bank';
import { dollarsToCents, formatCents } from '../terminal/money';
import type { Command, Ctx } from '../terminal/types';

const NAMES: Record<Name, string> = { sam: 'Sam', mia: 'Mia' };
const MAX_CENTS = 100000;
const balLine = (b: Balances) => `Sam ${formatCents(b.sam)}   Mia ${formatCents(b.mia)}`;
const same = (a: Balances, b: Balances) => a.sam === b.sam && a.mia === b.mia;
const START_OVER = 'Type bank reset to start over.';
const BROKEN = `Do not trust these balances: the database was edited by hand and no longer passes the audit. ${START_OVER}`;
const SUBS = ['pay', 'retry', 'audit', 'reset', 'sql', 'cheat'];
const LOAD_MS = 30000;
const NEXT = 'Next: bank retry. Its SQL is in the Database tab (type db).';
const isName = (s: string): s is Name => s === 'sam' || s === 'mia';

function table(columns: string[], rows: string[][]): string {
  const w = columns.map((c, i) => Math.max(c.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (r: string[]) => r.map((c, i) => c.padEnd(w[i])).join(' | ').trimEnd();
  return [line(columns), w.map((n) => '-'.repeat(n)).join('-+-'), ...rows.map(line)].join('\n');
}

export function createBankCommand(load: () => Promise<Bank> = getBank, newKey: () => string = () => crypto.randomUUID(), loadMs = LOAD_MS): Command {
  let bank: Bank | null = null;
  let lastPay: PayRequest | null = null;

  const showBalances = (ctx: Ctx, b: Balances) => void ctx.print(balLine(b));

  async function ensure(ctx: Ctx): Promise<Bank | null> {
    if (bank) return bank;
    void ctx.print('Opening the Postgres database in your browser...', 'dim', 0);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('slow')), loadMs); });
    try {
      bank = await Promise.race([load(), slow]);
      return bank;
    } catch {
      void ctx.print('The bank could not start. Check your connection, then try again.', 'bad');
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function pay(b: Bank, req: PayRequest, show: boolean, ctx: Ctx) {
    lastPay = { from: req.from, to: req.to, amountMinor: req.amountMinor, idempotencyKey: req.idempotencyKey };
    const before = req.crash ? await b.balances() : null;
    const res: PayResult = await b.pay(req);
    if (show && res.trace.length) void ctx.print(res.trace.join('\n'), 'dim pre');
    switch (res.outcome) {
      case 'paid':
        void ctx.print(`Paid ${formatCents(req.amountMinor)} from ${NAMES[req.from]} to ${NAMES[req.to]}.`, 'good');
        showBalances(ctx, res.balances);
        if (res.intact) void ctx.print(NEXT, 'dim');
        break;
      case 'replayed':
        void ctx.print(`Same receipt as before. ${NAMES[req.to]} was paid once.`, 'good');
        showBalances(ctx, res.balances);
        break;
      case 'refused':
        void ctx.print(res.message, 'bad');
        showBalances(ctx, res.balances);
        if (res.code === 'INTERNAL_ERROR' && res.intact) void ctx.print(START_OVER, 'dim');
        break;
      case 'crashed':
        void ctx.print(res.message, 'bad');
        if (res.midBalances) void ctx.print(`At that moment: ${balLine(res.midBalances)}`, 'dim');
        await ctx.pause(900);
        if (before && same(before, res.balances)) {
          void ctx.print(`The database undid the half-finished payment.${res.intact ? ' Nothing is missing.' : ''}`, 'good');
          void ctx.print('This crash is simulated. The Java version was tested by killing the real programs 200 times.', 'dim');
        }
        showBalances(ctx, res.balances);
        if (res.intact) void ctx.print(NEXT, 'dim');
        break;
    }
    if (!res.intact) void ctx.print(BROKEN, 'bad');
  }

  /** Fakes Sam's balance, lets the real audit catch it, and puts it back. The bank does all of it in one go. */
  async function cheat(b: Bank, ctx: Ctx) {
    const r = await b.cheat();
    if (!r) return void ctx.print(`The database was already edited by hand, so this demo needs a fresh start. Type bank reset, then bank cheat.`, 'bad');
    void ctx.print('Editing a balance directly, skipping the payment code:', 'dim');
    void ctx.print(r.fakeSql, 'pre');
    if (!r.fake.ok || r.fake.rowCount === 0) {
      void ctx.print(r.fake.ok ? 'UPDATE 0' : `The update failed: ${r.fake.error ?? 'the statement failed.'}`, r.fake.ok ? 'dim' : 'bad');
      void ctx.print(`No balance changed, so there is nothing for the audit to catch. ${START_OVER}`, 'dim');
      return;
    }
    void ctx.print(`UPDATE ${r.fake.rowCount}`, 'dim');
    if (r.faked) showBalances(ctx, r.faked);
    void ctx.print('Now the audit:', 'dim');
    if (!r.audit) void ctx.print(`The audit could not run: ${r.error ?? 'unknown error'}`, 'bad');
    else if (r.audit.ok) void ctx.print('Every cent adds up. The audit did not catch the edit.', 'bad');
    for (const c of r.audit?.checks ?? []) {
      if (c.violations > 0) void ctx.print(`Caught by the check "${c.name}": ${c.violations} ${c.violations === 1 ? 'violation' : 'violations'}.`, 'bad');
    }
    void ctx.print('Putting back what Sam\u2019s payment history adds up to:', 'dim');
    void ctx.print(r.repairSql, 'pre');
    if (r.repair && !r.repair.ok) void ctx.print(`That failed: ${r.repair.error ?? 'the statement failed.'}`, 'bad');
    if (r.after) showBalances(ctx, r.after);
    if (r.intact && r.after && r.audit && !r.audit.ok) {
      void ctx.print(`The cheat failed. Sam has ${formatCents(r.after.sam)} again and every cent adds up.`, 'good');
    } else if (!r.intact) {
      void ctx.print(BROKEN, 'bad');
    }
  }

  /** Reads `bank pay ...`. Prints what is wrong and returns null when it makes no sense. */
  function readPay(rest: string[], ctx: Ctx): { req: PayRequest; show: boolean } | null {
    const no = (text: string) => { void ctx.print(text, 'bad'); return null; };
    const flags = rest.filter((a) => a.startsWith('--')).map((a) => a.toLowerCase());
    const pos = rest.filter((a) => !a.startsWith('--'));
    if (flags.some((f) => f !== '--show' && f !== '--crash') || pos.length !== 3) return no('Try: bank pay sam mia 5');
    const from = pos[0].toLowerCase(), to = pos[1].toLowerCase();
    if (!isName(from) || !isName(to) || from === to) return no('The two people are sam and mia. Try: bank pay sam mia 5');
    const cents = dollarsToCents(pos[2]);
    if (cents === null) return no('The amount must be a number of dollars above zero, with at most 2 decimals. Try: bank pay sam mia 5');
    if (cents > MAX_CENTS) return no(`The most you can send is ${formatCents(MAX_CENTS)}.`);
    const crash = flags.includes('--crash');
    return { req: { from, to, amountMinor: cents, idempotencyKey: newKey(), ...(crash ? { crash: true } : {}) }, show: flags.includes('--show') };
  }

  /** The statement after `bank sql`, as typed: parseArgs drops the quotes SQL needs. */
  function readSql(rest: string[], line: string): string {
    if (rest.length < 2) return (rest[0] ?? '').trim();
    const typed = /^\s*bank\s+sql\s+([\s\S]*)$/i.exec(line)?.[1].trim() ?? rest.join(' ');
    return /^"[\s\S]*"$/.test(typed) ? typed.slice(1, -1) : typed;
  }

  async function sql(b: Bank, text: string, ctx: Ctx) {
    const r = await b.sql(text);
    if (!r.ok) {
      void ctx.print(r.error ?? 'The statement failed.', 'bad');
      // Only when the ledger's own append-only trigger refused the statement.
      if (/^(UPDATE|DELETE|TRUNCATE) on (entries|transfers) is not allowed: ledger rows are append-only$/.test(r.error ?? ''))
        void ctx.print('Blocked. The ledger never lets past payments be changed.', 'good');
      return;
    }
    if (r.columns.length) void ctx.print(table(r.columns, r.rows), 'pre');
    const cut = r.columns.length && r.rows.length < r.rowCount ? `, first ${r.rows.length} shown` : '';
    void ctx.print(`(${r.rowCount} ${r.rowCount === 1 ? 'row' : 'rows'}${cut})`, 'dim');
    if (!r.intact) void ctx.print(`The database no longer passes the audit. ${START_OVER}`, 'bad');
  }

  return {
    name: 'bank',
    async run(args, ctx, line = '') {
      const [word, ...rest] = args;
      const sub = word?.toLowerCase();
      if (sub !== undefined && !SUBS.includes(sub)) {
        void ctx.print(`bank: unknown command: ${word}`, 'bad');
        void ctx.print('Try: help', 'dim');
        return;
      }
      if (sub === 'retry' && !lastPay) return void ctx.print('Nothing to retry yet. Try: bank pay sam mia 5', 'bad');
      const text = sub === 'sql' ? readSql(rest, line) : '';
      if (sub === 'sql' && !text) return void ctx.print('Try: bank sql "SELECT * FROM accounts"', 'bad');
      const order = sub === 'pay' ? readPay(rest, ctx) : null;
      if (sub === 'pay' && !order) return;
      const b = await ensure(ctx);
      if (!b) return;
      try {
        switch (sub) {
          case undefined:
            showBalances(ctx, await b.balances());
            if (await b.intact()) void ctx.print('Try: bank pay sam mia 5', 'dim');
            else void ctx.print(BROKEN, 'bad');
            break;
          case 'pay':
            await pay(b, order!.req, order!.show, ctx);
            break;
          case 'retry':
            await pay(b, { ...lastPay! }, rest.some((a) => a.toLowerCase() === '--show'), ctx);
            break;
          case 'audit': {
            const a = await b.audit();
            void ctx.print(a.ok ? 'Every cent adds up.' : 'The books do not add up.', a.ok ? 'good' : 'bad');
            for (const c of a.checks) void ctx.print(`  ${c.name}: ${c.violations} ${c.violations === 1 ? 'violation' : 'violations'}`, c.violations ? 'bad' : 'dim');
            if (!a.ok) void ctx.print(START_OVER, 'dim');
            break;
          }
          case 'cheat':
            await cheat(b, ctx);
            break;
          case 'reset':
            lastPay = null; // before the wait, so a reset that was cancelled cannot wipe a later payment
            showBalances(ctx, await b.reset());
            break;
          case 'sql':
            await sql(b, text, ctx);
            break;
        }
      } catch (e) {
        // Usually the visitor's own SQL dropped or renamed something the bank needs.
        void ctx.print(`The bank hit a database error: ${e instanceof Error ? e.message : String(e)}`, 'bad');
        void ctx.print(START_OVER, 'dim');
      }
    },
  };
}
