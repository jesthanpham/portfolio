// Spotlight search: Cmd/Ctrl+K or "/" opens a panel that finds projects, windows, links and actions.
import './spotlight.css';
import { PROJECTS, type Project } from '../projects/content';
import { getTheme, toggleTheme } from './theme';
import { open as openWin, reset } from './wm';

export type Kind = 'Projects' | 'Windows' | 'Links' | 'Actions';
export interface Item { id: string; title: string; subtitle: string; kind: Kind; keywords: string; run: () => void; icon?: string }

const KINDS: Kind[] = ['Projects', 'Windows', 'Links', 'Actions'];
const MAX = 8;
const GITHUB = 'https://github.com/jesthanpham';
const LINKEDIN = 'https://www.linkedin.com/in/benzjpham/';
const EMAIL = 'mailto:benzjpham@gmail.com';

const isDark = () => getTheme() === 'dark';
export { toggleTheme }; // kept for old imports; the real one lives in theme.ts
const link = (url: string) => () => {
  if (url.startsWith('mailto:')) location.href = url;
  else window.open(url, '_blank', 'noopener');
};

export function buildIndex(projects: Project[]): Item[] {
  const items: Item[] = projects.map((p) => ({
    id: p.id, title: p.name, kind: 'Projects',
    subtitle: p.built.slice(0, 2).map((b) => b.name).join(', '),
    keywords: [p.name, p.what, ...p.how, ...p.built.map((b) => b.name)].join(' ').toLowerCase(),
    run: () => openWin(p.id),
  }));
  const win = (id: string, title: string, subtitle: string, keywords: string): Item =>
    ({ id, title, subtitle, kind: 'Windows', keywords, run: () => openWin(id) });
  items.push(
    win('about', 'About Me', 'Window', 'about me benz pham bio intro'),
    win('resume', 'Resume', 'PDF', 'resume cv pdf experience'),
    win('contact', 'Contact', 'Window', 'contact email reach hire'),
    win('music', 'Music', 'Window', 'music albums listening songs apple music'),
    win('hevy', 'Hevy', 'Window', 'hevy gym workout split routine lifting exercise fitness'),
    win('terminal', 'Terminal', 'Window', 'terminal shell command line'),
    win('finder', 'Projects', 'Finder', 'projects finder work folder'),
    { id: 'github', title: 'GitHub', subtitle: 'github.com/jesthanpham', kind: 'Links', keywords: 'github code repositories git', run: link(GITHUB) },
    { id: 'linkedin', title: 'LinkedIn', subtitle: 'linkedin.com/in/benzjpham', kind: 'Links', keywords: 'linkedin profile network', run: link(LINKEDIN) },
    { id: 'email', title: 'Email', subtitle: 'benzjpham@gmail.com', kind: 'Links', keywords: 'email mail message gmail', run: link(EMAIL) },
    { id: 'reset', title: 'Put Windows Back', subtitle: 'Action', kind: 'Actions', keywords: 'reset windows restore tidy', run: () => reset() },
    { id: 'theme', title: isDark() ? 'Switch to Light Mode' : 'Switch to Dark Mode', subtitle: 'Action', kind: 'Actions', keywords: 'dark light mode theme appearance', run: toggleTheme },
  );
  return items;
}

export function search(index: Item[], query: string): Item[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const q = terms.join(' ');
  const scored: { it: Item; s: number; n: number }[] = [];
  index.forEach((it, n) => {
    const t = it.title.toLowerCase(), k = it.keywords.toLowerCase();
    if (!terms.every((w) => t.includes(w) || k.includes(w))) return;
    // Title matches always beat keyword-only matches (tier 4).
    const s = t.startsWith(q) ? 0 : t.split(/\s+/).some((w) => w.startsWith(terms[0])) ? 1 : terms.every((w) => t.includes(w)) ? 2 : terms.some((w) => t.includes(w)) ? 3 : 4;
    scored.push({ it, s, n });
  });
  return scored.sort((a, b) => a.s - b.s || a.n - b.n).slice(0, MAX).map((x) => x.it);
}

let root: HTMLElement, input: HTMLInputElement, list: HTMLElement, panel: HTMLElement;
let index: Item[] = [];
let shown: Item[] = [];
let sel = 0;
let returnTo: HTMLElement | null = null;

const SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';

