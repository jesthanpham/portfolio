import type { Command } from './types';

export class Registry {
  private map = new Map<string, Command>();
  register(cmd: Command): this {
    this.map.set(cmd.name, cmd);
    return this;
  }
  get(name: string): Command | undefined {
    return this.map.get(name.toLowerCase());
  }
  names(): string[] {
    return [...this.map.keys()];
  }
}
