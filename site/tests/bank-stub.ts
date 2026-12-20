// A small in-memory bank for the terminal tests. The site itself always uses the real one in ../bank-web.
import type { AuditResult, Balances, Bank, PayRequest, PayResult } from '../src/adapters/bank-types';

export async function createBank(): Promise<Bank> {
  let bal: Balances = { sam: 2000, mia: 0 };
  let receipts = new Map<string, PayResult>();
  const snap = (): Balances => ({ ...bal });
  const fresh = async () => {
    bal = { sam: 2000, mia: 0 };
    receipts = new Map();
    return snap();
  };
  return {
    balances: async () => snap(),
    async pay(r: PayRequest): Promise<PayResult> {
      const seen = receipts.get(r.idempotencyKey);
      if (seen) return { ...seen, outcome: 'replayed', message: 'Same receipt as before.', balances: snap() };
      const trace = [`UPDATE accounts SET balance = balance - ${r.amountMinor} WHERE name = '${r.from}'`];
      if (bal[r.from] < r.amountMinor) {
        return { outcome: 'refused', code: 'INSUFFICIENT_FUNDS', message: `${r.from} does not have enough money.`, balances: snap(), trace: [], intact: true };
      }
      if (r.crash) {
        const mid = { ...bal, [r.from]: bal[r.from] - r.amountMinor, [r.to]: bal[r.to] + r.amountMinor } as Balances;
        return { outcome: 'crashed', message: 'The connection was cut before the payment was saved.', midBalances: mid, balances: snap(), trace, intact: true };
      }
      bal[r.from] -= r.amountMinor;
      bal[r.to] += r.amountMinor;
      const res: PayResult = { outcome: 'paid', message: 'Paid.', balances: snap(), trace, intact: true };
      receipts.set(r.idempotencyKey, res);
      return res;
    },
    async audit(): Promise<AuditResult> {
      return { ok: bal.sam + bal.mia === 2000, checks: [{ name: 'money in equals money out', violations: bal.sam + bal.mia === 2000 ? 0 : 1 }] };
    },
    intact: async () => true,
    async cheat() {
      throw new Error('The stand-in bank cannot cheat.');
    },
    async sql() {
      return { intact: true, ok: false, columns: [], rows: [], rowCount: 0, error: 'The stand-in bank has no SQL engine.' };
    },
    reset: fresh,
  };
}
