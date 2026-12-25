import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { about } from '../src/commands/about';
import { CONTACT, contact } from '../src/commands/contact';
import { createMochaCommand, MOCHA_PHOTOS } from '../src/commands/mocha';
import { createRegistry } from '../src/commands';
import { stickPhoto } from '../src/terminal/photo';
import { Terminal } from '../src/terminal/terminal';
import { Registry } from '../src/terminal/registry';

async function run(registry: Registry, ...lines: string[]) {
  const out: string[] = [];
  const t = new Terminal({
    registry,
    prompt: () => '% ',
    wait: async () => {},
    sink: { add: (_c, text) => void out.push(text), clear: () => void (out.length = 0) },
  });
  for (const l of lines) await t.run(l);
  return out.join('\n');
}

describe('about', () => {
  it('says who Benz is, the clubs, and the roles wanted', async () => {
    const text = await run(new Registry().register(about), 'about me');
    for (const s of ['Benz Pham', 'Carleton AI Society', 'ACAC', 'Software engineering', 'data engineering', 'summer 2027', 'benefit society'])
      expect(text).toContain(s);
    expect(text).not.toContain('mocha me');
  });
});

describe('mocha me', () => {
  it('has 22 photos and every file exists', () => {
    expect(new Set(MOCHA_PHOTOS).size).toBe(22);
    for (const p of MOCHA_PHOTOS) expect(existsSync(`public${p}`), p).toBe(true);
  });
  it('shows a photo and never the same one twice in a row', async () => {
    const shown: string[] = [];
    const reg = new Registry().register(createMochaCommand(async (src) => void shown.push(src)));
    await run(reg, ...Array(200).fill('mocha me'));
    expect(shown).toHaveLength(200);
    shown.forEach((s, i) => {
      expect(MOCHA_PHOTOS).toContain(s);
      if (i) expect(s).not.toBe(shown[i - 1]);
    });
  });
  it('can reach every photo, first and last included', async () => {
    for (const [r, want] of [[0, MOCHA_PHOTOS[0]], [0.9999, MOCHA_PHOTOS[21]]] as const) {
      const shown: string[] = [];
      await run(new Registry().register(createMochaCommand(async (s) => void shown.push(s), () => r)), 'mocha me');
      expect(shown).toEqual([want]);
    }
  });
  it('works with a capital M and points other input to mocha me', async () => {
    const shown: string[] = [];
    const reg = new Registry().register(createMochaCommand(async (s) => void shown.push(s)));
    await run(reg, 'Mocha Me');
    expect(shown).toHaveLength(1);
    expect(await run(reg, 'mocha')).toContain('Try: mocha me');
    expect(shown).toHaveLength(1);
  });
  it('says so when the photo cannot load', async () => {
    const reg = new Registry().register(createMochaCommand(async () => { throw new Error('offline'); }));
    expect(await run(reg, 'mocha me')).toContain('could not load');
  });
});

describe('contact', () => {
  it('prints the email, LinkedIn and GitHub, as "contact" or "contact me"', async () => {
    for (const line of ['contact', 'contact me']) {
      const text = await run(new Registry().register(contact), line);
      for (const s of ['benzjpham@gmail.com', 'linkedin.com/in/benzjpham', 'github.com/jesthanpham']) expect(text).toContain(s);
    }
  });
  it('matches the Contact window on the page', () => {
    const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    const shown = [...page.querySelectorAll('#w-contact dd a')].map((a) => a.textContent);
    expect(CONTACT.map(([, v]) => v)).toEqual(shown);
  });
});

it('help lists both commands', async () => {
  const text = await run(createRegistry(), 'help');
  expect(text).toContain('about me');
  expect(text).toContain('mocha me');
});

it('help colors only the personal commands', async () => {
  const fun: string[] = [];
  const t = new Terminal({
    registry: createRegistry(),
    prompt: () => '% ',
    wait: async () => {},
    sink: { add: (c, text) => void (c === 'fun' && fun.push(text)), clear: () => {} },
  });
  await t.run('help');
  expect(fun.map((l) => l.split(/ {2,}/)[0])).toEqual(['about me', 'contact me', 'mocha me']);
});

describe('stickPhoto', () => {
  it('adds a photo each time and keeps the earlier ones, even with no sound available', async () => {
    HTMLImageElement.prototype.decode = async () => {};
    await stickPhoto('/mocha/01.jpg', () => 0.25);
    await stickPhoto('/mocha/02.jpg', () => 0.75);
    const stuck = [...document.querySelectorAll<HTMLElement>('.mocha')];
    expect(stuck.map((e) => e.style.getPropertyValue('--x'))).toEqual(['0.25', '0.75']);
    expect(stuck.map((e) => e.querySelector('img')!.getAttribute('src'))).toEqual(['/mocha/01.jpg', '/mocha/02.jpg']);
  });
});

describe('resume', () => {
  it('is linked from the page and the file is there', () => {
    const html = readFileSync('classic.html', 'utf8');
    expect(html.match(/href="Benz_Pham_Resume\.pdf"/g)).toHaveLength(2);
    expect(readFileSync('public/Benz_Pham_Resume.pdf').subarray(0, 5).toString()).toBe('%PDF-');
  });
});
