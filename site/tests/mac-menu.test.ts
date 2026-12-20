// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildMenu, closePopups, focusFirst, popup, type Item } from '../src/mac/menu';

const key = (el: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(e);
  return e;
};
const rowsOf = (m: HTMLElement) => [...m.querySelectorAll<HTMLElement>(':scope > .mi')];
const label = (el: Element | null) => el?.querySelector('.lb')?.textContent;

let run: ReturnType<typeof vi.fn>;
beforeEach(() => { document.body.innerHTML = ''; run = vi.fn(); });
afterEach(() => closePopups());

const basic = (): Item[] => [
  { label: 'Alpha', run },
  'sep',
  { label: 'Beta', disabled: true, run },
  { label: 'Gamma', shortcut: '⌘G', run },
  { label: 'Apple Pie', run },
];

describe('buildMenu structure', () => {
  it('uses menu semantics, separators and shortcuts', () => {
    const m = buildMenu(basic());
    expect(m.getAttribute('role')).toBe('menu');
    expect(m.querySelector('[role=separator]')).not.toBeNull();
    expect(m.querySelectorAll('[role=menuitem]')).toHaveLength(4);
    expect(m.querySelector('.sc')?.textContent).toBe('⌘G');
  });
  it('marks disabled rows', () => {
    const m = buildMenu(basic());
    expect(rowsOf(m)[1].getAttribute('aria-disabled')).toBe('true');
  });
  it('only reserves the checkmark column when something is checkable', () => {
    expect(buildMenu(basic()).classList.contains('ck')).toBe(false);
    const m = buildMenu([{ label: 'Light', checked: false }, { label: 'Dark', checked: true }]);
    expect(m.classList.contains('ck')).toBe(true);
    const r = rowsOf(m);
    expect(r[0].getAttribute('role')).toBe('menuitemcheckbox');
    expect(r[0].getAttribute('aria-checked')).toBe('false');
    expect(r[1].getAttribute('aria-checked')).toBe('true');
    expect(r[1].querySelector('.mk svg')).not.toBeNull();
    expect(r[0].querySelector('.mk svg')).toBeNull();
  });
  it('radio items get menuitemradio, plain checked items stay checkboxes', () => {
    const m = buildMenu([{ label: 'Light', checked: false, radio: true }, { label: 'Dark', checked: true, radio: true }, { label: 'Tick', checked: true }]);
    const r = rowsOf(m);
    expect(r.map((x) => x.getAttribute('role'))).toEqual(['menuitemradio', 'menuitemradio', 'menuitemcheckbox']);
    expect(r[1].getAttribute('aria-checked')).toBe('true');
  });
  it('flags submenu parents', () => {
    const m = buildMenu([{ label: 'More', submenu: [{ label: 'One' }] }]);
    const r = rowsOf(m)[0];
    expect(r.getAttribute('aria-haspopup')).toBe('menu');
    expect(r.querySelector('.mm.sub')?.hasAttribute('hidden')).toBe(true);
  });
});

describe('activation', () => {
  it('closes the menu, then runs the action', () => {
    const order: string[] = [];
    const m = buildMenu([{ label: 'Go', run: () => order.push('run') }], () => order.push('done'));
    document.body.append(m);
    rowsOf(m)[0].click();
    expect(order).toEqual(['done', 'run']);
  });
  it('ignores disabled rows', () => {
    const done = vi.fn();
    const m = buildMenu(basic(), done);
    document.body.append(m);
    rowsOf(m)[1].click();
    expect(run).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });
  it('activates with Enter and Space', () => {
    const m = buildMenu(basic());
    document.body.append(m);
    const r = rowsOf(m);
    r[0].focus();
    key(r[0], 'Enter');
    r[3].focus();
    key(r[3], ' ');
    expect(run).toHaveBeenCalledTimes(2);
  });
  it('highlights the row under the pointer, but not a disabled one', () => {
    const m = buildMenu(basic());
    document.body.append(m);
    const r = rowsOf(m);
    r[0].dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(document.activeElement).toBe(r[0]);
    r[1].dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(document.activeElement).toBe(r[0]);
  });
});

describe('keyboard', () => {
  it('moves down and up, skipping separators and disabled rows, and wraps', () => {
    const m = buildMenu(basic());
    document.body.append(m);
    focusFirst(m);
    const r = rowsOf(m);
    expect(document.activeElement).toBe(r[0]);
    key(r[0], 'ArrowDown');
    expect(document.activeElement).toBe(r[2]); // Beta is disabled
    key(r[2], 'ArrowDown');
    key(r[3], 'ArrowDown');
    expect(document.activeElement).toBe(r[0]); // wrapped
    key(r[0], 'ArrowUp');
    expect(document.activeElement).toBe(r[3]);
  });
  it('Home and End', () => {
    const m = buildMenu(basic());
    document.body.append(m);
    const r = rowsOf(m);
    r[2].focus();
    key(r[2], 'End');
    expect(document.activeElement).toBe(r[3]);
    key(r[3], 'Home');
    expect(document.activeElement).toBe(r[0]);
  });
  it('typeahead jumps by first letter and cycles', () => {
    const m = buildMenu([{ label: 'Apple' }, { label: 'Banana' }, { label: 'Avocado' }]);
    document.body.append(m);
    const r = rowsOf(m);
    vi.useFakeTimers();
    r[0].focus();
    key(r[0], 'b');
    expect(document.activeElement).toBe(r[1]);
    vi.advanceTimersByTime(800); // the typed buffer resets
    key(r[1], 'a');
    expect(label(document.activeElement)).toBe('Avocado');
    vi.advanceTimersByTime(800);
    key(document.activeElement!, 'a');
    expect(label(document.activeElement)).toBe('Apple');
    vi.useRealTimers();
  });
  it('does not swallow Escape or sideways arrows at the top level', () => {
    const m = buildMenu(basic());
    document.body.append(m);
    const seen: string[] = [];
    document.addEventListener('keydown', (e) => seen.push(e.key), { once: false });
    rowsOf(m)[0].focus();
    key(rowsOf(m)[0], 'Escape');
    key(rowsOf(m)[0], 'ArrowRight');
    expect(seen).toEqual(['Escape', 'ArrowRight']);
  });
});

