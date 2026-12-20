export class History {
  private items: string[] = [];
  private i = 0;
  private draft = '';
  push(line: string) {
    if (this.items.at(-1) !== line) this.items.push(line);
    if (this.items.length > 200) this.items.shift();
    this.i = this.items.length;
  }
  /** Older entry, or null when already at the oldest. `typed` is kept, so coming back down restores it. */
  prev(typed = ''): string | null {
    if (this.i === this.items.length) this.draft = typed;
    return this.i > 0 ? this.items[--this.i] : null;
  }
  /** Newer entry (what was typed, past the newest), or null when not browsing. */
  next(): string | null {
    return this.i < this.items.length ? (this.items[++this.i] ?? this.draft) : null;
  }
  all(): readonly string[] {
    return this.items;
  }
}
