import { Registry } from '../terminal/registry';
import { about } from './about';
import { createBankCommand } from './bank';
import { contact } from './contact';
import { cat, clear, createDatabaseCommand, help, ls } from './basic';
import { createMochaCommand } from './mocha';
import { qpc } from './qpc';

export function createRegistry(openDatabase: () => void = () => {}): Registry {
  return new Registry().register(createDatabaseCommand(openDatabase)).register(createDatabaseCommand(openDatabase, 'db')).register(help).register(clear).register(ls).register(cat).register(qpc).register(createBankCommand()).register(about).register(contact).register(createMochaCommand());
}
