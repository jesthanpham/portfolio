import { bankOn } from './bank'
import { labOn } from './lab'
import { Store } from './store'
import type { Bank } from './types'
import type { Lab } from './lab'

/** One database, used by both the terminal's bank and the Database tab. */
export async function createDatabase(): Promise<{ bank: Bank; lab: Lab }> {
  const store = await Store.open()
  return { bank: bankOn(store), lab: labOn(store) }
}
export const createBank = async (): Promise<Bank> => (await createDatabase()).bank
export const createLab = async (): Promise<Lab> => (await createDatabase()).lab

export type { Name, Balances, PayRequest, PayResult, AuditResult, SqlResult, Bank } from './types'
export type { Lab } from './lab'
export type {
  LabEvent, LabStatement, LabWait, LabOutcome, Grid, Tables, TableName, Locks, TerminalActivity,
} from './record'
