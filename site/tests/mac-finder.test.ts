// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  (globalThis as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  return { open: vi.fn(), popup: vi.fn() };
});
vi.mock('../src/mac/wm', () => ({ open: h.open, reset: vi.fn() }));
vi.mock('../src/mac/menu', () => ({ popup: h.popup }));
vi.mock('../src/mac/theme', () => ({ getTheme: () => 'light', toggleTheme: vi.fn() }));

import { PROJECTS } from '../src/projects/content';
import { initFinder, selected } from '../src/mac/finder';

const item = (id: string) => document.querySelector<HTMLElement>(`#grid [data-id="${id}"]`)!;
const click = (el: Element, detail = 1, pointerType = 'mouse') => {
  el.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType }));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
};
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => {
  document.body.innerHTML = `<section class="w front" id="w-finder"><div class="tb"></div><div class="c finder"><nav class="side"></nav>
<div class="fmain"><div class="fbody"><div class="lhead"></div><div class="grid" id="grid">${PROJECTS.map((p) => `<button type="button" class="fi" role="option" data-kind="project" data-id="${p.id}"><span class="nm">${p.name}</span></button>`).join('')}</div></div><div class="fstat" id="fstat"></div></div></div></section>`;
  vi.clearAllMocks();
  sessionStorage.clear();
  initFinder();
});

describe('finder', () => {
  const first = PROJECTS[0].id, second = PROJECTS[1].id;
  it('shows the item count', () => {
    expect(document.getElementById('fstat')!.textContent).toBe(`${PROJECTS.length} items`);
  });
  it('switches between icon and list view', () => {
    const main = document.querySelector<HTMLElement>('.finder')!;
    const [icons, list] = [...document.querySelectorAll<HTMLButtonElement>('.fview button')];
    expect(main.dataset.view).toBe('icon');
    list.click();
    expect(main.dataset.view).toBe('list');
    expect(list.getAttribute('aria-pressed')).toBe('true');
    expect(icons.getAttribute('aria-pressed')).toBe('false');
    icons.click();
    expect(main.dataset.view).toBe('icon');
  });
  it('has disabled back and forward', () => {
    const nav = [...document.querySelectorAll<HTMLButtonElement>('.fnav button')];
    expect(nav.length).toBe(2);
    expect(nav.every((b) => b.disabled)).toBe(true);
  });
  it('one click opens the project, and a double click does not open it twice', () => {
    click(item(first));
    expect(item(first).classList.contains('sel')).toBe(true);
    expect(selected()).toEqual({ kind: 'project', id: first });
    click(item(first), 2);
    expect(h.open).toHaveBeenCalledTimes(1);
    expect(h.open).toHaveBeenCalledWith(first);
  });
  it('touch taps open', () => {
    click(item(second), 1, 'touch');
    expect(h.open).toHaveBeenCalledWith(second);
  });
  it('Enter opens, arrows move', () => {
    click(item(first));
    key(item(first), 'ArrowRight');
    expect(selected()?.id).toBe(second);
    key(item(second), 'Enter');
    expect(h.open).toHaveBeenCalledWith(second);
  });
  it('Space sends the quicklook event', () => {
    const got: unknown[] = [];
    document.addEventListener('quicklook', (e) => got.push((e as CustomEvent).detail), { once: true });
    click(item(first));
    key(item(first), ' ');
    expect(got).toEqual([{ kind: 'project', id: first }]);
  });
  it('clicking empty space deselects', () => {
    click(item(first));
    document.getElementById('grid')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(selected()).toBeNull();
  });
  it('right-click: Open, Quick Look, Copy Link to the project on this site', () => {
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    item(first).dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    const items = h.popup.mock.calls[0][0];
    expect(items.map((i: any) => (i === 'sep' ? '-' : i.label))).toEqual(['Open', 'Quick Look', '-', 'Copy Link']);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    items[3].run();
    expect(writeText).toHaveBeenCalledWith(new URL(`/#${PROJECTS[0].slug}`, location.origin).href);
  });
});

describe('trash window markup', () => {
  it('is an empty Finder-style window with a status bar', () => {
    const html = require('node:fs').readFileSync('index.html', 'utf8') as string;
    const trash = html.slice(html.indexOf('id="w-trash"'));
    expect(trash).toContain('The Trash is empty.');
    expect(trash).toContain('class="fstat">0 items');
  });
});
