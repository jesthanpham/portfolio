import type { Ctx, Sink } from './types';

export const DEFAULT_LINE_DELAY = 55;

/** Prints lines one at a time, each after its own delay. */
export class OutputQueue implements Ctx {
  private tail: Promise<void> = Promise.resolve();
  private round = 0;
  constructor(private sink: Sink, private wait: (ms: number) => Promise<void>) {}

  private enqueue(job: () => Promise<void> | void): Promise<void> {
    const round = this.round;
    const p = this.tail.then(() => (round === this.round ? job() : undefined));
    this.tail = p.catch(() => {});
    return p;
  }
  print(text: string, cls = '', delayMs = DEFAULT_LINE_DELAY): Promise<void> {
    const round = this.round;
    return this.enqueue(async () => {
      await this.wait(delayMs);
      if (round === this.round) this.sink.add(cls, text);
    });
  }
  pause(ms: number): Promise<void> {
    return this.enqueue(() => this.wait(ms));
  }
  clear(): void {
    void this.enqueue(() => this.sink.clear());
  }
  /** Drops everything that has not been printed yet. */
  cancel(): void {
    this.round++;
    this.tail = Promise.resolve();
  }
  idle(): Promise<void> {
    return this.tail;
  }
}
