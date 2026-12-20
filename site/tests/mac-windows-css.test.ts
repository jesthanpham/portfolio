import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/mac/windows.css', 'utf8');
const phone = css.slice(css.indexOf('@media(max-width:760px)'));

describe('windows.css', () => {
  it('re-points the project window colours at theme tokens', () => {
    expect(css).toMatch(/\.w \.pbuilt dd\{color:var\(--text-3\)\}/);
    expect(css).toMatch(/\.w \.pbuilt div\{border-top-color:var\(--sep\)\}/);
    expect(css).toMatch(/\.w \.pbody:focus-visible\{outline:0\}/);
  });
  it('the window itself and its title bar use tokens', () => {
    expect(css).toMatch(/^\.w\{[^}]*background:var\(--win\)/m);
    expect(css).toMatch(/^\.tb\{[^}]*color:var\(--text\)/m);
  });
  it('the phone layout makes the Database table scroll sideways with readable text', () => {
    expect(phone).toMatch(/\.w \.lab table\{[^}]*min-width:max-content[^}]*font-size:13px/);
    expect(phone).toMatch(/\.w \.lab \.area\{[^}]*height:\d+px/);
    expect(phone).not.toContain('position:sticky;left:0'); // a pinned first column covered the next header
  });
  it('phone traffic lights have a hit area of at least 28px', () => {
    const dot = 13, reach = Number(/\.tl::before\{inset:-(\d+)px\}/.exec(phone)![1]);
    expect(dot + 2 * reach).toBeGreaterThanOrEqual(28);
    expect(phone).toMatch(/\.lights\{gap:0\}/);
    expect(phone).toMatch(/\.tl\{margin:0 7\.5px\}/); // 13 + 15 = 28px between dot centres, so targets touch and never overlap
  });
});
