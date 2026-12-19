// Contract for the database demo in bank-web (Part 1). Kept here so the site type-checks whether or not it has landed.
export type LabStepId = 'arrive' | 'claim' | 'lock' | 'wait' | 'check' | 'debit' | 'credit' | 'history' | 'save'
  | 'lock2' | 'refused';
export type LabPaymentStatus = 'arrived' | 'working' | 'waiting' | 'paid' | 'refused';
export interface LabAccount { name: 'Sam' | 'Mia'; balanceMinor: number; lockedBy: 1 | 2 | null }
export interface LabEntry { id: number; name: 'Sam' | 'Mia'; amountMinor: number; balanceAfterMinor: number }
export interface LabPayment { n: 1 | 2; amountMinor: number; status: LabPaymentStatus }
export interface LabStep {
  id: LabStepId;
  payment: 1 | 2;
  sql: string[];
  accounts: LabAccount[];
  entries: LabEntry[];
  payments: LabPayment[];
}
export interface Lab {
  payOnce(): Promise<LabStep[]>;
  payTwice(): Promise<LabStep[]>;
}
