export class History {
  private items: string[] = [];
  private i = 0;
  push(line: string) {
    this.items.push(line);
    this.i = this.items.length;
  }
  /** Older entry, or null when already at the oldest. */
  prev(): string | null {
    return this.i > 0 ? this.items[--this.i] : null;
  }
  /** Newer entry ('' past the newest), or null when not browsing. */
  next(): string | null {
    return this.i < this.items.length ? (this.items[++this.i] ?? '') : null;
  }
  all(): readonly string[] {
    return this.items;
  }
}
