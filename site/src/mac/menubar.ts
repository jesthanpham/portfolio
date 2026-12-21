// Menu bar: Apple, app name, File Edit View Go Window Help on the left; Spotlight, Control Center and the clock on the right.
// The dropdowns are built by ./menu each time they open, so they always reflect what is on the desktop right now.
import apple from './local/apple.svg?raw';
import { PROJECTS } from '../projects/content';
import { app } from './apps';
import { buildMenu, focusFirst, type Item } from './menu';
import { notify } from './notify';
import { toggleSpotlight } from './spotlight';
import { getTheme, setTheme } from './theme';
import { initControlCenter } from './controlcenter';
import { KEYS, closeFront, cycle, frontApp, minimise, minimiseFront, onChange, open, openWindows, quit, reset, topmost, zoomFront } from './wm';

const GITHUB = 'https://github.com/jesthanpham';
const LINKEDIN = 'https://www.linkedin.com/in/benzjpham/';
const RESUME = '/Benz_Pham_Resume.pdf';

const GLYPH_SEARCH = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="6.8" cy="6.8" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m10.4 10.4 3.8 3.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const GLYPH_CC = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1.2" y="2.2" width="13.6" height="5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="11.2" cy="4.7" r="1.5" fill="currentColor"/><rect x="1.2" y="8.8" width="13.6" height="5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="4.8" cy="11.3" r="1.5" fill="currentColor"/></svg>';

const idOfWin = (w: HTMLElement) => w.id.replace(/^w-/, '');
const link = (url: string) => () => { window.open(url, '_blank', 'noopener'); };
const frontId = (): string | undefined => frontApp();

function copySelection() {
  const text = getSelection()?.toString() ?? '';
  if (!text) return;
  const old = () => { try { document.execCommand('copy'); } catch { /* nothing to do */ } };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(old);
  else old();
}
function selectAll() {
  const w = topmost();
  if (!w) return;
  const range = document.createRange();
  range.selectNodeContents(w.querySelector('.c, .panes') ?? w);
  const s = getSelection();
  s?.removeAllRanges();
  s?.addRange(range);
}
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { /* the browser said no */ }
}
function download(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = url.split('/').pop()!;
  document.body.append(a);
  a.click();
  a.remove();
}

