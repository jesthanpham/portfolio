// The window manager: open, close, minimise, zoom, stacking, drag, resize and the keyboard shortcuts.
import { el, calm, phone } from './dom';
import { type Box, type Edge, cascade, clampToDesk, home, resizeBox, zoomBox } from './geometry';

export const wins: HTMLElement[] = []; // filled by initWindows()
export const win = (id: string) => document.getElementById(`w-${id}`)!;
export const idOf = (w: HTMLElement) => w.id.slice(2);

type Frame = [left: string, top: string, width: string, height: string];

const minimised = new Set<HTMLElement>();
const moved = new Set<HTMLElement>(); // placed by the visitor, so a browser resize leaves them alone
const before = new Map<HTMLElement, Frame>(); // where a zoomed window was, as written in its style
const closing = new Set<HTMLElement>(); // fading out; still in the page, but already gone as far as everything else is concerned
const leaving = new Map<HTMLElement, number>(); // sliding into the dock: window -> token, so "Put windows back" can cancel it
const shift = new Map<HTMLElement, { dx: number; dy: number }>(); // cascade offset of windows the visitor has not moved
const anims = new Map<HTMLElement, Animation>();
const listeners: (() => void)[] = [];
let top = 10;
let seq = 0;

/** Calls fn whenever windows open, hide, minimise or change which is in front. */
export const onChange = (fn: () => void) => { listeners.push(fn); };
const changed = () => listeners.forEach((fn) => fn());

export const isMinimised = (w: HTMLElement) => minimised.has(w);
export const minimisedOf = (app: string) => [...minimised].filter((w) => w.dataset.app === app);
/** On screen and not on its way out. */
export const isOpen = (w: HTMLElement) => !w.hidden && !closing.has(w);

const z = (w: HTMLElement) => Number(w.style.zIndex) || 0;

