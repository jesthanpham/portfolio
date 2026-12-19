import type { Bank } from './bank-types';
export type * from './bank-types';

let cached: Promise<Bank> | null = null;

/**
 * Loads the bank the first time it is asked for (so the Postgres download only happens then) and caches it.
 * Which implementation 'bank-web' means is chosen in vite.config.ts (USE_REAL_BANK).
 */
export function getBank(): Promise<Bank> {
  if (!cached) {
    cached = import('bank-web')
      .then((m) => m.createBank())
      .catch((e) => {
        cached = null; // allow another try
        throw e;
      });
  }
  return cached;
}
