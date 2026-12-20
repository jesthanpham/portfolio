import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/mac/local/apple.svg?raw', () => ({ default: '<svg></svg>' }));
const dom = vi.hoisted(() => ({ calm: false }));
vi.mock('../src/mac/dom', () => ({
  get calm() { return dom.calm; },
  el: (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; },
}));

import { initBoot } from '../src/mac/boot';

const layer = () => document.querySelector('.boot');

beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ''; sessionStorage.clear(); dom.calm = false; });
afterEach(() => vi.useRealTimers());

describe('boot', () => {
  it('shows the layer, then removes it after the timeline and resolves', async () => {
    let done = false;
    const p = initBoot().then(() => { done = true; });
    expect(layer()).not.toBeNull();
    expect(layer()!.getAttribute('role')).toBe('status');
    await vi.advanceTimersByTimeAsync(1200);
    expect(layer()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    await p;
    expect(done).toBe(true);
    expect(layer()).toBeNull();
    expect(sessionStorage.getItem('booted')).toBe('1');
  });

  it('a key press skips to the fade', async () => {
    const p = initBoot();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(layer()!.classList.contains('boot-out')).toBe(true);
    await vi.advanceTimersByTimeAsync(350);
    await p;
    expect(layer()).toBeNull();
  });

  it('a click skips to the fade', async () => {
    const p = initBoot();
    layer()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(350);
    await p;
    expect(layer()).toBeNull();
  });

  it('second call in the same session resolves at once and adds nothing', async () => {
    sessionStorage.setItem('booted', '1');
    await initBoot();
    expect(layer()).toBeNull();
  });

  it('reduced motion skips the boot', async () => {
    dom.calm = true;
    await initBoot();
    expect(layer()).toBeNull();
  });
});
