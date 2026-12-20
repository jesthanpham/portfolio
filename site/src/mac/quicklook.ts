// Quick Look: select an item, press Space, get a floating preview. Space or Escape closes it.
import './quicklook.css';
import { PROJECTS } from '../projects/content';
import { calm, el } from './dom';
import folder from './local/folder.png';
import pdf from './local/pdf.png';
import { open } from './wm';

export type QuickLookDetail = { kind: 'project' | 'resume' | 'folder'; id: string };

const RESUME = '/Benz_Pham_Resume.pdf#view=FitH&navpanes=0&toolbar=0';

let panel: HTMLElement | null = null;
let current: QuickLookDetail | null = null;
let from: HTMLElement | null = null;
let openedAt = 0;
let closedAt = 0;

const isOpen = () => !!panel && !panel.hidden;
const typing = () => {
  const a = document.activeElement;
  return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || (a as HTMLElement).isContentEditable);
};

function img(src: string) {
  const i = new Image();
  i.src = src;
  i.alt = '';
  return i;
}

function build(): HTMLElement {
  const p = el('div', 'ql');
  p.hidden = true;
  p.setAttribute('role', 'dialog');
  p.setAttribute('aria-modal', 'false');
  p.setAttribute('aria-labelledby', 'ql-title');
  const bar = el('div', 'ql-bar');
  const x = el('button', 'ql-x', '×') as HTMLButtonElement;
  x.type = 'button';
  x.setAttribute('aria-label', 'Close Quick Look');
  x.addEventListener('click', () => closeQuickLook());
  const title = el('h2', 'ql-title');
  title.id = 'ql-title';
  const go = el('button', 'ql-open', 'Open') as HTMLButtonElement;
  go.type = 'button';
  go.addEventListener('click', () => {
    const d = current;
    closeQuickLook(false);
    if (!d) return;
    open(d.kind === 'project' ? d.id : d.kind === 'resume' ? 'resume' : 'finder');
  });
  bar.append(x, title, go);
  p.append(bar, el('div', 'ql-body'));
  document.body.append(p);
  return p;
}

function setTitle(p: HTMLElement, name: string, icon?: string) {
  const t = p.querySelector('.ql-title')!;
  t.replaceChildren();
  if (icon) t.append(img(icon));
  t.append(el('span', '', name));
}

function render(d: QuickLookDetail) {
  const p = panel!;
  const body = p.querySelector('.ql-body')!;
  body.replaceChildren();
  current = d;
  if (d.kind === 'project') {
    const pr = PROJECTS.find((x) => x.id === d.id);
    if (!pr) { body.append(el('p', 'ql-sub', 'Nothing to preview.')); setTitle(p, 'Quick Look'); return; }
    setTitle(p, pr.name);
    const info = el('div', 'ql-info');
    const pills = el('div', 'ql-pills');
    pills.append(...pr.built.map((t) => el('span', '', t.name)));
    const links = el('div', 'ql-links');
    for (const l of pr.links) {
      const a = el('a', '', l.label) as HTMLAnchorElement;
      a.href = l.href;
      a.target = '_blank';
      a.rel = 'noopener';
      links.append(a);
    }
    info.append(el('h3', '', pr.name), el('p', '', pr.what), el('h4', '', 'Built with'), pills, links);
    const wrap = el('div', 'ql-proj');
    wrap.append(img(folder), info);
    body.append(wrap);
  } else if (d.kind === 'resume') {
    setTitle(p, 'Benz_Pham_Resume.pdf', pdf);
    const f = el('iframe', 'ql-pdf') as HTMLIFrameElement;
    f.title = 'Benz Pham’s resume';
    f.src = RESUME; // only set once the panel is shown
    body.append(f);
  } else {
    setTitle(p, 'Projects');
    const info = el('div', 'ql-info');
    const list = el('ul');
    list.append(...PROJECTS.map((x) => el('li', '', x.name)));
    info.append(el('h3', '', 'Projects'), el('p', 'ql-sub', `${PROJECTS.length} items`), list);
    const wrap = el('div', 'ql-fold');
    wrap.append(img(folder), info);
    body.append(wrap);
  }
}

export function quickLook(d: QuickLookDetail) {
  if (!panel?.isConnected) panel = build();
  const wasOpen = isOpen();
  if (!wasOpen) {
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'quicklook' })); // closes other overlays first, so `from` is the real opener
    from = document.activeElement as HTMLElement | null;
  }
  render(d);
  panel.hidden = false;
  if (!wasOpen) {
    openedAt = Date.now();
    panel.classList.remove('ql-in');
    void panel.offsetWidth;
    if (!calm) panel.classList.add('ql-in');
  }
  (panel.querySelector('.ql-open') as HTMLElement).focus();
}

export function closeQuickLook(restore = true) {
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  panel.classList.remove('ql-in');
  panel.querySelector('.ql-body')!.replaceChildren(); // unloads the PDF
  closedAt = Date.now();
  current = null;
  const back = from;
  from = null;
  if (restore && back && back.isConnected) back.focus();
}

function step(dir: 1 | -1) {
  if (!current || current.kind !== 'project') return;
  const i = PROJECTS.findIndex((x) => x.id === current!.id);
  if (i < 0) return;
  render({ kind: 'project', id: PROJECTS[(i + dir + PROJECTS.length) % PROJECTS.length].id });
}

export function initQuickLook() {
  document.addEventListener('overlay', (e) => { if ((e as CustomEvent).detail !== 'quicklook') closeQuickLook(false); });
  document.addEventListener('quicklook', (e) => {
    const d = (e as CustomEvent<QuickLookDetail>).detail;
    if (d && (d.kind === 'project' || d.kind === 'resume' || d.kind === 'folder')) quickLook(d);
  });
  document.addEventListener('keydown', (e) => {
    if (!isOpen() || e.defaultPrevented) return;
    if (e.key === 'Escape') { e.preventDefault(); closeQuickLook(); }
    else if (e.key === ' ' && !typing() && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      // The Space that opened the panel may still be repeating.
      if (!e.repeat && Date.now() - openedAt > 250) closeQuickLook();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !typing()) {
      if (current?.kind === 'project') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
    }
  });
  // Stop the Space key-up from clicking whatever has focus (the Open button, or the item we return to).
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ' && (isOpen() || Date.now() - closedAt < 400) && !typing()) e.preventDefault();
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !panel!.contains(e.target as Node)) closeQuickLook(false);
  });
}
