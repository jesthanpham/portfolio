// Safari window: shows the owner's live project sites inside the desktop. Only fixed, known URLs are ever loaded.
// Call initSafari() BEFORE wm initWindows() so the window manager adds the title bar and traffic lights.
import './safari.css';
import { PROJECTS } from '../projects/content';
import { $, el } from './dom';
import { open } from './wm';

interface Site { name: string; url: string; newTab: boolean; project: boolean }

/** Origins that refuse to be framed (x-frame-options / frame-ancestors). They open in a real tab instead.
 *  Checked with curl -sI: fighterprints.benzpham.com and noseetranspo.benzpham.com send neither header, so both frame fine. */
export const NEW_TAB_ONLY = new Set<string>(['https://github.com', 'https://www.linkedin.com']);

const SITES: Site[] = [
  ...PROJECTS.flatMap((p) => p.links.filter((l) => l.label === 'Open site').map((l) => ({ name: p.name, url: l.href, newTab: false, project: true }))),
  { name: 'GitHub', url: 'https://github.com/jesthanpham', newTab: true, project: false },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/in/benzjpham/', newTab: true, project: false },
];
const SLOW_MS = 8000;
const SVG = 'http://www.w3.org/2000/svg';

const originOf = (u: string) => { try { return new URL(u).origin; } catch { return ''; } };
const hostOf = (u: string) => { try { return new URL(u).host; } catch { return u; } };
const nameOf = (u: string) => SITES.find((s) => originOf(s.url) === originOf(u))?.name ?? hostOf(u);
const known = (u: string) => SITES.some((s) => originOf(s.url) === originOf(u));
const tabOnly = (u: string) => NEW_TAB_ONLY.has(originOf(u));

function icon(paths: string[], vb = 16): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', `0 0 ${vb} ${vb}`);
  s.setAttribute('aria-hidden', 'true');
  for (const d of paths) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}
const ARROW = ['M5 11 11 5', 'M6 5h5v5'];
const LOCK = ['M4 7V5.5a4 4 0 0 1 8 0V7h1v7H3V7zM5.5 7h5V5.5a2.5 2.5 0 0 0-5 0z'];

let hist: (string | null)[] = [null]; // null = start page
let pos = 0;
let nodes: { back: HTMLButtonElement; fwd: HTMLButtonElement; reload: HTMLButtonElement; addr: HTMLElement; addrText: HTMLElement; load: HTMLElement; slow: HTMLElement; frame: HTMLIFrameElement | null; start: HTMLElement; body: HTMLElement; bar: HTMLElement } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let titles: Record<string, string> = {};

const cur = () => hist[pos];

function openTab(url: string) { window.open(url, '_blank', 'noopener'); }

function stopLoading() {
  clearTimeout(timer);
  nodes?.load.classList.remove('on');
}

function show() {
  if (!nodes) return;
  const url = cur();
  const { back, fwd, reload, addr, addrText, frame, start, slow } = nodes;
  back.disabled = pos === 0;
  fwd.disabled = pos >= hist.length - 1;
  reload.disabled = !url;
  slow.hidden = true;
  stopLoading();
  addr.classList.toggle('sf-idle', !url);
  addrText.textContent = url ? hostOf(url) : 'Favourites';
  addr.querySelector('svg')!.style.display = url ? '' : 'none';
  start.hidden = !!url;
  if (url) {
    const f = ensureFrame()!;
    f.hidden = false;
    f.title = titles[url] ?? nameOf(url);
    load(url);
  } else if (frame) {
    frame.hidden = true;
    frame.removeAttribute('src');
  }
}

/** The iframe is made on the first visit, so the browser does not warn about its sandbox on page load. */
function ensureFrame(): HTMLIFrameElement | null {
  if (!nodes) return null;
  if (nodes.frame) return nodes.frame;
  const frame = el('iframe', 'sf-frame') as HTMLIFrameElement;
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('loading', 'lazy');
  frame.addEventListener('load', () => { if (cur()) { stopLoading(); nodes!.slow.hidden = true; } });
  nodes.start.before(frame);
  nodes.frame = frame;
  return frame;
}

function load(url: string) {
  if (!nodes) return;
  const { load: bar, slow } = nodes;
  const frame = ensureFrame()!;
  slow.hidden = true;
  bar.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => { slow.hidden = false; }, SLOW_MS);
  frame.src = url;
}

function go(url: string, title?: string) {
  if (!nodes) return;
  if (title) titles[url] = title;
  hist = hist.slice(0, pos + 1);
  if (hist[pos] !== url) { hist.push(url); pos = hist.length - 1; }
  show();
}

