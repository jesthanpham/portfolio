// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  (globalThis as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  return { open: vi.fn(), reset: vi.fn(), popup: vi.fn(), toggleTheme: vi.fn() };
});
vi.mock('../src/mac/wm', () => ({ open: h.open, reset: h.reset }));
vi.mock('../src/mac/menu', () => ({ popup: h.popup }));
vi.mock('../src/mac/theme', () => ({ getTheme: () => 'light', toggleTheme: h.toggleTheme }));

import { clickAction, initDesktop, navigate, selected } from '../src/mac/desktop';

const HTML = `<main id="desk"><div class="icons">
<button type="button" data-kind="resume" data-id="resume"><span>Resume</span></button>
<button type="button" data-kind="folder" data-id="finder"><span>Projects</span></button></div>
<section class="w"><p id="inw">x</p></section></main>`;
const icon = (id: string) => document.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
const click = (el: Element, detail = 1, pointerType = 'mouse') => {
  el.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType }));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
};
const key = (el: Element, k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e;
};

beforeEach(() => {
  document.body.innerHTML = HTML;
  vi.clearAllMocks();
  sessionStorage.clear();
  initDesktop();
});

describe('clickAction', () => {
  it('select on a single mouse click, open on double, touch or keyboard click', () => {
    expect(clickAction('mouse', 1)).toBe('select');
    expect(clickAction('mouse', 2)).toBe('open');
    expect(clickAction('pen', 1)).toBe('select');
    expect(clickAction('touch', 1)).toBe('open');
    expect(clickAction('mouse', 0)).toBe('open');
  });
});

describe('navigate', () => {
  const r = (left: number, top: number) => ({ left, top, width: 50, height: 50 });
  const flat = { left: 0, top: 0, width: 0, height: 0 };
  it('falls back to previous/next with no layout', () => {
    expect(navigate([flat, flat, flat], 0, 'ArrowDown')).toBe(1);
    expect(navigate([flat, flat, flat], 0, 'ArrowUp')).toBe(0);
    expect(navigate([flat, flat, flat], 2, 'ArrowRight')).toBe(2);
  });
  it('moves through a 2 by 2 grid', () => {
    const g = [r(0, 0), r(100, 0), r(0, 100), r(100, 100)];
    expect(navigate(g, 0, 'ArrowRight')).toBe(1);
    expect(navigate(g, 1, 'ArrowDown')).toBe(3);
    expect(navigate(g, 3, 'ArrowLeft')).toBe(2);
    expect(navigate(g, 2, 'ArrowUp')).toBe(0);
    expect(navigate(g, 1, 'ArrowRight')).toBe(1);
    expect(navigate(g, 1, 'ArrowUp')).toBe(1);
  });
});

describe('desktop icons', () => {
  it('single click selects and does not open', () => {
    click(icon('resume'));
    expect(icon('resume').classList.contains('sel')).toBe(true);
    expect(icon('resume').getAttribute('aria-selected')).toBe('true');
    expect(h.open).not.toHaveBeenCalled();
    expect(selected()).toEqual({ kind: 'resume', id: 'resume' });
  });
  it('double click opens', () => {
    click(icon('finder'), 1);
    click(icon('finder'), 2);
    expect(h.open).toHaveBeenCalledWith('finder');
  });
  it('a touch tap opens at once', () => {
    click(icon('resume'), 1, 'touch');
    expect(h.open).toHaveBeenCalledWith('resume');
  });
  it('Enter opens the focused icon', () => {
    const e = key(icon('resume'), 'Enter');
    expect(h.open).toHaveBeenCalledWith('resume');
    expect(e.defaultPrevented).toBe(true);
  });
  it('arrows move the selection', () => {
    click(icon('resume'));
    key(icon('resume'), 'ArrowDown');
    expect(selected()).toEqual({ kind: 'folder', id: 'finder' });
    expect(document.activeElement).toBe(icon('finder'));
    key(icon('finder'), 'ArrowUp');
    expect(selected()?.id).toBe('resume');
  });
  it('is a single tab stop', () => {
    expect(icon('resume').tabIndex).toBe(0);
    expect(icon('finder').tabIndex).toBe(-1);
  });
  it('clicking empty desktop or a window deselects', () => {
    click(icon('resume'));
    document.getElementById('desk')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(selected()).toBeNull();
    click(icon('resume'));
    document.getElementById('inw')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(selected()).toBeNull();
  });
  it('Space dispatches quicklook with the selection', () => {
    const got: unknown[] = [];
    document.addEventListener('quicklook', (e) => got.push((e as CustomEvent).detail), { once: true });
    click(icon('finder'));
    const e = key(icon('finder'), ' ');
    expect(got).toEqual([{ kind: 'folder', id: 'finder' }]);
    expect(e.defaultPrevented).toBe(true);
  });
  it('Space elsewhere is left alone', () => {
    const e = key(document.getElementById('inw')!, ' ');
    expect(e.defaultPrevented).toBe(false);
  });
  it('shows "Double-click to open" once after a lone click', () => {
    vi.useFakeTimers();
    click(icon('resume'));
    vi.advanceTimersByTime(950);
    expect(icon('resume').querySelector('.hint')?.textContent).toBe('Double-click to open');
    icon('resume').dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
    expect(document.querySelectorAll('.hint').length).toBe(0); // gone as soon as the pointer leaves
    vi.advanceTimersByTime(3000);
    expect(document.querySelectorAll('.hint').length).toBe(0); // it does not linger
    click(icon('finder'));
    vi.advanceTimersByTime(950);
    expect(document.querySelectorAll('.hint').length).toBe(0); // only once per session
    vi.useRealTimers();
  });
});

describe('desktop menus', () => {
  const ctx = (el: Element) => {
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 6 });
    el.dispatchEvent(e);
    return e;
  };
  it('an icon menu: Open, Copy Link for the resume, disabled Get Info', () => {
    const e = ctx(icon('resume'));
    expect(e.defaultPrevented).toBe(true);
    const items = h.popup.mock.calls[0][0];
    expect(items.map((i: any) => (i === 'sep' ? '-' : i.label))).toEqual(['Open', '-', 'Copy Link', '-', 'Get Info']);
    expect(items[items.length - 1].disabled).toBe(true);
    items[0].run();
    expect(h.open).toHaveBeenCalledWith('resume');
  });
  it('the Projects folder has no Copy Link', () => {
    ctx(icon('finder'));
    const items = h.popup.mock.calls[0][0];
    expect(items.map((i: any) => (i === 'sep' ? '-' : i.label))).toEqual(['Open', '-', 'Get Info']);
  });
  it('empty desktop menu', () => {
    const e = ctx(document.getElementById('desk')!);
    expect(e.defaultPrevented).toBe(true);
    const items = h.popup.mock.calls[0][0];
    expect(items.map((i: any) => (i === 'sep' ? '-' : i.label))).toEqual(['New Folder', '-', 'Put Windows Back', 'Use Dark Appearance', '-', 'View Source on GitHub']);
    items[2].run(); items[3].run();
    expect(h.reset).toHaveBeenCalled();
    expect(h.toggleTheme).toHaveBeenCalled();
  });
  it('leaves the browser menu alone inside windows', () => {
    const e = ctx(document.getElementById('inw')!);
    expect(e.defaultPrevented).toBe(false);
    expect(h.popup).not.toHaveBeenCalled();
  });
});
