// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  (globalThis as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const mini = new Set<HTMLElement>();
  return {
    mini,
    wins: [] as HTMLElement[],
    open: vi.fn(), front: vi.fn(), quit: vi.fn(), popup: vi.fn(),
    listeners: [] as (() => void)[],
  };
});
vi.mock('../src/mac/wm', () => ({
  wins: h.wins,
  open: h.open, front: h.front, quit: h.quit,
  idOf: (w: HTMLElement) => w.id.slice(2),
  isMinimised: (w: HTMLElement) => h.mini.has(w),
  minimisedOf: (a: string) => [...h.mini].filter((w) => w.dataset.app === a),
  onChange: (fn: () => void) => { h.listeners.push(fn); },
  windowsOf: (a: string) => h.wins.filter((w) => w.dataset.app === a && ((!w.hidden) || h.mini.has(w))),
}));
vi.mock('../src/mac/menu', () => ({ popup: h.popup }));

import { APPS } from '../src/mac/apps';
import { activate, bump, initDock, menuFor } from '../src/mac/dock';

const app = (id: string) => APPS.find((a) => a.id === id)!;
const mkWin = (id: string, appId: string, opts: { hidden?: boolean; z?: number; title?: string } = {}) => {
  const w = document.createElement('section');
  w.id = `w-${id}`;
  w.dataset.app = appId;
  w.dataset.title = opts.title ?? id;
  w.hidden = opts.hidden ?? false;
  w.style.zIndex = String(opts.z ?? 10);
  document.body.append(w);
  h.wins.push(w);
  return w;
};
const btn = (id: string) => document.querySelector<HTMLButtonElement>(`[data-dock="${id}"]`)!;
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

beforeEach(() => {
  document.body.innerHTML = '<nav class="dock"></nav>';
  h.wins.length = 0;
  h.mini.clear();
  h.listeners.length = 0;
  vi.clearAllMocks();
});

describe('dock build', () => {
  it('lists the apps in order with a separator before the Trash', () => {
    initDock();
    const kids = [...document.querySelector('.dock')!.children];
    expect(kids.map((k) => k.tagName === 'HR' ? 'hr' : (k as HTMLElement).dataset.dock)).toEqual(['finder', 'about', 'terminal', 'safari', 'resume', 'music', 'hevy', 'contact', 'hr', 'trash']);
    expect(btn('about').getAttribute('aria-label')).toBe('Notes: About me');
    expect(btn('about').dataset.name).toBe('Notes');
  });
  it('magnification is a smooth bump between 1 and 1.6', () => {
    expect(bump(0)).toBeCloseTo(1.6);
    expect(bump(60)).toBeGreaterThan(1.3);
    expect(bump(120)).toBeGreaterThan(1.05);
    expect(bump(120)).toBeLessThan(1.15);
    expect(bump(500)).toBeCloseTo(1);
    expect(bump(60)).toBeGreaterThan(bump(120));
    expect(bump(60)).toBeLessThan(1.6);
  });
});

describe('click logic', () => {
  it('restores the most recent minimised window first', () => {
    const a = mkWin('a1', 'finder', { hidden: true }), b = mkWin('a2', 'finder', { hidden: true });
    h.mini.add(a); h.mini.add(b);
    activate(app('finder'));
    expect(h.open).toHaveBeenCalledWith('a2');
  });
  it('brings open windows to the front, topmost last', () => {
    const low = mkWin('p1', 'finder', { z: 11 }), top = mkWin('p2', 'finder', { z: 14 });
    activate(app('finder'));
    expect(h.front).toHaveBeenCalledWith(low);
    expect(h.open).toHaveBeenCalledWith('p2');
    expect(top).toBeTruthy();
  });
  it('opens the main window when the app has none, with a bounce', () => {
    mkWin('about', 'about', { hidden: true });
    initDock();
    btn('about').click();
    expect(h.open).toHaveBeenCalledWith('about');
    expect(btn('about').classList.contains('bounce')).toBe(true);
  });
  it('Safari opens GitHub in a new tab until it has a window', () => {
    const spy = vi.spyOn(window, 'open').mockReturnValue(null);
    activate(app('safari'));
    expect(spy).toHaveBeenCalledWith('https://github.com/jesthanpham', '_blank', 'noopener');
    expect(h.open).not.toHaveBeenCalled();
    mkWin('safari', 'safari', { hidden: true });
    activate(app('safari'));
    expect(h.open).toHaveBeenCalledWith('safari');
  });
  it('running dots follow open and minimised windows', () => {
    const w = mkWin('terminal', 'terminal', { hidden: true });
    initDock();
    expect(btn('terminal').classList.contains('running')).toBe(false);
    w.hidden = false;
    h.listeners.forEach((f) => f());
    expect(btn('terminal').classList.contains('running')).toBe(true);
    w.hidden = true; h.mini.add(w);
    h.listeners.forEach((f) => f());
    expect(btn('terminal').classList.contains('running')).toBe(true);
  });
});

