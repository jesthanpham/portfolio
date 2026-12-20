// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const wm = vi.hoisted(() => ({ open: vi.fn(), reset: vi.fn() }));
vi.mock('../src/mac/wm', () => wm);

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PROJECTS } from '../src/projects/content';
import { buildIndex, closeSpotlight, initSpotlight, openSpotlight, search, toggleSpotlight, type Item } from '../src/mac/spotlight';

const mk = (title: string, keywords = ''): Item => ({ id: title, title, subtitle: '', kind: 'Windows', keywords, run: () => {} });

describe('search', () => {
  it('returns nothing for an empty query', () => {
    expect(search([mk('Resume')], '   ')).toEqual([]);
  });
  it('ranks prefix, then word prefix, then substring, then keyword', () => {
    const idx = [mk('Zed', 'cat'), mk('Concat'), mk('My Cat'), mk('Cat Photos')];
    expect(search(idx, 'cat').map((i) => i.title)).toEqual(['Cat Photos', 'My Cat', 'Concat', 'Zed']);
  });
  it('title matches outrank keyword-only matches', () => {
    const idx = [mk('Payments Ledger', 'res rest'), mk('Query Cost', 'res'), mk('Resume')];
    expect(search(idx, 'res').map((i) => i.title)[0]).toBe('Resume');
    expect(search([mk('A', 'zed'), mk('Zeds')], 'zed').map((i) => i.title)).toEqual(['Zeds', 'A']);
  });
  it('requires every term', () => {
    const idx = [mk('Payments Ledger', 'java'), mk('Payments App', 'swift')];
    expect(search(idx, 'payments java').map((i) => i.title)).toEqual(['Payments Ledger']);
    expect(search(idx, 'payments rust')).toEqual([]);
  });
  it('is case-insensitive and caps at 8', () => {
    const idx = Array.from({ length: 12 }, (_, i) => mk(`Item ${i}`));
    expect(search(idx, 'ITEM')).toHaveLength(8);
  });
});

describe('buildIndex', () => {
  it('has every project and the fixed entries', () => {
    const ids = buildIndex(PROJECTS).map((i) => i.id);
    for (const p of PROJECTS) expect(ids).toContain(p.id);
    for (const id of ['about', 'resume', 'contact', 'terminal', 'finder', 'github', 'linkedin', 'email', 'reset', 'theme']) expect(ids).toContain(id);
  });
  it('opens a project window', () => {
    buildIndex(PROJECTS).find((i) => i.id === PROJECTS[0].id)!.run();
    expect(wm.open).toHaveBeenCalledWith(PROJECTS[0].id);
  });
  it('dark mode action flips the theme and fires themechange', () => {
    const fired = vi.fn();
    document.addEventListener('themechange', fired);
    const theme = () => buildIndex(PROJECTS).find((i) => i.id === 'theme')!;
    expect(theme().title).toBe('Switch to Dark Mode');
    theme().run();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(theme().title).toBe('Switch to Light Mode');
    theme().run();
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(fired).toHaveBeenCalledTimes(2);
  });
});

