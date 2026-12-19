import type { Bank } from './bank-types';
import type { Lab } from './lab-types';

let cached: Promise<{ bank: Bank; lab: Lab }> | null = null;

/**
 * The one database behind both tabs. Loads the first time either tab asks (so the Postgres download only happens then).
 * Which implementation 'bank-web' means is chosen in vite.config.ts (USE_REAL_BANK).
 */
export function getDatabase(): Promise<{ bank: Bank; lab: Lab }> {
  cached ??= import('bank-web')
    .then((m) => m.createDatabase())
    .catch((e) => {
      cached = null; // allow another try
      throw e;
    });
  return cached;
}
