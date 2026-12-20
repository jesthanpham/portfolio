import { beforeEach, describe, expect, it, vi } from 'vitest';

type WM = typeof import('../src/mac/wm');
let wm: WM;

const WINDOWS: [id: string, app: string, hidden: boolean][] = [
  ['about', 'about', false], ['finder', 'finder', false], ['terminal', 'terminal', false],
  ['docs', 'finder', true], ['mail', 'mail', true],
];

function build() {
  document.body.innerHTML = '';
  document.body.className = '';
  const desk = document.createElement('main');
  for (const [id, app, hidden] of WINDOWS) {
    const w = document.createElement('section');
    w.className = 'w';
    w.id = `w-${id}`;
    w.dataset.app = app;
    w.dataset.title = id;
    w.hidden = hidden;
    w.innerHTML = `<div class="c"><button type="button">${id} button</button></div>`;
    desk.append(w);
  }
  const dock = document.createElement('nav');
  for (const app of ['about', 'finder', 'terminal', 'mail']) dock.innerHTML += `<button data-dock="${app}"></button>`;
  document.body.append(desk, dock);
}

/** A stand-in for Element.animate whose end the test controls. */
function stubAnimate() {
  const runs: { resolve: () => void; cancel: ReturnType<typeof vi.fn> }[] = [];
  Element.prototype.animate = vi.fn(() => {
    let resolve!: () => void;
    const finished = new Promise<void>((r) => { resolve = r; });
    const cancel = vi.fn();
    runs.push({ resolve, cancel });
    return { finished, cancel } as unknown as Animation;
  });
  return runs;
}

const w = (id: string) => document.getElementById(`w-${id}`)!;
const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
const fronts = () => [...document.querySelectorAll('.w.front')].map((e) => e.id);

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  delete (Element.prototype as { animate?: unknown }).animate;
  build();
  wm = await import('../src/mac/wm');
  wm.initWindows();
  wm.reset();
  // reset() leaves About in front; most tests below were written against about < finder < terminal.
  for (const id of ['about', 'finder', 'terminal']) wm.front(w(id));
});

