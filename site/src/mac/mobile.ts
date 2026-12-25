// Phones do not get the Mac desktop: it is a mouse-and-windows thing. They get one plain scrolling page with the same
// words: who I am, a big resume button, a card per project, then the rest of the note. The text is lifted from the
// desktop's own windows in index.html, so there is one copy of it.
import { PROJECTS, type Project } from '../projects/content';
import { el } from './dom';
import { initHevy } from './hevy';
import { initMusic } from './music';
import { SHOTS } from './shots';

const RESUME = '/Benz_Pham_Resume.pdf';
/** The projects with a demo in the terminal, which lives on the plain page a phone can use. */
const DEMO = new Set(['ledger', 'qpc']);

function link(text: string, href: string, cls = '') {
  const a = el('a', cls, text) as HTMLAnchorElement;
  a.href = href;
  if (/^https?:/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; }
  return a;
}

function card(p: Project): HTMLElement {
  const c = el('article', 'm-card');
  c.id = p.slug;
  const site = p.links.find((l) => l.label === 'Open site');
  if (site && SHOTS[p.id]) {
    const shot = link('', site.href, 'm-shot');
    shot.setAttribute('aria-label', `Open ${p.name}`);
    const img = new Image(1200, 750);
    img.src = SHOTS[p.id];
    img.alt = `The ${p.name} site`;
    img.loading = 'lazy';
    shot.append(img);
    c.append(shot);
  }
  const more = el('details');
  const how = el('ul');
  how.append(...p.how.map((h) => el('li', '', h)));
  more.append(el('summary', '', 'How it works'), how, el('p', 'm-built', `Built with ${p.built.map((t) => t.name).join(', ')}.`));
  const acts = el('p', 'm-acts');
  acts.append(...p.links.map((l) => link(l.label, l.href, l.label === 'Open site' ? 'go' : '')));
  if (DEMO.has(p.id)) acts.prepend(link('Try the demo', '/classic.html', 'go'));
  c.append(el('h3', '', p.name), el('p', 'm-result', p.result), el('p', '', p.what), more, acts);
  return c;
}

export function initMobile() {
  const about = document.querySelector<HTMLElement>('#w-about .about')!;
  const bio = about.querySelector<HTMLElement>('.bio')!;
  const page = el('main', 'm');

  const top = el('header', 'm-top');
  const resume = link('Resume', RESUME, 'm-cta');
  const ways = el('nav', 'm-ways');
  ways.setAttribute('aria-label', 'Contact');
  for (const a of document.querySelectorAll<HTMLAnchorElement>('#w-contact .cards a')) {
    const name = a.closest('dd')?.previousElementSibling?.textContent ?? a.textContent ?? '';
    ways.append(link(name, a.href));
  }
  top.append(bio.querySelector('.me')!, bio.querySelector('h1')!, ...bio.querySelectorAll('.sub'), resume, ways);

  const projects = el('section');
  projects.append(el('h2', '', 'Projects'), ...PROJECTS.map(card));

  const note = el('section', 'm-note');
  note.append(el('h2', '', 'About me'), ...[...about.children].filter((n) => n !== bio && !n.classList.contains('desk-only')));

  // Music and the gym routine come across as they are; their own code finds them by these ids.
  const music = document.getElementById('w-music')!, hevy = document.getElementById('w-hevy')!;
  for (const s of [music, hevy]) { s.hidden = false; s.className = 'm-app'; }
  const gym = el('details', 'm-gym');
  gym.append(el('summary', '', 'My gym routine'), hevy);

  page.append(top, projects, note, music, gym, el('p', 'm-foot', 'On a computer this site is a Mac desktop, with a terminal that runs the projects.'));
  for (const old of document.querySelectorAll('.mb, #desk, .dock')) old.remove();
  document.body.append(page);
  initMusic();
  initHevy();

  // A link to one project (benzpham.com/#payments-ledger) lands on its card.
  const jump = () => { if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView(); };
  jump();
  addEventListener('hashchange', jump);
}
