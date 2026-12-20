// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  // the real wm (for its KEYS table) pulls in dom.ts, which needs matchMedia
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  const state = { front: 'finder' as string | undefined, wins: [] as HTMLElement[], top: undefined as HTMLElement | undefined };
  const listeners: Array<() => void> = [];
  return {
    state,
    listeners,
    wm: {
      open: vi.fn(), reset: vi.fn(), closeFront: vi.fn(), minimiseFront: vi.fn(), zoomFront: vi.fn(), cycle: vi.fn(), quit: vi.fn(), minimise: vi.fn(),
      frontApp: () => state.front,
      openWindows: () => state.wins,
      topmost: () => state.top,
      onChange: (fn: () => void) => { listeners.push(fn); },
    },
    spot: vi.fn(),
    notify: vi.fn(),
  };
});
// Shortcut labels come from the real KEYS table, so a changed binding can't leave this test lying.
vi.mock('../src/mac/wm', async (orig) => ({ ...h.wm, KEYS: (await orig<typeof import('../src/mac/wm')>()).KEYS }));
vi.mock('../src/mac/spotlight', () => ({ toggleSpotlight: h.spot, openSpotlight: vi.fn(), closeSpotlight: vi.fn() }));
vi.mock('../src/mac/notify', () => ({ notify: h.notify }));

import { initMenubar } from '../src/mac/menubar';
import { KEYS } from '../src/mac/wm';

const titles = ['apple', 'app', 'file', 'edit', 'view', 'go', 'window', 'help'];
const HTML = `<header class="mb"><div class="mb-l" role="menubar">${titles.map((t) => `<button type="button" class="mb-t" data-menu="${t}" aria-expanded="false">${t === 'app' ? 'Finder' : t}</button>`).join('')}</div>
<div class="mb-r"><button id="mb-spot"></button><button id="mb-cc"></button><time id="clock"></time></div></header><main id="desk"></main>`;

const btn = (t: string) => document.querySelector<HTMLButtonElement>(`[data-menu=${t}]`)!;
const menu = () => document.querySelector<HTMLElement>('.mm.mm-bar');
const labels = () => [...(menu()?.querySelectorAll('.mi > .lb') ?? [])].map((e) => e.textContent);
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
const win = (id: string, title: string, app = id) => {
  const w = document.createElement('section');
  w.id = `w-${id}`;
  w.dataset.app = app;
  w.dataset.title = title;
  return w;
};

beforeEach(() => {
  document.body.innerHTML = HTML;
  document.querySelectorAll('.mm,.cc,.cc-dim').forEach((e) => e.remove());
  Object.values(h.wm).forEach((f) => typeof f === 'function' && 'mockClear' in f && (f as ReturnType<typeof vi.fn>).mockClear());
  h.spot.mockClear();
  h.state.front = 'finder';
  h.state.wins = [];
  h.state.top = undefined;
  h.listeners.length = 0;
  initMenubar();
});

describe('opening', () => {
  it('click opens a menu and marks the title; click again closes', () => {
    btn('file').click();
    expect(menu()).not.toBeNull();
    expect(btn('file').getAttribute('aria-expanded')).toBe('true');
    btn('file').click();
    expect(menu()).toBeNull();
    expect(btn('file').getAttribute('aria-expanded')).toBe('false');
  });
  it('hovering another title switches while one is open, not before', () => {
    btn('edit').dispatchEvent(new Event('pointerenter'));
    expect(menu()).toBeNull();
    btn('file').click();
    btn('edit').dispatchEvent(new Event('pointerenter'));
    expect(labels()).toContain('Select All');
    expect(btn('file').getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelectorAll('.mm.mm-bar')).toHaveLength(1);
  });
  it('outside pointerdown closes; pointerdown on a title does not', () => {
    btn('file').click();
    btn('file').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu()).not.toBeNull();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu()).toBeNull();
  });
  it('Escape closes and returns focus to the title', () => {
    btn('view').click();
    key(menu()!, 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(btn('view'));
  });
  it('choosing an item closes the menu and runs it', () => {
    btn('apple').click();
    [...menu()!.querySelectorAll<HTMLElement>('.mi')].find((r) => r.textContent!.includes('About This Mac'))!.click();
    expect(menu()).toBeNull();
    expect(h.wm.open).toHaveBeenCalledWith('about');
  });
});