describe('keyboard', () => {
  it('is one tab stop and arrows move with a roving tabindex', () => {
    initDock();
    const stops = () => [...document.querySelectorAll<HTMLElement>('[data-dock]')].filter((b) => b.tabIndex === 0);
    expect(stops()).toEqual([btn('finder')]);
    key(btn('finder'), 'ArrowRight');
    expect(document.activeElement).toBe(btn('about'));
    expect(stops()).toEqual([btn('about')]);
    key(btn('about'), 'ArrowLeft');
    key(btn('finder'), 'ArrowLeft'); // stops at the edge
    expect(document.activeElement).toBe(btn('finder'));
    key(btn('finder'), 'End');
    expect(document.activeElement).toBe(btn('trash'));
  });
  it('Ctrl+F3 focuses the dock', () => {
    initDock();
    key(document.body, 'F3', { ctrlKey: true });
    expect(document.activeElement).toBe(btn('finder'));
  });
  it('the menu key and Shift+F10 open the context menu', () => {
    initDock();
    key(btn('terminal'), 'ContextMenu');
    key(btn('terminal'), 'F10', { shiftKey: true });
    expect(h.popup).toHaveBeenCalledTimes(2);
  });
  it('right-click opens it too, and is not left to the browser', () => {
    initDock();
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    btn('terminal').dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(h.popup).toHaveBeenCalledTimes(1);
  });
});

describe('context menu items', () => {
  const labels = (items: ReturnType<typeof menuFor>) => items.map((i) => (i === 'sep' ? '-' : i.label));
  it('not running: Open and a disabled Quit', () => {
    const items = menuFor(app('terminal'));
    expect(labels(items)).toEqual(['Open', 'Quit']);
    expect((items[1] as { disabled?: boolean }).disabled).toBe(true);
  });
  it('running: windows by title, Show All Windows, enabled Quit that calls wm quit', () => {
    mkWin('about', 'about', { title: 'About me' });
    const items = menuFor(app('about'));
    expect(labels(items)).toEqual(['About me', '-', 'Show All Windows', 'Quit']);
    (items[0] as { run: () => void }).run();
    expect(h.open).toHaveBeenCalledWith('about');
    (items[3] as { run: () => void }).run();
    expect(h.quit).toHaveBeenCalledWith('about');
  });
  it('Finder cannot be quit', () => {
    mkWin('finder', 'finder', { title: 'Projects' });
    const items = menuFor(app('finder'));
    expect((items[items.length - 1] as { disabled?: boolean }).disabled).toBe(true);
  });
  it('Trash: Open and a disabled Empty Trash', () => {
    const items = menuFor(app('trash'));
    expect(labels(items)).toEqual(['Open', 'Empty Trash']);
    expect((items[1] as { disabled?: boolean }).disabled).toBe(true);
  });
});

describe('accessible names', () => {
  it('each button says what it opens', () => {
    initDock();
    expect(btn('finder').getAttribute('aria-label')).toBe('Finder: Projects');
    expect(btn('resume').getAttribute('aria-label')).toBe('Preview: Resume');
    expect(btn('contact').getAttribute('aria-label')).toBe('Mail: Contact');
    expect(btn('terminal').getAttribute('aria-label')).toBe('Terminal');
    expect(btn('trash').getAttribute('aria-label')).toBe('Trash');
  });
});

describe('long press on touch', () => {
  const touch = (el: Element, type: string) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType: 'touch' }));
  it('does not swallow the next tap when no click follows the long press', () => {
    vi.useFakeTimers();
    try {
      mkWin('about', 'about', { hidden: true });
      initDock();
      touch(btn('terminal'), 'pointerdown');
      vi.advanceTimersByTime(600);
      expect(h.popup).toHaveBeenCalledTimes(1);
      touch(btn('terminal'), 'pointerup'); // Android: no click follows
      vi.advanceTimersByTime(500);
      btn('about').click();
      expect(h.open).toHaveBeenCalledWith('about');
    } finally { vi.useRealTimers(); }
  });
  it('still swallows the click that follows the long press', () => {
    vi.useFakeTimers();
    try {
      initDock();
      touch(btn('terminal'), 'pointerdown');
      vi.advanceTimersByTime(600);
      touch(btn('terminal'), 'pointerup');
      btn('terminal').click();
      expect(h.open).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('a new press clears a stuck flag', () => {
    vi.useFakeTimers();
    try {
      initDock();
      touch(btn('terminal'), 'pointerdown');
      vi.advanceTimersByTime(600); // flag set, no pointerup yet
      touch(btn('finder'), 'pointerdown');
      btn('finder').click();
      expect(h.open).toHaveBeenCalledWith('finder');
    } finally { vi.useRealTimers(); }
  });
});

describe('name labels and menus', () => {
  it('labels hide while a menu is open and return on the next press', () => {
    initDock();
    const dock = document.querySelector('.dock')!;
    btn('terminal').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(dock.classList.contains('dk-menu')).toBe(true);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(dock.classList.contains('dk-menu')).toBe(false);
  });
});