function render() {
  const q = input.value.trim();
  list.replaceChildren();
  list.hidden = !q;
  input.setAttribute('aria-expanded', String(!!q));
  input.removeAttribute('aria-activedescendant');
  shown = [];
  if (!q) return;
  const found = search(index, q);
  if (!found.length) {
    const li = document.createElement('li');
    li.className = 'spot-none'; li.textContent = 'No Results';
    li.setAttribute('role', 'presentation');
    list.append(li);
    return;
  }
  // As in macOS: the single best result first under "Top Hit", then the rest grouped by kind (still in score order).
  const addRow = (it: Item) => {
    const n = shown.push(it) - 1;
    const li = document.createElement('li');
    li.className = 'spot-row'; li.id = `spot-opt-${n}`;
    li.setAttribute('role', 'option');
    const ic = document.createElement('span');
    ic.className = 'ic';
    if (it.icon) { const im = document.createElement('img'); im.src = it.icon; im.alt = ''; ic.append(im); }
    else ic.textContent = it.title[0];
    const t = document.createElement('span'); t.className = 't'; t.textContent = it.title;
    const s = document.createElement('span'); s.className = 's'; s.textContent = it.subtitle;
    li.append(ic, t, s);
    li.addEventListener('mousemove', () => { if (sel !== n) select(n); });
    li.addEventListener('click', () => choose(n));
    list.append(li);
  };
  const heading = (text: string) => {
    const h = document.createElement('li');
    h.className = 'spot-h'; h.textContent = text; h.setAttribute('role', 'presentation');
    list.append(h);
  };
  heading('Top Hit');
  addRow(found[0]);
  const rest = found.slice(1);
  for (const kind of KINDS) {
    const group = rest.filter((i) => i.kind === kind);
    if (!group.length) continue;
    heading(kind);
    group.forEach(addRow);
  }
  select(0);
}

function select(n: number) {
  if (!shown.length) return;
  sel = (n + shown.length) % shown.length;
  list.querySelectorAll<HTMLElement>('.spot-row').forEach((r, i) => r.setAttribute('aria-selected', String(i === sel)));
  input.setAttribute('aria-activedescendant', `spot-opt-${sel}`);
  list.querySelector<HTMLElement>(`#spot-opt-${sel}`)?.scrollIntoView?.({ block: 'nearest' });
}

function choose(n: number) {
  const it = shown[n];
  if (!it) return;
  closeSpotlight(false);
  it.run();
}

export const isOpen = () => !!root && !root.hidden;

export function openSpotlight() {
  if (!root || isOpen()) return;
  document.dispatchEvent(new CustomEvent('overlay', { detail: 'spotlight' }));
  returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  index = buildIndex(PROJECTS); // rebuilt so the theme label is current
  input.value = '';
  render();
  root.hidden = false;
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  panel.classList.remove('spot-anim');
  if (!reduce) { void panel.offsetWidth; panel.classList.add('spot-anim'); }
  input.focus({ preventScroll: true });
}

export function closeSpotlight(restore = true) {
  if (!root || !isOpen()) return;
  root.hidden = true;
  input.value = '';
  if (restore && returnTo && document.contains(returnTo)) returnTo.focus({ preventScroll: true });
  returnTo = null;
}

export const toggleSpotlight = () => (isOpen() ? closeSpotlight() : openSpotlight());

export function initSpotlight() {
  if (root) return;
  root = document.createElement('div');
  root.className = 'spot'; root.hidden = true;
  panel = document.createElement('div');
  panel.className = 'spot-panel';
  const bar = document.createElement('div');
  bar.className = 'spot-bar'; bar.innerHTML = SVG;
  input = document.createElement('input');
  input.className = 'spot-in'; input.type = 'text';
  input.placeholder = 'Spotlight Search'; input.setAttribute('aria-label', 'Spotlight Search');
  input.autocomplete = 'off'; input.spellcheck = false;
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', 'spot-list');
  input.setAttribute('aria-autocomplete', 'list');
  bar.append(input);
  list = document.createElement('ul');
  list.className = 'spot-list'; list.id = 'spot-list'; list.hidden = true;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Results');
  panel.append(bar, list);
  root.append(panel);
  document.body.append(root);

  document.addEventListener('overlay', (e) => { if ((e as CustomEvent).detail !== 'spotlight') closeSpotlight(false); });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (input.value) { input.value = ''; render(); } else closeSpotlight(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); select(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
  });
  root.addEventListener('mousedown', (e) => { if (!panel.contains(e.target as Node)) { e.preventDefault(); closeSpotlight(); } });
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    // Cmd+K always toggles. Ctrl+K is "kill line" inside a text field, so there it is left alone.
    const chord = (e.metaKey || (e.ctrlKey && !typing)) && !e.altKey && !e.getModifierState?.('AltGraph') && e.key.toLowerCase() === 'k';
    if (chord) { e.preventDefault(); toggleSpotlight(); }
    else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !typing) { e.preventDefault(); openSpotlight(); }
    else if (e.key === 'Escape' && isOpen()) closeSpotlight();
  });
}
