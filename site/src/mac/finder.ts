// The Finder window: toolbar controls (back/forward, view switcher), icon and list views, status bar, and item selection.
import { PROJECTS } from '../projects/content';
import { projectLink } from './projects';
import { wireSelection, type Selection, type Sel } from './desktop';
import { open } from './wm';
import { phone } from './dom';

export type View = 'icon' | 'list';

const CHEV = (d: string) => `<svg viewBox="0 0 8 12" width="8" height="12" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const GRID = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="2" width="5" height="5" rx="1.2"/><rect x="9" y="2" width="5" height="5" rx="1.2"/><rect x="2" y="9" width="5" height="5" rx="1.2"/><rect x="9" y="9" width="5" height="5" rx="1.2"/></svg>';
const LIST = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M2.5 4h1M6 4h7.5M2.5 8h1M6 8h7.5M2.5 12h1M6 12h7.5"/></svg>';

let sel: Selection | null = null;

/** The Finder item that is selected right now. Not used by the app yet (Quick Look listens for the `quicklook` event); kept for it and for tests. */
export function selected(): Sel | null {
  const c = sel?.current();
  return c ? { kind: 'project', id: c.dataset.id ?? '' } : null;
}

const btn = (cls: string, label: string, html: string, pressed?: boolean) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.innerHTML = html;
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  return b;
};

function copy(text: string) {
  try { void navigator.clipboard.writeText(text).catch(() => {}); } catch { /* clipboard blocked */ }
}

export function initFinder() {
  const w = document.getElementById('w-finder')!;
  const main = w.querySelector<HTMLElement>('.finder')!;
  const grid = w.querySelector<HTMLElement>('#grid')!;
  const stat = w.querySelector<HTMLElement>('#fstat');
  const items = () => [...grid.querySelectorAll<HTMLElement>('[data-kind="project"]')];

  // Toolbar: lives in the window's title bar when the window manager has made one.
  const nav = document.createElement('div');
  nav.className = 'fnav';
  nav.append(btn('fb', 'Back', CHEV('M6.5 1.5 2 6l4.5 4.5')), btn('fb', 'Forward', CHEV('M1.5 1.5 6 6l-4.5 4.5')));
  nav.querySelectorAll('button').forEach((b) => { (b as HTMLButtonElement).disabled = true; });
  const seg = document.createElement('div');
  seg.className = 'fview';
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'View');
  const bi = btn('fv', 'as Icons', GRID), bl = btn('fv', 'as List', LIST);
  seg.append(bi, bl);
  const bar = w.querySelector<HTMLElement>('.tb');
  if (bar) bar.append(nav, seg);
  else {
    const row = document.createElement('div');
    row.className = 'ftool';
    row.append(nav, seg);
    w.querySelector('.fmain')?.prepend(row);
  }

  const setView = (v: View) => {
    main.dataset.view = v;
    bi.setAttribute('aria-pressed', String(v === 'icon'));
    bl.setAttribute('aria-pressed', String(v === 'list'));
  };
  bi.addEventListener('click', () => setView('icon'));
  bl.addEventListener('click', () => setView('list'));
  setView(phone.matches ? 'list' : 'icon');

  const n = items().length;
  if (stat) stat.textContent = `${n} ${n === 1 ? 'item' : 'items'}`;

  const go = (i: HTMLElement) => open(i.dataset.id!);
  const look = (i: HTMLElement) => document.dispatchEvent(new CustomEvent('quicklook', { detail: { kind: 'project', id: i.dataset.id! } }));
  sel = wireSelection({
    root: grid,
    items,
    open: go,
    detail: (i) => ({ kind: 'project', id: i.dataset.id! }),
    menu: (i) => {
      const p = PROJECTS.find((x) => x.id === i.dataset.id);
      const link = p && projectLink(p);
      return [
        { label: 'Open', run: () => go(i) },
        { label: 'Quick Look', run: () => look(i) },
        'sep',
        { label: 'Copy Link', disabled: !link, run: () => link && copy(link) },
      ];
    },
  });

  // Clicking empty space in the window deselects.
  w.querySelector('.fbody')?.addEventListener('pointerdown', (e) => {
    const t = e.target as Element;
    if (t === grid || t.classList.contains('fbody')) sel!.select(null, false);
  });
}
