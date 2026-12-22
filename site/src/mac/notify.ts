import './notify.css';
import { el } from './dom';
import { open } from './wm';

type Opts = { title: string; body: string; icon?: string; app?: string; action?: () => void; timeout?: number };

const MAX = 3;
const OUT = 350;
let stack: HTMLElement | undefined;
const live: Array<() => void> = [];

export function initNotify() {
  if (stack?.isConnected) return stack;
  stack = el('div', 'nstack');
  // One live region that exists before any banner does, so screen readers announce what is added to it.
  stack.setAttribute('role', 'status');
  stack.setAttribute('aria-live', 'polite');
  document.body.append(stack);
  return stack;
}

export function notify(opts: Opts): () => void {
  const host = initNotify();
  while (live.length >= MAX) live[0]();

  const box = el('div', 'nb');

  const inner: HTMLElement[] = [];
  if (opts.icon) {
    const img = el('img', 'nb-icon') as HTMLImageElement;
    img.src = opts.icon;
    img.alt = '';
    inner.push(img);
  }
  const text = el('div', 'nb-text');
  const head = el('div', 'nb-head');
  head.append(el('span', '', opts.app ?? ''), el('span', '', 'now'));
  text.append(head, el('span', 'nb-title', opts.title), el('span', 'nb-msg', opts.body));
  inner.push(text);

  let body: HTMLElement;
  if (opts.action) {
    body = el('button', 'nb-body');
    (body as HTMLButtonElement).type = 'button';
  } else body = el('div', 'nb-body');
  body.append(...inner);

  const close = el('button', 'nb-x', '\u00d7') as HTMLButtonElement;
  close.type = 'button';
  close.setAttribute('aria-label', 'Close notification');
  box.append(body, close);
  host.append(box);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let left = opts.timeout ?? 6000;
  let started = 0;
  let gone = false;

  const start = () => { clearTimeout(timer); started = Date.now(); timer = setTimeout(dismiss, left); };
  const pause = () => { if (!timer) return; clearTimeout(timer); timer = undefined; left = Math.max(0, left - (Date.now() - started)); };

  function dismiss() {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    const i = live.indexOf(dismiss);
    if (i >= 0) live.splice(i, 1);
    box.classList.remove('nb-in');
    box.classList.add('nb-out');
    setTimeout(() => box.remove(), OUT);
  }
  live.push(dismiss);

  if (opts.action) body.addEventListener('click', () => { const a = opts.action!; dismiss(); a(); });
  close.addEventListener('click', (e) => { e.stopPropagation(); dismiss(); });
  box.addEventListener('mouseenter', pause);
  box.addEventListener('mouseleave', () => { if (!gone && !box.matches(':focus-within')) start(); });
  box.addEventListener('focusin', pause);
  box.addEventListener('focusout', () => { if (!gone && !box.matches(':hover')) start(); });

  start();
  // next frame-ish: let the start state paint before sliding in
  setTimeout(() => box.classList.add('nb-in'), 16);
  return dismiss;
}

/** Two banners, once per tab session, shortly after the desktop is ready: what I'm looking for (opens Contact), then how to get around (opens Projects). */
export function greet(icon?: string) {
  try { if (sessionStorage.getItem('greeted')) return; sessionStorage.setItem('greeted', '1'); } catch { /* private mode: still show once per load */ }
  setTimeout(() => {
    notify({ app: 'Benz Pham', title: 'Looking for Summer 2027 Internships', body: 'Software or data engineering. Click to get in touch.', icon, action: () => open('contact') });
  }, 1800);
  setTimeout(() => {
    notify({ app: 'Benz Pham', title: 'Pro tip', body: 'Double-click a project folder to open it. The magnifying glass up top searches.', icon, action: () => open('finder') });
  }, 2600);
}
