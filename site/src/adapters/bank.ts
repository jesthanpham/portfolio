import { getDatabase } from './database';
export type * from './bank-types';

/** The terminal's side of the shared database. */
export const getBank = async () => (await getDatabase()).bank;
