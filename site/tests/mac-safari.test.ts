import { beforeEach, describe, expect, it, vi } from 'vitest';

const open = vi.hoisted(() => vi.fn());
vi.mock('../src/mac/wm', () => ({ open }));
vi.mock('../src/mac/dom', () => ({
  calm: true,
  phone: { matches: false },
  $: (s: string) => document.querySelector(s),
  el: (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; },
}));

import { PROJECTS } from '../src/projects/content';
import { FAVICONS, NEW_TAB_ONLY, browse, home, initSafari, mountSafariToolbar } from '../src/mac/safari';

const sites = PROJECTS.flatMap((p) => p.links.filter((l) => l.label === 'Open site'));
const frame = () => document.querySelector<HTMLIFrameElement>('#w-safari iframe')!;
const noFrame = () => !frame() || frame().hidden;
const start = () => document.querySelector<HTMLElement>('.sf-start')!;
const btn = (label: string) => document.querySelector<HTMLButtonElement>(`#w-safari button[aria-label="${label}"]`)!;
let winOpen: ReturnType<typeof vi.fn>;

beforeEach(() => {
  document.body.innerHTML = '<div id="desk"></div>';
  open.mockClear();
  winOpen = vi.fn();
  vi.stubGlobal('open', winOpen);
  window.open = winOpen as never;
  initSafari();
});

describe('safari', () => {
  it('creates the window with a start page and tiles', () => {
    const w = document.getElementById('w-safari')!;
    expect(w.dataset.app).toBe('safari');
    expect(w.hidden).toBe(true);
    expect(frame()).toBeNull(); // created on the first visit
    expect(start().hidden).toBe(false);
    const text = start().textContent!;
    for (const s of sites) expect(text).toContain(new URL(s.href).host);
    expect(text).toContain('GitHub');
    expect(text).toContain('LinkedIn');
  });

  it('makes the iframe only on the first browse', () => {
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    browse(sites[0].href);
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
    expect(frame().getAttribute('sandbox')).toContain('allow-scripts');
    expect(frame().getAttribute('referrerpolicy')).toBe('no-referrer');
    browse(sites[0].href);
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('moves the toolbar into the title bar row', () => {
    const w = document.getElementById('w-safari')!;
    const tb = document.createElement('div'); tb.className = 'tb';
    w.prepend(tb);
    mountSafariToolbar();
    expect(tb.querySelector('.sf-tool')).not.toBeNull();
    expect(tb.querySelectorAll('button')).toHaveLength(4);
  });

  it('project tiles use a favicon only for sites known to have one, and fall back to a letter', () => {
    const tiles = [...document.querySelectorAll<HTMLElement>('.sf-tile')];
    const withIcon = tiles.filter((t) => t.querySelector('img'));
    expect(withIcon).toHaveLength(sites.filter((s) => FAVICONS[new URL(s.href).host]).length);
    const tile = withIcon[0];
    const img = tile.querySelector('img')!;
    const host = new URL(img.src).host;
    expect(img.getAttribute('src')).toBe(`https://${host}${FAVICONS[host]}`);
    img.dispatchEvent(new Event('error'));
    expect(tile.querySelector('img')).toBeNull();
    expect(tile.querySelector('.sf-ico')!.textContent).toMatch(/^[A-Z]$/);
  });

  it('browse loads the site, sets title and fronts the window', () => {
    browse(sites[0].href, 'My Site');
    expect(open).toHaveBeenCalledWith('safari');
    expect(frame().getAttribute('src')).toBe(sites[0].href);
    expect(frame().title).toBe('My Site');
    expect(frame().hidden).toBe(false);
    expect(start().hidden).toBe(true);
    expect(document.querySelector('.sf-addr')!.textContent).toContain(new URL(sites[0].href).host);
  });

  it('back and forward enable and disable at the ends', () => {
    expect(btn('Back').disabled).toBe(true);
    expect(btn('Forward').disabled).toBe(true);
    browse(sites[0].href);
    expect(btn('Back').disabled).toBe(false);
    expect(btn('Forward').disabled).toBe(true);
    if (sites[1]) {
      browse(sites[1].href);
      btn('Back').click();
      expect(frame().getAttribute('src')).toBe(sites[0].href);
      expect(btn('Forward').disabled).toBe(false);
      btn('Forward').click();
      expect(frame().getAttribute('src')).toBe(sites[1].href);
      expect(btn('Forward').disabled).toBe(true);
    }
    btn('Back').click();
    btn('Back').click();
    expect(btn('Back').disabled).toBe(true);
    expect(start().hidden).toBe(false);
  });

  it('new-tab-only sites call window.open', () => {
    expect(NEW_TAB_ONLY.has('https://github.com')).toBe(true);
    browse('https://github.com/jesthanpham');
    expect(winOpen).toHaveBeenCalledWith('https://github.com/jesthanpham', '_blank', 'noopener');
    expect(noFrame()).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('ignores unknown urls', () => {
    browse('https://example.com');
    expect(noFrame()).toBe(true);
    expect(winOpen).not.toHaveBeenCalled();
  });

  it('home returns to the start page', () => {
    browse(sites[0].href);
    home();
    expect(start().hidden).toBe(false);
    expect(noFrame()).toBe(true);
    expect(btn('Back').disabled).toBe(false);
  });

  it('shows the slow message after 8 seconds', () => {
    vi.useFakeTimers();
    browse(sites[0].href);
    expect(document.querySelector<HTMLElement>('.sf-slow')!.hidden).toBe(true);
    vi.advanceTimersByTime(8100);
    expect(document.querySelector<HTMLElement>('.sf-slow')!.hidden).toBe(false);
    vi.useRealTimers();
  });

  it('a tile click loads the site', () => {
    document.querySelector<HTMLButtonElement>('.sf-tile')!.click();
    expect(frame().getAttribute('src')).toBe(sites[0].href);
  });

  it('has a browser-sized minimum and lets popups out of the sandbox', () => {
    browse(sites[0].href);
    const w = document.getElementById('w-safari')!;
    expect(Number(w.dataset.minW)).toBeGreaterThanOrEqual(400);
    expect(Number(w.dataset.minH)).toBeGreaterThanOrEqual(280);
    expect(frame().getAttribute('sandbox')!.split(' ')).toContain('allow-popups-to-escape-sandbox');
  });
});
