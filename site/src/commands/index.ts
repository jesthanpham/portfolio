import { Registry } from '../terminal/registry';
import { about } from './about';
import { createBankCommand } from './bank';
import { cat, clear, help, ls } from './basic';
import { createMochaCommand } from './mocha';
import { qpc } from './qpc';

export function createRegistry(): Registry {
  return new Registry().register(help).register(clear).register(ls).register(cat).register(qpc).register(createBankCommand()).register(about).register(createMochaCommand());
}
