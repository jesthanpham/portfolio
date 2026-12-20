// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/mac/wm', () => ({ reset: vi.fn() }));

import { initControlCenter } from '../src/mac/controlcenter';
import { setTheme } from '../src/mac/theme';

const panel = () => document.querySelector<HTMLElement>('.cc')!;
const dark = () => panel().querySelector<HTMLElement>('.cc-tile')!;

beforeEach(() => {
  document.body.innerHTML = '<button id="cc"></button><main id="desk"></main>';
  setTheme('light');
  initControlCenter(document.getElementById('cc')!);
});

describe('control center', () => {
  it('opens from its button and announces itself', () => {
    const heard = vi.fn();
    document.addEventListener('overlay', heard);
    document.getElementById('cc')!.click();
    expect(panel().hidden).toBe(false);
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toBe('controlcenter');
    document.removeEventListener('overlay', heard);
  });
  it('closes when another overlay opens', () => {
    document.getElementById('cc')!.click();
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'menubar' }));
    expect(panel().hidden).toBe(true);
  });
  it('the Dark Mode tile follows themechange, whoever caused it', () => {
    expect(dark().getAttribute('aria-pressed')).toBe('false');
    setTheme('dark');
    expect(dark().getAttribute('aria-pressed')).toBe('true');
    document.documentElement.dataset.theme = 'light';
    delete document.documentElement.dataset.theme;
    document.dispatchEvent(new CustomEvent('themechange', { detail: { system: true } }));
    expect(dark().getAttribute('aria-pressed')).toBe('false');
  });
  it('has a Sound slider under Display that sets and saves the volume', () => {
    const [bright, vol] = [...panel().querySelectorAll<HTMLInputElement>('.cc-range')];
    expect(bright.getAttribute('aria-label')).toBe('Display brightness');
    expect(vol.getAttribute('aria-label')).toBe('Sound volume');
    const heard = vi.fn();
    document.addEventListener('volumechange', heard);
    vol.value = '0.25';
    vol.dispatchEvent(new Event('input'));
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toBe(0.25);
    expect(localStorage.getItem('volume')).toBe('0.25');
    expect(vol.style.getPropertyValue('--fill-pct')).toBe('25%');
    document.removeEventListener('volumechange', heard);
    localStorage.removeItem('volume');
  });
});
