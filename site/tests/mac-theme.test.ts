// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

let dark = false;
let flip: (() => void) | undefined;
const load = async () => {
  vi.resetModules();
  flip = undefined;
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: dark && q.includes('dark'), addEventListener(_: string, fn: () => void) { flip = fn; }, removeEventListener() {} }));
  return import('../src/mac/theme');
};

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  dark = false;
});

describe('theme', () => {
  it('defaults to the system setting', async () => {
    dark = true;
    const t = await load();
    expect(t.getTheme()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
  it('is light when the system is light', async () => {
    const t = await load();
    expect(t.getTheme()).toBe('light');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
  it('a saved choice beats the system', async () => {
    dark = true;
    localStorage.setItem('theme', 'light');
    const t = await load();
    expect(t.getTheme()).toBe('light');
  });
  it('setTheme applies, saves and announces', async () => {
    const t = await load();
    const heard = vi.fn();
    document.addEventListener('themechange', heard);
    t.setTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(heard).toHaveBeenCalledTimes(1);
    t.setTheme('light');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('theme')).toBe('light');
    document.removeEventListener('themechange', heard);
  });
  it('toggles', async () => {
    const t = await load();
    t.toggleTheme();
    expect(t.getTheme()).toBe('dark');
    t.toggleTheme();
    expect(t.getTheme()).toBe('light');
  });
  it('persists a change made by someone else that announces itself', async () => {
    const t = await load();
    document.documentElement.dataset.theme = 'dark'; // what Spotlight does
    document.dispatchEvent(new Event('themechange'));
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(t.getTheme()).toBe('dark');
  });
  it('announces a system flip when nothing is saved, without saving it as a choice', async () => {
    const t = await load();
    const heard = vi.fn();
    document.addEventListener('themechange', heard);
    dark = true;
    flip!();
    expect(t.getTheme()).toBe('dark');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('theme')).toBeNull();
    document.removeEventListener('themechange', heard);
  });
  it('ignores a system flip once a choice is saved', async () => {
    const t = await load();
    t.setTheme('light');
    const heard = vi.fn();
    document.addEventListener('themechange', heard);
    dark = true;
    flip!();
    expect(t.getTheme()).toBe('light');
    expect(heard).not.toHaveBeenCalled();
    document.removeEventListener('themechange', heard);
  });
});
