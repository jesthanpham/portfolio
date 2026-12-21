// The dock: icons built from APPS, running dots, magnification, launch bounce, context menu, keyboard.
import { $, calm, phone } from './dom';
import { APPS, type App } from './apps';
import { popup, type Item } from './menu';
import { front, idOf, minimisedOf, onChange, open, quit, windowsOf, wins } from './wm';

const ICONS = import.meta.glob(['./local/*.png', './local/hevy.svg'], { eager: true, import: 'default' }) as Record<string, string>;
const GITHUB = 'https://github.com/jesthanpham';
const MAX = 1.6; // biggest magnification
const SPREAD = 60; // width of the bell: neighbours (~60px away) get ~1.36x, the next ones ~1.08x

const shown = (id: string) => wins.filter((w) => w.dataset.app === id && !w.hidden);
const hasWindow = (id: string) => !!document.getElementById(`w-${id}`);

/** Magnification for an icon whose resting centre is `d` px from the pointer. A smooth bell, 1 far away. */
export const bump = (d: number) => 1 + (MAX - 1) * Math.exp(-(d * d) / (2 * SPREAD * SPREAD));

function bounce(b: HTMLElement) {
  if (calm) return;
  b.classList.remove('bounce');
  void b.offsetWidth; // restart the animation
  b.classList.add('bounce');
  b.addEventListener('animationend', () => b.classList.remove('bounce'), { once: true });
}

/** What a click on an app's icon does. */
export function activate(a: App, button?: HTMLElement) {
  const mine = minimisedOf(a.id);
  if (mine.length) { open(idOf(mine[mine.length - 1])); return; }
  const out = shown(a.id).sort((x, y) => Number(x.style.zIndex) - Number(y.style.zIndex));
  if (out.length) {
    out.slice(0, -1).forEach((w) => front(w));
    open(idOf(out[out.length - 1]));
    return;
  }
  if (a.id === 'safari' && !hasWindow('safari')) { window.open(GITHUB, '_blank', 'noopener'); return; }
  if (button) bounce(button);
  open(a.main);
}

/** The right-click menu for an app's icon. */
export function menuFor(a: App, button?: HTMLElement): Item[] {
  if (a.id === 'trash') return [{ label: 'Open', run: () => activate(a, button) }, { label: 'Empty Trash', disabled: true }];
  const ws = windowsOf(a.id);
  const running = ws.length > 0;
  const items: Item[] = ws.map((w) => ({ label: w.dataset.title ?? idOf(w), checked: w.classList.contains('front'), run: () => open(idOf(w)) }));
  if (running) items.push('sep');
  items.push({ label: running ? 'Show All Windows' : 'Open', run: () => activate(a, button) });
  items.push({ label: 'Quit', disabled: a.id === 'finder' || !running, run: () => quit(a.id) });
  return items;
}

