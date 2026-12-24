import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROJECTS } from '../src/projects/content';

const html = readFileSync('index.html', 'utf8'); // the Mac desktop, now the home page
const home = readFileSync('classic.html', 'utf8'); // the earlier plain page
const doc = new DOMParser().parseFromString(html, 'text/html');
// jsdom parses <noscript> as text when scripting is on; take it from the raw source instead
const ns = new DOMParser().parseFromString(
  `<body>${/<noscript>([\s\S]*?)<\/noscript>/.exec(html)![1]}</body>`, 'text/html');
const hrefs = [...ns.querySelectorAll('a')].map((a) => a.getAttribute('href'));
const meta = (sel: string) => doc.head.querySelector(sel)?.getAttribute('content') ?? '';

describe('home page head', () => {
  it('can be listed by search engines, and the earlier page cannot', () => {
    expect(doc.head.querySelector('meta[name="robots"]')).toBeNull();
    expect(home).toContain('<meta name="robots" content="noindex">');
  });
  it('has a title and description', () => {
    expect(doc.title.trim().length).toBeGreaterThan(0);
    expect(meta('meta[name="description"]').length).toBeGreaterThan(0);
  });
  it('shares the earlier page\'s canonical, title, description and social image', () => {
    const h = new DOMParser().parseFromString(home, 'text/html');
    expect(doc.title).toBe(h.title);
    expect(meta('meta[name="description"]')).toBe(h.head.querySelector('meta[name="description"]')!.getAttribute('content'));
    expect(doc.head.querySelector('link[rel="canonical"]')!.getAttribute('href'))
      .toBe(h.head.querySelector('link[rel="canonical"]')!.getAttribute('href'));
    expect(meta('meta[property="og:image"]')).toBe(h.head.querySelector('meta[property="og:image"]')!.getAttribute('content'));
    expect(doc.head.querySelector('link[rel="icon"]')!.getAttribute('href'))
      .toBe(h.head.querySelector('link[rel="icon"]')!.getAttribute('href'));
  });
  it('describes Benz as a Person in valid JSON-LD', () => {
    const p = JSON.parse(doc.head.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(p).toMatchObject({ '@context': 'https://schema.org', '@type': 'Person', name: 'Benz Pham', url: 'https://benzpham.com/' });
    expect(p.affiliation.name).toBe('Carleton University');
    for (const u of p.sameAs) expect(hrefs, u).toContain(u);
  });
  it('has theme-color for light and dark, and color-scheme', () => {
    expect(doc.head.querySelector('meta[name="theme-color"][media="(prefers-color-scheme: light)"]')).not.toBeNull();
    expect(doc.head.querySelector('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]')).not.toBeNull();
    expect(meta('meta[name="color-scheme"]')).toBe('light dark');
  });
  it('paints the wallpaper blue before CSS loads', () => {
    expect(html).toContain('html{background:#1d1826}');
  });
  it('applies the saved theme early with the same key theme.ts saves under', () => {
    const key = /const KEY = '([^']+)'/.exec(readFileSync('src/mac/theme.ts', 'utf8'))![1];
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('localStorage'))!;
    expect(inline).toContain(`localStorage.getItem('${key}')`);
    expect(inline).toContain("dataset.theme='dark'");
  });
  it('still loads the desktop as a module', () => {
    expect(doc.querySelector('script[type="module"][src="/src/mac/mac.ts"]')).not.toBeNull();
  });
});

describe('Projects window as served', () => {
  it('links to every project without needing the script', () => {
    const served = [...doc.querySelectorAll('#grid a')].map((a) => [a.textContent, a.getAttribute('href')]);
    expect(served).toEqual(PROJECTS.map((p) => [p.name, p.links[0].href]));
  });
});

describe('no-JavaScript fallback', () => {
  it('is the first child of body and hides the desktop', () => {
    expect(doc.body.firstElementChild?.tagName).toBe('NOSCRIPT');
    expect(html).toMatch(/<noscript><style>\.mb,#desk,\.dock\{display:none\}/);
  });
  it('has the name and intro', () => {
    expect(ns.body.textContent).toContain('Benz Pham');
    expect(ns.body.textContent).toContain('Computer science student at Carleton University');
  });
  it('links to resume, GitHub, LinkedIn and email', () => {
    expect(hrefs).toContain('/Benz_Pham_Resume.pdf');
    expect(hrefs).toContain('https://github.com/jesthanpham');
    expect(hrefs).toContain('https://www.linkedin.com/in/benzjpham/');
    expect(hrefs).toContain('mailto:benzjpham@gmail.com');
  });
  it.each(PROJECTS)('$name is listed with its description and every link', (p) => {
    const heading = [...ns.querySelectorAll('h3')].find((h) => h.textContent === p.name);
    expect(heading, `${p.name} heading`).toBeTruthy();
    for (const l of p.links) expect(hrefs, `${p.name} ${l.label}`).toContain(l.href);
  });
  it('uses the same one-line project descriptions as the home page', () => {
    const h = new DOMParser().parseFromString(home, 'text/html');
    for (const p of PROJECTS) {
      const named = h.querySelector(`button[data-project="${p.id}"]`)!;
      const text = (named.closest('section, li')!.querySelector('p')!).textContent!;
      expect(ns.body.textContent, p.name).toContain(text);
    }
  });
});
