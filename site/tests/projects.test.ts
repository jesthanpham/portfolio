import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PROJECTS } from '../src/projects/content';
import { mountProjects } from '../src/projects/window';

const page = new DOMParser().parseFromString(readFileSync('classic.html', 'utf8'), 'text/html');

beforeAll(() => {
  // jsdom has the dialog element but not showModal/close
  const proto = HTMLDialogElement.prototype as any;
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  document.documentElement.className = '';
  document.body.innerHTML = page.body.innerHTML;
  mountProjects();
});

const dialog = () => document.querySelector<HTMLDialogElement>('dialog.pwin')!;
const nameButton = (id: string) => document.querySelector<HTMLButtonElement>(`button[data-project="${id}"]`)!;
const open = (id: string) => { nameButton(id).focus(); nameButton(id).click(); };

describe('tags on the page', () => {
  it.each(PROJECTS)('$name shows its tags, in order, as plain list items', (p) => {
    const btn = nameButton(p.id);
    expect(btn.textContent).toBe(p.name);
    const holder = btn.closest('section, li')!;
    const tags = [...holder.querySelectorAll('ul.tags > li')].map((li) => li.textContent);
    expect(tags).toEqual(p.built.map((t) => t.name));
    expect(holder.querySelector('.tags button, .tags a')).toBeNull();
  });
  it('every name button on the page has content, and every project has a button', () => {
    const ids = [...document.querySelectorAll<HTMLElement>('button[data-project]')].map((b) => b.dataset.project);
    expect(ids).toEqual(PROJECTS.map((p) => p.id));
  });
  it('keeps the GitHub links beside the headings, not inside the buttons', () => {
    for (const gh of document.querySelectorAll('.try h2 .gh')) {
      expect(gh.closest('button')).toBeNull();
      expect(gh.previousElementSibling?.matches('button.name')).toBe(true);
    }
    expect(document.querySelector('a[href="https://github.com/jesthanpham/payments-ledger"]')).not.toBeNull();
    expect(document.querySelector('a[href="https://github.com/jesthanpham/query-price-check"]')).not.toBeNull();
  });
  it('puts the Fighterprints and NoSeeTranspo repos only inside their windows', () => {
    for (const repo of ['fighterprints', 'noseetranspo']) expect(document.querySelector(`a[href$="/jesthanpham/${repo}"]`)).toBeNull();
    open('fighterprints');
    expect(dialog().querySelector('a[href="https://github.com/jesthanpham/fighterprints"]')).not.toBeNull();
  });
});

describe('before a click', () => {
  it('shows no explanation text and the dialog adds nothing to the page', () => {
    const d = dialog();
    expect(d.open).toBe(false);
    expect(d.textContent).toBe('');
    for (const p of PROJECTS) {
      expect(document.body.textContent).not.toContain(p.what);
      for (const h of p.how) expect(document.body.textContent).not.toContain(h);
    }
    expect(d.querySelector('button, a, [tabindex]')).toBeNull();
  });
});

describe('opening', () => {
  it.each(PROJECTS)('clicking $name opens its own content', (p) => {
    open(p.id);
    const d = dialog();
    expect(d.open).toBe(true);
    expect(d.querySelector('.ptitle')!.textContent).toBe(p.name);
    expect(d.getAttribute('aria-labelledby')).toBe(d.querySelector('.ptitle')!.id);
    const text = d.textContent!;
    expect(text).toContain(p.what);
    for (const h of p.how) expect(text).toContain(h);
    for (const t of p.built) expect(text).toContain(t.does);
    expect([...d.querySelectorAll('.pbuilt dt')].map((e) => e.textContent)).toEqual(p.built.map((t) => t.name));
    expect([...d.querySelectorAll<HTMLAnchorElement>('.plinks a')].map((a) => a.getAttribute('href'))).toEqual(p.links.map((l) => l.href));
    // the red dot is a real, labelled button; the other two are decoration
    expect(d.querySelector('button.pclose')!.getAttribute('aria-label')).toBe('Close');
    expect(d.querySelectorAll('button')).toHaveLength(1);
  });
  it('locks page scroll while open and releases it on close', () => {
    open('ledger');
    expect(document.documentElement.classList.contains('plock')).toBe(true);
    dialog().close();
    expect(document.documentElement.classList.contains('plock')).toBe(false);
  });
  it('does not claim more than the facts allow', () => {
    const all = JSON.stringify(PROJECTS);
    expect(all).toContain('200 times');
    expect(all).toContain('256,959');
    expect(all).toContain('launch in January 2027');
    expect(all).not.toMatch(/\bAI\b|Claude|port of|ported/i);
  });
});

describe('closing', () => {
  it('the red dot closes it and focus returns to the name', () => {
    open('qpc');
    dialog().querySelector<HTMLButtonElement>('button.pclose')!.click();
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(nameButton('qpc'));
    expect(dialog().textContent).toBe('');
  });
  it('Esc (the cancel event) closes it and focus returns', () => {
    open('fighterprints');
    const e = new Event('cancel', { cancelable: true });
    dialog().dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(nameButton('fighterprints'));
  });
  it('a click on the backdrop closes it and focus returns', () => {
    open('noseetranspo');
    dialog().click();
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(nameButton('noseetranspo'));
  });
  it('a click inside does not close it', () => {
    open('card');
    for (const sel of ['.pbody', '.pbody p', '.ptitle', '.pbar', '.pbuilt dt']) {
      dialog().querySelector<HTMLElement>(sel)!.click();
      expect(dialog().open, sel).toBe(true);
    }
  });
  it('a drag that starts inside and ends on the backdrop does not close it', () => {
    open('card');
    dialog().querySelector('.pbody')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    dialog().click();
    expect(dialog().open).toBe(true);
    dialog().click();
    expect(dialog().open).toBe(false);
  });
  it('can be opened again after closing, with the next project', () => {
    open('ledger');
    dialog().close();
    open('card');
    expect(dialog().querySelector('.ptitle')!.textContent).toBe('Digital Membership Card');
  });
});