export function initDock() {
  const dock = $('.dock');
  dock.textContent = '';
  dock.setAttribute('role', 'toolbar');
  dock.setAttribute('aria-label', 'Dock');
  const buttons: HTMLButtonElement[] = [];
  const byId = new Map<HTMLElement, App>();
  for (const a of APPS) {
    if (a.id === 'trash') {
      const hr = document.createElement('hr');
      hr.setAttribute('aria-hidden', 'true');
      dock.append(hr);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.dock = a.id;
    b.dataset.name = a.name;
    b.setAttribute('aria-label', a.opens ? `${a.name}: ${a.opens}` : a.name);
    b.tabIndex = buttons.length ? -1 : 0;
    const img = new Image();
    img.src = ICONS[`./local/${a.icon}.png`] ?? ICONS[`./local/${a.icon}.svg`] ?? '';
    img.alt = '';
    img.draggable = false;
    b.append(img);
    dock.append(b);
    buttons.push(b);
    byId.set(b, a);
  }
  const appOf = (b: HTMLElement) => byId.get(b)!;

  // A long press opens the menu and must swallow the click that may follow. Android often sends no click, so the
  // flag also clears a moment after the finger lifts and on the next press, or the next tap would be lost.
  let longPressed = false;
  let lpClear = 0;
  const endPress = () => { clearTimeout(lpClear); if (longPressed) lpClear = window.setTimeout(() => { longPressed = false; }, 400); };
  buttons.forEach((b) => b.addEventListener('click', (e) => {
    if (longPressed) { longPressed = false; e.preventDefault(); return; }
    activate(appOf(b), b);
  }));

  const dots = () => buttons.forEach((b) => b.classList.toggle('running', windowsOf(appOf(b).id).length > 0));
  onChange(dots);
  dots();

  // Context menu: right-click, long-press, Shift+F10 or the menu key.
  const menuAt = (b: HTMLElement, x: number, y: number) => {
    dock.classList.add('dk-menu'); // the name label would peek out from behind the menu
    popup(menuFor(appOf(b), b), x, y, b);
  };
  const showLabels = () => dock.classList.remove('dk-menu');
  dock.addEventListener('pointerleave', showLabels);
  document.addEventListener('pointerdown', showLabels); // a right-click's contextmenu comes after its pointerdown
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') showLabels(); });
  const menuBelow = (b: HTMLElement) => {
    const r = b.getBoundingClientRect();
    menuAt(b, r.left + r.width / 2, r.top);
  };
  dock.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const b = (e.target as Element).closest<HTMLElement>('[data-dock]');
    if (b && !longPressed) menuAt(b, e.clientX, e.clientY);
  });
  let press = 0;
  const cancel = () => clearTimeout(press);
  dock.addEventListener('pointerdown', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-dock]');
    if (!b || e.pointerType !== 'touch') return;
    clearTimeout(lpClear);
    longPressed = false;
    press = window.setTimeout(() => { longPressed = true; menuBelow(b); }, 500);
  });
  ['pointerup', 'pointercancel', 'pointermove'].forEach((t) => dock.addEventListener(t, (e) => {
    if (t === 'pointermove' && (e as PointerEvent).pointerType !== 'touch') return;
    cancel();
    if (t !== 'pointermove') endPress();
  }));

  // Keyboard: one tab stop, arrows move, Enter and Space click (native on buttons).
  const focusAt = (i: number) => {
    const n = Math.max(0, Math.min(buttons.length - 1, i));
    buttons.forEach((b, j) => { b.tabIndex = j === n ? 0 : -1; });
    buttons[n].focus();
  };
  dock.addEventListener('keydown', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-dock]');
    if (!b) return;
    const i = buttons.indexOf(b as HTMLButtonElement);
    if (e.key === 'ArrowRight') { e.preventDefault(); focusAt(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); focusAt(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusAt(0); }
    else if (e.key === 'End') { e.preventDefault(); focusAt(buttons.length - 1); }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); menuBelow(b); }
  });
  dock.addEventListener('focusin', (e) => {
    const i = buttons.indexOf((e.target as Element).closest('[data-dock]') as HTMLButtonElement);
    if (i >= 0) buttons.forEach((b, j) => { b.tabIndex = j === i ? 0 : -1; });
  });
  document.addEventListener('keydown', (e) => {
    // Ctrl+F3 is the Mac shortcut; Ctrl+Option+D is the one browsers leave alone.
    if ((e.key === 'F3' && e.ctrlKey) || (e.ctrlKey && e.altKey && e.code === 'KeyD')) {
      e.preventDefault();
      (buttons.find((b) => b.tabIndex === 0) ?? buttons[0]).focus();
    }
  });

  // Magnification follows the pointer along the dock. Targets are worked out from where the icons rest, so
  // growing icons never feed back into the maths (no jitter); the sizes ease towards their targets each frame.
  if (!calm && matchMedia('(hover: hover)').matches) {
    const cur = buttons.map(() => 1), goal = buttons.map(() => 1);
    let rest: number[] = [], raf = 0;
    const measure = () => {
      const r = dock.getBoundingClientRect();
      rest = buttons.map((b) => b.offsetLeft + b.offsetWidth / 2 - r.width / 2); // from the dock's centre
    };
    const frame = () => {
      raf = 0;
      let moving = false;
      cur.forEach((s, i) => {
        const next = Math.abs(goal[i] - s) < 0.002 ? goal[i] : s + (goal[i] - s) * 0.35;
        if (next !== s) { cur[i] = next; moving = true; }
        buttons[i].style.setProperty('--s', cur[i] === 1 ? '' : cur[i].toFixed(3));
        if (cur[i] === 1) buttons[i].style.removeProperty('--s');
      });
      if (moving) raf = requestAnimationFrame(frame);
    };
    const go = () => { if (!raf) raf = requestAnimationFrame(frame); };
    dock.addEventListener('pointerenter', () => { if (cur.every((s) => s === 1) || !rest.length) measure(); });
    dock.addEventListener('pointermove', (e) => {
      if (phone.matches || e.pointerType === 'touch') return;
      const r = dock.getBoundingClientRect();
      const x = e.clientX - (r.left + r.width / 2);
      if (cur.every((s) => s === 1)) measure();
      goal.forEach((_, i) => { goal[i] = bump(x - rest[i]); });
      go();
    });
    dock.addEventListener('pointerleave', () => { goal.fill(1); go(); });
  }
}
