import { parseArgs } from './args';
import { History } from './history';
import { OutputQueue } from './queue';
import type { Registry } from './registry';
import type { Ctx, Sink } from './types';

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
  /** Commands waiting or running. */
  pending = 0;
  private chain: Promise<void> = Promise.resolve();
  private round = 0;
  private stop: () => void = () => {};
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
    if (!line) return this.chain;
    const round = this.round;
    this.pending++;
    this.chain = this.chain.then(async () => {
      if (round !== this.round) return;
      const stopped = new Promise<void>((done) => { this.stop = done; });
      await Promise.race([this.exec(line), stopped]);
      if (round === this.round) this.pending--;
    });
    return this.chain;
  }

  /** Ctrl+C: gives up on the running command, its unprinted output and every command waiting behind it. */
  cancel(): void {
    this.round++;
    this.pending = 0;
    this.queue.cancel();
    this.stop();
  }

  /** What a command prints with. Goes silent once that command is cancelled. */
  private ctx(): Ctx {
    const round = this.round, q = this.queue;
    const live = () => round === this.round;
    return {
      print: (text, cls, ms) => (live() ? q.print(text, cls, ms) : Promise.resolve()),
      pause: (ms) => (live() ? q.pause(ms) : Promise.resolve()),
      clear: () => { if (live()) q.clear(); },
    };
  }

  private async exec(line: string): Promise<void> {
    this.history.push(line);
    const [name, ...args] = parseArgs(line);
    if (name === undefined) return;
    if (name !== 'clear') this.sink.add('ps', this.prompt() + line);
    const cmd = this.registry.get(name);
    const ctx = this.ctx();
    try {
      if (cmd) await cmd.run(args, ctx, line);
      else {
        void ctx.print(`zsh: command not found: ${name}`, 'bad');
        if (/^(select|insert|update|delete|with)$/i.test(name)) {
          void ctx.print(`That is SQL. Try: bank sql ${line.includes('"') ? '"SELECT * FROM accounts"' : `"${line}"`}`, 'dim');
        } else void ctx.print('Try: help', 'dim');
      }
    } catch (e) {
      void ctx.print(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`, 'bad');
    }
    await this.queue.idle();
  }
}