describe('opening and stacking', () => {
  it('reset opens about, finder and terminal with About in front', () => {
    wm.reset();
    expect(wm.openWindows().map((e) => e.id).sort()).toEqual(['w-about', 'w-finder', 'w-terminal']);
    expect(wm.topmost().id).toBe('w-about');
    expect(fronts()).toEqual(['w-about']);
    expect(w('docs').hidden).toBe(true);
  });
  it('opens a hidden window on top and key', () => {
    wm.open('docs');
    expect(w('docs').hidden).toBe(false);
    expect(wm.topmost()).toBe(w('docs'));
    expect(fronts()).toEqual(['w-docs']);
    expect(document.activeElement).toBe(w('docs'));
  });
  it('opening an open window only brings it to the front', () => {
    const left = w('about').style.left;
    w('about').style.left = '333px';
    wm.open('about');
    expect(w('about').style.left).toBe('333px');
    expect(left).not.toBe('');
    expect(wm.topmost()).toBe(w('about'));
    expect(fronts()).toEqual(['w-about']);
  });
  it('pointerdown anywhere in a window makes it key', () => {
    w('finder').querySelector('button')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(fronts()).toEqual(['w-finder']);
    expect(wm.topmost()).toBe(w('finder'));
  });
  it('hidden windows are not tabbable (display none via [hidden])', () => {
    expect(w('docs').hidden).toBe(true);
    expect(w('docs').hasAttribute('hidden')).toBe(true);
  });
  it('title bar buttons come first in tab order, each with a name', () => {
    const order = [...w('about').querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(order.slice(0, 3)).toEqual(['Close about', 'Minimise about', 'Zoom about']);
    expect(order[3]).toBe('about button');
    expect(w('about').tabIndex).toBe(-1);
  });
  it('has eight resize handles per window', () => {
    expect(w('about').querySelectorAll('.rz').length).toBe(8);
  });
});

describe('closing and the key window', () => {
  it('hands the key spot to the next window on close', () => {
    wm.hide(w('terminal'));
    expect(w('terminal').hidden).toBe(true);
    expect(wm.topmost().id).toBe('w-finder');
    expect(fronts()).toEqual(['w-finder']);
    expect(document.activeElement).toBe(w('finder'));
  });
  it('leaves nothing key when the last window goes', () => {
    for (const id of ['terminal', 'finder', 'about']) wm.hide(w(id));
    expect(fronts()).toEqual([]);
    expect(wm.frontApp()).toBe('finder');
    wm.closeFront(); // nothing to do, must not throw
  });
  it('closeFront closes the key window only', () => {
    wm.closeFront();
    expect(w('terminal').hidden).toBe(true);
    expect(w('finder').hidden).toBe(false);
  });
  it('fades out before hiding, and reopening during the fade keeps it', async () => {
    const runs = stubAnimate();
    wm.hide(w('terminal'));
    expect(w('terminal').hidden).toBe(false);
    expect(wm.openWindows().map((e) => e.id)).not.toContain('w-terminal');
    expect(fronts()).toEqual(['w-finder']);
    runs.at(-1)!.resolve();
    await Promise.resolve(); await Promise.resolve();
    expect(w('terminal').hidden).toBe(true);

    wm.hide(w('finder'));
    wm.open('finder');
    runs.at(-1)!.resolve();
    await Promise.resolve(); await Promise.resolve();
    expect(w('finder').hidden).toBe(false);
    expect(fronts()).toEqual(['w-finder']);
  });
  it('Escape does not close a window', () => {
    document.body.dispatchEvent(key({ key: 'Escape' }));
    expect(w('terminal').hidden).toBe(false);
  });
});

describe('zoom', () => {
  it('fills the desk, then restores the exact previous frame', () => {
    Object.assign(w('about').style, { left: '123px', top: '77px', width: '501px', height: '333px' });
    wm.zoom(w('about'));
    const s = w('about').style;
    expect([s.left, s.top, s.width, s.height]).toEqual(['0px', '30px', `${innerWidth}px`, `${innerHeight - 30 - 80}px`]);
    wm.zoom(w('about'));
    expect([s.left, s.top, s.width, s.height]).toEqual(['123px', '77px', '501px', '333px']);
  });
  it('zoomFront acts on the key window and animates the change', () => {
    const runs = stubAnimate();
    wm.zoomFront();
    expect(w('terminal').style.left).toBe('0px');
    expect(runs.length).toBe(1);
    expect((Element.prototype.animate as ReturnType<typeof vi.fn>).mock.calls[0][1]).toMatchObject({ duration: 250 });
  });
  it('double-clicking the title bar zooms', () => {
    w('about').querySelector('.tb')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(w('about').style.left).toBe('0px');
  });
});

describe('minimise', () => {
  it('hides, remembers, and restores on open', async () => {
    await wm.minimise(w('terminal'));
    expect(w('terminal').hidden).toBe(true);
    expect(wm.isMinimised(w('terminal'))).toBe(true);
    expect(wm.minimisedOf('terminal')).toEqual([w('terminal')]);
    expect(wm.openWindows()).toContain(w('terminal'));
    expect(fronts()).toEqual(['w-finder']);
    wm.open('terminal');
    expect(w('terminal').hidden).toBe(false);
    expect(wm.isMinimised(w('terminal'))).toBe(false);
    expect(fronts()).toEqual(['w-terminal']);
  });
  it('slides toward the dock, then hides when the slide ends; restore plays it back', async () => {
    const runs = stubAnimate();
    const p = wm.minimise(w('terminal'));
    expect(w('terminal').hidden).toBe(false);
    runs[0].resolve();
    await p;
    expect(w('terminal').hidden).toBe(true);
    expect(runs[0].cancel).toHaveBeenCalled(); // the held "shrunk" frame is released
    wm.open('terminal');
    expect(runs.length).toBe(2);
  });
  it('minimiseFront works on the key window', async () => {
    await wm.minimiseFront();
    expect(wm.isMinimised(w('terminal'))).toBe(true);
  });
  it('Put windows back during a slide leaves the reopened window alone', async () => {
    const runs = stubAnimate();
    const p = wm.minimise(w('about'));
    wm.reset();
    runs[0].resolve();
    await p;
    expect(w('about').hidden).toBe(false);
    expect(wm.isMinimised(w('about'))).toBe(false);
    expect(runs[0].cancel).toHaveBeenCalled();
    expect(wm.openWindows().map((e) => e.id).sort()).toEqual(['w-about', 'w-finder', 'w-terminal']);
    expect(fronts()).toEqual(['w-about']);
    expect(w('about').style.pointerEvents).toBe('');
  });
  it('Put windows back during a slide of a window it does not reopen keeps that window hidden and not minimised', async () => {
    wm.open('mail');
    const runs = stubAnimate();
    const p = wm.minimise(w('mail'));
    wm.reset();
    runs[0].resolve();
    await p;
    expect(w('mail').hidden).toBe(true);
    expect(wm.isMinimised(w('mail'))).toBe(false);
  });
});

describe('quit and app queries', () => {
  it('quit hides every window of the app, minimised ones too', async () => {
    wm.open('docs');
    await wm.minimise(w('docs'));
    expect(wm.windowsOf('finder').map((e) => e.id).sort()).toEqual(['w-docs', 'w-finder']);
    wm.quit('finder');
    expect(w('finder').hidden).toBe(true);
    expect(w('docs').hidden).toBe(true);
    expect(wm.isMinimised(w('docs'))).toBe(false);
    expect(wm.windowsOf('finder')).toEqual([]);
    expect(fronts()).toEqual(['w-terminal']);
    expect(w('about').hidden).toBe(false);
  });
  it('frontApp follows the key window', () => {
    expect(wm.frontApp()).toBe('terminal');
    wm.open('about');
    expect(wm.frontApp()).toBe('about');
    wm.open('docs');
    expect(wm.frontApp()).toBe('finder');
  });
  it('quitting the key app hands over to the next window', () => {
    wm.quit('terminal');
    expect(fronts()).toEqual(['w-finder']);
  });
});

describe('cycle', () => {
  it('goes through every open window, rearmost first, and wraps', () => {
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) { wm.cycle(); seen.push(wm.topmost().id); }
    expect(seen).toEqual(['w-about', 'w-finder', 'w-terminal', 'w-about']);
    expect(fronts()).toEqual(['w-about']);
  });
  it('backwards sends the front window to the back', () => {
    wm.cycle(true);
    expect(wm.topmost().id).toBe('w-finder');
    wm.cycle(true);
    expect(wm.topmost().id).toBe('w-about');
    wm.cycle(true);
    expect(wm.topmost().id).toBe('w-terminal');
  });
  it('does nothing with fewer than two windows and skips minimised ones', async () => {
    await wm.minimise(w('about'));
    wm.hide(w('finder'));
    wm.cycle();
    expect(wm.topmost().id).toBe('w-terminal');
    expect(w('about').hidden).toBe(true);
  });
});