describe('overlay', () => {
  const root = () => document.querySelector<HTMLElement>('.spot')!;
  const input = () => document.querySelector<HTMLInputElement>('.spot-in')!;
  const key = (k: string) => input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  const type = (v: string) => { input().value = v; input().dispatchEvent(new Event('input')); };
  const btn = () => document.getElementById('b')!;

  beforeAll(() => {
    document.body.innerHTML = '<button id="b">x</button>';
    initSpotlight();
  });
  beforeEach(() => {
    closeSpotlight();
    wm.open.mockClear(); wm.reset.mockClear();
  });

  it('starts hidden, toggles, and returns focus', () => {
    expect(root().hidden).toBe(true);
    btn().focus();
    toggleSpotlight();
    expect(root().hidden).toBe(false);
    expect(document.activeElement).toBe(input());
    toggleSpotlight();
    expect(root().hidden).toBe(true);
    expect(document.activeElement).toBe(btn());
  });

  it('Cmd+K and "/" open it, "/" is ignored inside inputs', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    expect(root().hidden).toBe(false);
    closeSpotlight();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    expect(root().hidden).toBe(false);
  });

  it('Ctrl+K opens it outside inputs, but is left alone inside a text field; Cmd+K works anywhere', () => {
    const field = document.createElement('input');
    document.body.append(field);
    const fire = (target: Element, init: KeyboardEventInit) => {
      const ev = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(ev);
      return ev;
    };
    const a = fire(field, { ctrlKey: true });
    expect(a.defaultPrevented).toBe(false);
    expect(root().hidden).toBe(true);
    fire(field, { metaKey: true });
    expect(root().hidden).toBe(false);
    closeSpotlight();
    fire(btn(), { ctrlKey: true });
    expect(root().hidden).toBe(false);
    field.remove();
  });

  it('closes when another overlay opens, and announces itself when it opens', () => {
    const heard = vi.fn();
    document.addEventListener('overlay', heard);
    openSpotlight();
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toBe('spotlight');
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'quicklook' }));
    expect(root().hidden).toBe(true);
    document.removeEventListener('overlay', heard);
  });

  it('uses the prefixed animation class and is centred by auto margins, not a margin-left', () => {
    openSpotlight();
    expect(document.querySelector('.spot-panel')!.classList.contains('in')).toBe(false);
    const css = readFileSync(resolve(__dirname, '../src/mac/spotlight.css'), 'utf8');
    const rule = css.split('\n').find((l) => l.startsWith('.spot-panel{'))!;
    expect(rule).toContain('margin:0 auto');
    expect(rule).not.toContain('margin-left');
  });

  it('Escape clears the query first, then closes', () => {
    openSpotlight();
    type('res');
    key('Escape');
    expect(input().value).toBe('');
    expect(root().hidden).toBe(false);
    key('Escape');
    expect(root().hidden).toBe(true);
  });

  it('arrows move the selection and Enter runs it', () => {
    openSpotlight();
    type('windows');
    const rows = () => [...document.querySelectorAll('.spot-row')];
    expect(rows().length).toBeGreaterThan(0);
    type('p'); // Projects, Payments Ledger, Put Windows Back ...
    const sel = () => rows().findIndex((r) => r.getAttribute('aria-selected') === 'true');
    expect(sel()).toBe(0);
    key('ArrowDown');
    expect(sel()).toBe(1);
    key('ArrowUp'); key('ArrowUp');
    expect(sel()).toBe(rows().length - 1);
    key('ArrowDown');
    type('put windows');
    key('Enter');
    expect(wm.reset).toHaveBeenCalled();
    expect(root().hidden).toBe(true);
  });

  it('"res" + Enter opens Resume, shown as the Top Hit with the rest grouped below', () => {
    openSpotlight();
    type('res');
    const heads = [...document.querySelectorAll('.spot-h')].map((h) => h.textContent);
    expect(heads[0]).toBe('Top Hit');
    expect(document.querySelectorAll('.spot-row')[0].textContent).toContain('Resume');
    expect(document.querySelectorAll('.spot-row')[0].getAttribute('aria-selected')).toBe('true');
    expect(heads.indexOf('Windows')).toBe(-1); // Resume is the top hit, so no Windows group is left
    key('Enter');
    expect(wm.open).toHaveBeenCalledWith('resume');
  });

  it('the panel is min(680px, 92vw) wide', () => {
    expect(readFileSync(resolve(__dirname, '../src/mac/spotlight.css'), 'utf8')).toContain('width:min(680px,92vw)');
  });

  it('shows No Results and runs a clicked row', () => {
    openSpotlight();
    type('zzzzqq');
    expect(document.querySelector('.spot-none')!.textContent).toBe('No Results');
    type('terminal');
    (document.querySelector('.spot-row') as HTMLElement).click();
    expect(wm.open).toHaveBeenCalledWith('terminal');
  });
});