describe('keyboard', () => {
  it('ArrowDown on a title opens it and focuses the first item', () => {
    btn('file').focus();
    key(btn('file'), 'ArrowDown');
    expect(document.activeElement).toBe(menu()!.querySelector('.mi'));
  });
  it('Enter and Space open too', () => {
    btn('edit').focus();
    key(btn('edit'), 'Enter');
    expect(menu()).not.toBeNull();
    key(menu()!.querySelector('.mi')!, 'Escape');
    key(btn('edit'), ' ');
    expect(menu()).not.toBeNull();
  });
  it('ArrowRight/Left move along the bar while open, wrapping', () => {
    btn('file').click();
    key(menu()!.querySelector('.mi')!, 'ArrowRight');
    expect(btn('edit').getAttribute('aria-expanded')).toBe('true');
    key(menu()!.querySelector('.mi')!, 'ArrowLeft');
    key(menu()!.querySelector('.mi')!, 'ArrowLeft');
    expect(btn('app').getAttribute('aria-expanded')).toBe('true');
  });
  it('arrows move focus along a closed bar; tab stop is roving', () => {
    expect(btn('apple').tabIndex).toBe(0);
    expect(btn('file').tabIndex).toBe(-1);
    btn('apple').focus();
    key(btn('apple'), 'ArrowRight');
    expect(document.activeElement).toBe(btn('app'));
    expect(btn('app').tabIndex).toBe(0);
    expect(btn('apple').tabIndex).toBe(-1);
    key(btn('app'), 'ArrowLeft');
    key(btn('apple'), 'ArrowLeft');
    expect(document.activeElement).toBe(btn('help'));
  });
  it('Ctrl+F2 focuses the Apple menu', () => {
    btn('go').click();
    key(document.body, 'F2', { ctrlKey: true });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(btn('apple'));
  });
});

describe('app name', () => {
  it('shows the front app and follows wm changes', () => {
    expect(btn('app').textContent).toBe('Finder');
    h.state.front = 'terminal';
    h.listeners.forEach((f) => f());
    expect(btn('app').textContent).toBe('Terminal');
    h.state.front = undefined;
    h.listeners.forEach((f) => f());
    expect(btn('app').textContent).toBe('Finder');
  });
  it('the app menu quits the app, but not Finder', () => {
    h.state.front = 'terminal';
    h.state.wins = [win('terminal', 'Terminal')];
    btn('app').click();
    expect(labels()).toEqual(['About Terminal', 'Hide Terminal', 'Quit Terminal']);
    [...menu()!.querySelectorAll<HTMLElement>('.mi')][2].click();
    expect(h.wm.quit).toHaveBeenCalledWith('terminal');
    h.state.front = 'finder';
    btn('app').click();
    const quit = [...menu()!.querySelectorAll<HTMLElement>('.mi')][2];
    expect(quit.getAttribute('aria-disabled')).toBe('true');
    quit.click();
    expect(h.wm.quit).toHaveBeenCalledTimes(1);
  });
});

