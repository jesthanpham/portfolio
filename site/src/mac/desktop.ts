// The desktop icons, plus the click / double-click / keyboard selection model that the Finder window reuses.
import { open, reset } from './wm';
import { popup, type Item } from './menu';
import { getTheme, toggleTheme } from './theme';

export type SelKind = 'project' | 'resume' | 'folder';
export interface Sel { kind: SelKind; id: string }

const SOURCE = 'https://github.com/jesthanpham/portfolio';

/** What one click on an icon should do. Touch has no double-click, and a detail of 0 is a keyboard or screen reader "click". */
export function clickAction(pointerType: string | undefined, detail: number): 'select' | 'open' {
  if (pointerType === 'touch') return 'open';
  if (detail === 0 || detail >= 2) return 'open';
  return 'select';
}

type Rect = { left: number; top: number; width: number; height: number };

/**
 * Which item an arrow key moves to. Falls back to plain previous/next when there is no layout (jsdom, hidden windows).
 * Returns the same index when there is nowhere to go.
 */
export function navigate(rects: Rect[], from: number, key: string): number {
  const n = rects.length;
  if (!n) return -1;
  if (from < 0) return 0;
  const flat = rects.every((r) => !r.width && !r.height);
  const fwd = key === 'ArrowRight' || key === 'ArrowDown';
  if (flat) return Math.max(0, Math.min(n - 1, from + (fwd ? 1 : -1)));
  const cx = (r: Rect) => r.left + r.width / 2, cy = (r: Rect) => r.top + r.height / 2;
  const me = rects[from];
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const j = from + (fwd ? 1 : -1);
    return j >= 0 && j < n && Math.abs(cy(rects[j]) - cy(me)) < me.height / 2 ? j : from;
  }
  // Up and down: the nearest row in that direction, then the closest column in it.
  let best = from, bestRow = Infinity, bestCol = Infinity;
  rects.forEach((r, j) => {
    const dy = (cy(r) - cy(me)) * (fwd ? 1 : -1);
    if (dy < me.height / 2) return;
    const col = Math.abs(cx(r) - cx(me));
    if (dy < bestRow - 1 || (Math.abs(dy - bestRow) <= 1 && col < bestCol)) { best = j; bestRow = dy; bestCol = col; }
  });
  return best;
}

let hinted = false; // the "Double-click to open" hint shows once per visit
try { hinted = sessionStorage.getItem('mac-dblhint') === '1'; } catch { /* storage blocked */ }

export interface SelectionOpts {
  root: HTMLElement;
  items: () => HTMLElement[];
  open: (item: HTMLElement) => void;
  detail: (item: HTMLElement) => Sel;
  menu?: (item: HTMLElement) => Item[];
}
export interface Selection {
  select: (item: HTMLElement | null, focus?: boolean) => void;
  current: () => HTMLElement | null;
}

