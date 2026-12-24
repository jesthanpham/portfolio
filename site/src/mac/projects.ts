// Project windows and their Finder items, built from the shared project content.
import { browse } from './safari';
import { PROJECTS, type Project } from '../projects/content';
import { $, el } from './dom';
import folder from './local/folder.png';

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
  // A live site goes first, shown as its plain address. It opens in the Safari window; the href stays for middle-click.
  const links = el('p', 'plinks');
  for (const l of p.links) {
    const site = l.label === 'Open site';
    const a = el('a', '', site ? new URL(l.href).host : l.label) as HTMLAnchorElement;
    a.href = l.href;
    a.target = '_blank';
    a.rel = 'noopener';
    if (!site) { links.append(a); continue; }
    a.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); browse(l.href, p.name); });
    const top = el('p', 'psite');
    top.append(a);
    body.prepend(top);
  }
  body.append(el('h3', '', 'What it is'), el('p', '', p.what), el('h3', '', 'How it works'), how, el('h3', '', 'Built with'), built, links);
  w.append(body);
  return w;
}

export function initProjects() {
  const grid = $('#grid');
  grid.replaceChildren(); // drops the plain links served for search engines (index.html)
  for (const p of PROJECTS) {
    $('#desk').append(projectWindow(p));
    // Finder items open with a double-click (see finder.ts), so no data-open here.
    const icon = el('button', 'fi') as HTMLButtonElement;
    icon.type = 'button';
    icon.setAttribute('role', 'option');
    icon.setAttribute('aria-selected', 'false');
    icon.dataset.kind = 'project';
    icon.dataset.id = p.id;
    const img = new Image();
    img.src = folder;
    img.alt = '';
    icon.append(img, el('span', 'nm', p.name), el('span', 'sub', p.built.slice(0, 2).map((t) => t.name).join(', ')), el('span', 'bw', p.built.map((t) => t.name).join(', ')));
    grid.append(icon);
  }
}
