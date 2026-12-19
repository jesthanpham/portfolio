import { getDatabase } from './database';

/** The Database tab's side of the shared database. */
export const getLab = async () => (await getDatabase()).lab;
