import { parseArgs } from './args';
import { History } from './history';
import { OutputQueue } from './queue';
import type { Registry } from './registry';
import type { Sink } from './types';

export interface TerminalOptions {
  registry: Registry;
  sink: Sink;
  /** Echoed before each command, e.g. "visitor@benzpham ~ % ". */
  prompt: () => string;
  wait?: (ms: number) => Promise<void>;
}

export class Terminal {
  readonly history = new History();
  readonly queue: OutputQueue;
  private chain: Promise<void> = Promise.resolve();
  private registry: Registry;
  private sink: Sink;
  private prompt: () => string;

  constructor(o: TerminalOptions) {
    this.registry = o.registry;
    this.sink = o.sink;
    this.prompt = o.prompt;
    this.queue = new OutputQueue(o.sink, o.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms))));
  }

  /** Runs one command line. Commands run one after another. */
  run(raw: string): Promise<void> {
    const line = raw.trim();
    if (line) this.chain = this.chain.then(() => this.exec(line));
    return this.chain;
  }

  private async exec(line: string): Promise<void> {
    this.history.push(line);
    const [name, ...args] = parseArgs(line);
    if (name === undefined) return;
    if (name !== 'clear') this.sink.add('ps', this.prompt() + line);
    const cmd = this.registry.get(name);
    try {
      if (cmd) await cmd.run(args, this.queue);
      else {
        void this.queue.print(`zsh: command not found: ${name}`, 'bad');
        if (/^(select|insert|update|delete|with)$/i.test(name)) {
          void this.queue.print(`That is SQL. Try: bank sql ${line.includes('"') ? '"SELECT * FROM accounts"' : `"${line}"`}`, 'dim');
        } else void this.queue.print('Try: help', 'dim');
      }
    } catch (e) {
      void this.queue.print(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`, 'bad');
    }
    await this.queue.idle();
  }
}