describe('submenus', () => {
  const build = () => buildMenu([{ label: 'More', submenu: [{ label: 'One', run }, { label: 'Two' }] }, { label: 'Other' }]);
  it('opens on hover and closes when another row is hovered', () => {
    const m = build();
    document.body.append(m);
    const [more, other] = rowsOf(m);
    const sub = more.querySelector<HTMLElement>('.mm.sub')!;
    more.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(sub.hidden).toBe(false);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    other.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(sub.hidden).toBe(true);
  });
  it('ArrowRight opens and focuses the first item; ArrowLeft closes back to the parent', () => {
    const m = build();
    document.body.append(m);
    const more = rowsOf(m)[0];
    const sub = more.querySelector<HTMLElement>('.mm.sub')!;
    more.focus();
    key(more, 'ArrowRight');
    expect(sub.hidden).toBe(false);
    const one = rowsOf(sub)[0];
    expect(document.activeElement).toBe(one);
    key(one, 'ArrowLeft');
    expect(sub.hidden).toBe(true);
    expect(document.activeElement).toBe(more);
  });
  it('runs a submenu item and closes everything', () => {
    const done = vi.fn();
    const m = buildMenu([{ label: 'More', submenu: [{ label: 'One', run }] }], done);
    document.body.append(m);
    const sub = m.querySelector<HTMLElement>('.mm.sub')!;
    rowsOf(m)[0].click();
    rowsOf(sub)[0].click();
    expect(done).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('popup', () => {
  const size = (w: number, h: number) =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: w, height: h, left: 0, top: 0, right: w, bottom: h, x: 0, y: 0, toJSON() {} } as DOMRect);
  const pos = () => {
    const m = document.querySelector<HTMLElement>('.mm.pop')!;
    return [parseFloat(m.style.left), parseFloat(m.style.top)];
  };
  beforeEach(() => { vi.stubGlobal('innerWidth', 1000); vi.stubGlobal('innerHeight', 800); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('opens at the pointer when there is room', () => {
    size(200, 100);
    popup(basic(), 100, 120);
    expect(pos()).toEqual([100, 120]);
  });
  it('flips left and up near the bottom right corner', () => {
    size(200, 100);
    popup(basic(), 950, 780);
    expect(pos()).toEqual([750, 680]);
  });
  it('clamps when flipping still would not fit', () => {
    size(900, 700);
    popup(basic(), 500, 300);
    const [x, y] = pos();
    expect(x).toBeGreaterThanOrEqual(6);
    expect(x + 900).toBeLessThanOrEqual(1000 - 6);
    expect(y).toBeGreaterThanOrEqual(6);
  });
  it('closes when another overlay opens, but not for its own announcement', () => {
    const heard = vi.fn();
    document.addEventListener('overlay', heard);
    popup(basic(), 10, 10);
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toBe('popup');
    expect(document.querySelector('.mm.pop')).not.toBeNull();
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'spotlight' }));
    expect(document.querySelector('.mm.pop')).toBeNull();
    document.removeEventListener('overlay', heard);
  });
  it('replaces an earlier popup', () => {
    popup(basic(), 10, 10);
    popup(basic(), 20, 20);
    expect(document.querySelectorAll('.mm.pop')).toHaveLength(1);
  });
  it('closes on outside pointerdown, not on inside', () => {
    popup(basic(), 10, 10);
    const inside = document.querySelector('.mm.pop .mi')!;
    inside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.querySelector('.mm.pop')).not.toBeNull();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.querySelector('.mm.pop')).toBeNull();
  });
  it('closes on Escape, blur and resize, and returns focus to the opener', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    for (const close of [() => key(document.body, 'Escape'), () => window.dispatchEvent(new Event('blur')), () => window.dispatchEvent(new Event('resize'))]) {
      popup(basic(), 10, 10, opener);
      opener.blur();
      close();
      expect(document.querySelector('.mm.pop')).toBeNull();
      expect(document.activeElement).toBe(opener);
    }
  });
  it('closes after a choice and runs it', () => {
    popup(basic(), 10, 10);
    document.querySelector<HTMLElement>('.mm.pop .mi')!.click();
    expect(document.querySelector('.mm.pop')).toBeNull();
    expect(run).toHaveBeenCalled();
  });
});

describe('class names do not collide with the old page', () => {
  const classes = (file: string) => new Set([...readFileSync(resolve(__dirname, '..', file), 'utf8').matchAll(/\.([a-zA-Z][\w-]*)(?=[^\w-])/g)].map((m) => m[1]));
  it('none of the menu bar, menu, Spotlight, notification, boot, Quick Look or Control Center classes appear in style.css or projects.css', () => {
    const old = new Set([...classes('src/style.css'), ...classes('src/projects/projects.css')]);
    for (const f of ['menu', 'menubar', 'spotlight', 'notify', 'boot', 'quicklook', 'controlcenter']) {
      const css = readFileSync(resolve(__dirname, '../src/mac', `${f}.css`), 'utf8').replace(/\d+\.\d+/g, '');
      const mine = [...css.matchAll(/\.([a-zA-Z][\w-]*)(?=[^\w-])/g)].map((m) => m[1]).filter((c) => old.has(c));
      expect(mine, `${f}.css`).toEqual([]);
    }
  });
});