/** Opens (or fronts) Safari and loads one of the known sites. Frame-refusing sites open in a real tab. */
export function browse(url: string, title?: string) {
  if (tabOnly(url)) { openTab(url); return; }
  if (!known(url)) return;
  open('safari');
  go(url, title);
}

/** Back to the start page. */
export function home() {
  if (!nodes) return;
  if (cur() !== null) { hist = hist.slice(0, pos + 1); hist.push(null); pos = hist.length - 1; }
  show();
}

/** Icon path on each framed site that has one. */
export const FAVICONS: Record<string, string> = { 'fighterprints.benzpham.com': '/favicon.png' };

function tile(s: Site): HTMLButtonElement {
  const b = el('button', 'sf-tile') as HTMLButtonElement;
  b.type = 'button';
  const ico = el('span', 'sf-ico');
  const fav = FAVICONS[hostOf(s.url)]; // only sites known to have one, so a missing icon never logs a 404
  if (s.project && fav) {
    const letter = () => { ico.replaceChildren(); ico.classList.remove('sf-fav'); ico.classList.add('sf-plain'); ico.textContent = s.name[0]; };
    ico.classList.add('sf-fav');
    const i = new Image(32, 32);
    i.alt = ''; i.referrerPolicy = 'no-referrer';
    i.addEventListener('error', letter, { once: true });
    i.src = `https://${hostOf(s.url)}${fav}`;
    ico.append(i);
  } else {
    ico.classList.add('sf-plain');
    if (s.name === 'GitHub') ico.classList.add('sf-b');
    ico.textContent = s.name[0];
  }
  if (s.newTab) {
    const a = el('span', 'sf-arrow');
    a.append(icon(ARROW));
    ico.append(a);
    b.title = `Opens ${hostOf(s.url)} in a new tab`;
  }
  b.append(ico, el('span', 'sf-name', s.name), el('span', 'sf-host', hostOf(s.url)));
  b.addEventListener('click', () => { if (s.newTab || tabOnly(s.url)) openTab(s.url); else go(s.url, s.name); });
  return b;
}

function tool(label: string, paths: string[], act: () => void): HTMLButtonElement {
  const b = el('button') as HTMLButtonElement;
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(icon(paths));
  b.addEventListener('click', act);
  return b;
}

/** Builds the window and appends it to #desk. Run before wm initWindows(). */
export function initSafari() {
  hist = [null];
  pos = 0;
  titles = {};
  const w = el('section', 'w');
  w.id = 'w-safari';
  w.dataset.app = 'safari';
  w.dataset.title = 'Safari';
  w.dataset.minW = '420'; // a browser needs room for its toolbar and a page
  w.dataset.minH = '300';
  w.hidden = true;
  const c = el('div', 'c sf');

  const back = tool('Back', ['M10 3 5 8l5 5'], () => { if (pos > 0) { pos--; show(); } });
  const fwd = tool('Forward', ['M6 3l5 5-5 5'], () => { if (pos < hist.length - 1) { pos++; show(); } });
  const reload = tool('Reload', ['M13 8a5 5 0 1 1-1.6-3.7', 'M13 2.5v3h-3'], () => { const u = cur(); if (u) load(u); });
  const addr = el('div', 'sf-addr');
  addr.setAttribute('role', 'status');
  const addrText = el('span');
  addr.append(icon(LOCK), addrText);
  const out = tool('Open in New Tab', ARROW, () => { const u = cur(); if (u) openTab(u); });
  const load_ = el('div', 'sf-load');
  const bar = el('div', 'sf-tool');
  bar.append(back, fwd, reload, addr, out, load_);

  const slow = el('div', 'sf-slow');
  slow.hidden = true;
  const more = el('button', '', 'Open it in a new tab') as HTMLButtonElement;
  more.type = 'button';
  more.addEventListener('click', () => { const u = cur(); if (u) openTab(u); });
  slow.append(el('span', '', 'This site is taking a while.'), more);

  const start = el('div', 'sf-start');
  const grid = el('div', 'sf-grid');
  grid.append(...SITES.map(tile));
  start.append(el('h3', '', 'Favourites'), grid);

  c.append(slow, start);
  w.append(c);
  $('#desk').append(w);
  nodes = { back, fwd, reload, addr, addrText, load: load_, slow, frame: null, start, body: c, bar };
  c.prepend(bar); // moved into the title bar by mountSafariToolbar() once the window manager has built it
  show();
}

/** Moves the toolbar into the title bar row, right of the traffic lights, as Finder does. Run after wm initWindows(). */
export function mountSafariToolbar() {
  const tb = document.querySelector<HTMLElement>('#w-safari .tb');
  if (tb && nodes) tb.append(nodes.bar);
}