describe('keys', () => {
  it('lists Mac-glyph labels', () => {
    expect(Object.fromEntries(Object.entries(wm.KEYS).map(([k, v]) => [k, v.label]))).toEqual({
      close: '⌃⌥W', minimise: '⌃⌥M', zoom: '⌃⌥Z', cycle: '⌃⌥`', quit: '⌃⌥Q',
    });
  });
  it('matches Control+Option chords by physical key, not by the character Option types', () => {
    expect(wm.KEYS.close.match(key({ ctrlKey: true, altKey: true, code: 'KeyW', key: '∑' }))).toBe(true);
    expect(wm.KEYS.close.match(key({ altKey: true, code: 'KeyW', key: '∑' }))).toBe(false);
    expect(wm.KEYS.close.match(key({ metaKey: true, code: 'KeyW', key: 'w' }))).toBe(false);
    expect(wm.KEYS.close.match(key({ ctrlKey: true, altKey: true, shiftKey: true, code: 'KeyW', key: 'W' }))).toBe(false);
    expect(wm.KEYS.minimise.match(key({ ctrlKey: true, altKey: true, code: 'KeyM' }))).toBe(true);
    expect(wm.KEYS.zoom.match(key({ ctrlKey: true, altKey: true, code: 'KeyZ' }))).toBe(true);
    expect(wm.KEYS.quit.match(key({ ctrlKey: true, altKey: true, code: 'KeyQ' }))).toBe(true);
    expect(wm.KEYS.cycle.match(key({ ctrlKey: true, altKey: true, code: 'Backquote' }))).toBe(true);
    expect(wm.KEYS.cycle.match(key({ ctrlKey: true, altKey: true, shiftKey: true, code: 'Backquote' }))).toBe(true);
    expect(wm.KEYS.cycle.match(key({ ctrlKey: true, code: 'Backquote' }))).toBe(false);
  });
  it('are bound on the document and work with focus in an input', () => {
    const input = document.createElement('input');
    w('terminal').append(input);
    input.focus();
    const e = key({ ctrlKey: true, altKey: true, code: 'KeyW', key: '∑' });
    input.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(w('terminal').hidden).toBe(true);
  });
  it('quit and cycle are bound too, and plain keys are left alone', () => {
    document.dispatchEvent(key({ ctrlKey: true, altKey: true, code: 'Backquote' }));
    expect(wm.topmost().id).toBe('w-about');
    document.dispatchEvent(key({ ctrlKey: true, altKey: true, code: 'KeyQ' }));
    expect(w('about').hidden).toBe(true);
    const plain = key({ key: 'w', code: 'KeyW' });
    document.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
  });
  it('Option sets the opt class so the green button shows a plus', () => {
    document.dispatchEvent(key({ altKey: true, key: 'Alt' }));
    expect(document.body.classList.contains('opt')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
    expect(document.body.classList.contains('opt')).toBe(false);
  });
});

describe('onChange', () => {
  it('fires for open, close, minimise, restore, front, quit and reset', async () => {
    const fn = vi.fn();
    wm.onChange(fn);
    const step = async (name: string, act: () => unknown) => {
      fn.mockClear();
      await act();
      expect(fn, name).toHaveBeenCalled();
    };
    await step('open', () => wm.open('docs'));
    await step('front', () => wm.front(w('about')));
    await step('cycle', () => wm.cycle());
    await step('minimise', () => wm.minimise(w('about')));
    await step('restore', () => wm.open('about'));
    await step('close', () => wm.hide(w('docs')));
    await step('quit', () => wm.quit('finder'));
    await step('reset', () => wm.reset());
  });
  it('fires again when a fade-out finishes', async () => {
    const runs = stubAnimate();
    const fn = vi.fn();
    wm.onChange(fn);
    wm.hide(w('terminal'));
    fn.mockClear();
    runs.at(-1)!.resolve();
    await Promise.resolve(); await Promise.resolve();
    expect(fn).toHaveBeenCalled();
  });
});

describe('title bar controls', () => {
  const addButton = (id: string) => {
    const b = document.createElement('button');
    w(id).querySelector('.tb')!.append(b);
    return b;
  };
  it('a button in the title bar does not start a drag or a zoom', () => {
    const b = addButton('finder');
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    b.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(document.body.classList.contains('moving')).toBe(false);
    const before = w('finder').style.left;
    b.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(w('finder').style.left).toBe(before);
  });
  it('the bare title bar still drags and zooms', () => {
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    w('finder').querySelector('h2')!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    w('finder').querySelector('h2')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(w('finder').style.left).toBe('0px');
  });
});

describe('keyboard chords and special cases', () => {
  const altGr = (init: KeyboardEventInit) => {
    const e = key(init);
    Object.defineProperty(e, 'getModifierState', { value: (k: string) => k === 'AltGraph' });
    return e;
  };
  it('ignore AltGr, which Windows reports as Ctrl+Alt (typing @ in the terminal)', () => {
    for (const code of ['KeyW', 'KeyM', 'KeyZ', 'KeyQ', 'Backquote']) {
      const e = altGr({ ctrlKey: true, altKey: true, code, key: '@' });
      document.dispatchEvent(e);
      expect(e.defaultPrevented, code).toBe(false);
    }
    expect(w('terminal').hidden).toBe(false);
    expect(wm.KEYS.quit.match(altGr({ ctrlKey: true, altKey: true, code: 'KeyQ', key: '@' }))).toBe(false);
  });
  it('quit does nothing while Finder or one of its project windows is key', () => {
    wm.open('finder');
    document.dispatchEvent(key({ ctrlKey: true, altKey: true, code: 'KeyQ' }));
    expect(w('finder').hidden).toBe(false);
    wm.open('docs');
    expect(wm.frontApp()).toBe('finder');
    document.dispatchEvent(key({ ctrlKey: true, altKey: true, code: 'KeyQ' }));
    expect(w('docs').hidden).toBe(false);
    expect(w('finder').hidden).toBe(false);
  });
  it('windows are named groups', () => {
    expect(w('about').getAttribute('role')).toBe('group');
    expect(w('about').getAttribute('aria-labelledby')).toBe('w-about-title');
  });
  it('after reset About is the key window, every time', () => {
    wm.open('terminal');
    wm.reset();
    expect(fronts()).toEqual(['w-about']);
  });
});