describe('window menu', () => {
  it('lists open windows alphabetically with a checkmark on the key one', () => {
    const b = win('finder', 'Projects'), a = win('about', 'About me'), c = win('contact', 'Contact me');
    a.classList.add('front');
    h.state.wins = [b, a, c];
    h.state.top = a;
    btn('window').click();
    const rows = [...menu()!.querySelectorAll<HTMLElement>('.mi')];
    const list = rows.filter((r) => r.getAttribute('role') === 'menuitemradio');
    expect(list.map((r) => r.querySelector('.lb')!.textContent)).toEqual(['About me', 'Contact me', 'Projects']);
    expect(list.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    list[2].click();
    expect(h.wm.open).toHaveBeenCalledWith('finder');
  });
  it('disables window commands with nothing open, and shows the key labels', () => {
    btn('window').click();
    const rows = [...menu()!.querySelectorAll<HTMLElement>('.mi')];
    expect(rows[0].getAttribute('aria-disabled')).toBe('true');
    expect(rows[0].querySelector('.sc')?.textContent).toBe(KEYS.minimise.label);
    btn('file').click();
    const close = [...menu()!.querySelectorAll<HTMLElement>('.mi')].find((r) => r.textContent!.includes('Close Window'))!;
    expect(close.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('other menus', () => {
  it('Go lists the pages and every project', () => {
    btn('go').click();
    expect(labels()).toEqual(expect.arrayContaining(['About Me', 'Projects', 'Resume', 'Contact', 'Terminal', 'Payments Ledger', 'GitHub', 'LinkedIn']));
  });
  it('Appearance checks the current theme', () => {
    btn('view').click();
    const row = [...menu()!.querySelectorAll<HTMLElement>(':scope > .mi')].find((r) => r.textContent!.includes('Appearance'))!;
    const sub = [...row.querySelectorAll<HTMLElement>('.mm.sub .mi')];
    expect(sub.map((r) => r.querySelector('.lb')!.textContent)).toEqual(['Light', 'Dark']);
    expect(sub.filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
    expect(sub.map((r) => r.getAttribute('role'))).toEqual(['menuitemradio', 'menuitemradio']);
  });
  it('Appearance submenu opens on click and on ArrowRight', () => {
    btn('view').click();
    const row = [...menu()!.querySelectorAll<HTMLElement>(':scope > .mi')].find((r) => r.textContent!.includes('Appearance'))!;
    const sub = row.querySelector<HTMLElement>('.mm.sub')!;
    expect(sub.hidden).toBe(true);
    row.click();
    expect(sub.hidden).toBe(false);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    row.click(); // a second tap keeps it open
    expect(sub.hidden).toBe(false);
    sub.hidden = true; row.classList.remove('open');
    row.focus();
    key(row, 'ArrowRight');
    expect(sub.hidden).toBe(false);
    expect(document.activeElement).toBe(sub.querySelector('.mi'));
  });
  it('Help > Keyboard Shortcuts lists the real key labels', () => {
    btn('help').click();
    [...menu()!.querySelectorAll<HTMLElement>('.mi')].find((r) => r.textContent!.includes('Keyboard Shortcuts'))!.click();
    const body = h.notify.mock.calls[0][0].body as string;
    for (const k of Object.values(KEYS)) expect(body).toContain(k.label);
  });
  it('dropdowns use the mm-bar class, never the old page .bar', () => {
    btn('file').click();
    expect(menu()!.classList.contains('bar')).toBe(false);
  });
  it('closes when another overlay opens, and announces itself', () => {
    const heard = vi.fn();
    document.addEventListener('overlay', heard);
    btn('file').click();
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toBe('menubar');
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'spotlight' }));
    expect(menu()).toBeNull();
    document.removeEventListener('overlay', heard);
  });
  it('Edit leaves unavailable commands disabled', () => {
    btn('edit').click();
    const off = [...menu()!.querySelectorAll('.mi[aria-disabled=true] .lb')].map((e) => e.textContent);
    expect(off).toEqual(expect.arrayContaining(['Undo', 'Redo', 'Cut', 'Paste']));
  });
  it('Apple menu: settings and lock are disabled, Put Windows Back resets', () => {
    btn('apple').click();
    const rows = [...menu()!.querySelectorAll<HTMLElement>('.mi')];
    expect(rows.filter((r) => r.getAttribute('aria-disabled') === 'true').map((r) => r.querySelector('.lb')!.textContent)).toEqual(['System Settings…', 'Lock Screen']);
    rows.find((r) => r.textContent!.includes('Put Windows Back'))!.click();
    expect(h.wm.reset).toHaveBeenCalled();
  });
  it('Help shows the shortcuts through notify', () => {
    btn('help').click();
    [...menu()!.querySelectorAll<HTMLElement>('.mi')][0].click();
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Keyboard Shortcuts' }));
  });
});

describe('page wiring', () => {
  it('[data-open] anywhere opens that window', () => {
    const b = document.createElement('button');
    b.dataset.open = 'resume';
    document.body.append(b);
    b.click();
    expect(h.wm.open).toHaveBeenCalledWith('resume');
  });
  it('the Spotlight button toggles Spotlight', () => {
    document.querySelector<HTMLElement>('#mb-spot')!.click();
    expect(h.spot).toHaveBeenCalled();
  });
  it('Control Center opens a dialog, toggles dark mode, closes on Escape with focus back', () => {
    const cc = document.querySelector<HTMLElement>('#mb-cc')!;
    const panel = () => document.querySelector<HTMLElement>('.cc')!;
    expect(panel().hidden).toBe(true);
    cc.click();
    expect(panel().hidden).toBe(false);
    expect(panel().getAttribute('role')).toBe('dialog');
    const dark = panel().querySelector<HTMLElement>('.cc-tile')!;
    const before = dark.getAttribute('aria-pressed');
    dark.click();
    expect(dark.getAttribute('aria-pressed')).not.toBe(before);
    dark.click();
    key(dark, 'Escape');
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(cc);
  });
  it('draws the clock', () => {
    expect(document.querySelector('#clock')!.textContent).toMatch(/\d{1,2}:\d{2}\s?(AM|PM)/);
  });
});
