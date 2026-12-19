export interface Sink {
  add(cls: string, text: string): void;
  clear(): void;
}

export interface Ctx {
  /** Queue one line. Resolves once it is on screen. */
  print(text: string, cls?: string, delayMs?: number): Promise<void>;
  /** Queue a silent pause. */
  pause(ms: number): Promise<void>;
  clear(): void;
}

export interface Command {
  name: string;
  run(args: string[], ctx: Ctx): void | Promise<void>;
}
