// Contract for the database demo in bank-web (docs/database-demo-spec.md, "Engine"). Kept here so the site type-checks
// whether or not the engine has landed.
import type { SqlResult } from './bank-types';

export type TableName = 'accounts' | 'entries' | 'transfers' | 'idempotency_keys';
/** Every column in the table's own order, as text; NULL for null. */
export interface Grid { columns: string[]; rows: string[][] }
export type Tables = Record<TableName, Grid>;
export interface LabStatement {
  kind: 'statement';
  payment: 1 | 2;
  /** As run, values filled in. */
  sql: string;
  /** Postgres's command tag: BEGIN, INSERT 0 1, SELECT 1, UPDATE 1, COMMIT, ROLLBACK. */
  tag: string;
  /** The rows it returned; columns [] when it returns none. */
  result: Grid;
  /** All four tables right after this statement, read inside the same transaction. */
  tables: Tables;
  /** Account id -> the payment holding its row lock right after this statement. */
  locks: Record<string, 1 | 2>;
}
export interface LabWait { kind: 'wait'; payment: 2; tables: Tables; locks: Record<string, 1 | 2> }
export interface LabOutcome {
  kind: 'outcome';
  payment: 1 | 2; amountMinor: number; from: string;
  outcome: 'paid' | 'refused' | 'replayed' | 'crashed';
  code?: string;
  tables: Tables;
  locks: Record<string, 1 | 2>;
}
export type LabEvent = LabStatement | LabWait | LabOutcome;
/** Something the visitor did in the terminal. `label` says what, in plain words. */
export type TerminalActivity =
  | { kind: 'payment'; label: string; events: LabEvent[] }
  | { kind: 'audit'; label: string; events: LabEvent[] }
  | { kind: 'sql'; label: string; sql: string; result: SqlResult }
  | { kind: 'reset'; label: string };
export interface Lab {
  /** What the terminal did since the last call, oldest first, and the tables now. */
  terminal(): Promise<{ activity: TerminalActivity[]; tables: Tables }>;
  /** Called whenever the terminal does something new. */
  onTerminal(fn: () => void): void;
  tables(): Promise<Tables>;
  /** Sam -> Mia 500 on the current data. */
  payOnce(): Promise<LabEvent[]>;
  /** Two payments on the current data, from whoever has more: an amount that fits once but not twice. */
  payTwice(): Promise<LabEvent[]>;
  /** One statement typed by the visitor, same limits as the terminal's `bank sql`. */
  sql(text: string): Promise<SqlResult & { tables: Tables }>;
  reset(): Promise<Tables>;
}
