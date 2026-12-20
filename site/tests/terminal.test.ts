import { describe, expect, it } from 'vitest';
import { Registry } from '../src/terminal/registry';
import { Terminal } from '../src/terminal/terminal';
import { History } from '../src/terminal/history';
import { createRegistry } from '../src/commands';

function make(registry: Registry) {
  const lines: [string, string][] = [];
  let cleared = 0;
  const t = new Terminal({
    registry,
    prompt: () => '~ % ',
    wait: async () => {},
    sink: { add: (c, x) => void lines.push([c, x]), clear: () => { cleared++; lines.length = 0; } },
  });
  return { t, lines, cleared: () => cleared };
}

describe('Terminal', () => {
  it('runs a registered command with parsed args and echoes the prompt', async () => {
    const seen: string[][] = [];
    const r = new Registry().register({ name: 'echo', run: (a, ctx) => { seen.push(a); void ctx.print(a.join('|')); } });
    const { t, lines } = make(r);
    await t.run(`echo a 'b c'`);
    expect(seen).toEqual([['a', 'b c']]);
    expect(lines).toEqual([['ps', "~ % echo a 'b c'"], ['', 'a|b c']]);
  });
  it('prints the unknown command message', async () => {
    const { t, lines } = make(createRegistry());
    await t.run('foo');
    expect(lines.slice(1)).toEqual([['bad', 'zsh: command not found: foo'], ['dim', 'Try: help']]);
  });
  it('clear empties the screen without echoing', async () => {
    const { t, lines, cleared } = make(createRegistry());
    await t.run('help');
    await t.run('clear');
    expect(cleared()).toBe(1);
    expect(lines).toEqual([]);
  });
  it('ls and cat read the sample files', async () => {
    const { t, lines } = make(createRegistry());
    await t.run('ls');
    expect(lines.map((l) => l[1])).toContain('shop-info.graphql');
    await t.run('cat shop-info.graphql');
    expect(lines.some((l) => l[1].includes('query ShopInfo'))).toBe(true);
    await t.run('cat nope');
    expect(lines.at(-1)).toEqual(['bad', 'cat: nope: No such file or directory']);
  });
  it('qpc prints out lines normally and err lines in red', async () => {
    const { t, lines } = make(createRegistry());
    await t.run('qpc estimate too-expensive.graphql');
    expect(lines[1]).toEqual(['bad', 'too-expensive.graphql (EverythingEverywhere): 1729 points']);
    expect(lines[2]).toEqual(['bad', 'Too expensive! Shopify\u2019s max is 1,000 points. This query is 729 over, so Shopify will reject it.']);
    expect(lines.filter(([c]) => c === 'bad')).toHaveLength(2);
    await t.run('clear');
    await t.run('qpc estimate products-with-variants.graphql');
    expect(lines.some(([c]) => c === 'bad')).toBe(false);
    await t.run('qpc estimate missing.graphql');
    expect(lines.at(-1)![0]).toBe('bad');
  });
  it('runs commands in order and reports errors', async () => {
    const r = new Registry().register({ name: 'boom', run: () => { throw new Error('x'); } });
    const { t, lines } = make(r);
    await t.run('boom');
    expect(lines.at(-1)).toEqual(['bad', 'Something went wrong: x']);
  });
});

describe('History', () => {
  it('walks up and down', () => {
    const h = new History();
    h.push('a'); h.push('b');
    expect(h.prev()).toBe('b');
    expect(h.prev()).toBe('a');
    expect(h.prev()).toBeNull();
    expect(h.next()).toBe('b');
    expect(h.next()).toBe('');
    expect(h.next()).toBeNull();
  });
});

describe('Database tab links in the terminal', () => {
  it('help mentions the Database tab and bank cheat', async () => {
    const { t, lines } = make(createRegistry());
    await t.run('help');
    const text = lines.map((l) => l[1]).join('\n');
    expect(text).toMatch(/db\s+open the Database tab/);
    expect(text).toContain('bank cheat');
  });
  it('database and db open the Database tab', async () => {
    let opened = 0;
    const { t, lines } = make(createRegistry(() => { opened++; }));
    await t.run('database');
    await t.run('db');
    expect(opened).toBe(2);
    expect(lines.filter((l) => l[1] === 'Opening the Database tab.')).toHaveLength(2);
  });
  it('a bare SELECT suggests bank sql', async () => {
    const { t, lines } = make(createRegistry());
    await t.run('SELECT * FROM accounts;');
    expect(lines.slice(1)).toEqual([
      ['bad', 'zsh: command not found: SELECT'],
      ['dim', 'That is SQL. Try: bank sql "SELECT * FROM accounts;"'],
    ]);
    lines.length = 0;
    await t.run('select "x" from t');
    expect(lines.at(-1)).toEqual(['dim', 'That is SQL. Try: bank sql "SELECT * FROM accounts"']);
    lines.length = 0;
    await t.run('foo');
    expect(lines.at(-1)).toEqual(['dim', 'Try: help']);
  });
});

describe('Terminal under stress', () => {
  it('cat treats built-in object names as missing files, and reads at most 20', async () => {
    const { t, lines } = make(createRegistry());
    for (const n of ['constructor', '__proto__', 'toString']) {
      await t.run(`cat ${n}`);
      expect(lines.at(-1)).toEqual(['bad', `cat: ${n}: No such file or directory`]);
    }
    lines.length = 0;
    await t.run('cat ' + 'x '.repeat(500));
    expect(lines.length).toBe(22);
  });

  it('cancel drops the running command, what it prints later, and the ones waiting', async () => {
    let finish = () => {};
    const ran: string[] = [];
    const r = new Registry()
      .register({ name: 'slow', run: async (_a, ctx) => { await new Promise<void>((d) => { finish = d; }); void ctx.print('late'); } })
      .register({ name: 'next', run: (a, ctx) => { ran.push(a[0]); void ctx.print('ran ' + a[0]); } });
    const { t, lines } = make(r);
    void t.run('slow');
    void t.run('next waiting');
    await new Promise((d) => setTimeout(d));
    t.cancel();
    await t.run('next after');
    finish();
    await new Promise((d) => setTimeout(d));
    expect(ran).toEqual(['after']);
    expect(lines.some((l) => l[1] === 'late')).toBe(false);
    expect(t.pending).toBe(0);
  });

  it('history gives back a half-typed line', () => {
    const h = new History();
    h.push('ls');
    expect(h.prev('bank pa')).toBe('ls');
    expect(h.next()).toBe('bank pa');
  });
});
