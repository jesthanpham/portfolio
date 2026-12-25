import { SAMPLE_FILES } from '../adapters/qpc';
import type { Command } from '../terminal/types';

const HELP: [string, string, string?][] = [
  ['about me', 'who I am and what I\u2019m looking for', 'fun'],
  ['contact me', 'my email, LinkedIn and GitHub', 'fun'],
  ['mocha me', 'stick a photo of my dog to your screen', 'fun'],
  ['bank', 'show Sam and Mia\u2019s balances'],
  ['bank pay sam mia 5', 'move fake money (add --crash or --show)'],
  ['bank retry', 'send the same payment again'],
  ['bank audit', 'ask the ledger to re-check its books'],
  ['bank reset', 'start over with fresh accounts'],
  ['bank sql "<sql>"', 'run SQL on your own copy of the database'],
  ['bank cheat', 'fake Sam\u2019s balance, and watch the audit catch it and undo it'],
  ['db', 'open the Database tab: the tables and the SQL behind them'],
  ['qpc estimate <file>', 'price a Shopify query'],
  ['ls', 'list the sample query files'],
  ['cat <file>', 'print a sample query'],
  ['clear', 'empty the screen (Ctrl+C stops a command)'],
];

export const help: Command = {
  name: 'help',
  async run(_a, ctx) {
    const w = Math.max(...HELP.map(([c]) => c.length)) + 2;
    for (const [c, d, cls] of HELP) void ctx.print(c.padEnd(w) + d, cls);
  },
};

export const clear: Command = { name: 'clear', run: (_a, ctx) => ctx.clear() };

export const ls: Command = {
  name: 'ls',
  run(_a, ctx) {
    for (const f of Object.keys(SAMPLE_FILES).sort()) void ctx.print(f);
  },
};

const MAX_CAT = 20;

export const cat: Command = {
  name: 'cat',
  run(args, ctx) {
    if (!args.length) {
      void ctx.print('Try: cat shop-info.graphql', 'bad');
      return;
    }
    for (const f of args.slice(0, MAX_CAT)) {
      const text = Object.hasOwn(SAMPLE_FILES, f) ? SAMPLE_FILES[f] : undefined;
      if (text === undefined) void ctx.print(`cat: ${f}: No such file or directory`, 'bad');
      else void ctx.print(text.replace(/\n+$/, ''), 'pre');
    }
    if (args.length > MAX_CAT) void ctx.print(`cat: only the first ${MAX_CAT} files were read`, 'dim');
  },
};

/** `database` and `db` bring up the Database tab. */
export function createDatabaseCommand(open: () => void, name = 'database'): Command {
  return {
    name,
    run(_a, ctx) {
      void ctx.print('Opening the Database tab.', 'dim');
      open();
    },
  };
}
