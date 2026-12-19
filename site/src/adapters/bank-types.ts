// Contract B (bank-web). Kept here so the site type-checks whether or not ../bank-web exists yet.
export type Name = 'sam' | 'mia';
export interface Balances { sam: number; mia: number }
export interface PayRequest { from: Name; to: Name; amountMinor: number; idempotencyKey: string; crash?: boolean }
export interface PayResult {
  outcome: 'paid' | 'replayed' | 'refused' | 'crashed';
  message: string;
  code?: string;
  midBalances?: Balances;
  balances: Balances;
  trace: string[];
}
export interface AuditResult { ok: boolean; checks: { name: string; violations: number }[] }
export interface SqlResult { ok: boolean; columns: string[]; rows: string[][]; rowCount: number; error?: string }
export interface Bank {
  balances(): Promise<Balances>;
  pay(req: PayRequest): Promise<PayResult>;
  audit(): Promise<AuditResult>;
  sql(text: string): Promise<SqlResult>;
  reset(): Promise<Balances>;
}
