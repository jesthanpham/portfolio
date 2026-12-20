import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const open = vi.hoisted(() => vi.fn());
vi.mock('../src/mac/wm', () => ({ open }));
vi.mock('../src/mac/dom', () => ({
  calm: false,
  el: (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; },
}));

import { greet, initNotify, notify } from '../src/mac/notify';

const banners = () => document.querySelectorAll('.nb');

beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ''; sessionStorage.clear(); open.mockClear(); });
afterEach(() => { vi.runOnlyPendingTimers(); vi.useRealTimers(); });

describe('notify', () => {
  it('shows a banner with its text', () => {
    notify({ title: 'Hi', body: 'There', app: 'App' });
    expect(banners().length).toBe(1);
    expect(document.querySelector('.nb')!.textContent).toContain('Hi');
    expect(document.querySelector('.nb')!.textContent).toContain('There');
    expect(document.querySelector('.nb')!.getAttribute('role')).toBeNull();
  });

  it('announces through one live region that exists before the banner', () => {
    const host = initNotify();
    expect(host.getAttribute('role')).toBe('status');
    expect(host.getAttribute('aria-live')).toBe('polite');
    notify({ title: 'a', body: 'b' });
    expect(host.querySelector('.nb')).not.toBeNull();
    expect(document.querySelectorAll('[role=status]').length).toBe(1);
  });

  it('uses prefixed state classes, never the old page .in/.out', () => {
    const done = notify({ title: 'a', body: 'b' });
    vi.advanceTimersByTime(50);
    const box = document.querySelector('.nb')!;
    expect(box.classList.contains('nb-in')).toBe(true);
    expect(box.classList.contains('in')).toBe(false);
    done();
    expect(box.classList.contains('nb-out')).toBe(true);
    expect(box.classList.contains('out')).toBe(false);
  });

  it('auto-dismisses after the timeout', () => {
    notify({ title: 'a', body: 'b', timeout: 1000 });
    vi.advanceTimersByTime(900);
    expect(banners().length).toBe(1);
    vi.advanceTimersByTime(100 + 400);
    expect(banners().length).toBe(0);
  });

  it('hover pauses the countdown', () => {
    notify({ title: 'a', body: 'b', timeout: 1000 });
    const b = document.querySelector('.nb')!;
    vi.advanceTimersByTime(500);
    b.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(5000);
    expect(banners().length).toBe(1);
    b.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(600 + 400);
    expect(banners().length).toBe(0);
  });

  it('click runs the action and removes the banner', () => {
    const action = vi.fn();
    notify({ title: 'a', body: 'b', action });
    (document.querySelector('.nb-body') as HTMLElement).click();
    expect(action).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(400);
    expect(banners().length).toBe(0);
  });

  it('close button dismisses without the action', () => {
    const action = vi.fn();
    notify({ title: 'a', body: 'b', action });
    (document.querySelector('.nb-x') as HTMLElement).click();
    vi.advanceTimersByTime(400);
    expect(action).not.toHaveBeenCalled();
    expect(banners().length).toBe(0);
  });

  it('a 4th banner evicts the oldest', () => {
    for (const t of ['one', 'two', 'three', 'four']) notify({ title: t, body: 'x' });
    vi.advanceTimersByTime(400);
    const texts = [...banners()].map((b) => b.textContent);
    expect(texts.length).toBe(3);
    expect(texts.some((t) => t!.includes('one'))).toBe(false);
    expect(texts.some((t) => t!.includes('four'))).toBe(true);
  });

  it('greet shows two banners once per session: the first opens Contact, the second Projects', () => {
    greet();
    greet();
    vi.advanceTimersByTime(1900);
    expect(banners().length).toBe(1);
    vi.advanceTimersByTime(800);
    expect(banners().length).toBe(2);
    const [ask, tip] = [...document.querySelectorAll<HTMLElement>('.nb-body')];
    expect(ask.textContent).toContain('Looking for Summer 2027 Internships');
    expect(tip.textContent).toContain('Pro tip');
    ask.click();
    expect(open).toHaveBeenCalledWith('contact');
    tip.click();
    expect(open).toHaveBeenCalledWith('finder');
    greet();
    vi.advanceTimersByTime(3000);
    vi.advanceTimersByTime(400);
    expect(banners().length).toBe(0);
  });
});
