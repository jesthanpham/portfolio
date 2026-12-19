// What the site uses from ../bank-web.
import type { Bank } from './bank-types';
import type { Lab } from './lab-types';
export declare function createDatabase(): Promise<{ bank: Bank; lab: Lab }>;
