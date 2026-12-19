import type { Lab } from './lab-types';

/** Loads Postgres and starts a fresh demo database. The caller keeps it, and asks again if it breaks. */
export async function getLab(): Promise<Lab> {
  const m = await import('bank-web');
  return m.createLab();
}