/** What each menu holds. Called every time a menu opens. */
export const MENUS: Record<string, () => Item[]> = {
  apple: () => [
    { label: 'About This Mac', run: () => open('about') },
    'sep',
    { label: 'System Settings…', disabled: true },
    'sep',
    { label: 'Put Windows Back', run: reset },
    'sep',
    { label: 'Restart…', run: () => { try { sessionStorage.removeItem('booted'); } catch { /* private mode */ } location.reload(); } },
    { label: 'Lock Screen', disabled: true },
  ],
  app: () => {
    const id = frontId() ?? 'finder';
    const a = app(id);
    const mine = openWindows().filter((w) => w.dataset.app === id);
    return [
      { label: `About ${a.name}`, run: () => open(a.main) },
      'sep',
      { label: `Hide ${a.name}`, disabled: id === 'finder' || !mine.length, run: () => mine.forEach((w) => void minimise(w)) },
      { label: `Quit ${a.name}`, shortcut: KEYS.quit.label, disabled: id === 'finder', run: () => quit(id) },
    ];
  },
  file: () => [
    { label: 'New Finder Window', run: () => open('finder') },
    { label: 'Open Resume', run: () => open('resume') },
    'sep',
    { label: 'Close Window', shortcut: KEYS.close.label, disabled: !topmost(), run: closeFront },
    'sep',
    { label: 'Download Resume', run: () => download(RESUME) },
  ],
  edit: () => {
    const picked = !!getSelection()?.toString();
    return [
      { label: 'Undo', shortcut: '⌘Z', disabled: true },
      { label: 'Redo', shortcut: '⇧⌘Z', disabled: true },
      'sep',
      { label: 'Cut', shortcut: '⌘X', disabled: true },
      { label: 'Copy', shortcut: '⌘C', disabled: !picked, run: copySelection },
      { label: 'Paste', shortcut: '⌘V', disabled: true },
      'sep',
      { label: 'Select All', shortcut: '⌘A', disabled: !topmost(), run: selectAll },
    ];
  },
  view: () => [
    { label: document.fullscreenElement ? 'Exit Full Screen' : 'Enter Full Screen', disabled: document.fullscreenEnabled === false, run: () => void fullscreen() },
    'sep',
    { label: 'Appearance', submenu: [
      { label: 'Light', checked: getTheme() === 'light', radio: true, run: () => setTheme('light') },
      { label: 'Dark', checked: getTheme() === 'dark', radio: true, run: () => setTheme('dark') },
    ] },
  ],
  go: () => [
    { label: 'About Me', run: () => open('about') },
    { label: 'Projects', run: () => open('finder') },
    { label: 'Resume', run: () => open('resume') },
    { label: 'Contact', run: () => open('contact') },
    { label: 'Terminal', run: () => open('terminal') },
    { label: 'Music', run: () => open('music') },
    { label: 'Hevy', run: () => open('hevy') },
    'sep',
    ...PROJECTS.map((p): Item => ({ label: p.name, run: () => open(p.id) })),
    'sep',
    { label: 'GitHub', run: link(GITHUB) },
    { label: 'LinkedIn', run: link(LINKEDIN) },
  ],
  window: () => {
    const key = topmost();
    const list = openWindows().slice().sort((a, b) => (a.dataset.title ?? '').localeCompare(b.dataset.title ?? ''));
    return [
      { label: 'Minimise', shortcut: KEYS.minimise.label, disabled: !key, run: minimiseFront },
      { label: 'Zoom', shortcut: KEYS.zoom.label, disabled: !key, run: zoomFront },
      { label: 'Cycle Through Windows', shortcut: KEYS.cycle.label, disabled: list.length < 2, run: () => cycle() },
      'sep',
      { label: 'Bring All to Front', disabled: true },
      ...(list.length ? ['sep' as const] : []),
      ...list.map((w): Item => ({ label: w.dataset.title ?? idOfWin(w), checked: w.classList.contains('front'), radio: true, run: () => open(idOfWin(w)) })),
    ];
  },
  help: () => [
    { label: 'Keyboard Shortcuts', run: shortcuts },
    { label: 'View Source on GitHub', run: link(GITHUB) },
  ],
};

function shortcuts() {
  notify({
    title: 'Keyboard Shortcuts',
    body: ['Spotlight: ⌘K or /', `Close window: ${KEYS.close.label}`, `Minimise: ${KEYS.minimise.label}`, `Zoom: ${KEYS.zoom.label}`, `Next window: ${KEYS.cycle.label}`, `Quit app: ${KEYS.quit.label}`, 'Menu bar: Ctrl F2'].join('  ·  '),
    timeout: 15000,
  });
}

let teardown: (() => void) | undefined;

