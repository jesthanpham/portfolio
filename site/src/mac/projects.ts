// Project windows and their Finder items, built from the shared project content.
import { browse } from './safari';
import { PROJECTS, type Project } from '../projects/content';
import { $, el } from './dom';
import { isOpen, onChange, open, wins } from './wm';
import folder from './local/folder.png';
import { SHOTS } from './shots';

/** The project a link like benzpham.com/#payments-ledger points at. */
export const projectFromHash = (hash: string = location.hash) => PROJECTS.find((p) => `#${p.slug}` === hash)?.id;
/** The address that opens one project directly. */
export const projectLink = (p: Project) => new URL(`/#${p.slug}`, location.origin).href;

const DEMOS: Record<string, [label: string, cmd: string][]> = {
  ledger: [
    ['Pay Mia $5', 'bank pay sam mia 5'],
    ['Simulate a crash', 'bank pay sam mia 5 --crash'],
    ['Send it again', 'bank retry'],
    ['Try to rewrite history', 'bank sql "UPDATE entries SET amount_minor = 1"'],
    ['Try to cheat', 'bank cheat'],
  ],
  qpc: [
    ['Price a query', 'qpc estimate products-with-variants.graphql'],
    ['Price a wasteful one', 'qpc estimate too-expensive.graphql'],
  ],
};

function projectWindow(p: Project): HTMLElement {
  const w = el('section', 'w');
  w.id = `w-${p.id}`;
  w.dataset.title = p.name;
  w.dataset.app = 'finder'; // its dock icon
  w.hidden = true;
  const body = el('div', 'c pbody');
  body.tabIndex = 0;
  if (DEMOS[p.id]) {
    const chips = el('div', 'chips');
    for (const [label, cmd] of DEMOS[p.id]) {
      const b = el('button', '', label) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.cmd = b.title = cmd;
      chips.append(b);
    }
    body.append(el('h3', '', 'Try it'), chips);
  }
  const how = el('ul', 'phow');
  how.append(...p.how.map((h) => el('li', '', h)));
  const built = el('dl', 'pbuilt');
  for (const t of p.built) {
    const row = el('div');
    row.append(el('dt', '', t.name), el('dd', '', t.does));
    built.append(row);
  }
  // The proof first, then the ways in: the live site (it opens in the Safari window; the href stays for middle-click) and the code.
  const acts = el('p', 'pacts');
  for (const l of p.links) {
    const site = l.label === 'Open site';
    const a = el('a', site ? 'go' : '', l.label) as HTMLAnchorElement;
    a.href = l.href;
    a.target = '_blank';
    a.rel = 'noopener';
    acts.append(a);
    if (!site) continue;
    a.title = new URL(l.href).host;
    const visit = (e: MouseEvent) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); browse(l.href, p.name); };
    a.addEventListener('click', visit);
    if (SHOTS[p.id]) {
      const shot = el('a', 'pshot') as HTMLAnchorElement;
      shot.href = l.href;
      shot.target = '_blank';
      shot.rel = 'noopener';
      shot.setAttribute('aria-label', `Open ${p.name}`);
      const img = new Image(1200, 750);
      img.src = SHOTS[p.id];
      img.alt = `The ${p.name} site`;
      img.loading = 'lazy';
      shot.append(img);
      shot.addEventListener('click', visit);
      body.prepend(shot);
    }
  }
  const lead = el('p', 'plead', p.result);
  const shot = body.querySelector('.pshot');
  if (shot) shot.after(lead, acts);
  else body.prepend(lead, acts);
  body.append(el('h3', '', 'What it is'), el('p', '', p.what), el('h3', '', 'How it works'), how, el('h3', '', 'Built with'), built);
  w.append(body);
  return w;
}

export function initProjects() {
  const grid = $('#grid');
  grid.replaceChildren(); // drops the plain links served for search engines (index.html)
  for (const p of PROJECTS) {
    $('#desk').append(projectWindow(p));
    const icon = el('button', 'fi') as HTMLButtonElement;
    icon.type = 'button';
    icon.setAttribute('role', 'option');
    icon.setAttribute('aria-selected', 'false');
    icon.dataset.kind = 'project';
    icon.dataset.id = p.id;
    const img = new Image();
    img.src = folder;
    img.alt = '';
    icon.append(img, el('span', 'nm', p.name), el('span', 'sub', p.result));
    grid.append(icon);
  }
}

/** Each project has its own address: opening one puts it in the address bar, and a link to it opens that project. Call after the first layout. */
export function initProjectLinks() {
  const show = () => { const id = projectFromHash(); if (id) open(id); };
  show();
  addEventListener('hashchange', show);
  onChange(() => {
    const key = wins.find((w) => w.classList.contains('front') && isOpen(w));
    const p = PROJECTS.find((x) => key?.id === `w-${x.id}`);
    const want = p ? `#${p.slug}` : '';
    if (want === (projectFromHash() ? location.hash : '')) return;
    history.replaceState(null, '', want || location.pathname + location.search);
  });
}