function place(w: HTMLElement, b: Box) {
  Object.assign(w.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
}
/** Current frame, from the style the window manager wrote (falls back to the laid-out size). */
function frame(w: HTMLElement): Box {
  return {
    x: parseFloat(w.style.left) || w.offsetLeft, y: parseFloat(w.style.top) || w.offsetTop,
    w: parseFloat(w.style.width) || w.offsetWidth, h: parseFloat(w.style.height) || w.offsetHeight,
  };
}
const minSize = (w: HTMLElement) => ({ w: Number(w.dataset.minW) || 320, h: Number(w.dataset.minH) || 170 });

/** Starts an animation on w, replacing any one still running there. Does nothing when motion is reduced. */
function play(w: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation | undefined {
  if (calm || typeof w.animate !== 'function') return;
  stop(w);
  const a = w.animate(frames, opts);
  anims.set(w, a);
  return a;
}
function stop(w: HTMLElement) {
  anims.get(w)?.cancel?.();
  anims.delete(w);
}

function renumber() {
  [...wins].sort((a, b) => z(a) - z(b)).forEach((w, i) => { w.style.zIndex = String(10 + i); });
  top = 10 + wins.length;
}

export function front(w: HTMLElement | undefined) {
  for (const o of wins) o.classList.toggle('front', o === w);
  if (w) {
    if (top >= 7000) renumber(); // stay below the dock and the menu bar
    w.style.zIndex = String(++top);
  }
  changed();
}
export const topmost = () => wins.filter(isOpen).sort((a, b) => z(b) - z(a))[0];
const keyWindow = () => wins.find((w) => w.classList.contains('front') && isOpen(w));

/** Hands the key spot to the next window when `gone` (or nothing) had it. */
function handOff(gone?: HTMLElement) {
  const cur = keyWindow();
  if (cur && cur !== gone) return;
  const next = topmost();
  front(next);
  next?.focus({ preventScroll: true });
}

/** Scales a window into, or out of, its dock icon. */
function fly(w: HTMLElement, restoring: boolean): Animation | undefined {
  if (calm) return;
  const dock = document.querySelector(`[data-dock="${w.dataset.app}"]`);
  if (!dock) return;
  const a = w.getBoundingClientRect(), b = dock.getBoundingClientRect();
  const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2;
  const small = { transform: `translate(${dx}px,${dy}px) scale(.08)`, opacity: 0.25 };
  const full = { transform: 'none', opacity: 1 };
  return play(w, restoring ? [small, full] : [full, small], { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)', fill: restoring ? 'none' : 'forwards' });
}

export function open(id: string, focus = true) {
  const w = win(id);
  if (!w) return;
  if (closing.has(w)) { closing.delete(w); stop(w); w.style.pointerEvents = ''; } // opened again while fading out
  if (leaving.delete(w)) stop(w); // ...or while sliding into the dock
  const wasHidden = w.hidden;
  if (wasHidden) {
    w.hidden = false;
    if (!moved.has(w)) {
      const h = home(id, innerWidth, innerHeight);
      const c = phone.matches ? h : cascade(h, wins.filter((o) => o !== w && isOpen(o)).map(frame), innerWidth, innerHeight);
      shift.set(w, { dx: c.x - h.x, dy: c.y - h.y });
      place(w, c);
    }
    const pdf = w.querySelector<HTMLIFrameElement>('iframe[data-src]');
    if (pdf && !pdf.src) pdf.src = pdf.dataset.src!;
    const log = id === 'terminal' ? document.getElementById('log') : null;
    if (log) log.scrollTop = log.scrollHeight;
  }
  front(w);
  if (wasHidden) {
    if (minimised.delete(w)) fly(w, true);
    else play(w, [{ transform: 'scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  if (focus) w.focus({ preventScroll: true });
  changed();
}

/** Closes a window: a quick fade, then hidden. `instant` skips the fade. */
export function hide(w: HTMLElement, instant = false) {
  if (!isOpen(w)) return;
  leaving.delete(w);
  const a = instant ? undefined : play(w, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.97)', opacity: 0 }], { duration: 150, easing: 'ease-in', fill: 'forwards' });
  if (!a) {
    w.hidden = true;
    stop(w);
    handOff(w);
    changed();
    return;
  }
  closing.add(w);
  w.style.pointerEvents = 'none';
  handOff(w);
  const done = () => {
    if (!closing.delete(w)) return; // opened again meanwhile
    w.hidden = true;
    w.style.pointerEvents = '';
    stop(w);
    changed();
  };
  void Promise.resolve(a.finished).then(done, done);
  changed();
}

export async function minimise(w: HTMLElement): Promise<void> {
  if (!isOpen(w) || leaving.has(w)) return;
  const token = ++seq;
  leaving.set(w, token);
  const a = fly(w, false);
  if (a) {
    try { await a.finished; } catch { /* cancelled */ }
  }
  if (leaving.get(w) !== token) { // "Put windows back" or a reopen got there first
    if (a && anims.get(w) === a) stop(w);
    return;
  }
  leaving.delete(w);
  minimised.add(w);
  hide(w, true); // hides and cancels the held animation
}

export function zoom(w: HTMLElement) {
  if (phone.matches || !isOpen(w)) return;
  const start = frame(w);
  const old = before.get(w);
  let dest: Box;
  if (old) {
    dest = { x: parseFloat(old[0]), y: parseFloat(old[1]), w: parseFloat(old[2]), h: parseFloat(old[3]) };
    [w.style.left, w.style.top, w.style.width, w.style.height] = old;
    before.delete(w);
  } else {
    before.set(w, [w.style.left, w.style.top, w.style.width, w.style.height]);
    dest = zoomBox(innerWidth, innerHeight);
    place(w, dest);
  }
  moved.add(w);
  const px = (b: Box) => ({ left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  play(w, [px(start), px(dest)], { duration: 250, easing: 'cubic-bezier(.4,0,.2,1)' });
  front(w);
}

// Window-level actions for menus and keys.
export function closeFront() { const w = keyWindow(); if (w) hide(w); }
export function minimiseFront(): Promise<void> { const w = keyWindow(); return w ? minimise(w) : Promise.resolve(); }
export function zoomFront() { const w = keyWindow(); if (w) zoom(w); }

/** Brings the next window to the front, as Cmd+` does. Forward takes the rearmost one; `back` sends the front one to the back. */
export function cycle(back = false) {
  const list = wins.filter(isOpen).sort((a, b) => z(a) - z(b)); // rearmost first
  if (list.length < 2) return;
  if (back) {
    list.unshift(list.pop()!);
    list.forEach((w, i) => { w.style.zIndex = String(10 + i); });
  }
  const next = back ? list[list.length - 1] : list[0];
  front(next);
  next.focus({ preventScroll: true });
}

/** Windows of one app that are open or minimised. */
export const windowsOf = (appId: string) => wins.filter((w) => w.dataset.app === appId && (isOpen(w) || minimised.has(w)));
/** Every window that is open or minimised, for a Window menu. */
export const openWindows = () => wins.filter((w) => isOpen(w) || minimised.has(w));
/** The app that owns the key window; Finder when nothing is open. */
export const frontApp = () => keyWindow()?.dataset.app ?? 'finder';

/** Closes every window of an app, minimised ones too. */
export function quit(appId: string) {
  const mine = windowsOf(appId);
  if (!mine.length) return;
  const had = keyWindow();
  for (const w of mine) {
    leaving.delete(w);
    closing.delete(w);
    minimised.delete(w);
    stop(w);
    w.style.pointerEvents = '';
    w.hidden = true;
  }
  if (!had || mine.includes(had)) handOff(had);
  changed();
}

/** Back to the opening layout. The last window opened is the key one: About, the page's intro, everywhere. Nothing else
 *  focuses a window on load (main.ts and the terminal only focus #inp after a click), so this is the only thing that decides it. */
export function reset() {
  leaving.clear(); // anything still sliding into the dock must not hide what is reopened below
  closing.clear();
  for (const w of [...anims.keys()]) stop(w);
  moved.clear();
  shift.clear();
  minimised.clear();
  before.clear();
  for (const w of wins) { w.hidden = true; w.style.pointerEvents = ''; }
  // Music sits under Projects when the screen has room for that column (geometry.ts); otherwise it stays in the dock.
  const b = document.getElementById('w-music') ? home('music', innerWidth, innerHeight) : undefined, f = home('finder', innerWidth, innerHeight);
  if (b && b.x === f.x && b.y > f.y) open('music', false);
  for (const id of ['terminal', 'finder', 'about']) open(id, false);
  changed();
}

// Browsers keep Cmd+W, Cmd+M and Cmd+Q, and Option+letter types a symbol into the terminal, so these use Control+Option.
// AltGr reports Ctrl+Alt on Windows, so it must not count: it types @, µ and friends on European layouts.
const chord = (code: string, key: string, shift?: boolean) => (e: KeyboardEvent) =>
  e.ctrlKey && e.altKey && !e.metaKey && !e.getModifierState?.('AltGraph') && (e.code === code || e.key.toLowerCase() === key) && (shift === undefined || e.shiftKey === shift);
export const KEYS: Record<'close' | 'minimise' | 'zoom' | 'cycle' | 'quit', { label: string; match(e: KeyboardEvent): boolean }> = {
  close: { label: '⌃⌥W', match: chord('KeyW', 'w', false) },
  minimise: { label: '⌃⌥M', match: chord('KeyM', 'm', false) },
  zoom: { label: '⌃⌥Z', match: chord('KeyZ', 'z', false) },
  cycle: { label: '⌃⌥`', match: chord('Backquote', '`') }, // Shift goes backwards
  quit: { label: '⌃⌥Q', match: chord('KeyQ', 'q', false) },
};

/** Follows the pointer until it is let go. */
function track(e: PointerEvent, handle: HTMLElement, w: HTMLElement, step: (dx: number, dy: number) => void) {
  if (e.button !== 0 || phone.matches) return;
  e.preventDefault();
  handle.setPointerCapture?.(e.pointerId);
  document.body.classList.add('moving');
  const move = (m: PointerEvent) => {
    if (m.clientX === e.clientX && m.clientY === e.clientY) return;
    moved.add(w);
    before.delete(w);
    step(m.clientX - e.clientX, m.clientY - e.clientY);
  };
  const stopTracking = () => {
    document.body.classList.remove('moving');
    handle.removeEventListener('pointermove', move);
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('lostpointercapture', stopTracking, { once: true });
}

/** Real controls inside a title bar: they click normally, so they must not start a drag or a zoom. */
const CONTROL = 'button, a, input, select, [role=button], .lights';
const SVG = (inner: string) => `<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">${inner}</svg>`;
const GLYPH: Record<string, string> = {
  close: SVG('<path d="M3.6 3.6l4.8 4.8M8.4 3.6l-4.8 4.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>'),
  min: SVG('<path d="M3 6h6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>'),
  zoom: SVG('<path class="arrows" d="M3.1 3.1h3.6L3.1 6.7zM8.9 8.9H5.3l3.6-3.6z" fill="currentColor"/><path class="plus" d="M6 3v6M3 6h6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>'),
};
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** Wires every .w in the page: title bar, traffic lights, resize handles, drag. Call once the project windows are in the DOM. */
export function initWindows() {
  wins.push(...document.querySelectorAll<HTMLElement>('.w'));
  for (const w of wins) {
    const bar = el('div', 'tb'), lights = el('div', 'lights'), title = el('h2', '', w.dataset.title);
    title.id = `${w.id}-title`;
    w.setAttribute('aria-labelledby', title.id);
    w.tabIndex = -1;
    w.setAttribute('role', 'group'); // so a screen reader names the window it is in
    const acts: [string, string, string, () => void][] = [
      ['Close', 'close', 'close', () => hide(w)],
      ['Minimise', 'min', 'min', () => void minimise(w)],
      ['Zoom', 'zoom', 'zoom', () => zoom(w)],
    ];
    for (const [name, cls, glyph, act] of acts) {
      const b = el('button', `tl tl-${cls}`) as HTMLButtonElement;
      b.type = 'button';
      b.innerHTML = GLYPH[glyph];
      b.setAttribute('aria-label', `${name} ${w.dataset.title}`);
      b.addEventListener('click', act);
      lights.append(b);
    }
    bar.append(lights, title);
    w.prepend(bar);
    for (const edge of EDGES) {
      const h = el('div', `rz rz-${edge}`);
      h.setAttribute('aria-hidden', 'true');
      h.addEventListener('pointerdown', (e) => {
        const s = frame(w), min = minSize(w);
        track(e, h, w, (dx, dy) => place(w, resizeBox(edge, s, dx, dy, min, innerWidth, innerHeight)));
      });
      w.append(h);
    }
    w.addEventListener('pointerdown', () => { if (!w.classList.contains('front')) front(w); });
    w.addEventListener('focusin', () => { if (!w.classList.contains('front') && isOpen(w)) front(w); });
    bar.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest(CONTROL)) return;
      const x = frame(w).x, y = frame(w).y;
      track(e, bar, w, (dx, dy) => {
        const p = clampToDesk(x + dx, y + dy, w.offsetWidth, innerWidth, innerHeight);
        w.style.left = `${p.x}px`;
        w.style.top = `${p.y}px`;
      });
    });
    bar.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest(CONTROL)) zoom(w); });
  }

  // Keys: work from anywhere, including the terminal input (Control+Option does nothing there).
  document.addEventListener('keydown', (e) => {
    document.body.classList.toggle('opt', e.altKey);
    let run: (() => void) | undefined;
    if (KEYS.close.match(e)) run = closeFront;
    else if (KEYS.minimise.match(e)) run = () => void minimiseFront();
    else if (KEYS.zoom.match(e)) run = zoomFront;
    else if (KEYS.cycle.match(e)) run = () => cycle(e.shiftKey);
    else if (KEYS.quit.match(e)) {
      const app = frontApp();
      if (app === 'finder') return; // Finder (and the project windows that belong to it) can't be quit, as the menu says
      run = () => quit(app);
    }
    if (!run) return;
    e.preventDefault();
    run();
  }, true);
  document.addEventListener('keyup', (e) => document.body.classList.toggle('opt', e.altKey));
  addEventListener('blur', () => document.body.classList.remove('opt'));

  addEventListener('resize', () => {
    for (const w of wins) {
      if (!isOpen(w)) continue;
      if (before.has(w)) place(w, zoomBox(innerWidth, innerHeight));
      else if (!moved.has(w)) {
        const h = home(idOf(w), innerWidth, innerHeight), o = shift.get(w);
        place(w, o ? { ...h, x: h.x + o.dx, y: h.y + o.dy } : h);
      }
      else {
        const p = clampToDesk(w.offsetLeft, w.offsetTop, w.offsetWidth, innerWidth, innerHeight);
        w.style.left = `${p.x}px`;
        w.style.top = `${p.y}px`;
      }
    }
  });
}