/** Click selects, double-click / Enter / tap opens, arrows move, Space quick-looks. Used by the desktop and the Finder. */
export function wireSelection(o: SelectionOpts): Selection {
  let cur: HTMLElement | null = null;
  let pointer = 'mouse';
  let timer = 0;
  const itemOf = (t: EventTarget | null) => o.items().find((i) => i.contains(t as Node)) ?? null;
  const clearHint = () => { clearTimeout(timer); o.root.querySelectorAll('.hint').forEach((h) => h.remove()); };

  const roving = () => {
    const all = o.items();
    const stop = cur && all.includes(cur) ? cur : all[0];
    for (const i of all) i.tabIndex = i === stop ? 0 : -1;
  };
  const select = (item: HTMLElement | null, focus = true) => {
    if (cur !== item) clearHint();
    cur = item;
    for (const i of o.items()) {
      i.classList.toggle('sel', i === item);
      i.setAttribute('aria-selected', String(i === item));
    }
    roving();
    if (item && focus) item.focus({ preventScroll: true });
  };
  const openItem = (item: HTMLElement) => { clearHint(); select(item, false); o.open(item); };
  const quickLook = (item: HTMLElement) => {
    select(item);
    document.dispatchEvent(new CustomEvent('quicklook', { detail: o.detail(item) }));
  };
  const hint = (item: HTMLElement) => {
    timer = window.setTimeout(() => {
      if (hinted || cur !== item || !item.isConnected) return;
      hinted = true;
      try { sessionStorage.setItem('mac-dblhint', '1'); } catch { /* ignore */ }
      const h = document.createElement('span');
      h.className = 'hint';
      h.setAttribute('aria-hidden', 'true');
      h.textContent = 'Double-click to open';
      item.append(h);
      timer = window.setTimeout(clearHint, 2600); // it must not linger once the pointer has moved on
    }, 900);
  };

  // The hint belongs to the pointer being on the item: it goes as soon as the pointer leaves it.
  o.root.addEventListener('pointerout', (e) => {
    const from = itemOf(e.target);
    if (from && !(e.relatedTarget && from.contains(e.relatedTarget as Node))) clearHint();
  });
  o.root.addEventListener('pointerdown', (e) => { pointer = e.pointerType || 'mouse'; });
  o.root.addEventListener('click', (e) => {
    const item = itemOf(e.target);
    if (!item) return;
    if (clickAction(pointer, e.detail) === 'open') { openItem(item); return; }
    select(item);
    clearHint();
    hint(item);
  });
  o.root.addEventListener('keydown', (e) => {
    const item = itemOf(e.target);
    if (!item || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter') { e.preventDefault(); openItem(item); }
    else if (e.key === ' ') { e.preventDefault(); quickLook(item); }
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const all = o.items();
      const next = navigate(all.map((i) => i.getBoundingClientRect()), all.indexOf(item), e.key);
      if (next >= 0) select(all[next]);
    }
  });
  // A held Space would otherwise click the button when it comes back up.
  o.root.addEventListener('keyup', (e) => { if (e.key === ' ' && itemOf(e.target)) e.preventDefault(); });
  o.root.addEventListener('contextmenu', (e) => {
    const item = itemOf(e.target);
    if (!item || !o.menu) return;
    e.preventDefault();
    select(item);
    popup(o.menu(item), e.clientX, e.clientY, item);
  });
  roving();
  return { select, current: () => cur };
}

let sel: Selection | null = null;
const KIND: Record<string, SelKind> = { resume: 'resume', folder: 'folder', project: 'project' };
const detailOf = (i: HTMLElement): Sel => ({ kind: KIND[i.dataset.kind ?? ''] ?? 'folder', id: i.dataset.id ?? '' });

/** The desktop icon that is selected right now. Not used by the app yet (Quick Look listens for the `quicklook` event); kept for it and for tests. */
export function selected(): Sel | null {
  const c = sel?.current();
  return c ? detailOf(c) : null;
}

function copy(text: string) {
  try { void navigator.clipboard.writeText(text).catch(() => {}); } catch { /* clipboard blocked */ }
}

export function initDesktop() {
  const desk = document.getElementById('desk')!;
  const icons = desk.querySelector<HTMLElement>('.icons')!;
  const items = () => [...icons.querySelectorAll<HTMLElement>('[data-kind]')];
  const go = (i: HTMLElement) => open(i.dataset.id!);

  sel = wireSelection({
    root: icons,
    items,
    open: go,
    detail: detailOf,
    menu: (i) => [
      { label: 'Open', run: () => go(i) },
      ...(i.dataset.kind === 'resume'
        ? ['sep' as const, { label: 'Copy Link', run: () => copy(new URL('/Benz_Pham_Resume.pdf', location.origin).href) }]
        : []),
      'sep',
      { label: 'Get Info', disabled: true },
    ],
  });

  // Click on bare desktop or on a window leaves the icons unselected.
  desk.addEventListener('pointerdown', (e) => {
    const t = e.target as Element;
    if (t === desk || t === icons || t.closest('.w')) sel!.select(null, false);
  });
  desk.addEventListener('contextmenu', (e) => {
    if (e.target !== desk && e.target !== icons) return; // icons are handled above; windows keep the browser menu
    e.preventDefault();
    sel!.select(null, false);
    popup([
      { label: 'New Folder', disabled: true },
      'sep',
      { label: 'Put Windows Back', run: reset },
      { label: getTheme() === 'dark' ? 'Use Light Appearance' : 'Use Dark Appearance', run: toggleTheme },
      'sep',
      { label: 'View Source on GitHub', run: () => { window.open(SOURCE, '_blank', 'noopener'); } },
    ], e.clientX, e.clientY, null);
  });
}
