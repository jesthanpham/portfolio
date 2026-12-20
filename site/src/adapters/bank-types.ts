// What ../bank-web gives the terminal.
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
  /** Whether the audit still passes, checked before anything else could touch the database. */
  intact: boolean;
}
export interface AuditResult { ok: boolean; checks: { name: string; violations: number }[] }
export interface SqlResult { ok: boolean; columns: string[]; rows: string[][]; rowCount: number; error?: string }
/** One attempt at faking Sam's balance. Every step is what really ran; later steps are missing if an earlier one failed. */
export interface CheatResult {
  fakeSql: string;
  fake: SqlResult;
  faked?: Balances;
  audit?: AuditResult;
  repairSql: string;
  repair?: SqlResult;
  after?: Balances;
  intact: boolean;
  error?: string;
}
export interface Bank {
  balances(): Promise<Balances>;
  pay(req: PayRequest): Promise<PayResult>;
  audit(): Promise<AuditResult>;
  sql(text: string): Promise<SqlResult & { intact: boolean }>;
  /** Null when the books were already broken: the true balance could not be put back, so nothing is faked. */
  cheat(): Promise<CheatResult | null>;
  /** Whether the audit passes right now. The Database tab is not told. */
  intact(): Promise<boolean>;
  reset(): Promise<Balances>;
}
