import { getBank, type Balances, type Bank, type PayRequest, type PayResult, type Name } from '../adapters/bank';
import { dollarsToCents, formatCents } from '../terminal/money';
import type { Command, Ctx } from '../terminal/types';

const NAMES: Record<Name, string> = { sam: 'Sam', mia: 'Mia' };
const MAX_CENTS = 100000;
const balLine = (b: Balances) => `Sam ${formatCents(b.sam)}   Mia ${formatCents(b.mia)}`;
const same = (a: Balances, b: Balances) => a.sam === b.sam && a.mia === b.mia;
export const CHEAT_SQL = "UPDATE accounts SET balance_minor = 999999 WHERE name = 'Sam'";
const NEXT = 'Next: bank retry. Its SQL is in the Database tab (type db).';
const isName = (s: string): s is Name => s === 'sam' || s === 'mia';

function table(columns: string[], rows: string[][]): string {
  const w = columns.map((c, i) => Math.max(c.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (r: string[]) => r.map((c, i) => c.padEnd(w[i])).join(' | ').trimEnd();
  return [line(columns), w.map((n) => '-'.repeat(n)).join('-+-'), ...rows.map(line)].join('\n');
}

export function createBankCommand(load: () => Promise<Bank> = getBank, newKey: () => string = () => crypto.randomUUID()): Command {
  let bank: Bank | null = null;
  let lastPay: PayRequest | null = null;

  const showBalances = (ctx: Ctx, b: Balances) => void ctx.print(balLine(b));

  async function ensure(ctx: Ctx): Promise<Bank | null> {
    if (bank) return bank;
    void ctx.print('Opening the Postgres database in your browser...', 'dim', 0);
    try {
      bank = await load();
      return bank;
    } catch {
      void ctx.print('The bank could not start. Check your connection, then try again.', 'bad');
      return null;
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
        void ctx.print(NEXT, 'dim');
        break;
      case 'replayed':
        void ctx.print(`Same receipt as before. ${NAMES[req.to]} was paid once.`, 'good');
        showBalances(ctx, res.balances);
        break;
      case 'refused':
        void ctx.print(res.message, 'bad');
        showBalances(ctx, res.balances);
        break;
      case 'crashed':
        void ctx.print(res.message, 'bad');
        if (res.midBalances) void ctx.print(`At that moment: ${balLine(res.midBalances)}`, 'dim');
        await ctx.pause(900);
        if (before && same(before, res.balances)) {
          void ctx.print('The database undid the half-finished payment. Nothing is missing.', 'good');
          void ctx.print('This crash is simulated. The Java version was tested by killing the real programs 200 times.', 'dim');
        }
        showBalances(ctx, res.balances);
        void ctx.print(NEXT, 'dim');
        break;
    }
  }

  /** Edits Sam's balance by hand, then runs the real audit and says what it found. */
  async function cheat(b: Bank, ctx: Ctx) {
    try {
      void ctx.print('Editing a balance directly, skipping the payment code:', 'dim');
      void ctx.print(CHEAT_SQL, 'pre');
      const r = await b.sql(CHEAT_SQL);
      if (!r.ok) {
        void ctx.print(`The update failed: ${r.error ?? 'the statement failed.'}`, 'bad');
        void ctx.print('Nothing was changed, so there is nothing for the audit to catch. Try: bank reset', 'dim');
        return;
      }
      void ctx.print(`UPDATE ${r.rowCount}`, 'dim');
      if (r.rowCount === 0) return void ctx.print('No account named Sam was changed, so the audit has nothing to catch. Try: bank reset', 'bad');
      showBalances(ctx, await b.balances());
      void ctx.print('Now the audit:', 'dim');
      const a = await b.audit();
      const failed = a.checks.filter((c) => c.violations > 0);
      if (a.ok) {
        void ctx.print('Every cent adds up. The audit did not catch the edit.', 'good');
      } else {
        void ctx.print('The books do not add up.', 'bad');
        for (const c of failed) void ctx.print(`Caught by the check "${c.name}": ${c.violations} ${c.violations === 1 ? 'violation' : 'violations'}.`, 'bad');
        void ctx.print('Sam\u2019s balance was changed without a payment behind it, so it no longer matches the ledger\u2019s history.', 'dim');
      }
      void ctx.print('Type bank reset to start over.', 'dim');
    } catch (e) {
      void ctx.print(`The cheat could not finish: ${e instanceof Error ? e.message : String(e)}`, 'bad');
      void ctx.print('Type bank reset to start over.', 'dim');
    }
  }

  async function payCommand(b: Bank, rest: string[], ctx: Ctx) {
    const show = rest.includes('--show');
    const crash = rest.includes('--crash');
    const badFlag = rest.some((a) => a.startsWith('--') && a !== '--show' && a !== '--crash');
    const pos = rest.filter((a) => !a.startsWith('--'));
    if (badFlag || pos.length !== 3) return void ctx.print('Try: bank pay sam mia 5', 'bad');
    const from = pos[0].toLowerCase(), to = pos[1].toLowerCase();
    if (!isName(from) || !isName(to) || from === to) {
      return void ctx.print('The two people are sam and mia. Try: bank pay sam mia 5', 'bad');
    }
    const cents = dollarsToCents(pos[2]);
    if (cents === null) {
      return void ctx.print('The amount must be a number of dollars above zero, with at most 2 decimals. Try: bank pay sam mia 5', 'bad');
    }
    if (cents > MAX_CENTS) return void ctx.print(`The most you can send is ${formatCents(MAX_CENTS)}.`, 'bad');
    await pay(b, { from, to, amountMinor: cents, idempotencyKey: newKey(), ...(crash ? { crash: true } : {}) }, show, ctx);
  }

  return {
    name: 'bank',
    async run(args, ctx) {
      const [sub, ...rest] = args;
      const known_subs = [undefined, 'pay', 'retry', 'audit', 'reset', 'sql', 'cheat'];
      if (!known_subs.includes(sub)) {
        void ctx.print(`bank: unknown command: ${sub}`, 'bad');
        void ctx.print('Try: help', 'dim');
        return;
      }
      if (sub === 'retry' && !lastPay) return void ctx.print('Nothing to retry yet. Try: bank pay sam mia 5', 'bad');
      if (sub === 'sql' && !rest.join(' ').trim()) return void ctx.print('Try: bank sql "SELECT * FROM accounts"', 'bad');
      const b = await ensure(ctx);
      if (!b) return;
      switch (sub) {
        case undefined:
          showBalances(ctx, await b.balances());
          void ctx.print('Try: bank pay sam mia 5', 'dim');
          break;
        case 'pay':
          await payCommand(b, rest, ctx);
          break;
        case 'retry':
          await pay(b, { ...lastPay! }, rest.includes('--show'), ctx);
          break;
        case 'audit': {
          const a = await b.audit();
          void ctx.print(a.ok ? 'Every cent adds up.' : 'The books do not add up.', a.ok ? 'good' : 'bad');
          for (const c of a.checks) void ctx.print(`  ${c.name}: ${c.violations} violations`, 'dim');
          break;
        }
        case 'cheat':
          await cheat(b, ctx);
          break;
        case 'reset':
          lastPay = null;
          showBalances(ctx, await b.reset());
          break;
        case 'sql': {
          const r = await b.sql(rest.join(' '));
          if (!r.ok) {
            void ctx.print(r.error ?? 'The statement failed.', 'bad');
            // Only when the ledger's own append-only trigger refused the statement.
            if (r.error?.includes('ledger rows are append-only'))
              void ctx.print('Blocked. The ledger never lets past payments be changed.', 'good');
          }
          else {
            if (r.columns.length) void ctx.print(table(r.columns, r.rows), 'pre');
            void ctx.print(`(${r.rowCount} ${r.rowCount === 1 ? 'row' : 'rows'})`, 'dim');
          }
          break;
        }
      }
    },
  };
}