export function initMenubar() {
  teardown?.();
  const ac = new AbortController();
  const on = { signal: ac.signal };
  teardown = () => { ac.abort(); menu?.remove(); };

  const bar = document.querySelector<HTMLElement>('.mb')!;
  const titles = [...bar.querySelectorAll<HTMLButtonElement>('[data-menu]')];
  const appleBtn = bar.querySelector<HTMLButtonElement>('[data-menu="apple"]')!;
  const appBtn = bar.querySelector<HTMLButtonElement>('[data-menu="app"]')!;
  appleBtn.innerHTML = apple;

  let openBtn: HTMLButtonElement | undefined;
  let menu: HTMLElement | undefined;

  const shown = () => titles.filter((t) => getComputedStyle(t).display !== 'none');
  const rove = (t: HTMLElement) => titles.forEach((o) => { o.tabIndex = o === t ? 0 : -1; });
  rove(appleBtn);
  for (const t of titles) t.addEventListener('focus', () => rove(t));

  function closeMenus(refocus: boolean) {
    const was = openBtn;
    menu?.remove();
    menu = undefined;
    openBtn = undefined;
    for (const t of titles) { t.setAttribute('aria-expanded', 'false'); t.classList.remove('mb-on'); }
    if (refocus) was?.focus({ preventScroll: true });
  }

  function openMenu(btn: HTMLButtonElement, focus: boolean) {
    if (openBtn === btn && menu) { if (focus) focusFirst(menu); return; }
    closeMenus(false);
    const make = MENUS[btn.dataset.menu!];
    if (!make) return;
    const m = buildMenu(make(), () => closeMenus(false));
    m.classList.add('mm-bar');
    document.body.append(m);
    const b = btn.getBoundingClientRect(), w = m.getBoundingClientRect().width;
    m.style.left = `${Math.max(4, Math.min(b.left, innerWidth - w - 4))}px`;
    m.style.top = `${bar.getBoundingClientRect().bottom - 3}px`;
    menu = m;
    openBtn = btn;
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'menubar' }));
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('mb-on');
    if (focus) focusFirst(m);
  }

  for (const t of titles) {
    t.addEventListener('click', () => (openBtn === t ? closeMenus(false) : openMenu(t, false)));
    // With one menu open, sliding along the bar switches menus. Touch has no hover, so taps only.
    t.addEventListener('pointerenter', (e) => {
      if (openBtn && openBtn !== t && (e as PointerEvent).pointerType !== 'touch') openMenu(t, false);
    });
  }

  document.addEventListener('overlay', (e) => { if ((e as CustomEvent).detail !== 'menubar') closeMenus(false); }, on);
  document.addEventListener('pointerdown', (e) => {
    if (!openBtn) return;
    const t = e.target as Element;
    if (menu?.contains(t) || t.closest('[data-menu]')) return;
    closeMenus(false);
  }, { ...on, capture: true });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === 'F2') { e.preventDefault(); closeMenus(false); appleBtn.focus(); return; }
    const t = e.target instanceof Element ? (e.target.closest<HTMLButtonElement>('[data-menu]') ?? undefined) : undefined;
    const inMenu = !!menu?.contains(e.target as Node);
    if (openBtn && e.key === 'Escape') { e.preventDefault(); closeMenus(true); return; }
    if (!t && !inMenu) return;
    const here = t ?? openBtn!;
    const row = shown();
    const i = row.indexOf(here);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (i < 0 || !row.length) return;
      e.preventDefault();
      const next = row[(i + (e.key === 'ArrowRight' ? 1 : -1) + row.length) % row.length];
      if (openBtn) openMenu(next, true);
      else next.focus();
    } else if (t && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openMenu(t, true);
    } else if (t && e.key === 'ArrowUp') {
      e.preventDefault();
      openMenu(t, true);
      if (menu) focusFirst(menu, true);
    } else if (t && !openBtn && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      row[e.key === 'Home' ? 0 : row.length - 1]?.focus();
    }
  }, on);
  addEventListener('blur', () => closeMenus(false), on);
  addEventListener('resize', () => closeMenus(false), on);

  // [data-open="id"] anywhere on the page opens that window.
  document.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-open]');
    if (!b) return;
    closeMenus(false);
    open(b.dataset.open!);
  }, on);

  // The app name follows whichever window is in front.
  const renderApp = () => { appBtn.textContent = app(frontId()).name; };
  renderApp();
  onChange(renderApp);

  // Status items.
  const spot = bar.querySelector<HTMLElement>('#mb-spot');
  if (spot) { spot.innerHTML = GLYPH_SEARCH; spot.addEventListener('click', () => toggleSpotlight()); }
  const cc = bar.querySelector<HTMLElement>('#mb-cc');
  if (cc) { cc.innerHTML = GLYPH_CC; initControlCenter(cc); }

  // The clock changes once a minute, so wake up on the minute rather than every second.
  const clock = bar.querySelector<HTMLElement>('#clock')!;
  let timer: ReturnType<typeof setTimeout>;
  const tick = () => {
    const now = new Date();
    clock.textContent = `${now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')}  ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
    timer = setTimeout(tick, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
  };
  tick();
  ac.signal.addEventListener('abort', () => clearTimeout(timer));
}
